import type { BookmarkPageQuery } from "@/features/bookmarks/schema";
import { getPlaceById } from "@/features/places/queries";
import {
  withExistingOrNewWorkerDatabaseConnection,
  type WorkerDatabaseBindings,
} from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import { describeErrorForLog } from "@/worker/http/errors";
import {
  listDatabaseBookmarkedPlaces,
  listDatabaseBookmarks,
  setDatabaseBookmark,
} from "@/worker/places/bookmarks-repository";
import { selectBackend } from "@/worker/services/backend";

type BookmarkUser = { id: string; email: string };

type BookmarkList = {
  items: Array<{ placeId: string; createdAt: Date }>;
  source: "database" | "mock";
  mock: boolean;
};

type BookmarkedPlaceRow = {
  createdAt: Date;
  cursorCreatedAt: string;
  id: string;
  name: string;
  address: string;
  district: string;
  categorySlug: string | null;
  representativePriceAmount: number | null;
  representativePriceLabel: string | null;
};

type BookmarkPage = {
  items: Array<{
    createdAt: Date;
    place: {
      id: string;
      name: string;
      address: string;
      district: string;
      categorySlug: string;
      representativePriceAmount: number | null;
      representativePriceLabel: string;
    };
  }>;
  nextCursor: string | null;
  source: "database" | "mock";
  mock: boolean;
};

type BookmarkSetResult = {
  source: "database" | "mock";
  bookmarked: boolean;
  placeId: string;
};

type BookmarkService = {
  list(user: BookmarkUser): Promise<BookmarkList>;
  listPlaces(user: BookmarkUser, query: BookmarkPageQuery): Promise<BookmarkPage>;
  set(
    user: BookmarkUser,
    placeId: string,
    bookmarked: boolean,
  ): Promise<BookmarkSetResult>;
};

/** 사용자별 (장소 id → 저장 시각). */
const mockBookmarkStore = new Map<string, Map<string, Date>>();

function getMockBookmarks(user: BookmarkUser) {
  const existing = mockBookmarkStore.get(user.id);

  if (existing) {
    return existing;
  }

  const initial =
    user.email === "demo@altteulmap.local"
      ? new Map([["school-gimbap", new Date()]])
      : new Map<string, Date>();

  mockBookmarkStore.set(user.id, initial);

  return initial;
}

/** limit보다 한 행 더 읽어 다음 페이지가 있는지 판단한다. */
function toBookmarkPage(
  rows: BookmarkedPlaceRow[],
  limit: number,
  source: "database" | "mock",
): BookmarkPage {
  const page = rows.slice(0, limit);
  const last = page.at(-1);

  return {
    items: page.map((row) => ({
      createdAt: row.createdAt,
      place: {
        id: row.id,
        name: row.name,
        address: row.address,
        district: row.district,
        categorySlug: row.categorySlug ?? "other-service",
        representativePriceAmount: row.representativePriceAmount,
        representativePriceLabel:
          row.representativePriceLabel ?? "가격 정보 준비 중",
      },
    })),
    nextCursor:
      rows.length > limit && last ? `${last.cursorCreatedAt}|${last.id}` : null,
    source,
    mock: source === "mock",
  };
}

function listMockBookmarkedPlaces(
  user: BookmarkUser,
  { cursor, limit }: BookmarkPageQuery,
) {
  const rows = [...getMockBookmarks(user)]
    .flatMap(([placeId, createdAt]) => {
      const place = getPlaceById(placeId);

      if (!place) {
        return [];
      }

      // Date는 밀리초까지라 DB 커서와 같은 자릿수로 채운다.
      const cursorCreatedAt = createdAt.toISOString().replace("Z", "000Z");
      return [{ ...place, createdAt, cursorCreatedAt }];
    })
    .sort((left, right) =>
      `${left.cursorCreatedAt}|${left.id}` < `${right.cursorCreatedAt}|${right.id}`
        ? -1
        : 1,
    )
    .filter(
      (row) =>
        !cursor ||
        row.cursorCreatedAt > cursor.createdAt ||
        (row.cursorCreatedAt === cursor.createdAt && row.id > cursor.placeId),
    );

  return toBookmarkPage(rows.slice(0, limit + 1), limit, "mock");
}

/** DB 장애는 503으로, 의도된 도메인 실패(404 등)는 그대로 전달한다. */
async function withDatabase<T>(
  env: WorkerDatabaseBindings,
  label: string,
  load: () => Promise<T>,
) {
  try {
    return await withExistingOrNewWorkerDatabaseConnection(env, load);
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }

    console.error(`Failed to ${label}.`, describeErrorForLog(error));
    throw new DomainError("DATABASE_UNAVAILABLE", `${label} 처리에 실패했습니다.`);
  }
}

export function getBookmarkService(env: WorkerDatabaseBindings) {
  return selectBackend<BookmarkService>(
    env,
    {
      database: () => ({
        async list(user) {
          const items = await withDatabase(env, "저장한 장소 조회", () =>
            listDatabaseBookmarks(env, user.id),
          );

          return { items, source: "database", mock: false };
        },
        async listPlaces(user, { cursor, limit }) {
          const rows = await withDatabase(env, "저장한 장소 조회", () =>
            listDatabaseBookmarkedPlaces(env, user.id, cursor, limit + 1),
          );

          return toBookmarkPage(rows, limit, "database");
        },
        async set(user, placeId, bookmarked) {
          const result = await withDatabase(env, "장소 저장", () =>
            setDatabaseBookmark(env, user.id, placeId, bookmarked),
          );

          if (!result) {
            throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
          }

          return {
            source: "database",
            bookmarked: result.bookmarked,
            placeId: result.placeId,
          };
        },
      }),
      mock: () => ({
        async list(user) {
          return {
            items: [...getMockBookmarks(user)].map(([placeId, createdAt]) => ({
              placeId,
              createdAt,
            })),
            source: "mock",
            mock: true,
          };
        },
        async listPlaces(user, query) {
          return listMockBookmarkedPlaces(user, query);
        },
        async set(user, placeId, bookmarked) {
          if (!getPlaceById(placeId)) {
            throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
          }

          const bookmarks = getMockBookmarks(user);

          if (bookmarked) {
            bookmarks.set(placeId, bookmarks.get(placeId) ?? new Date());
          } else {
            bookmarks.delete(placeId);
          }

          return { source: "mock", bookmarked, placeId };
        },
      }),
    },
    "저장한 장소를 불러오지 못했습니다.",
  );
}

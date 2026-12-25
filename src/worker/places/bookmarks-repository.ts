import { and, eq, sql } from "drizzle-orm";

import { bookmarks, places } from "@/db/schema";
import type { BookmarkCursor } from "@/features/bookmarks/schema";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";

export async function listDatabaseBookmarks(
  env: WorkerDatabaseBindings,
  userId: string,
) {
  const db = getWorkerDb(env);

  return db
    .select({
      placeId: places.slug,
      createdAt: bookmarks.createdAt,
    })
    .from(bookmarks)
    .innerJoin(places, eq(bookmarks.placeId, places.id))
    .where(eq(bookmarks.userId, userId))
    .orderBy(bookmarks.createdAt);
}

/**
 * 북마크 목록 화면 한 페이지를 SQL 한 번으로 읽는다.
 * (저장 시각, slug) keyset이라 앞 페이지의 항목을 해제해도 건너뛰는 행이 없다.
 */
export async function listDatabaseBookmarkedPlaces(
  env: WorkerDatabaseBindings,
  userId: string,
  cursor: BookmarkCursor | undefined,
  limit: number,
) {
  return getWorkerDb(env)
    .select({
      createdAt: bookmarks.createdAt,
      // JS Date는 밀리초까지라 커서에는 마이크로초를 문자열로 남긴다.
      cursorCreatedAt: sql<string>`to_char(${bookmarks.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      id: places.slug,
      name: places.name,
      address: places.roadAddress,
      district: places.district,
      categorySlug: places.primaryCategorySlug,
      representativePriceAmount: places.representativePriceAmount,
      representativePriceLabel: places.representativePriceLabel,
    })
    .from(bookmarks)
    .innerJoin(places, eq(bookmarks.placeId, places.id))
    .where(
      and(
        eq(bookmarks.userId, userId),
        eq(places.status, "active"),
        cursor
          ? sql`(${bookmarks.createdAt}, ${places.slug}) > (${cursor.createdAt}::timestamptz, ${cursor.placeId})`
          : undefined,
      ),
    )
    .orderBy(bookmarks.createdAt, places.slug)
    .limit(limit);
}

export async function setDatabaseBookmark(
  env: WorkerDatabaseBindings,
  userId: string,
  placeSlug: string,
  bookmarkedValue: boolean,
) {
  const db = getWorkerDb(env);

  const [place] = await db
    .select({ id: places.id, slug: places.slug })
    .from(places)
    .where(and(eq(places.slug, placeSlug), eq(places.status, "active")))
    .limit(1);

  if (!place) {
    return null;
  }

  if (bookmarkedValue) {
    await db
      .insert(bookmarks)
      .values({ userId, placeId: place.id })
      .onConflictDoNothing();
  } else {
    await db
      .delete(bookmarks)
      .where(and(eq(bookmarks.userId, userId), eq(bookmarks.placeId, place.id)));
  }

  return { placeId: place.slug, bookmarked: bookmarkedValue };
}

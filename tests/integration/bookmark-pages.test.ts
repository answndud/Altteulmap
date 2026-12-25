import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { inArray } from "drizzle-orm";

import { bookmarks, places, users } from "../../src/db/schema";
import {
  AUTH_SESSION_COOKIE_NAME,
  issueSession,
} from "../../src/worker/auth/session";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import app from "../../src/worker/index";
import {
  assertTestDatabaseReady,
  getTestDatabaseUrl,
} from "./test-database";

const workerEnv = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "integration-test-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};

const prefix = `bmpage-${crypto.randomUUID()}`;
const ownerId = crypto.randomUUID();
const otherId = crypto.randomUUID();
const placeIds = Array.from({ length: 7 }, () => crypto.randomUUID());
const slugs = placeIds.map((_, index) => `${prefix}-${index}`);

async function cookie(id: string) {
  const session = await withWorkerDatabaseConnection(workerEnv, () =>
    issueSession(workerEnv, {
      id,
      email: `${id}@example.test`,
      nickname: "tester",
      role: "user",
    }),
  );
  return `${AUTH_SESSION_COOKIE_NAME}=${session.value}`;
}

async function get(query = "", userId?: string) {
  const response = await app.fetch(
    new Request(`http://127.0.0.1/api/bookmarks/places${query}`, {
      headers: userId ? { cookie: await cookie(userId) } : {},
    }),
    workerEnv,
  );
  const body = (await response.json()) as {
    items: Array<{
      place: { id: string; representativePriceAmount: number | null };
    }>;
    nextCursor: string | null;
  };
  return { status: response.status, body };
}

const ids = (items: Array<{ place: { id: string } }>) =>
  items.map((item) => item.place.id);
const next = (cursor: string | null, limit: number) =>
  `?${new URLSearchParams({ limit: String(limit), cursor: cursor ?? "" })}`;

before(async () => {
  await assertTestDatabaseReady();
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    await db.insert(users).values(
      [ownerId, otherId].map((id) => ({
        id,
        email: `${id}@example.test`,
        role: "user" as const,
        nickname: "tester",
      })),
    );
    await db.insert(places).values(
      placeIds.map((id, index) => ({
        id,
        slug: slugs[index],
        name: `페이지 테스트 장소 ${index}`,
        roadAddress: "서울특별시 테스트구 테스트로 1",
        district: "테스트구",
        latitude: 37.5,
        longitude: 127,
        // 마지막 장소는 비활성: 저장돼 있어도 목록에서 빠진다.
        status: index === 6 ? ("hidden" as const) : ("active" as const),
        primaryCategorySlug: "korean",
      })),
    );
    // created_at이 모두 같아 slug tie-break만 순서를 정한다.
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    await db
      .insert(bookmarks)
      .values(placeIds.map((placeId) => ({ userId: ownerId, placeId, createdAt })));
  });
});

after(async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    await db.delete(places).where(inArray(places.id, placeIds));
    await db.delete(users).where(inArray(users.id, [ownerId, otherId]));
  });
  await closeWorkerDatabaseConnection();
});

test("로그인하지 않으면 401, 다른 사용자의 북마크는 보이지 않는다", async () => {
  assert.equal((await get()).status, 401);
  assert.deepEqual((await get("", otherId)).body.items, []);
});

test("저장 시각이 같아도 페이지를 끝까지 따라가면 빠짐과 중복이 없다", async () => {
  const collected: string[] = [];
  let query = "?limit=2";

  for (;;) {
    const { status, body } = await get(query, ownerId);
    assert.equal(status, 200);
    collected.push(...ids(body.items));
    if (!body.nextCursor) break;
    query = next(body.nextCursor, 2);
  }

  assert.deepEqual(collected, slugs.slice(0, 6));
});

test("가격이 없는 장소는 0원이 아니라 null로 돌려준다", async () => {
  const { body } = await get("?limit=1", ownerId);

  assert.equal(body.items[0]?.place.representativePriceAmount, null);
});

test("잘못된 limit와 cursor는 400이다", async () => {
  for (const query of [
    "?limit=0",
    "?limit=101",
    "?limit=abc",
    "?cursor=x",
    `?${new URLSearchParams({ cursor: "2026-02-31T00:00:00.000000Z|a" })}`,
  ]) {
    assert.equal((await get(query, ownerId)).status, 400, query);
  }
});

test("앞 페이지와 커서 항목을 해제해도 다음 페이지는 건너뛰지 않는다", async () => {
  const first = await get("?limit=3", ownerId);
  assert.deepEqual(ids(first.body.items), slugs.slice(0, 3));

  await withWorkerDatabaseConnection(workerEnv, async () => {
    await getWorkerDb(workerEnv)
      .delete(bookmarks)
      .where(inArray(bookmarks.placeId, [placeIds[0], placeIds[2]]));
  });

  const second = await get(next(first.body.nextCursor, 3), ownerId);
  assert.deepEqual(ids(second.body.items), slugs.slice(3, 6));
});

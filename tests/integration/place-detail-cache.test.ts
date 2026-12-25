import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { eq } from "drizzle-orm";

import { comments, places } from "../../src/db/schema";
import { resetWorkerDatabaseBreaker } from "../../src/worker/db";
import app from "../../src/worker/index";
import { createFixtures, db, env, request } from "./fixtures";

type Comment = { id: string; body: string; canDelete: boolean };
type Detail = {
  item: {
    comments: Comment[];
    commentCount: number;
    commentsNextCursor: string | null;
    history: Array<{ label: string }>;
    viewerReaction: string | null;
  };
};

const fixtures = createFixtures();
let slug: string;
let placeId: string;
let member: { id: string; cookie: string };

before(async () => {
  member = await fixtures.user();
  ({ id: placeId, slug } = await fixtures.place());
  for (let n = 0; n < 25; n += 1) {
    await fixtures.report(placeId, `이력 ${n}`, {
      reportStatus: "accepted",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)),
    });
  }
  // 두 건씩 같은 작성 시각을 주고, 가장 오래된 코멘트는 회원 것으로 둔다.
  await db((database) =>
    database.insert(comments).values(
      Array.from({ length: 120 }, (_, n) => ({
        placeId,
        userId: n === 0 ? member.id : null,
        visitorId: n === 0 ? null : "someone",
        body: `코멘트 ${n}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, Math.floor(n / 2))),
      })),
    ),
  );
  await db((database) =>
    database.insert(comments).values({ placeId, visitorId: "someone", body: "숨김", status: "hidden" }),
  );
});

after(async () => {
  resetWorkerDatabaseBreaker();
  await fixtures.cleanup();
});

async function detail(cookie?: string) {
  return (await (await request(`/api/places/${slug}`, cookie)).json()) as Detail;
}

test("상세는 최신 이력 20건·코멘트 50건만 담고, 커서로 나머지를 빠짐없이 읽는다", async () => {
  const { item } = await detail(member.cookie);

  assert.equal(item.history.length, 20);
  assert.equal(item.history[0]?.label, "이력 24");
  assert.equal(item.comments.length, 50);
  assert.equal(item.commentCount, 120);

  const all = [...item.comments];
  let cursor = item.commentsNextCursor;

  while (cursor) {
    const response = await request(
      `/api/places/${slug}/comments?${new URLSearchParams({ cursor })}`,
      member.cookie,
    );
    assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
    const page = (await response.json()) as { items: Comment[]; nextCursor: string | null };
    all.push(...page.items);
    cursor = page.nextCursor;
  }

  assert.equal(all.length, 120);
  assert.equal(new Set(all.map((comment) => comment.id)).size, 120);
  assert.deepEqual(all.filter((comment) => comment.canDelete).map((comment) => comment.body), ["코멘트 0"]);
});

test("코멘트 페이지는 잘못된 커서를 400, 없는 장소를 404로 답한다", async () => {
  const bad = await request(`/api/places/${slug}/comments?cursor=2026-02-31T00:00:00.000000Z%7Cx`);
  const impossible = await request(
    `/api/places/${slug}/comments?${new URLSearchParams({ cursor: `2026-02-31T00:00:00.000000Z|${placeId}` })}`,
  );
  const missing = await request("/api/places/no-such-place-slug/comments");

  assert.deepEqual([bad.status, impossible.status, missing.status], [400, 400, 404]);
});

class FakeEdgeCache {
  entries = new Map<string, { headers: Headers; body: string }>();
  puts = 0;

  async match(cached: Request) {
    const entry = this.entries.get(cached.url);
    return entry ? new Response(entry.body, { headers: new Headers(entry.headers) }) : undefined;
  }

  async put(cached: Request, response: Response) {
    this.puts += 1;
    this.entries.set(cached.url, { headers: new Headers(response.headers), body: await response.text() });
  }

  async delete(cached: Request) {
    return this.entries.delete(cached.url);
  }

  age(seconds: number) {
    for (const entry of this.entries.values()) {
      entry.headers.set("x-altteulmap-cached-at", String(Date.now() - seconds * 1000));
    }
  }
}

test("익명 상세의 SWR은 viewer별 값을 섞지 않고, 방금 쓴 사람은 자기 변경을 본다", async (t) => {
  const globalWithCaches = globalThis as unknown as { caches?: unknown };
  const originalCaches = globalWithCaches.caches;
  const cache = new FakeEdgeCache();
  const pending: Promise<unknown>[] = [];
  const context = {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    passThroughOnException() {},
    props: {},
  };
  const url = `http://127.0.0.1/api/places/${slug}`;
  const get = async (cookie?: string) => {
    const response = await app.fetch(new Request(url, { headers: cookie ? { cookie } : {} }), env, context);
    const status = response.headers.get("x-altteulmap-detail-cache");
    return { status, item: response.ok ? ((await response.json()) as Detail).item : null };
  };
  const settle = () => Promise.all(pending.splice(0));

  globalWithCaches.caches = { default: cache };
  t.after(() => {
    globalWithCaches.caches = originalCaches;
  });

  await get();

  // 비회원이 반응을 남기면 visitor 쿠키를 받고, 그 쿠키로는 캐시를 거치지 않는다.
  const write = await app.fetch(
    new Request(`${url}/reaction`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reaction: "like" }),
    }),
    env,
    context,
  );
  assert.equal(write.status, 200);
  const visitor = write.headers.get("set-cookie")?.split(";")[0];
  assert.ok(visitor);

  const own = await get(visitor);
  assert.equal(own.status, null);
  assert.equal(own.item?.viewerReaction, "like");

  const mine = await get(member.cookie);
  assert.equal(mine.status, null);
  assert.equal(cache.puts, 1);

  // 오래된 응답은 먼저 나가고, 동시에 와도 갱신은 한 번이다.
  cache.age(30);
  const stale = await Promise.all(Array.from({ length: 5 }, () => get()));
  await settle();
  assert.deepEqual(stale.map((entry) => entry.status), Array(5).fill("edge-stale"));
  assert.equal(cache.puts, 2);

  const refreshed = await get();
  assert.equal(refreshed.status, "edge-hit");
  assert.equal(refreshed.item?.viewerReaction, null);
  assert.equal(refreshed.item?.comments.some((comment) => comment.canDelete), false);

  cache.age(201);
  assert.equal((await get()).status, null);

  // 비공개가 된 장소는 갱신에서 캐시를 지운다.
  cache.age(30);
  await db((database) => database.update(places).set({ status: "hidden" }).where(eq(places.id, placeId)));
  assert.equal((await get()).status, "edge-stale");
  await settle();
  assert.equal(cache.entries.size, 0);
  assert.equal((await get()).item, null);
});

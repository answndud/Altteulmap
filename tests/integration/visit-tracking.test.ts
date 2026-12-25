import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq, like } from "drizzle-orm";

import { visitActivities } from "../../src/db/schema";
import app from "../../src/worker/index";
import { createFixtures, db, env, request } from "./fixtures";

const fixtures = createFixtures();
const marker = crypto.randomUUID().slice(0, 8);

after(async () => {
  await db((database) => database.delete(visitActivities).where(like(visitActivities.routePath, `%${marker}%`)));
  await fixtures.cleanup();
});

const visit = (body: Record<string, string>, cookie?: string) =>
  app.fetch(
    new Request("http://127.0.0.1/api/telemetry/visit", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": `198.51.100.7-${marker}-${crypto.randomUUID()}`,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
    env,
  );
const rowsFor = (path: string) =>
  db((database) => database.select().from(visitActivities).where(eq(visitActivities.routePath, path)));

test("방문 행에는 IP·검색어·쿼리 문자열이 남지 않는다", async () => {
  const response = await visit({ path: `/visit-${marker}?q=secret-search#frag` });
  assert.equal(response.status, 200);
  const rows = await rowsFor(`/visit-${marker}`);

  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /198\.51\.100|secret-search|frag|\?/);
});

test("운영 화면 방문은 공개 지표에 들어가지 않는다", async () => {
  const admin = await fixtures.user("admin");
  const trending = async () => {
    const stats = (await (await request("/api/admin/stats", admin.cookie)).json()) as {
      shares: { bySource: Array<{ source: string; hits: number }> };
    };
    return stats.shares.bySource.find((row) => row.source === "trending")?.hits ?? 0;
  };
  const before = await trending();

  await visit({ path: `/admin/${marker}`, scope: "admin", ref: "share", source: "trending" });
  assert.equal(await trending(), before);
  await visit({ path: `/public-${marker}`, ref: "share", source: "trending" });
  assert.equal(await trending(), before + 1);
});

test("120일이 지난 방문 행은 요청이 아니라 cron이 지운다", async () => {
  const path = `/old-${marker}`;
  const old = new Date("2020-01-01T00:00:00Z");
  await db((database) =>
    database.insert(visitActivities).values({
      actorKey: marker, routeGroup: "public", routePath: path, visitDate: "2020-01-01",
      bucketStartedAt: old, firstVisitedAt: old, lastVisitedAt: old, hitCount: 1,
    }),
  );
  await visit({ path: `/fresh-${marker}` });
  assert.equal((await rowsFor(path)).length, 1, "요청 경로에서 삭제됨");

  const pending: Promise<unknown>[] = [];
  const worker = (await import("../../src/worker/index")).default;
  await worker.scheduled({ cron: "test" }, env, { waitUntil: (promise) => pending.push(promise) });
  await Promise.all(pending);
  assert.equal((await rowsFor(path)).length, 0);
});

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { markWorkerDatabaseUnavailable, resetWorkerDatabaseBreaker } from "../../src/worker/db";
import { createFixtures, request } from "./fixtures";

const fixtures = createFixtures();
after(() => fixtures.cleanup());

test("없는 API 경로는 표준 404 envelope다", async () => {
  const response = await request("/api/no-such-route");
  const body = (await response.json()) as { ok: boolean; error: { code: string } };

  assert.deepEqual([response.status, body.ok, body.error.code], [404, false, "NOT_FOUND"]);
});

test("sitemap은 DB의 active 장소와 실제 수정 시각을 쓰고, 장애에는 503이다", async () => {
  const active = await fixtures.place({ updatedAt: new Date("2026-01-02T03:04:05.000Z") });
  const pending = await fixtures.place({ status: "pending_review" });
  const response = await request("/sitemap.xml");
  const xml = await response.text();

  assert.ok(xml.includes(`/place/${active.slug}</loc>\n    <lastmod>2026-01-02T03:04:05.000Z</lastmod>`), "active 장소 없음");
  assert.equal(xml.includes(pending.slug), false);
  assert.match(response.headers.get("cache-control") ?? "", /max-age=/);

  try {
    for (let failure = 0; failure < 3; failure += 1) markWorkerDatabaseUnavailable();
    assert.equal((await request("/sitemap.xml")).status, 503);
  } finally {
    resetWorkerDatabaseBreaker();
  }
});

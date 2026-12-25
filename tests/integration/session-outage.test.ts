import assert from "node:assert/strict";
import { after, test } from "node:test";

import { markWorkerDatabaseUnavailable, resetWorkerDatabaseBreaker } from "../../src/worker/db";
import { createFixtures, env, request } from "./fixtures";

const fixtures = createFixtures();
after(() => fixtures.cleanup());

const statuses = (cookie?: string, bindings = env) =>
  Promise.all(
    ["/api/auth/session", "/api/bookmarks", "/api/admin/stats"].map(async (path) =>
      (await request(path, cookie, bindings)).status,
    ),
  );

test("DB를 쓸 수 없으면 세션 쿠키 요청은 로그아웃이 아니라 503이다", async () => {
  const { cookie } = await fixtures.user("admin");

  try {
    for (let failure = 0; failure < 3; failure += 1) markWorkerDatabaseUnavailable();
    assert.deepEqual(await statuses(cookie), [503, 503, 503], "차단기 열림");
    assert.deepEqual(await statuses(), [200, 401, 401], "익명");
    resetWorkerDatabaseBreaker();
    assert.deepEqual(
      await statuses(cookie, { ...env, DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none" }),
      [503, 503, 503],
      "연결 실패",
    );
  } finally {
    resetWorkerDatabaseBreaker();
  }
});

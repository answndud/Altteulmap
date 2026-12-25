import { after, test } from "node:test";
import assert from "node:assert/strict";

import { closeWorkerDatabaseConnection } from "../../src/worker/db";
import app from "../../src/worker/index";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

after(async () => {
  await closeWorkerDatabaseConnection();
});

test("장소 상세 경로의 NUL 문자는 DB에 가기 전에 400으로 거절한다", async () => {
  await assertTestDatabaseReady();

  const response = await app.fetch(new Request("http://127.0.0.1/api/places/a%00b"), {
    ASSETS: { fetch: () => new Response("ok") },
    AUTH_SECRET: "place-detail-integration-secret",
    DATABASE_URL: getTestDatabaseUrl(),
    USE_MOCK_DATA: "false",
  });
  const body = (await response.json()) as { error?: { code?: string } };

  assert.equal(response.status, 400);
  assert.equal(body.error?.code, "INVALID_PLACE_ID");
});

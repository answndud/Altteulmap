import assert from "node:assert/strict";
import { test } from "node:test";

import { request } from "./fixtures";

test("없는 API 경로는 표준 404 envelope다", async () => {
  const response = await request("/api/no-such-route");
  const body = (await response.json()) as { ok: boolean; error: { code: string } };

  assert.deepEqual([response.status, body.ok, body.error.code], [404, false, "NOT_FOUND"]);
});


import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq, like, sql } from "drizzle-orm";

import { publicWriteRateLimits, visitActivities } from "../../src/db/schema";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  resetWorkerDatabaseBreaker,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import app from "../../src/worker/index";
import { getTestDatabaseUrl } from "./test-database";

const env = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "telemetry-limit-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
const id = crypto.randomUUID();
const path = `/telemetry-${id}`;
const visit = (bindings: typeof env) =>
  app.fetch(
    new Request("http://127.0.0.1/api/telemetry/visit", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": id },
      body: JSON.stringify({ path }),
    }),
    bindings,
  );

after(async () => {
  await withWorkerDatabaseConnection(env, async () => {
    await getWorkerDb(env).delete(visitActivities).where(eq(visitActivities.routePath, path));
    await getWorkerDb(env).delete(publicWriteRateLimits).where(like(publicWriteRateLimits.actorKey, `%${id}%`));
  });
  await closeWorkerDatabaseConnection();
});

test("쿠키 없는 방문 기록은 IP당 30분에 120건까지만 행을 만든다", async () => {
  const statuses: number[] = [];
  let limited: Response | undefined;

  for (let index = 0; index < 123; index += 1) {
    const response = await visit(env);
    statuses.push(response.status);
    if (response.status === 429) limited = response;
  }

  const rows = await withWorkerDatabaseConnection(env, () =>
    getWorkerDb(env)
      .select({ count: sql<number>`count(*)::int` })
      .from(visitActivities)
      .where(eq(visitActivities.routePath, path)),
  );

  assert.deepEqual(
    { ok: statuses.filter((status) => status === 200).length, limited: statuses.filter((status) => status === 429).length, rows: rows[0]!.count },
    { ok: 120, limited: 3, rows: 120 },
  );
  const body = (await limited!.json()) as { ok: boolean; error: { code: string } };
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "RATE_LIMITED");
  assert.ok(limited!.headers.get("retry-after"));
});

test("DB 장애에는 여전히 200 tracked:false로 응답한다", async () => {
  try {
    for (let index = 0; index < 5; index += 1) {
      const response = await visit({ ...env, DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none" });
      const body = (await response.json()) as { tracked: boolean };
      assert.deepEqual([response.status, body.tracked], [200, false]);
    }
  } finally {
    resetWorkerDatabaseBreaker();
  }
});

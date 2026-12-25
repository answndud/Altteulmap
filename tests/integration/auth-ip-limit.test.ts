import assert from "node:assert/strict";
import { after, test } from "node:test";

import { like } from "drizzle-orm";

import { publicWriteRateLimits } from "../../src/db/schema";
import { closeWorkerDatabaseConnection, getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import { consumeAuthRateLimit, type AuthBindings } from "../../src/worker/routes/auth-support";
import { getTestDatabaseUrl } from "./test-database";

const env: AuthBindings = {
  ASSETS: { fetch: () => new Response("ok") },
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
const id = crypto.randomUUID();
const from = (ip: string) => new Request("http://127.0.0.1/", { headers: { "cf-connecting-ip": ip } });

async function attempts(bindings: AuthBindings, policy: "authLogin" | "authSignup", ip: string, count: number) {
  const results: boolean[] = [];

  // 요청마다 다른 이메일을 쓴다.
  for (let index = 0; index < count; index += 1) {
    const result = await consumeAuthRateLimit(
      bindings,
      policy,
      from(ip),
      `${id}-${ip.slice(0, 2)}-${policy}-${index}@example.test`,
      (_env, load) => withWorkerDatabaseConnection(bindings, load),
    );
    results.push(result.ok);
  }

  return [results.filter(Boolean).length, results.length - results.filter(Boolean).length];
}

after(async () => {
  await withWorkerDatabaseConnection(env, async () => {
    const db = getWorkerDb(env);
    await db.delete(publicWriteRateLimits).where(like(publicWriteRateLimits.actorKey, `%${id}%`));
  });
  await closeWorkerDatabaseConnection();
});

for (const [name, bindings, ipPrefix] of [
  ["DB", env, "db"],
  ["메모리 폴백", { ASSETS: env.ASSETS, USE_MOCK_DATA: "true" }, "me"],
] as const) {
  test(`${name}: 이메일을 바꿔도 로그인은 IP당 50회까지다 [허용, 거부]`, async () => {
    assert.deepEqual(await attempts(bindings, "authLogin", `${ipPrefix}-${id}`, 52), [50, 2]);
  });

  test(`${name}: 이메일을 바꿔도 가입은 IP당 10회까지다 [허용, 거부]`, async () => {
    assert.deepEqual(await attempts(bindings, "authSignup", `${ipPrefix}-${id}`, 12), [10, 2]);
  });
}

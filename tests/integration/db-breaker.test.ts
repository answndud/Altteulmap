import { after, mock, test } from "node:test";
import assert from "node:assert/strict";

import { sql } from "drizzle-orm";

import {
  getWorkerDb,
  isWorkerDatabaseEnabled,
  markWorkerDatabaseUnavailable,
  resetWorkerDatabaseBreaker,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { getTestDatabaseUrl } from "./test-database";

const env = { DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
const run = (query = sql`select 1`) =>
  withWorkerDatabaseConnection(env, async () => {
    await getWorkerDb(env).execute(query);
  });
const fail = (times: number) => {
  for (let i = 0; i < times; i += 1) markWorkerDatabaseUnavailable();
};

after(() => resetWorkerDatabaseBreaker());

test("탐침 쿼리가 성공하면 차단기가 닫히고 실패 횟수가 초기화된다", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    fail(3);
    assert.equal(isWorkerDatabaseEnabled(env), false);
    mock.timers.tick(1_500);
    await run();
    fail(2);
    assert.equal(isWorkerDatabaseEnabled(env), true);
  } finally {
    mock.timers.reset();
    resetWorkerDatabaseBreaker();
  }
});

test("SQL·입력 오류는 실패로 세지 않고 연속 실패를 끊는다", async () => {
  fail(2);
  await assert.rejects(run(sql`select 1 / 0`));
  fail(2);
  assert.equal(isWorkerDatabaseEnabled(env), true);
});

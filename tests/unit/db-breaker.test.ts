import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { sql } from "drizzle-orm";

import {
  getWorkerDb,
  isWorkerDatabaseConnectivityError,
  isWorkerDatabaseEnabled,
  markWorkerDatabaseUnavailable,
  resetWorkerDatabaseBreaker,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import app from "../../src/worker/index";

// 1번 포트에는 아무것도 없으므로 연결이 거절된다.
const env = {
  DATABASE_URL: "postgresql://user:password@127.0.0.1:1/unused",
  USE_MOCK_DATA: "false",
};

const wrapped = (cause: object) =>
  Object.assign(new Error("Failed query: select 1\nparams: connection timed out ECONNRESET"), {
    cause,
  });

const failingRequest = () =>
  withWorkerDatabaseConnection(env, async () => {
    await assert.rejects(getWorkerDb(env).execute(sql`select 1`));
  });

beforeEach(() => resetWorkerDatabaseBreaker());

test("오류 메시지에 섞인 입력값은 연결 장애 판정에 쓰지 않는다", () => {
  const inputError = Object.assign(new Error("invalid input"), {
    name: "PostgresError",
    code: "22021",
  });

  assert.equal(isWorkerDatabaseConnectivityError(wrapped(inputError)), false);
  assert.equal(isWorkerDatabaseConnectivityError(new Error("connection timed out")), false);
});

test("감싼 오류의 cause에서 연결 장애 코드를 찾는다", () => {
  for (const code of ["ECONNRESET", "ECONNREFUSED", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "57P01", "08006"]) {
    assert.equal(isWorkerDatabaseConnectivityError(wrapped({ code })), true, code);
  }

  // Cloudflare 소켓의 연결 실패는 코드 없이 온다.
  assert.equal(
    isWorkerDatabaseConnectivityError(
      wrapped(new Error("proxy request failed, cannot connect to the specified address")),
    ),
    true,
  );
});

test("연결 reset 1회로는 차단기가 열리지 않는다", () => {
  markWorkerDatabaseUnavailable();

  assert.equal(isWorkerDatabaseEnabled(env), true);
});

test("연결 장애 요청이 연속 3회면 열린다", async () => {
  await failingRequest();
  await failingRequest();
  assert.equal(isWorkerDatabaseEnabled(env), true);

  await failingRequest();
  assert.equal(isWorkerDatabaseEnabled(env), false);
});

test("열림 시간이 지나면 탐침 1건만 보내고, 실패하면 다시 연다", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    for (let i = 0; i < 3; i += 1) await failingRequest();
    mock.timers.tick(1_500);

    await withWorkerDatabaseConnection(env, async () => {
      const probe = getWorkerDb(env);

      await withWorkerDatabaseConnection(env, async () => {
        assert.equal(isWorkerDatabaseEnabled(env), false);
      });
      assert.equal(isWorkerDatabaseEnabled(env), true);
      await assert.rejects(probe.execute(sql`select 1`));
    });

    assert.equal(isWorkerDatabaseEnabled(env), false);
  } finally {
    mock.timers.reset();
  }
});

test("검색어의 NUL 문자는 DB에 가기 전에 400으로 거절한다", async () => {
  for (let i = 0; i < 3; i += 1) markWorkerDatabaseUnavailable();

  const response = await app.fetch(
    new Request("http://localhost/api/places/map?query=a%00b"),
    { ...env, ASSETS: { fetch: async () => new Response("") } },
  );

  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, "INVALID_QUERY");
});

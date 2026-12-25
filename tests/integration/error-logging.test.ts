import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { inspect } from "node:util";

import { eq, like, sql } from "drizzle-orm";

import { publicWriteRateLimits, users } from "../../src/db/schema";
import { closeWorkerDatabaseConnection, getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import app from "../../src/worker/index";
import { getWorkerPlaceDetail } from "../../src/worker/places/places-read-repository";
import { getBookmarkService } from "../../src/worker/services/bookmark-service";
import { getTestDatabaseUrl } from "./test-database";

const env = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "error-logging-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
const id = crypto.randomUUID().replaceAll("-", "");
const name = `log_fail_${id}`;
const email = `${name}@example.test`;
const run = (query: string) =>
  withWorkerDatabaseConnection(env, () => getWorkerDb(env).execute(sql.raw(query)));

before(async () => {
  // 사용자 값이 message와 detail에 담기는 DB 오류를 이 테스트의 계정에만 일으킨다.
  await run(`create function ${name}() returns trigger language plpgsql as $$ begin
    raise exception 'rejected %', new.provider_account_id
      using errcode = '23514', detail = new.password_hash, constraint = 'test_reject';
  end $$`);
  await run(`create trigger ${name} before insert on auth_accounts for each row
    when (new.provider_account_id = '${email}') execute function ${name}()`);
});

after(async () => {
  await run(`drop trigger if exists ${name} on auth_accounts`);
  await run(`drop function if exists ${name}()`);
  await withWorkerDatabaseConnection(env, async () => {
    await getWorkerDb(env).delete(users).where(eq(users.email, email));
    await getWorkerDb(env).delete(publicWriteRateLimits).where(like(publicWriteRateLimits.actorKey, `%${name}%`));
  });
  await closeWorkerDatabaseConnection();
});

test("실패한 가입 로그에는 입력값이 없고 DB 원인이 남는다", async () => {
  const lines: string[] = [];
  const { error, warn } = console;
  console.error = console.warn = (...args: unknown[]) => {
    lines.push(args.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 5 }))).join(" "));
  };
  let response: Response;

  try {
    response = await app.fetch(
      new Request("http://127.0.0.1/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, nickname: "로그검사", password: "password-1234" }),
      }),
      env,
    );
  } finally {
    Object.assign(console, { error, warn });
  }

  const output = lines.join("\n");
  assert.equal(response.status, 500);
  assert.doesNotMatch(output, new RegExp(`${name}@|scrypt|pbkdf2|params:|password_hash`, "i"), output);
  const entry = JSON.parse(lines.find((line) => line.includes("worker_unhandled_error"))!);
  assert.deepEqual(
    { errorName: entry.errorName, code: entry.code, constraint: entry.constraint },
    { errorName: "PostgresError", code: "23514", constraint: "test_reject" },
  );
});

test("장소 상세와 북마크 조회 실패 로그에도 조회 값이 남지 않는다", async () => {
  const slug = `log-secret-${id}`;
  const missing = new URL(getTestDatabaseUrl());
  missing.pathname = `/${name}`;
  const brokenEnv = { ...env, DATABASE_URL: missing.toString() };
  const lines: string[] = [];
  const { error, warn } = console;
  console.error = console.warn = (...args: unknown[]) => {
    lines.push(args.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 5 }))).join(" "));
  };

  try {
    await assert.rejects(getWorkerPlaceDetail(brokenEnv, slug, { role: "guest" }));
    await assert.rejects(
      getBookmarkService(brokenEnv).set({ id, email }, slug, true),
    );
  } finally {
    Object.assign(console, { error, warn });
  }

  const output = lines.join("\n");
  assert.equal(lines.length, 2, output);
  assert.doesNotMatch(output, new RegExp(`${slug}|${email}|params`, "i"), output);
  assert.match(output, /3D000/);
});

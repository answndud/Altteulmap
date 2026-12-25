import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import postgres from "postgres";

import { getTestDatabaseUrl } from "./test-database";

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const requested = `migration_local_${suffix}`;
const fromEnvFile = `migration_envfile_${suffix}`;
const script = path.resolve("scripts/migrate-production.mjs");
let directory: string;

function databaseUrl(name: string) {
  const url = new URL(getTestDatabaseUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

async function query<T>(name: string, run: (client: postgres.Sql) => Promise<T>) {
  const client = postgres(databaseUrl(name), { max: 1, prepare: false });

  try {
    return await run(client);
  } finally {
    await client.end({ timeout: 1 });
  }
}

const isMigrated = (name: string) =>
  query(name, async (client) => {
    const [row] = await client`select to_regclass('public.places') is not null as found`;
    return row?.found as boolean;
  });

function migrate(env: Record<string, string>) {
  return spawnSync(process.execPath, [script], {
    cwd: directory,
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
    timeout: 60_000,
  });
}

before(async () => {
  await query("postgres", async (client) => {
    await client.unsafe(`create database ${requested}`);
    await client.unsafe(`create database ${fromEnvFile}`);
  });
  directory = mkdtempSync(path.join(tmpdir(), "altteulmap-migration-"));
  symlinkSync(path.resolve("drizzle"), path.join(directory, "drizzle"));
  writeFileSync(
    path.join(directory, ".env.production.local"),
    `PRODUCTION_DATABASE_URL=${databaseUrl(fromEnvFile)}\nDATABASE_URL=${databaseUrl(fromEnvFile)}\n`,
  );
});

after(async () => {
  rmSync(directory, { recursive: true, force: true });
  await query("postgres", async (client) => {
    await client.unsafe(`drop database if exists ${requested} with (force)`);
    await client.unsafe(`drop database if exists ${fromEnvFile} with (force)`);
  });
});

test("로컬 migration은 env 파일의 운영 URL 대신 지정한 DB만 바꾼다", async () => {
  const result = migrate({
    ALLOW_LOCAL_MIGRATION: "1",
    DATABASE_URL: databaseUrl(requested),
    PRODUCTION_DATABASE_URL: databaseUrl(fromEnvFile),
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(await isMigrated(fromEnvFile), false, "env 파일의 DB가 바뀌었습니다.");
  assert.equal(await isMigrated(requested), true);
});

test("로컬 migration은 DATABASE_URL이 없거나 로컬이 아니면 거부한다", async () => {
  const missing = migrate({ ALLOW_LOCAL_MIGRATION: "1" });
  const remote = migrate({
    ALLOW_LOCAL_MIGRATION: "1",
    DATABASE_URL: "postgresql://postgres:postgres@db.example.invalid:5432/altteulmap",
  });

  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /DATABASE_URL is required/u);
  assert.equal(remote.status, 1);
  assert.match(remote.stderr, /non-local/u);
  assert.equal(await isMigrated(fromEnvFile), false);
});

test("운영 migration은 SSH 터널 표시가 있으면 PRODUCTION_DATABASE_URL을 쓴다", async () => {
  const result = migrate({
    PRODUCTION_VIA_SSH_TUNNEL: "1",
    PRODUCTION_DATABASE_URL: databaseUrl(fromEnvFile),
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(await isMigrated(fromEnvFile), true);
});

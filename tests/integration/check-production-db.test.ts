import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, describe, it } from "node:test";

import postgres from "postgres";

const DATABASE = "altteulmap_check_db_test";
const baseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/altteulmap_test";
const withDatabase = (name: string) => Object.assign(new URL(baseUrl), { pathname: `/${name}` }).toString();
const databaseUrl = withDatabase(DATABASE);
const admin = postgres(withDatabase("postgres"), { max: 1, onnotice: () => {} });
const env = { NODE_ENV: "test" as const, PATH: process.env.PATH, DATABASE_URL: databaseUrl };
const check = () => spawnSync("node", ["scripts/check-production-db.mjs"], { encoding: "utf8", env });

describe("production database check", () => {
  let sql: postgres.Sql;

  before(async () => {
    await admin.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await admin.unsafe(`create database ${DATABASE}`);
    const migrate = spawnSync("node", ["scripts/migrate-production.mjs"], {
      encoding: "utf8",
      env: { ...env, ALLOW_LOCAL_MIGRATION: "1" },
    });
    assert.equal(migrate.status, 0, migrate.stderr);
    sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  });

  after(async () => {
    await sql?.end();
    await admin.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await admin.end();
  });

  it("passes when every journal migration is applied", () => {
    const result = check();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout, /password: |length \d/);
  });

  it("exits 1 when the latest migration is not recorded", async () => {
    await sql`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`;
    const result = check();
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /not applied: 00\d\d_/);
  });

  it("exits 1 when the migration history is missing", async () => {
    await sql`drop schema drizzle cascade`;
    const result = check();
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /migrations table is missing/);
  });
});

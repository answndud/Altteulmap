import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import postgres from "postgres";

// 시드는 테이블을 비우므로 전용 임시 DB를 만들어 쓴다.
const DATABASE = "altteulmap_seed_guard_test";
const baseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/altteulmap_test";
const withDatabase = (name: string) => Object.assign(new URL(baseUrl), { pathname: `/${name}` }).toString();
const databaseUrl = withDatabase(DATABASE);
const admin = postgres(withDatabase("postgres"), { max: 1, onnotice: () => {} });
const tsx = pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href;

const baseEnv = {
  NODE_ENV: "test" as const,
  PATH: process.env.PATH,
  DATABASE_URL: databaseUrl,
  TSX_TSCONFIG_PATH: resolve("tsconfig.json"),
};

function seed(env: Record<string, string> = {}, cwd = process.cwd()) {
  return spawnSync("node", ["--import", tsx, resolve("src/db/seed.ts")], {
    cwd,
    encoding: "utf8",
    env: { ...baseEnv, ...env },
  });
}

const production = {
  ALLOW_NONLOCAL_SEED: "1",
  PRODUCTION_SEED_CONFIRM: "I_UNDERSTAND_DESTRUCTIVE_SEED",
};

describe("seed target guard", () => {
  let sql: postgres.Sql;

  const markerExists = async () =>
    (await sql`select 1 from users where email = 'marker@example.com'`).length === 1;

  before(async () => {
    await admin.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await admin.unsafe(`create database ${DATABASE}`);
    const migrate = spawnSync("node", ["scripts/migrate-production.mjs"], {
      encoding: "utf8",
      env: { ...baseEnv, ALLOW_LOCAL_MIGRATION: "1" },
    });
    assert.equal(migrate.status, 0, migrate.stderr);
    sql = postgres(databaseUrl, { max: 1 });
    await sql`insert into users (id, email, nickname) values (${crypto.randomUUID()}, 'marker@example.com', 'marker')`;
  });

  after(async () => {
    await sql?.end();
    await admin.unsafe(`drop database if exists ${DATABASE} with (force)`);
    await admin.end();
  });

  it("refuses a loopback database without ALLOW_LOCAL_SEED=1", async () => {
    const result = seed();

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /npm run db:local:seed/);
    assert.ok(await markerExists());
  });

  it("ignores ALLOW_LOCAL_SEED coming from a .env file", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "altteulmap-seed-"));
    writeFileSync(join(cwd, ".env"), "ALLOW_LOCAL_SEED=1\n");

    assert.notEqual(seed({}, cwd).status, 0);
    assert.ok(await markerExists());
  });

  it("refuses the local flag on a production SSH tunnel", async () => {
    const tunnel = { ALLOW_LOCAL_SEED: "1", PRODUCTION_VIA_SSH_TUNNEL: "1" };

    assert.notEqual(seed(tunnel).status, 0);
    assert.notEqual(seed({ ...tunnel, ...production }).status, 0);
    assert.ok(await markerExists());
  });

  it("refuses an empty account password", async () => {
    assert.notEqual(seed({ ALLOW_LOCAL_SEED: "1", AUTH_ADMIN_PASSWORD: "" }).status, 0);
    assert.ok(await markerExists());
  });

  it("seeds a loopback database with ALLOW_LOCAL_SEED=1", async () => {
    const result = seed({ ALLOW_LOCAL_SEED: "1" });

    assert.equal(result.status, 0, result.stderr);
    assert.ok(!(await markerExists()));
  });

  it("seeds an empty database through the production path over a tunnel", async () => {
    await sql`truncate users, categories, places cascade`;
    const result = spawnSync("node", ["scripts/seed-production.mjs"], {
      encoding: "utf8",
      env: { ...baseEnv, ...production, HOME: process.env.HOME, PRODUCTION_VIA_SSH_TUNNEL: "1" },
    });

    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok((await sql`select 1 from places limit 1`).length === 1);
  });
});

describe("seed price history", () => {
  it("does not insert the same price twice", async () => {
    // 위 describe가 DB를 지우므로 별도 임시 DB를 쓴다.
    const name = "altteulmap_seed_dup_test";
    const target = withDatabase(name);
    const server = postgres(withDatabase("postgres"), { max: 1, onnotice: () => {} });
    await server.unsafe(`drop database if exists ${name} with (force)`);
    await server.unsafe(`create database ${name}`);
    const env = { ...baseEnv, DATABASE_URL: target, ALLOW_LOCAL_MIGRATION: "1", ALLOW_LOCAL_SEED: "1" };
    const sql = postgres(target, { max: 1 });

    try {
      for (const script of [["scripts/migrate-production.mjs"], ["--import", tsx, "src/db/seed.ts"]]) {
        const result = spawnSync("node", script, { encoding: "utf8", env });
        assert.equal(result.status, 0, result.stderr);
      }
      const [{ duplicates }] = await sql`
        select count(*)::int as duplicates from (
          select 1 from price_reports
          group by place_id, normalized_label, amount, created_at
          having count(*) > 1
        ) d`;
      assert.equal(duplicates, 0);
    } finally {
      await sql.end();
      await server.unsafe(`drop database if exists ${name} with (force)`);
      await server.end();
    }
  });
});

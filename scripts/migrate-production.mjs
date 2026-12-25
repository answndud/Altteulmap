import process from "node:process";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { loadEnvFilesWithShellPrecedence } from "./lib/load-env-files.mjs";

// 로컬 migration은 호출자가 넘긴 DATABASE_URL만 대상으로 한다. env 파일을 읽으면 그 안의 운영 URL이 끼어든다.
// loopback은 운영으로 가는 SSH 터널일 수도 있으므로 host만으로는 로컬이라고 판단하지 않는다.
const isLocalMigration = process.env.ALLOW_LOCAL_MIGRATION === "1";

if (!isLocalMigration) {
  loadEnvFilesWithShellPrecedence({
    filenames: [".env", ".env.local", ".env.production", ".env.production.local"],
  });
}

function printLine(message = "") {
  process.stdout.write(`${message}\n`);
}

function getDatabaseUrl() {
  if (isLocalMigration) {
    return process.env.DATABASE_URL;
  }

  return process.env.PRODUCTION_DATABASE_URL ?? process.env.DATABASE_URL;
}

function parseDatabaseUrl(rawUrl) {
  const url = new URL(rawUrl);

  return {
    rawUrl,
    host: url.hostname,
    port: url.port || "5432",
    database: url.pathname.replace(/^\/+/u, ""),
    username: decodeURIComponent(url.username),
  };
}

function isLocalDatabase(host) {
  // URL.hostname은 IPv6 주소를 대괄호째 돌려준다.
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

async function assertMigrationHistoryIsConsistent(client) {
  const rows = await client`
    SELECT
      to_regclass('public.places') AS places,
      to_regclass('drizzle.__drizzle_migrations') AS migrations
  `;
  const hasApplicationSchema = Boolean(rows[0]?.places);
  const hasMigrationHistory = Boolean(rows[0]?.migrations);

  if (hasApplicationSchema && !hasMigrationHistory) {
    throw new Error(
      "Refusing migration: application tables exist but drizzle.__drizzle_migrations is missing. Restore migration history or use an explicit schema reconciliation procedure; do not run db:push against production.",
    );
  }
}

async function main() {
  const rawUrl = getDatabaseUrl();

  if (!rawUrl) {
    throw new Error(
      isLocalMigration
        ? "DATABASE_URL is required to run a local migration."
        : "PRODUCTION_DATABASE_URL or DATABASE_URL is required to run migrations.",
    );
  }

  const connection = parseDatabaseUrl(rawUrl);

  if (isLocalMigration && !isLocalDatabase(connection.host)) {
    throw new Error(
      `Refusing local migration against a non-local database host: ${connection.host}`,
    );
  }

  if (
    !isLocalMigration &&
    isLocalDatabase(connection.host) &&
    process.env.PRODUCTION_VIA_SSH_TUNNEL !== "1"
  ) {
    throw new Error(
      "Refusing to run production migration against a local database. Set ALLOW_LOCAL_MIGRATION=1 only for local testing, or PRODUCTION_VIA_SSH_TUNNEL=1 when 127.0.0.1 is an SSH tunnel to the production VPS.",
    );
  }

  printLine("[migration]");
  printLine(`host: ${connection.host}`);
  printLine(`port: ${connection.port}`);
  printLine(`database: ${connection.database}`);
  printLine(`username: ${connection.username}`);
  printLine("folder: drizzle");

  const client = postgres(connection.rawUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 10,
    idle_timeout: 5,
    max_lifetime: 60,
  });
  const db = drizzle(client);

  try {
    await assertMigrationHistoryIsConsistent(client);
    await migrate(db, { migrationsFolder: "drizzle" });
    printLine("status: ok");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});

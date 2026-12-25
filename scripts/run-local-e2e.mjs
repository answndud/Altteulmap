import {
  mkdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";

import { loadEnvFilesWithShellPrecedence } from "./lib/load-env-files.mjs";
import { runCommand } from "./lib/run-command.mjs";

const cwd = process.cwd();
const mode = process.argv[2] ?? "full";

const testCommandsByMode = {
  smoke: ["npm run test:e2e:smoke:ci"],
  full: ["npm run test:e2e:full:ci"],
  // CI는 smoke와 rest를 서로 다른 DB에서 동시에 돌린다. 둘을 합치면 all과 같다.
  rest: ["npm run test:e2e:rest:ci", "npm run test:e2e:performance:ci"],
  all: ["npm run test:e2e:all:ci"],
  headed: [
    "playwright test --headed tests/e2e/map.spec.ts tests/e2e/login.spec.ts tests/e2e/map-price-filter.spec.ts tests/e2e/signup.spec.ts tests/e2e/submission-admin.spec.ts",
    "playwright test --headed tests/e2e/bookmarks.spec.ts tests/e2e/comments.spec.ts tests/e2e/price-review.spec.ts tests/e2e/report-admin.spec.ts",
  ],
  ui: ["playwright test --ui"],
  performance: ["playwright test tests/e2e/performance.spec.ts --project chromium"],
  mock: ["playwright test tests/e2e/accessibility.spec.ts --project chromium"],
};

const testCommands = testCommandsByMode[mode];

if (!testCommands) {
  console.error(`Unsupported local E2E mode: ${mode}`);
  process.exit(1);
}

const commands = [
  "npm run e2e:prepare",
  mode === "ui" ? "USE_MOCK_DATA=true npm run build" : "npm run build",
  ...testCommands,
];

loadEnvFilesWithShellPrecedence({
  filenames: [".env", ".env.local"],
});

const env = {
  ...process.env,
};

if (mode === "mock") {
  env.USE_MOCK_DATA = "true";
}

env.AUTH_SECRET ??= "altteulmap-local-auth-secret-change-me";
env.SITE_URL = "http://127.0.0.1:3107";
env.AUTH_DEMO_PASSWORD ??= "demo1234";
env.AUTH_ADMIN_PASSWORD ??= "admin1234";

const generatedDevVarsPath = path.join(cwd, "dist/altteulmap/.dev.vars");
const workerEnvKeys = [
  "DATABASE_URL",
  "USE_MOCK_DATA",
  "AUTH_SECRET",
  "SITE_URL",
  "AUTH_DEMO_PASSWORD",
  "AUTH_ADMIN_PASSWORD",
  "AUTH_KAKAO_CLIENT_ID",
  "AUTH_KAKAO_CLIENT_SECRET",
  "AUTH_NAVER_CLIENT_ID",
  "AUTH_NAVER_CLIENT_SECRET",
  "NAVER_MAP_KEY_ID",
  "NAVER_MAP_CLIENT_ID",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_BYPASS_TOKEN",
  "TURNSTILE_SECRET_KEY",
];

function quoteEnvValue(value) {
  return JSON.stringify(value ?? "");
}

function writeGeneratedDevVars() {
  mkdirSync(path.dirname(generatedDevVarsPath), { recursive: true });
  writeFileSync(
    generatedDevVarsPath,
    `${workerEnvKeys
      .filter((key) => typeof env[key] === "string")
      .map((key) => `${key}=${quoteEnvValue(env[key])}`)
      .join("\n")}\n`,
  );
}

if (mode !== "ui" && env.USE_MOCK_DATA !== "true") {
  if (env.CI === "true") {
    // CI는 service container가 이미 5432를 점유하므로 docker compose를 띄우지 않는다.
    console.log("[e2e] source: CI PostgreSQL service");
  } else {
    commands.splice(
      1,
      0,
      "npm run db:local:setup",
      "node scripts/reset-rate-limits.mjs",
    );
    console.log("[e2e] source: Docker PostgreSQL");
  }
} else {
  console.log("[e2e] source: mock data");
}

for (const command of commands) {
  runCommand(command, env);

  if (command.includes("npm run build")) {
    writeGeneratedDevVars();
  }
}

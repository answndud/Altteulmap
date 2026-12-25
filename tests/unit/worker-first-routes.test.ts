import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import ts from "typescript";

// 브라우저 주소 이동 요청은 run_worker_first에 없으면 Worker 대신 SPA HTML을 받는다.
test("Worker가 응답하는 GET 경로는 모두 assets.run_worker_first에 있다", () => {
  const { config } = ts.parseConfigFileTextToJson(
    "wrangler.jsonc",
    readFileSync("wrangler.jsonc", "utf8"),
  );
  const served = readdirSync("src/worker", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) => [
      ...readFileSync(`src/worker/${file}`, "utf8").matchAll(/\bapp\.(?:get|all)\(\s*"([^"]+)"/g),
    ])
    .map((match) => (match[1].startsWith("/api/") ? "/api/*" : match[1]));

  assert.deepEqual(
    [...(config.assets.run_worker_first ?? [])].sort(),
    [...new Set(served)].sort(),
  );
});

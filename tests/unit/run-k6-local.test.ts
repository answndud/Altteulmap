import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";

import { run, tempDir, writeStub } from "./shell-stubs";

describe("scripts/run-k6-local.mjs", () => {
  it("points the Worker and the cleanup at K6_DATABASE_URL", () => {
    const root = tempDir();
    const stubs = tempDir();
    const log = join(stubs, "log");
    cpSync(resolve("scripts"), join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, "node_modules"));
    symlinkSync(resolve("node_modules/postgres"), join(root, "node_modules/postgres"));
    // 정리 단계의 DB 접속 대상은 reset 스크립트 자리에 둔 기록용 stub으로 확인한다.
    writeFileSync(
      join(root, "scripts/reset-rate-limits.mjs"),
      `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, "reset " + process.env.DATABASE_URL + "\\n");`,
    );
    writeStub(stubs, "npm", "exit 0");
    writeStub(stubs, "k6", "exit 0");
    writeStub(stubs, "docker", `echo "docker $*" >> "${log}"`);
    writeStub(
      stubs,
      "npx",
      `echo "worker $CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE" >> "${log}"
exec node -e 'require("http").createServer((q,s)=>s.end("ok")).listen(Number(process.argv[1]))' "\${@: -1}"`,
    );
    const url = "postgresql://postgres:postgres@127.0.0.1:1/k6_target";

    const result = run("node", [join(root, "scripts/run-k6-local.mjs")], stubs, { K6_DATABASE_URL: url, K6_LOCAL_PORT: "8791" }, root);
    const lines = readFileSync(log, "utf8");

    assert.match(lines, new RegExp(`^worker ${url}$`, "m"), result.stdout);
    assert.match(lines, new RegExp(`^reset ${url}$`, "m"));
    assert.doesNotMatch(lines, /^docker /m);
  });
});

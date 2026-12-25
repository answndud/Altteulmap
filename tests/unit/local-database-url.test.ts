import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { tempDir } from "./shell-stubs";

const KEY = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

// vite 설정을 읽은 뒤 로컬 Hyperdrive 연결 문자열이 무엇이 되는지 확인한다.
function hyperdriveUrl(env: Record<string, string>, devVars?: string) {
  const dir = tempDir();
  if (devVars) writeFileSync(join(dir, ".dev.vars"), devVars);
  const script = `
    const { default: config } = await import(${JSON.stringify(pathToFileURL(resolve("vite.config.mts")).href)});
    config({ mode: "development", command: "serve" });
    console.log("URL=" + (process.env.${KEY} ?? ""));
  `;
  const result = spawnSync(
    "node",
    ["--import", pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href, "--input-type=module", "-e", script],
    { cwd: dir, encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, ...env } },
  );
  return /URL=(.*)/.exec(result.stdout)?.[1] ?? result.stderr;
}

const url = "postgresql://u:p@127.0.0.1:5432/other";

describe("local Worker database", () => {
  it("follows DATABASE_URL from the environment", () => {
    assert.equal(hyperdriveUrl({ DATABASE_URL: url }), url);
  });

  it("follows DATABASE_URL from .dev.vars", () => {
    assert.equal(hyperdriveUrl({}, `DATABASE_URL="${url}"\n`), url);
  });

  it("keeps an explicit Hyperdrive variable", () => {
    assert.equal(hyperdriveUrl({ DATABASE_URL: url, [KEY]: "postgresql://kept" }), "postgresql://kept");
  });
});

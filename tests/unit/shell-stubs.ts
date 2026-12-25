import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function tempDir() {
  return mkdtempSync(join(tmpdir(), "altteulmap-ops-"));
}

export function writeStub(dir: string, name: string, body: string) {
  const path = join(dir, name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

// 운영 값이 섞이지 않도록 호출자 환경은 PATH와 HOME만 넘기고, stub 디렉터리를 PATH 앞에 둔다.
export function run(command: string, args: string[], stubDir: string, env: Record<string, string> = {}, cwd?: string) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      HOME: process.env.HOME ?? "",
      PATH: `${stubDir}:${process.env.PATH}`,
      ...env,
    },
  });
}

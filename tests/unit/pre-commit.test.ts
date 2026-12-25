import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { tempDir } from "./shell-stubs";

const hook = resolve("scripts/git-hooks/pre-commit-quality.mjs");
// 검사기에 걸리는 값은 소스에 완성된 형태로 두지 않고 실행 중에 조합한다.
const fakeToken = ["sk", "a".repeat(24)].join("-");

function commitCheck(files: Record<string, string>) {
  const dir = tempDir();
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir });
  git("init", "-q");
  writeFileSync(join(dir, "package.json"), '{"scripts":{"verify:quick":"node -e 0"}}');
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  git("add", "-A");
  return spawnSync("node", [hook], { cwd: dir, encoding: "utf8" });
}

describe("pre-commit secret check", () => {
  for (const name of [".env.sample", "notes.md", "config.yml", "data.json", "deploy.sh"]) {
    it(`blocks a secret staged in ${name}`, () => {
      const result = commitCheck({ [name]: `value: ${fakeToken}\n` });

      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, /possible secret/);
    });
  }

  it("reads staged files with non-ASCII names", () => {
    const result = commitCheck({ "측정 결과.md": `value: ${fakeToken}\n` });

    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /possible secret found: 측정 결과\.md/);
  });

  it("ignores binary files and handles large text files", () => {
    const result = commitCheck({
      "image.bin": `\0${fakeToken}`,
      "large.json": "x\n".repeat(2_000_000),
    });

    assert.equal(result.status, 0, result.stderr);
  });
});

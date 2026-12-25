import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

describe("lint gate", () => {
  it("fails on a warning", () => {
    const result = spawnSync(
      "npm",
      ["run", "lint", "--", "--stdin", "--stdin-filename", "src/lint-probe.ts"],
      { encoding: "utf8", input: "const unused = 1;\n" },
    );

    assert.match(result.stdout, /1 warning/);
    assert.notEqual(result.status, 0);
  });
});

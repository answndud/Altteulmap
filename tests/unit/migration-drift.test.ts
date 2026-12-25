import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { tempDir } from "./shell-stubs";
import { bash, stepScript } from "./workflow-step";

describe("migration drift gate", () => {
  function projectCopy() {
    const dir = tempDir();
    for (const path of ["drizzle", "drizzle.config.ts", "src/db", "scripts", "package.json", "tsconfig.json"]) {
      cpSync(resolve(path), join(dir, path), { recursive: true });
    }
    symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
    const git = (...args: string[]) => spawnSync("git", args, { cwd: dir });
    git("init", "-q");
    git("add", "drizzle", "src");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "base");
    return dir;
  }

  const gate = (dir: string) =>
    spawnSync("bash", bash(stepScript("ci.yml", "Check migration drift")), {
      cwd: dir,
      encoding: "utf8",
      input: "",
    });

  it("passes when the schema matches the migrations", () => {
    const result = gate(projectCopy());
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it("fails when a renamed column makes drizzle-kit ask a question", () => {
    const dir = projectCopy();
    const schema = join(dir, "src/db/schema-place-core.ts");
    const source = readFileSync(schema, "utf8");
    const renamed = source.replace('text("road_address")', 'text("street_address")');
    assert.notEqual(renamed, source);
    writeFileSync(schema, renamed);

    assert.notEqual(gate(dir).status, 0);
  });
});

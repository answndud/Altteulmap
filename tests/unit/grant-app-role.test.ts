import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { run, tempDir, writeStub } from "./shell-stubs";

const script = resolve("deploy/vps/grant-app-role.sh");

function grant(env: Record<string, string>) {
  const dir = tempDir();
  writeFileSync(
    join(dir, "env"),
    "POSTGRES_USER=admin\nPOSTGRES_DB=prod_db\nAPP_DB_PASSWORD=prod-secret\n",
  );
  writeStub(dir, "docker", `printf '%s\\n' "$@" > "${dir}/argv"; cat > "${dir}/stdin"`);
  const result = run("bash", [script], dir, { ENV_FILE: join(dir, "env"), ...env });
  const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "");
  return { ...result, argv: read("argv"), stdin: read("stdin") };
}

const staging = { APP_ROLE: "staging_app" };

describe("deploy/vps/grant-app-role.sh", () => {
  it("applies the caller's database and password instead of the ENV_FILE values", () => {
    const result = grant({ ...staging, POSTGRES_DB: "staging_db", APP_DB_PASSWORD: "staging-secret" });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.argv, /^db=staging_db$/m);
    assert.match(result.argv, /^app_role=staging_app$/m);
    assert.doesNotMatch(result.argv + result.stdin, /prod_db|prod-secret/);
    assert.match(result.stdout, /target database: staging_db, role: staging_app/);
  });

  it("keeps the password out of argv and output", () => {
    const result = grant({});

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.argv, /^db=prod_db$/m);
    assert.match(result.argv, /^app_role=altteulmap_app$/m);
    assert.doesNotMatch(result.argv + result.stdout + result.stderr, /prod-secret/);
    assert.match(result.stdin, /^\\set app_password 'prod-secret'$/m);
  });

  it("escapes quotes and backslashes for psql", () => {
    const result = grant({ ...staging, POSTGRES_DB: "staging_db", APP_DB_PASSWORD: "a'b\\c&d" });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdin.split("\n")[0], "\\set app_password 'a\\'b\\\\c&d'");
  });

  for (const [missing, env] of [
    ["POSTGRES_DB", { ...staging, APP_DB_PASSWORD: "x" }],
    ["APP_DB_PASSWORD", { ...staging, POSTGRES_DB: "staging_db" }],
  ] as const) {
    it(`refuses a non-default role without ${missing} from the caller`, () => {
      const result = grant(env);

      assert.notEqual(result.status, 0);
      assert.equal(result.argv, "");
      assert.match(result.stderr, new RegExp(missing));
    });
  }
});

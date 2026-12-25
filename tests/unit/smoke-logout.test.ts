import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

function smoke(revokes: boolean, env: Record<string, string> = {}) {
  return spawnSync(
    "node",
    ["--import", pathToFileURL(resolve("tests/unit/fake-smoke-server.mjs")).href, resolve("scripts/smoke-remote.mjs")],
    {
      cwd: resolve("tests/unit"),
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        SMOKE_PUBLIC_URL: "https://smoke.test",
        SMOKE_ADMIN_EMAIL: "admin@example.com",
        SMOKE_ADMIN_PASSWORD: "not-a-real-password",
        FAKE_REVOKES_SESSION: revokes ? "1" : "0",
        ...env,
      },
    },
  );
}

describe("remote smoke logout check", () => {
  it("passes when the server revokes the session", () => {
    const result = smoke(true);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /credentials\/admin smoke: ok/);
  });

  it("fails when the old cookie still has a session after signout", () => {
    const result = smoke(false);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /signed-out session/);
  });

  const user = { SMOKE_USER_EMAIL: "user@example.com", SMOKE_USER_PASSWORD: "not-a-real-password" };

  it("checks that a regular user cannot use the admin API", () => {
    const result = smoke(true, user);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /user session cannot access admin API/);
  });

  for (const [mode, message] of [
    ["admin-login", /admin credentials login returned 401/],
    ["user-login", /user credentials login returned 401/],
    ["session-error", /session api returned 500/],
    ["health", /deep health is not ok/],
    ["user-is-admin", /regular user admin api returned 200/],
  ] as const) {
    it(`fails on ${mode}`, () => {
      const result = smoke(true, { ...user, FAKE_MODE: mode });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, message);
    });
  }
});

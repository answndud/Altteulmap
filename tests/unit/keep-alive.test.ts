import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { run, tempDir, writeStub } from "./shell-stubs";
import { bash, stepScript } from "./workflow-step";

describe("keep-alive deep health check", () => {
  function check(body: object) {
    const dir = tempDir();
    writeStub(dir, "curl", `printf '%s' '${JSON.stringify(body)}'`);
    const script = stepScript("keep-alive.yml", "Check deep health");
    return run("bash", bash(script), dir, { SMOKE_PUBLIC_URL: "https://example.test" }, dir);
  }

  it("passes when the top-level status is ok", () => {
    assert.equal(check({ status: "ok", checks: [{ status: "ok" }] }).status, 0);
  });

  it("fails when degraded even if a nested check is ok", () => {
    assert.notEqual(check({ status: "degraded", checks: [{ status: "ok" }] }).status, 0);
  });
});

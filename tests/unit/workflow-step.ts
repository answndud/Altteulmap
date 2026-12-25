import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// workflow에 적힌 명령을 그대로 꺼내 실행해, 게이트가 실제로 실패를 잡는지 본다.
export function stepScript(workflow: string, stepName: string) {
  const lines = readFileSync(resolve(".github/workflows", workflow), "utf8").split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  const runAt = lines.findIndex((line, index) => index > start && line.trim() === "run: |");
  const indent = lines[runAt].indexOf("run:") + 2;
  const body: string[] = [];

  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() && line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }

  assert.ok(start >= 0 && body.length > 0, `step not found: ${stepName}`);
  return body.join("\n");
}

export const bash = (script: string) => ["--noprofile", "--norc", "-eo", "pipefail", "-c", script];

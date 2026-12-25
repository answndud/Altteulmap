import { spawnSync } from "node:child_process";

export function runCommand(command, env) {
  const result = spawnSync(command, { env, shell: true, stdio: "inherit" });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

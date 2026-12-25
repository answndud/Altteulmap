import { execFileSync } from "node:child_process";

export function getStagedFiles() {
  const output = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "--diff-filter=ACMR"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  );

  return output
    .split("\n")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

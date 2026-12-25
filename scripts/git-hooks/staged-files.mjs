import { execFileSync } from "node:child_process";

export function getStagedFiles() {
  const output = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  );

  // -z가 없으면 git이 한글 같은 경로를 따옴표로 바꿔 파일을 읽지 못한다.
  return output.split("\0").filter(Boolean);
}

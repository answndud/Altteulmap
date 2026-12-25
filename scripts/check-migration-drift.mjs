// schema와 migration이 일치하는지 확인한다. 로컬과 CI가 같은 명령을 쓴다.
//   npm run db:check:drift
// drizzle-kit generate는 컬럼 이름 변경처럼 질문이 필요한 경우 TTY 오류를 출력하고도 exit 0으로 끝난다.
// 그래서 종료 코드가 아니라 "변경 없음" 문구가 있을 때만 통과시킨다.
import { spawnSync } from "node:child_process";
import process from "node:process";

const result = spawnSync("npx", ["--no-install", "drizzle-kit", "generate"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
  shell: process.platform === "win32",
});
const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
process.stdout.write(output);

if (result.status !== 0 || !output.includes("No schema changes")) {
  console.error(
    "[migration-drift] schema and migrations differ, or drizzle-kit could not finish. Run npm run db:generate in a terminal and commit the result.",
  );
  process.exitCode = 1;
}

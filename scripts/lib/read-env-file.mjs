import { readFileSync } from "node:fs";

// 값을 해석하지 않고 KEY=값 줄만 읽는다. 비밀번호의 #이나 따옴표가 그대로 남는다.
export function readEnvFile(path) {
  const values = {};

  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);

    if (match) values[match[1]] = match[2].trim();
  }

  return values;
}

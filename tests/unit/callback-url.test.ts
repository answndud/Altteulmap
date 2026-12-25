import assert from "node:assert/strict";
import test from "node:test";

import { normalizeCallbackUrl as client } from "../../src/lib/auth-navigation";
import { normalizeCallbackUrl as worker } from "../../src/worker/http/urls";

const ORIGIN = "https://altteulmap.example";

const cases: Array<[string, string]> = [
  // 외부로 나가는 값은 모두 기본 경로가 된다.
  ["/\\evil.test", "/"],
  ["\\\\evil.test", "/"],
  ["\\/evil.test", "/"],
  ["/\t/evil.test", "/"],
  ["/\n/evil.test", "/"],
  ["/\r/evil.test", "/"],
  ["//evil.test/path", "/"],
  ["/.//evil.test", "/"],
  ["/..//evil.test", "/"],
  ["https://evil.test/x", "/"],
  ["javascript:alert(1)", "/"],
  ["/login", "/"],
  ["/signup?x=1", "/"],
  ["", "/"],
  // 내부 경로는 유지한다.
  ["/%5Cevil.test", "/%5Cevil.test"],
  ["/%2F%2Fevil.test", "/%2F%2Fevil.test"],
  ["/bookmarks", "/bookmarks"],
  ["/map?q=%EA%B9%80&scope=global#list", "/map?q=%EA%B9%80&scope=global#list"],
  ["/map?query=김밥", "/map?query=%EA%B9%80%EB%B0%A5"],
];

test("callback URL은 같은 출처의 경로만 남는다", () => {
  const actual = cases.map(([input]) => [input, worker(input, ORIGIN), worker(input), client(input)]);
  const expected = cases.map(([input, output]) => [input, output, output, output]);

  assert.deepEqual(actual, expected);
});

test("서버는 같은 출처의 절대 URL을 경로로 바꾼다", () => {
  assert.equal(worker(`${ORIGIN}/bookmarks?a=1#b`, ORIGIN), "/bookmarks?a=1#b");
  assert.equal(worker(`${ORIGIN}//evil.test`, ORIGIN), "/");
});

import assert from "node:assert/strict";
import { test } from "node:test";

import * as normalization from "../../scripts/lib/goodprice-normalization";
import { parsePlaceNote } from "../../src/features/places/note";

test("note의 전화번호가 '-'뿐이면 전화가 없는 것으로 본다", () => {
  assert.equal(parsePlaceNote("출처: 착한가격업소 / 전화: -").phone, null);
});

test("수집 시 '-' 전화번호는 빈 값이 되고 다음 후보를 쓴다", () => {
  assert.equal(normalization.pickPhone("-", "02-871-7070"), "02-871-7070");
  assert.equal(normalization.pickPhone("-", ""), "");
});

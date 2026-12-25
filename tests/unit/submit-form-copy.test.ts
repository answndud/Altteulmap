import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PlaceSubmitForm } from "../../src/features/submission/place-submit-form";

test("제보 폼은 입력한 가격 중 최저가가 지도에 표시된다고 안내한다", () => {
  const html = renderToStaticMarkup(createElement(PlaceSubmitForm));

  assert.match(html, /입력한 가격 중 가장 낮은 가격이 지도에 표시됩니다/);
  assert.doesNotMatch(html, /가장 먼저 보여줄 가격/);
});

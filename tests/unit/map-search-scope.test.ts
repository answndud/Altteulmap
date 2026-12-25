import assert from "node:assert/strict";
import { test } from "node:test";

import { buildMapApiPath } from "../../src/client/features/map/map-query";

const viewport = {
  bounds: { minLat: 35.1, maxLat: 35.2, minLng: 129, maxLng: 129.1 },
  center: { lat: 35.15, lng: 129.05 },
  zoom: 13,
};

test("검색어가 없으면 scope=global이어도 보던 화면으로 조회한다", () => {
  assert.match(buildMapApiPath(new URLSearchParams("scope=global"), viewport), /minLat=35\.1/);
  assert.match(buildMapApiPath(new URLSearchParams("scope=global&q=%20"), viewport), /minLat=35\.1/);
  assert.doesNotMatch(
    buildMapApiPath(new URLSearchParams("scope=global&q=a"), viewport),
    /minLat/,
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  getDisplayMarkers,
  type PlaceDisplayMarker,
} from "../../src/features/map/naver-map-display-markers";
import type { PlaceMapPlaceMarkerRecord } from "../../src/features/places/types";

function createMarker(
  id: string,
  overrides: Partial<PlaceMapPlaceMarkerRecord> = {},
): PlaceMapPlaceMarkerRecord {
  return {
    kind: "place",
    id,
    name: `장소 ${id}`,
    categorySlug: "korean",
    address: "서울시 중구",
    district: "서울 중구",
    latitude: 37.56,
    longitude: 126.97,
    representativePriceAmount: 2500,
    representativePriceLabel: "김밥",
    verificationStatus: "unverified",
    lastPriceUpdatedAt: "2026-04-05",
    description: "",
    note: "",
    likeCount: 0,
    dislikeCount: 0,
    viewerReaction: null,
    ...overrides,
  };
}

function getPlaces(
  markers: PlaceMapPlaceMarkerRecord[],
  activePlaceId: string | null,
  options = { showItemNames: true, zoom: 14 },
) {
  return getDisplayMarkers(markers, activePlaceId, options) as PlaceDisplayMarker[];
}

test("겹치는 가격표는 뒤쪽을 점으로 줄이고, 고른 장소는 항상 가격표로 남긴다", () => {
  const markers = [
    createMarker("a"),
    createMarker("b", { longitude: 126.9705 }),
    createMarker("far", { longitude: 126.99 }),
  ];
  const getDots = (activePlaceId: string | null, zoom = 14) =>
    getPlaces(markers, activePlaceId, { showItemNames: true, zoom })
      .filter((marker) => marker.isDot)
      .map((marker) => marker.id);

  assert.deepEqual(getDots(null), ["b"]);
  assert.deepEqual(getDots("b"), ["a"]);
  assert.deepEqual(getDots(null, 19), []);
});

test("가격표에는 품목과 가격을 적고, 품목을 고른 화면에서는 가격만 적는다", () => {
  const getTag = (
    overrides: Partial<PlaceMapPlaceMarkerRecord>,
    showItemNames = true,
  ) =>
    getPlaces([createMarker("a", overrides)], null, {
      showItemNames,
      zoom: 14,
    })[0]?.tag;

  assert.equal(getTag({})?.text, "김밥 2,500");
  assert.equal(getTag({})?.isCheap, true);
  assert.equal(getTag({}, false)?.text, "2,500");
  assert.equal(
    getTag({ representativePriceLabel: "성인 남자 이발과 면도" })?.text,
    "한식 2,500",
  );
  assert.equal(getTag({ representativePriceAmount: 0 })?.text, "김밥 가격 모름");
  assert.equal(getTag({ representativePriceAmount: 0 })?.isCheap, false);
});

import assert from "node:assert/strict";
import test from "node:test";

import { deriveMapMarkers } from "../../src/client/features/map/map-route-derived";
import type { PlacePreviewRecord } from "../../src/features/places/types";

function createPlace(
  id: string,
  overrides: Partial<PlacePreviewRecord> = {},
): PlacePreviewRecord {
  return {
    id,
    name: `장소 ${id}`,
    categorySlug: "korean",
    address: "서울시 중구",
    district: "서울 중구",
    latitude: 37.56,
    longitude: 126.97,
    representativePriceAmount: 5000,
    representativePriceLabel: "김밥",
    verificationStatus: "unverified",
    lastPriceUpdatedAt: "2026-01-01T00:00:00.000Z",
    description: "",
    note: "",
    likeCount: 0,
    dislikeCount: 0,
    viewerReaction: null,
    ...overrides,
  };
}

test("deriveMapMarkers prefers optimistic cluster places", () => {
  const markerPlace = createPlace("marker");
  const optimisticPlace = createPlace("optimistic");

  assert.deepEqual(deriveMapMarkers([{ ...markerPlace, kind: "place" }], null, null), [
    { ...markerPlace, kind: "place" },
  ]);
  assert.deepEqual(
    deriveMapMarkers([{ ...markerPlace, kind: "place" }], [optimisticPlace], null),
    [{ ...optimisticPlace, kind: "place" }],
  );
});

test("고른 장소는 새 결과나 묶음 마커에 없어도 지도에 남는다", () => {
  const listed = { ...createPlace("listed"), kind: "place" as const };
  const selected = createPlace("selected");

  assert.deepEqual(deriveMapMarkers([listed], null, selected), [
    listed,
    { ...selected, kind: "place" },
  ]);
  assert.deepEqual(deriveMapMarkers([listed], null, listed), [listed]);
});

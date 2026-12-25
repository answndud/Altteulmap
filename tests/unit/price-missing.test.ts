import assert from "node:assert/strict";
import { test } from "node:test";

import { getPlaceMarkerVisual } from "../../src/features/map/naver-map-marker-visuals";
import { createPlaceSharePayload } from "../../src/features/places/share";
import {
  sortPlacePreviewRecords,
  toPlacePreviewRecord,
} from "../../src/worker/places/places-read-mappers";
import { getClusterOnlyMapMarkers } from "../../src/worker/places/places-read-markers";
import type { DatabasePlaceRow } from "../../src/worker/places/places-read-types";

const row = (slug: string, amount: number | null) =>
  ({
    slug,
    name: slug,
    roadAddress: "서울특별시 테스트구 테스트로 1",
    district: "테스트구",
    latitude: 37.5,
    longitude: 127,
    representativePriceAmount: amount,
    representativePriceLabel: amount === null ? null : "메뉴",
    verifiedPriceItemCount: 0,
    lastPriceUpdatedAt: new Date("2026-01-01T00:00:00Z"),
    likeCount: 0,
    dislikeCount: 0,
  }) as DatabasePlaceRow;

const missing = toPlacePreviewRecord(row("missing", null));
const cheap = toPlacePreviewRecord(row("cheap", 3000));
const costly = toPlacePreviewRecord(row("costly", 9000));

test("가격이 없는 장소는 0원이 아니라 null이고 가격순에서 마지막이다", () => {
  assert.equal(missing.representativePriceAmount, null);
  assert.deepEqual(
    sortPlacePreviewRecords([missing, costly, cheap], "price").map((place) => place.id),
    ["cheap", "costly", "missing"],
  );
});

test("가격이 없는 장소의 마커와 공유 문구는 준비 중으로 표시한다", () => {
  assert.equal(getPlaceMarkerVisual(missing, false).label, "가격 정보 준비 중");
  const share = createPlaceSharePayload(missing, "list");
  assert.doesNotMatch(`${share.title} ${share.text}`, /0원|null/);
});

test("묶음 최저가는 가격이 없는 장소를 빼고 계산한다", () => {
  const bounds = { minLat: 37, maxLat: 38, minLng: 126, maxLng: 128 };
  const [cluster] = getClusterOnlyMapMarkers([missing, costly], bounds, null, 10);

  assert.equal(cluster.kind === "cluster" && cluster.minPriceAmount, 9000);
});

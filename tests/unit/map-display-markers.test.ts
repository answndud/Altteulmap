import assert from "node:assert/strict";
import test from "node:test";

import {
  getClusterFocusZoom,
  getDisplayMarkers,
  type PlaceDisplayMarker,
} from "../../src/features/map/naver-map-display-markers";
import type {
  PlaceMapClusterMarkerRecord,
  PlaceMapPlaceMarkerRecord,
} from "../../src/features/places/types";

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
  return getDisplayMarkers(
    markers,
    activePlaceId,
    options,
  ) as PlaceDisplayMarker[];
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
  assert.equal(getTag({ representativePriceAmount: 0 })?.text, "가격 모름");
  assert.equal(getTag({ representativePriceAmount: 0 })?.isCheap, false);
});

function createCluster(
  id: string,
  latitude: number,
  longitude: number,
  placeCount = 1,
): PlaceMapClusterMarkerRecord {
  return {
    kind: "cluster",
    id,
    latitude,
    longitude,
    bounds: {
      minLat: latitude,
      maxLat: latitude,
      minLng: longitude,
      maxLng: longitude,
    },
    placeCount,
    minPriceAmount: 2000 + placeCount,
    previewPlaces: Array.from({ length: placeCount }, (_, index) =>
      createMarker(`${id}-${index}`, { latitude, longitude }),
    ),
  };
}

const NATIONWIDE = [
  createCluster("seoul-a", 37.56, 126.92, 2),
  createCluster("seoul-b", 37.61, 127.08, 3),
  createCluster("seoul-c", 37.66, 127.04),
  createCluster("jeju", 33.49, 126.41),
];

test("멀리서 겹치는 묶음은 하나로 합치고, 한 곳뿐이면 가격표로 보여 준다", () => {
  const markers = getDisplayMarkers(NATIONWIDE, null, {
    showItemNames: true,
    zoom: 7,
  });
  const clusters = markers.filter((marker) => marker.kind === "cluster");

  assert.equal(markers.length, 2);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0]!.placeCount, 6);
  assert.equal(clusters[0]!.minPriceAmount, 2001);
  assert.equal(clusters[0]!.previewPlaces?.length, 6);
  assert.deepEqual(
    markers
      .filter((marker) => marker.kind === "place")
      .map((marker) => marker.id),
    ["jeju-0"],
  );
});

test("확대하면 합친 묶음이 다시 나뉜다", () => {
  const markers = getDisplayMarkers(NATIONWIDE, null, {
    showItemNames: true,
    zoom: 13,
  });

  assert.deepEqual(markers.map((marker) => marker.id).sort(), [
    "jeju-0",
    "seoul-a",
    "seoul-b",
    "seoul-c-0",
  ]);
});

test("묶음을 누르면 안의 가게가 모두 들어오는 만큼만 확대한다", () => {
  const [merged] = getDisplayMarkers(NATIONWIDE.slice(0, 3), null, {
    showItemNames: true,
    zoom: 7,
  });

  assert.ok(merged?.kind === "cluster");
  assert.equal(getClusterFocusZoom(merged, 7), 11);
  assert.equal(
    getClusterFocusZoom(createCluster("one-spot", 37.5, 127, 3), 7),
    16,
  );
});

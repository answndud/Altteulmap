import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { like } from "drizzle-orm";

import { comparePriceAmount } from "../../src/features/places/price";
import { places } from "../../src/db/schema";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import {
  getClusterOnlyMapMarkers,
  getMapMarkerMode,
} from "../../src/worker/places/places-read-markers";
import { toPlacePreviewRecords } from "../../src/worker/places/places-read-mappers";
import { listDatabaseMapPlaces } from "../../src/worker/places/places-read-map-repository";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = {
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
// 다른 통합 테스트의 fixture 장소(경도 127.0)가 병렬로 생겼다 지워져도 건수가 흔들리지 않게 그 경도를 뺀다.
const wide = { minLat: 37.4133, maxLat: 37.7151, minLng: 126.7341, maxLng: 126.999 };

// 다른 테스트의 영역(위도 37.41 이상)과 겹치지 않는 곳에 둔다.
const crowded = { minLat: 37.2, maxLat: 37.21, minLng: 126.9, maxLng: 126.91 };
const fixtureSlug = `map-fixture-${crypto.randomUUID()}`;

before(async () => {
  await assertTestDatabaseReady();
  await withWorkerDatabaseConnection(workerEnv, async () => {
    // 싼 장소 101곳과, 가장 비싸지만 좋아요가 가장 많은 장소 1곳.
    await getWorkerDb(workerEnv).insert(places).values(
      Array.from({ length: 102 }, (_, index) => ({
        slug: `${fixtureSlug}-${index}`,
        name: `지도 fixture ${index}`,
        roadAddress: "테스트로 1",
        district: "테스트구",
        latitude: 37.2 + (index % 10) * 0.0005,
        longitude: 126.9 + Math.floor(index / 10) * 0.0005,
        status: "active" as const,
        primaryCategorySlug: "korean",
        representativePriceAmount: index === 101 ? 99_000 : 1_000 + index,
        representativePriceLabel: "메뉴",
        likeCount: index === 101 ? 999 : 0,
      })),
    );
  });
});

after(async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    await getWorkerDb(workerEnv).delete(places).where(like(places.slug, `${fixtureSlug}-%`));
  });
  await closeWorkerDatabaseConnection();
});

test("클러스터 모드는 전체 행 대신 격자 집계를 쓰되 JS 클러스터링과 같은 결과를 낸다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    const result = await listDatabaseMapPlaces(workerEnv, {
      bounds: wide,
      zoom: 11,
      skipCache: true,
    });
    // 기준: 같은 조건의 전체 행을 가져와 기존 JS 방식으로 클러스터링한다.
    // 기존 경로는 (위도, 경도, id) 순으로 읽은 행을 클러스터링했으므로 같은 순서로 맞춘다.
    const allRows = (await db.select().from(places)).sort(
      (left, right) =>
        Number(left.latitude) - Number(right.latitude) ||
        Number(left.longitude) - Number(right.longitude) ||
        left.id.localeCompare(right.id),
    );
    const inBounds = toPlacePreviewRecords(
      allRows
        .filter(
          (row) =>
            row.status === "active" &&
            row.latitude !== null && row.longitude !== null &&
            row.latitude >= wide.minLat && row.latitude <= wide.maxLat &&
            row.longitude >= wide.minLng && row.longitude <= wide.maxLng,
        )
        .map((row) => ({
          internalId: row.id,
          slug: row.slug,
          name: row.name,
          businessName: row.businessName,
          description: row.description,
          note: row.note,
          roadAddress: row.roadAddress,
          district: row.district,
          latitude: row.latitude,
          longitude: row.longitude,
          primaryCategorySlug: row.primaryCategorySlug,
          representativePriceAmount: row.representativePriceAmount,
          representativePriceLabel: row.representativePriceLabel,
          likeCount: row.likeCount,
          dislikeCount: row.dislikeCount,
          verifiedPriceItemCount: row.verifiedPriceItemCount,
          lastPriceUpdatedAt: row.lastPriceUpdatedAt,
        })),
    );

    assert.equal(result.count, inBounds.length);
    assert.equal(result.markerMode, getMapMarkerMode(inBounds.length, 11, null));
    assert.equal(result.markerMode, "cluster", "시드 데이터가 클러스터 모드가 될 만큼 있어야 한다");

    const expected = getClusterOnlyMapMarkers(inBounds, wide, null, 11).filter(
      (marker) => marker.kind === "cluster",
    );
    const actual = result.mapMarkers.filter((marker) => marker.kind === "cluster");

    assert.equal(actual.length, expected.length);
    assert.equal(
      actual.reduce((sum, marker) => sum + marker.placeCount, 0),
      inBounds.length,
    );

    for (const [index, marker] of actual.entries()) {
      const want = expected[index];

      assert.equal(marker.id, want?.id);
      assert.equal(marker.placeCount, want?.placeCount);
      assert.ok(Math.abs(marker.latitude - (want?.latitude ?? 0)) < 1e-9);
      assert.ok(Math.abs(marker.longitude - (want?.longitude ?? 0)) < 1e-9);
      assert.deepEqual(marker.bounds, want?.bounds);
      assert.equal(marker.minPriceAmount, want?.minPriceAmount);
      // 작은 클러스터의 previewPlaces도 기존 방식과 같은 장소·순서다.
      assert.deepEqual(
        marker.previewPlaces?.map((place) => place.id),
        want?.previewPlaces?.map((place) => place.id),
      );
    }

    // 목록은 가격 오름차순 상위 100건만 온다.
    assert.equal(result.items.length, Math.min(100, inBounds.length));
    const prices = result.items.map((item) => item.representativePriceAmount);

    assert.deepEqual(prices, [...prices].sort(comparePriceAmount));
  });
});

test("개별 마커 모드는 좁은 영역에서 전체 행을 그대로 돌려준다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const narrow = { minLat: 37.19999, maxLat: 37.2001, minLng: 126.89999, maxLng: 126.911 };
    const result = await listDatabaseMapPlaces(workerEnv, {
      bounds: narrow,
      zoom: 17,
      skipCache: true,
    });

    assert.ok(result.count > 0, "영역 안에 장소가 있어야 한다");
    assert.equal(result.markerMode, "place");
    assert.equal(result.items.length, result.count);
    assert.equal(
      result.mapMarkers.filter((marker) => marker.kind === "place").length,
      result.count,
    );
  });
});

test("검색어나 영역이 없는 요청도 목록은 상한까지만 보내고 총 개수는 그대로다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    for (const query of [{}, { query: "지도 fixture" }]) {
      const result = await listDatabaseMapPlaces(workerEnv, query);

      assert.ok(result.count > 100);
      assert.equal(result.items.length, 100);
      assert.equal(
        result.mapMarkers.reduce(
          (sum, marker) => sum + (marker.kind === "cluster" ? marker.placeCount : 1),
          0,
        ),
        result.count,
      );
    }
  });
});

test("추천 후보는 가격순 상위 100곳 밖의 좋아요 많은 장소도 포함한다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const result = await listDatabaseMapPlaces(workerEnv, {
      bounds: crowded,
      zoom: 11,
      skipCache: true,
    });

    assert.equal(result.count, 102);
    assert.ok(!result.items.some((item) => item.id === `${fixtureSlug}-101`));
    assert.equal(result.trendingPlaces?.[0]?.id, `${fixtureSlug}-101`);
    assert.equal(result.trendingPlaces?.length, 6);
  });
});

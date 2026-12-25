import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  classifyPriceLabel,
  comparePlacesByValue,
  findCheapestGroupItem,
  PRICE_GROUPS,
} from "../../src/features/places/price-catalog";
import { priceItems, places } from "../../src/db/schema";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { listDatabaseMapPlaces } from "../../src/worker/places/places-read-map-repository";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = {
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
// 다른 통합 테스트의 fixture 장소(경도 127.0)를 피한다.
const bounds = { minLat: 37.4133, maxLat: 37.7151, minLng: 126.7341, maxLng: 126.999 };

before(async () => {
  await assertTestDatabaseReady();
});

after(async () => {
  await closeWorkerDatabaseConnection();
});

test("품목 필터는 SQL에서도 JS 분류와 같은 가게와 가격을 고른다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    const placeRows = (await db.select().from(places)).filter(
      (row) =>
        row.status === "active" &&
        row.latitude !== null && row.longitude !== null &&
        row.latitude >= bounds.minLat && row.latitude <= bounds.maxLat &&
        row.longitude >= bounds.minLng && row.longitude <= bounds.maxLng,
    );
    const itemRows = (await db.select().from(priceItems)).filter((row) => row.isActive);

    for (const group of PRICE_GROUPS) {
      const expected = new Map(
        placeRows.flatMap((place) => {
          const matched = findCheapestGroupItem(
            itemRows.filter((row) => row.placeId === place.id),
            group.slug,
          );

          return matched ? [[place.slug, matched.amount] as const] : [];
        }),
      );
      const result = await listDatabaseMapPlaces(workerEnv, {
        bounds,
        item: group.slug,
        sort: "value",
        zoom: 11,
        skipCache: true,
      });

      assert.ok(expected.size > 0, group.name);
      assert.equal(result.count, expected.size, group.name);
      assert.equal(result.items.length, Math.min(100, expected.size));

      for (const place of result.items) {
        assert.equal(place.representativePriceAmount, expected.get(place.id), place.name);
        assert.equal(
          classifyPriceLabel(place.representativePriceLabel)?.group.slug,
          group.slug,
        );
      }
    }
  });
});

test("보통보다 싼 순은 묶음 화면과 전체 검색에서 모두 JS 비교 기준과 같다", async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const results = await Promise.all([
      listDatabaseMapPlaces(workerEnv, { bounds, sort: "value", zoom: 11, skipCache: true }),
      listDatabaseMapPlaces(workerEnv, { query: "김", sort: "value" }),
    ]);

    assert.equal(results[0].markerMode, "cluster");

    for (const { items } of results) {
      assert.ok(items.length > 1);
      items.slice(1).forEach((place, index) => {
        const previous = items[index];

        assert.ok(previous && comparePlacesByValue(previous, place) <= 0, place.name);
      });
    }
  });
});

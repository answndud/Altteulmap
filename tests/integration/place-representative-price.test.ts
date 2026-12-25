import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import {
  adminActions,
  placeCategories,
  places,
  priceItems,
  priceReports,
} from "../../src/db/schema";
import { moderateWorkerPlaceSubmission } from "../../src/worker/admin/admin-places-repository";
import { createDatabasePlaceSubmission } from "../../src/worker/places/places-write-submissions-repository";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = { DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
let slug: string | undefined;

const withDatabase = <T>(load: () => Promise<T>) =>
  withWorkerDatabaseConnection(workerEnv, load);

before(async () => {
  await assertTestDatabaseReady();
});

after(async () => {
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const [place] = await db
      .select({ id: places.id })
      .from(places)
      .where(eq(places.slug, slug ?? ""));

    if (!place) return;

    await db.delete(adminActions).where(eq(adminActions.targetId, place.id));
    await db.delete(priceReports).where(eq(priceReports.placeId, place.id));
    await db.delete(priceItems).where(eq(priceItems.placeId, place.id));
    await db.delete(placeCategories).where(eq(placeCategories.placeId, place.id));
    await db.delete(places).where(eq(places.id, place.id));
  });
  await closeWorkerDatabaseConnection();
});

test("첫 번째가 아니라 가장 낮은 가격이 대표 가격이고 승인 뒤에도 같다", async () => {
  const visitorId = crypto.randomUUID();
  const readPlace = () =>
    withDatabase(async () => {
      const [place] = await getWorkerDb(workerEnv)
        .select({ amount: places.representativePriceAmount })
        .from(places)
        .where(eq(places.slug, slug!));

      return place;
    });
  const submitted = await withDatabase(() =>
    createDatabasePlaceSubmission(
      workerEnv,
      {
        name: `최저가 규칙 ${visitorId}`,
        categorySlug: "korean",
        roadAddress: "서울특별시 테스트구 테스트로 1",
        district: "테스트구",
        priceItems: [
          { label: "정식", amount: 9000 },
          { label: "김밥", amount: 3000 },
        ],
      },
      { user: null, visitorId, visitorCookieValue: null, key: visitorId },
    ),
  );
  slug = submitted.preview.id;

  assert.equal((await readPlace()).amount, 3000);

  await withDatabase(() =>
    moderateWorkerPlaceSubmission(
      workerEnv,
      slug!,
      { decision: "approve", latitude: 37.5, longitude: 127 },
      { id: "rule-test" },
    ),
  );

  assert.equal((await readPlace()).amount, 3000);
});

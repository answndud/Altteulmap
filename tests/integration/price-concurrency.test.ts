import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { eq, inArray } from "drizzle-orm";

import { adminActions, places, priceItems, priceReports } from "../../src/db/schema";
import { moderateWorkerPriceReport } from "../../src/worker/admin/admin-price-review-repository";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = { DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
const RUNS = 20;
const placeIds: string[] = [];
const reportIds: string[] = [];

const withDatabase = <T>(load: () => Promise<T>) =>
  withWorkerDatabaseConnection(workerEnv, load);

before(async () => {
  await assertTestDatabaseReady();
});

after(async () => {
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.delete(adminActions).where(inArray(adminActions.targetId, reportIds));
    await db.delete(priceReports).where(inArray(priceReports.placeId, placeIds));
    await db.delete(priceItems).where(inArray(priceItems.placeId, placeIds));
    await db.delete(places).where(inArray(places.id, placeIds));
  });
  await closeWorkerDatabaseConnection();
});

function report(placeId: string, label: string, amount: number, pending = true) {
  const id = crypto.randomUUID();
  reportIds.push(id);

  return {
    id,
    placeId,
    reporterVisitorId: crypto.randomUUID(),
    label,
    normalizedLabel: label,
    amount,
    currency: "KRW",
    reportStatus: pending ? ("pending_review" as const) : ("accepted" as const),
  };
}

// 승인 순서와 무관하게 결과가 같도록, 두 번째 메뉴만 제보자 2명(verified)이 되게 둔다.
async function approveConcurrently(withExistingItems: boolean) {
  const placeId = crypto.randomUUID();
  const slug = `concurrency-${placeId}`;
  placeIds.push(placeId);
  const first = report(placeId, "메뉴 가", 5000);
  const second = report(placeId, "메뉴 나", 6000);

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.insert(places).values({
      id: placeId,
      slug,
      name: "동시 승인 장소",
      roadAddress: "서울특별시 테스트구 테스트로 1",
      district: "테스트구",
      status: "active",
      primaryCategorySlug: "korean",
    });

    if (withExistingItems) {
      await db.insert(priceItems).values(
        [
          { label: "메뉴 가", amount: 9000, isRepresentative: true },
          { label: "메뉴 나", amount: 9500, isRepresentative: false },
        ].map((item) => ({ ...item, placeId, normalizedLabel: item.label })),
      );
    }

    await db
      .insert(priceReports)
      .values([first, second, report(placeId, "메뉴 나", 6000, false)]);
  });

  const results = await Promise.allSettled(
    [first, second].map((target) =>
      withDatabase(() =>
        moderateWorkerPriceReport(
          workerEnv,
          target.id,
          { decision: "approve" },
          { id: "concurrency-test" },
        ),
      ),
    ),
  );

  return withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const items = await db
      .select({ representative: priceItems.isRepresentative })
      .from(priceItems)
      .where(eq(priceItems.placeId, placeId));
    const [place] = await db
      .select({ amount: places.representativePriceAmount })
      .from(places)
      .where(eq(places.id, placeId));
    const failed = results.find((result) => result.status === "rejected");

    return {
      error: failed
        ? String(failed.reason?.cause?.code ?? failed.reason?.code ?? failed.reason)
        : null,
      representatives: items.filter((item) => item.representative).length,
      placeAmount: place.amount,
    };
  });
}

for (const withExistingItems of [false, true]) {
  const kind = withExistingItems ? "기존 메뉴" : "새 메뉴";

  test(`같은 장소의 서로 다른 ${kind} 제보를 동시에 승인해도 대표 가격이 하나다`, async () => {
    const counts = { error: 0, multipleRepresentative: 0, wrongPlacePrice: 0 };
    const errors = new Set<string>();

    for (let run = 0; run < RUNS; run += 1) {
      const outcome = await approveConcurrently(withExistingItems);

      if (outcome.error) {
        counts.error += 1;
        errors.add(outcome.error);
        continue;
      }

      if (outcome.representatives !== 1) counts.multipleRepresentative += 1;
      if (outcome.placeAmount !== 6000) counts.wrongPlacePrice += 1;
    }

    console.log(`[${kind}] runs=${RUNS}`, JSON.stringify(counts), [...errors].join(","));
    assert.deepEqual(counts, { error: 0, multipleRepresentative: 0, wrongPlacePrice: 0 });
  });
}

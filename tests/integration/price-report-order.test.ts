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
const placeIds: string[] = [];
const reportIds: string[] = [];

const withDatabase = <T>(load: () => Promise<T>) =>
  withWorkerDatabaseConnection(workerEnv, load);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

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

async function approveNewerThenOlder(olderAmount: number) {
  const placeId = crypto.randomUUID();
  const older = { id: crypto.randomUUID(), amount: olderAmount, createdAt: daysAgo(10) };
  const newer = { id: crypto.randomUUID(), amount: 8000, createdAt: daysAgo(3) };
  placeIds.push(placeId);
  reportIds.push(older.id, newer.id);

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.insert(places).values({
      id: placeId,
      slug: `order-${placeId}`,
      name: "승인 순서 장소",
      roadAddress: "서울특별시 테스트구 테스트로 1",
      district: "테스트구",
      status: "active",
      primaryCategorySlug: "korean",
      lastPriceUpdatedAt: daysAgo(30),
    });
    await db.insert(priceReports).values(
      [older, newer].map((report) => ({
        ...report,
        placeId,
        reporterVisitorId: crypto.randomUUID(),
        label: "순서 메뉴",
        normalizedLabel: "순서 메뉴",
        currency: "KRW",
        reportStatus: "pending_review" as const,
      })),
    );
  });

  const messages: string[] = [];

  for (const report of [newer, older]) {
    const result = await withDatabase(() =>
      moderateWorkerPriceReport(
        workerEnv,
        report.id,
        { decision: "approve" },
        { id: "order-test" },
      ),
    );
    messages.push(result.message);
  }

  return withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const [item] = await db.select().from(priceItems).where(eq(priceItems.placeId, placeId));
    const [place] = await db.select().from(places).where(eq(places.id, placeId));
    const reports = await db
      .select({ status: priceReports.reportStatus, itemId: priceReports.priceItemId })
      .from(priceReports)
      .where(eq(priceReports.placeId, placeId));

    return { item, place, reports, messages, newer, older };
  });
}

test("더 오래된 제보를 나중에 승인해도 현재 가격과 갱신일이 뒤로 가지 않는다", async () => {
  const { item, place, reports, messages, newer } = await approveNewerThenOlder(6000);

  assert.deepEqual(messages, [
    "가격 정보를 반영했습니다.",
    "더 최근 가격이 있어 이력으로만 남기고 현재 가격은 유지했습니다.",
  ]);

  assert.equal(item.amount, 8000);
  assert.equal(place.representativePriceAmount, 8000);
  assert.equal(item.latestReportedAt?.toISOString(), newer.createdAt.toISOString());
  assert.equal(place.lastPriceUpdatedAt?.toISOString(), newer.createdAt.toISOString());
  assert.equal(item.verifiedReportCount, 1);
  // 오래된 제보도 승인 상태로 남아 이력에 연결된다.
  assert.deepEqual(
    reports.map((report) => [report.status, report.itemId]),
    [["accepted", item.id], ["accepted", item.id]],
  );
});

test("오래된 제보의 가격이 현재 가격과 같으면 검증 수에 반영한다", async () => {
  const { item, newer } = await approveNewerThenOlder(8000);

  assert.equal(item.verifiedReportCount, 2);
  assert.equal(item.verificationStatus, "verified");
  assert.equal(item.latestReportedAt?.toISOString(), newer.createdAt.toISOString());
});

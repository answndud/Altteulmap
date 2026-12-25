import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { and, eq, inArray } from "drizzle-orm";

import {
  adminActions,
  bookmarks,
  places,
  priceItems,
  priceReports,
  users,
} from "../../src/db/schema";
import { DomainError } from "../../src/worker/http/api-error";
import { moderateWorkerPriceReport } from "../../src/worker/admin/admin-price-review-repository";
import { getPriceReportService } from "../../src/worker/services/price-report-stores";
import { setDatabaseBookmark } from "../../src/worker/places/bookmarks-repository";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import {
  assertTestDatabaseReady,
  getTestDatabaseUrl,
} from "./test-database";

const databaseUrl = getTestDatabaseUrl();
const workerEnv = {
  DATABASE_URL: databaseUrl,
  USE_MOCK_DATA: "false",
};
const fixturePrefix = `integration-${crypto.randomUUID()}`;
let fixturePlaceId: string;
let fixtureAdminId: string;
let reportIds: string[];

async function withDatabase<T>(load: () => Promise<T>) {
  return withWorkerDatabaseConnection(workerEnv, load);
}

before(async () => {
  await assertTestDatabaseReady();
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    fixtureAdminId = crypto.randomUUID();
    fixturePlaceId = crypto.randomUUID();
    reportIds = [crypto.randomUUID(), crypto.randomUUID()];

    await db.insert(users).values({
      id: fixtureAdminId,
      email: `${fixturePrefix}@altteulmap.local`,
      nickname: "통합 테스트 운영자",
      role: "admin",
    });
    await db.insert(places).values({
      id: fixturePlaceId,
      slug: fixturePrefix,
      name: "통합 테스트 장소",
      roadAddress: "서울특별시 테스트구 테스트로 1",
      district: "테스트구",
      latitude: 37.5,
      longitude: 127,
      status: "active",
      primaryCategorySlug: "korean",
    });
    await db.insert(priceReports).values(
      reportIds.map((id, index) => ({
        id,
        placeId: fixturePlaceId,
        reporterUserId: null,
        label: "테스트 메뉴",
        normalizedLabel: "테스트 메뉴",
        amount: 7000,
        currency: "KRW",
        reportStatus: "pending_review" as const,
        snapshotVerificationStatus: "unverified" as const,
        submissionKey: `${fixturePrefix}-${index}`,
      })),
    );
  });
});

after(async () => {
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.delete(adminActions).where(inArray(adminActions.targetId, reportIds));
    await db.delete(priceReports).where(eq(priceReports.placeId, fixturePlaceId));
    await db.delete(priceItems).where(eq(priceItems.placeId, fixturePlaceId));
    await db.delete(places).where(eq(places.id, fixturePlaceId));
    await db.delete(users).where(eq(users.id, fixtureAdminId));
  });
  await closeWorkerDatabaseConnection();
});

test("가격 승인 transaction은 report, item, summary, audit를 함께 갱신한다", async () => {
  const result = await withDatabase(async () =>
    moderateWorkerPriceReport(
      workerEnv,
      reportIds[0],
      { decision: "approve" },
      { id: fixtureAdminId },
    ),
  );

  assert.equal(result.ok, true);

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const [report] = await db
      .select({ status: priceReports.reportStatus, itemId: priceReports.priceItemId })
      .from(priceReports)
      .where(eq(priceReports.id, reportIds[0]));
    const [item] = await db
      .select({ amount: priceItems.amount, placeId: priceItems.placeId })
      .from(priceItems)
      .where(eq(priceItems.id, report.itemId!));
    const [place] = await db
      .select({ amount: places.representativePriceAmount, label: places.representativePriceLabel })
      .from(places)
      .where(eq(places.id, fixturePlaceId));
    const actions = await db
      .select({ id: adminActions.id })
      .from(adminActions)
      .where(eq(adminActions.targetId, reportIds[0]));

    assert.equal(report.status, "accepted");
    assert.equal(item.amount, 7000);
    assert.equal(item.placeId, fixturePlaceId);
    assert.equal(place.amount, 7000);
    assert.equal(place.label, "테스트 메뉴");
    assert.equal(actions.length, 1);
  });
});

test("동시에 같은 가격 report를 승인하면 하나의 상태 전이만 성공한다", async () => {
  const results = await Promise.allSettled(
    [0, 1].map((connectionIndex) =>
      withWorkerDatabaseConnection(workerEnv, () =>
        moderateWorkerPriceReport(
          workerEnv,
          reportIds[1],
          { decision: connectionIndex === 0 ? "approve" : "reject" },
          { id: fixtureAdminId },
        ),
      ),
    ),
  );

  // 한 건만 상태 전이에 성공하고, 나머지는 CONFLICT DomainError로 거부된다.
  const rejected = results.filter((result) => result.status === "rejected");

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(
    rejected[0]?.status === "rejected" &&
      rejected[0].reason instanceof DomainError &&
      rejected[0].reason.code === "CONFLICT",
  );

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const [report] = await db
      .select({ status: priceReports.reportStatus })
      .from(priceReports)
      .where(eq(priceReports.id, reportIds[1]));
    const actions = await db
      .select({ id: adminActions.id })
      .from(adminActions)
      .where(eq(adminActions.targetId, reportIds[1]));
    const items = await db
      .select({ id: priceItems.id })
      .from(priceItems)
      .where(
        and(
          eq(priceItems.placeId, fixturePlaceId),
          eq(priceItems.normalizedLabel, "테스트 메뉴"),
        ),
      );

    assert.ok(["accepted", "rejected"].includes(report.status));
    assert.equal(actions.length, 1);
    assert.ok(items.length <= 1);
  });
});

test("같은 공개 가격 제보 재전송은 submission key 하나만 저장한다", async () => {
  const actor = {
    user: null,
    visitorId: crypto.randomUUID(),
    visitorCookieValue: null,
    key: crypto.randomUUID(),
  };
  const input = {
    label: "재전송 메뉴",
    amount: 8100,
    unitLabel: "1인분",
    comment: "동일 요청 재전송",
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      getPriceReportService(workerEnv).submit(fixturePrefix, input, actor),
    ),
  );

  assert.ok(results.every((result) => result.ok));

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const reports = await db
      .select({ id: priceReports.id })
      .from(priceReports)
      .where(eq(priceReports.placeId, fixturePlaceId));

    assert.equal(reports.length, 3);
  });
});

test("여러 가격을 한 번에 보내면 같은 이름의 가격 항목에 이어지고, 다시 보내도 늘지 않는다", async () => {
  const actor = {
    user: null,
    visitorId: crypto.randomUUID(),
    visitorCookieValue: null,
    key: crypto.randomUUID(),
  };
  const readReports = () =>
    withDatabase(() =>
      getWorkerDb(workerEnv)
        .select({
          id: priceReports.id,
          label: priceReports.label,
          priceItemId: priceReports.priceItemId,
          reportStatus: priceReports.reportStatus,
        })
        .from(priceReports)
        .where(eq(priceReports.reporterVisitorId, actor.visitorId)),
    );
  const [existingItem] = await withDatabase(() =>
    getWorkerDb(workerEnv)
      .select({ id: priceItems.id, label: priceItems.label })
      .from(priceItems)
      .where(eq(priceItems.placeId, fixturePlaceId))
      .limit(1),
  );

  assert.ok(existingItem);

  const inputs = [
    { label: existingItem.label, amount: 8300, unitLabel: "", comment: "" },
    { label: "묶음 새 메뉴", amount: 9100, unitLabel: "", comment: "" },
  ];
  const service = getPriceReportService(workerEnv);

  try {
    await service.submitMany(fixturePrefix, inputs, actor);
    await service.submitMany(fixturePrefix, inputs, actor);

    const reports = await readReports();

    assert.equal(reports.length, 2);
    assert.ok(reports.every((report) => report.reportStatus === "pending_review"));
    assert.equal(
      reports.find((report) => report.label === existingItem.label)?.priceItemId,
      existingItem.id,
    );
    assert.equal(
      reports.find((report) => report.label === "묶음 새 메뉴")?.priceItemId,
      null,
    );
  } finally {
    await withDatabase(() =>
      getWorkerDb(workerEnv)
        .delete(priceReports)
        .where(eq(priceReports.reporterVisitorId, actor.visitorId)),
    );
  }
});

test("동시 bookmark 설정은 unique 제약으로 한 행만 유지한다", async () => {
  await Promise.all(
    Array.from({ length: 5 }, () =>
      withWorkerDatabaseConnection(workerEnv, () =>
        setDatabaseBookmark(workerEnv, fixtureAdminId, fixturePrefix, true),
      ),
    ),
  );

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const saved = await db
      .select({ userId: bookmarks.userId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, fixtureAdminId));

    assert.equal(saved.length, 1);
  });

  await Promise.all(
    Array.from({ length: 5 }, () =>
      withWorkerDatabaseConnection(workerEnv, () =>
        setDatabaseBookmark(workerEnv, fixtureAdminId, fixturePrefix, false),
      ),
    ),
  );

  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    const saved = await db
      .select({ userId: bookmarks.userId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, fixtureAdminId));

    assert.equal(saved.length, 0);
  });
});

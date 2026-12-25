import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import postgres from "postgres";

import { adminActions, places, priceItems, priceReports } from "../../src/db/schema";
import { updateWorkerPriceItem } from "../../src/worker/admin/admin-price-items-repository";
import { moderateWorkerPriceReport } from "../../src/worker/admin/admin-price-review-repository";
import { moderateWorkerPlaceSubmission } from "../../src/worker/admin/admin-places-repository";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { DomainError } from "../../src/worker/http/api-error";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const databaseUrl = getTestDatabaseUrl();
const workerEnv = { DATABASE_URL: databaseUrl, USE_MOCK_DATA: "false" };
const admin = { id: "lock-test" };
const placeId = crypto.randomUUID();
const pendingPlaceId = crypto.randomUUID();
const itemId = crypto.randomUUID();
const reportId = crypto.randomUUID();

const withDatabase = <T>(load: () => Promise<T>) =>
  withWorkerDatabaseConnection(workerEnv, load);

before(async () => {
  await assertTestDatabaseReady();
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.insert(places).values(
      [
        { id: placeId, status: "active" as const },
        { id: pendingPlaceId, status: "pending_review" as const },
      ].map((place) => ({
        ...place,
        slug: `lock-${place.id}`,
        name: "잠금 대기 장소",
        roadAddress: "서울특별시 테스트구 테스트로 1",
        district: "테스트구",
        primaryCategorySlug: "korean",
      })),
    );
    await db.insert(priceItems).values({
      id: itemId,
      placeId,
      label: "기존 메뉴",
      normalizedLabel: "기존 메뉴",
      amount: 5000,
    });
    await db.insert(priceReports).values({
      id: reportId,
      placeId,
      label: "새 메뉴",
      normalizedLabel: "새 메뉴",
      amount: 6000,
      currency: "KRW",
      reportStatus: "pending_review",
    });
  });
});

after(async () => {
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);

    for (const id of [reportId, itemId, pendingPlaceId]) {
      await db.delete(adminActions).where(eq(adminActions.targetId, id));
    }

    for (const id of [placeId, pendingPlaceId]) {
      await db.delete(priceReports).where(eq(priceReports.placeId, id));
      await db.delete(priceItems).where(eq(priceItems.placeId, id));
      await db.delete(places).where(eq(places.id, id));
    }
  });
  await closeWorkerDatabaseConnection();
});

/** 다른 연결이 장소 잠금을 잡고 있는 동안 run을 실행한다. */
async function whileLocked(id: string, run: () => Promise<unknown>) {
  const holder = postgres(databaseUrl, { max: 1, prepare: false });

  try {
    await holder.begin(async (tx) => {
      await tx.unsafe("select pg_advisory_xact_lock(hashtextextended($1, 0))", [id]);
      await assert.rejects(
        () => withDatabase(run),
        (error: unknown) =>
          error instanceof DomainError &&
          error.code === "CONFLICT" &&
          error.message.includes("같은 장소의 다른 변경을 처리하고 있습니다"),
      );
    });
  } finally {
    await holder.end({ timeout: 1 });
  }
}

test("장소 잠금이 시간 초과되면 제보는 대기로 남고 409이며, 풀린 뒤 재시도는 성공한다", async () => {
  const approve = () =>
    moderateWorkerPriceReport(workerEnv, reportId, { decision: "approve" }, admin);

  await whileLocked(placeId, approve);

  const [report] = await withDatabase(() =>
    getWorkerDb(workerEnv)
      .select({ status: priceReports.reportStatus })
      .from(priceReports)
      .where(eq(priceReports.id, reportId)),
  );
  assert.equal(report.status, "pending_review");
  assert.equal((await withDatabase(approve)).ok, true);
});

test("가격 항목 수정도 잠금 시간 초과를 409로 답한다", async () => {
  await whileLocked(placeId, () =>
    updateWorkerPriceItem(
      workerEnv,
      itemId,
      {
        label: "기존 메뉴",
        amount: 5500,
        unitLabel: "",
        verificationStatus: "unverified",
        isRepresentative: false,
        isActive: true,
      },
      admin,
    ),
  );
});

test("장소 승인도 잠금 시간 초과를 409로 답한다", async () => {
  await whileLocked(pendingPlaceId, () =>
    moderateWorkerPlaceSubmission(
      workerEnv,
      `lock-${pendingPlaceId}`,
      { decision: "approve", latitude: 37.5, longitude: 127 },
      admin,
    ),
  );
});

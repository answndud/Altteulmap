import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import { places, priceReports } from "../../src/db/schema";
import { getPriceReportService } from "../../src/worker/services/price-report-stores";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = { DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
const placeId = crypto.randomUUID();
const slug = `rereport-${placeId}`;

const withDatabase = <T>(load: () => Promise<T>) =>
  withWorkerDatabaseConnection(workerEnv, load);

before(async () => {
  await assertTestDatabaseReady();
  await withDatabase(async () => {
    await getWorkerDb(workerEnv).insert(places).values({
      id: placeId,
      slug,
      name: "재제보 장소",
      roadAddress: "서울특별시 테스트구 테스트로 1",
      district: "테스트구",
      status: "active",
      primaryCategorySlug: "korean",
    });
  });
});

after(async () => {
  await withDatabase(async () => {
    const db = getWorkerDb(workerEnv);
    await db.delete(priceReports).where(eq(priceReports.placeId, placeId));
    await db.delete(places).where(eq(places.id, placeId));
  });
  await closeWorkerDatabaseConnection();
});

function createSubmitter(label: string) {
  const visitorId = crypto.randomUUID();
  const actor = { user: null, visitorId, visitorCookieValue: null, key: visitorId };

  return () =>
    withDatabase(() =>
      getPriceReportService(workerEnv).submit(
        slug,
        { label, amount: 7000, unitLabel: "", comment: "" },
        actor,
      ),
    );
}

const review = (id: string, reportStatus: "accepted" | "rejected") =>
  withDatabase(async () => {
    await getWorkerDb(workerEnv)
      .update(priceReports)
      .set({ reportStatus })
      .where(eq(priceReports.id, id));
  });

const readReports = (label: string) =>
  withDatabase(async () => {
    const rows = await getWorkerDb(workerEnv)
      .select({ label: priceReports.label, status: priceReports.reportStatus })
      .from(priceReports)
      .where(eq(priceReports.placeId, placeId));

    return rows.filter((row) => row.label === label).map((row) => row.status).sort();
  });

for (const status of ["accepted", "rejected"] as const) {
  test(`${status} 처리된 뒤 같은 가격을 다시 제보하면 새로 저장한다`, async () => {
    const submit = createSubmitter(`${status} 메뉴`);
    const first = await submit();
    await review(first.item.id, status);

    const second = await submit();
    const retried = await submit();

    assert.notEqual(second.item.id, first.item.id);
    assert.equal(retried.item.id, second.item.id);
    assert.deepEqual(await readReports(`${status} 메뉴`), [status, "pending_review"].sort());
  });
}

test("처리된 제보의 재전송이 동시에 와도 새 제보는 한 건이다", async () => {
  for (let run = 0; run < 20; run += 1) {
    const label = `동시 재전송 ${run}`;
    const submit = createSubmitter(label);
    const first = await submit();
    await review(first.item.id, "rejected");

    const results = await Promise.all(Array.from({ length: 5 }, () => submit()));

    assert.equal(new Set(results.map((result) => result.item.id)).size, 1);
    assert.deepEqual(await readReports(label), ["pending_review", "rejected"]);
  }
});

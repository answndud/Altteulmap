import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq } from "drizzle-orm";

import { adminActions, priceItems, priceReports } from "../../src/db/schema";
import { moderateWorkerPriceReport } from "../../src/worker/admin/admin-price-review-repository";
import { getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import { createFixtures, db, env } from "./fixtures";

const fixtures = createFixtures();
let admin: { id: string };
const reportIds: string[] = [];

after(async () => {
  for (const id of reportIds) {
    await db((database) => database.delete(adminActions).where(eq(adminActions.targetId, id)));
  }
  await fixtures.cleanup();
});

async function report(...args: Parameters<typeof fixtures.report>) {
  const id = await fixtures.report(...args);
  reportIds.push(id);
  return id;
}

/** 트랜잭션 시작과 끝을 뺀 SQL 문장을 모은다. */
async function moderate(reportId: string, decision: "approve" | "reject") {
  admin ??= await fixtures.user("admin");
  const statements: string[] = [];

  await withWorkerDatabaseConnection(env, () => {
    // 트랜잭션은 풀이 아니라 예약된 연결로 실행되므로 drizzle session이 아닌 연결의 debug로 센다.
    getWorkerDb(env).$client.options.debug = (_connection, query) => {
      statements.push(query);
    };
    return moderateWorkerPriceReport(env, reportId, { decision }, admin);
  });

  return statements.filter((query) => !/^(begin|commit)/i.test(query.trim()));
}

test("승인과 반려는 경우와 관계없이 잠금, 읽기, 쓰기 세 문장이다", async () => {
  const place = await fixtures.place();
  const item = await fixtures.item(place.id, "김밥");
  const reporter = () => ({ reporterVisitorId: crypto.randomUUID() });
  const cases = [
    [await report(place.id, "김밥", { priceItemId: item, ...reporter() }), "approve"],
    [await report(place.id, "김밥", reporter()), "approve"],
    [await report(place.id, "새 메뉴", reporter()), "approve"],
    [await report(place.id, "반려 메뉴", reporter()), "reject"],
  ] as const;

  for (const [id, decision] of cases) {
    assert.equal((await moderate(id, decision)).length, 3);
  }

  const reports = await db((database) =>
    database.select().from(priceReports).where(eq(priceReports.placeId, place.id)),
  );
  assert.deepEqual(
    reports.map((row) => [row.label, row.reportStatus, row.snapshotVerificationStatus]).sort(),
    [
      ["김밥", "accepted", "verified"],
      ["김밥", "accepted", "verified"],
      ["반려 메뉴", "rejected", "unverified"],
      ["새 메뉴", "accepted", "unverified"],
    ],
  );
  const items = await db((database) =>
    database.select().from(priceItems).where(eq(priceItems.placeId, place.id)),
  );
  assert.deepEqual(
    items.map((row) => [row.label, row.isRepresentative]).sort(),
    [["김밥", true], ["새 메뉴", false]],
  );
});

test("같은 제보를 동시에 승인하면 한 건만 반영되고 감사 로그도 하나다", async () => {
  const place = await fixtures.place();
  const id = await report(place.id, "김밥");
  admin ??= await fixtures.user("admin");

  const results = await Promise.allSettled(
    [1, 2].map(() =>
      withWorkerDatabaseConnection(env, () =>
        moderateWorkerPriceReport(env, id, { decision: "approve" }, admin),
      ),
    ),
  );
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  const rejected = results.find((result) => result.status === "rejected");
  assert.equal(rejected?.reason.message, "이미 처리된 가격 정보입니다.");

  const logs = await db((database) =>
    database.select().from(adminActions).where(eq(adminActions.targetId, id)),
  );
  assert.equal(logs.length, 1);
});

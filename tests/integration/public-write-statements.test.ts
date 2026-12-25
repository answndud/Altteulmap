import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq, like, sql } from "drizzle-orm";

import { contentReports, places } from "../../src/db/schema";
import { getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import {
  getPriceReportKeySuffix,
  getPriceReportSubmissionKey,
  priceReportSubmissionKeySql,
} from "../../src/worker/places/price-report-identity";
import { createDatabasePlaceComment } from "../../src/worker/places/places-write-comments-repository";
import { createDatabasePlaceSubmission } from "../../src/worker/places/places-write-submissions-repository";
import { createDatabaseReportSubmission } from "../../src/worker/reports/reports-write-repository";
import { getPriceReportService } from "../../src/worker/services/price-report-stores";
import { createFixtures, db, env } from "./fixtures";

const fixtures = createFixtures();
const visitorId = crypto.randomUUID();
const actor = { user: null, visitorId, visitorCookieValue: null, key: visitorId };
const submittedName = `문장 수 ${visitorId.slice(0, 8)}`;
const reportedPlaceIds: string[] = [];

after(async () => {
  for (const id of reportedPlaceIds) {
    await db((database) => database.delete(contentReports).where(eq(contentReports.targetId, id)));
  }
  await db((database) => database.delete(places).where(like(places.name, submittedName)));
  await fixtures.cleanup();
});

async function countStatements(run: () => Promise<unknown>) {
  let count = 0;

  await withWorkerDatabaseConnection(env, () => {
    getWorkerDb(env).$client.options.debug = () => {
      count += 1;
    };
    return run();
  });

  return count;
}

const price = (label: string) => ({ label, amount: 7000, unitLabel: "", comment: "" });
const report = (placeId: string) => ({
  placeId,
  placeName: "장소",
  reasonType: "other" as const,
  detail: "상세 설명입니다",
});

test("가격 제보, 코멘트, 신고는 저장 한 문장이고 장소 등록은 읽기와 쓰기 두 문장이다", async () => {
  const place = await fixtures.place();
  reportedPlaceIds.push(place.id);
  const service = getPriceReportService(env);

  assert.equal(await countStatements(() => service.submit(place.slug, price("김밥"), actor)), 1);
  assert.equal(
    await countStatements(() => service.submitMany(place.slug, [price("라면"), price("국수")], actor)),
    1,
  );
  assert.equal(
    await countStatements(() => createDatabasePlaceComment(env, place.slug, { body: "메모" }, actor)),
    1,
  );
  assert.equal(
    await countStatements(() => createDatabaseReportSubmission(env, report(place.slug), actor)),
    1,
  );
  assert.equal(
    await countStatements(() =>
      createDatabasePlaceSubmission(
        env,
        {
          name: submittedName,
          businessName: "",
          note: "",
          categorySlug: "korean",
          roadAddress: "서울특별시 테스트구 테스트로 2",
          district: "테스트구",
          priceItems: [price("백반"), { ...price("국수"), amount: 5000 }],
        },
        actor,
      ),
    ),
    2,
  );
});

test("없거나 숨긴 장소에는 가격 제보와 코멘트를 저장하지 않고 NOT_FOUND다", async () => {
  const hidden = await fixtures.place({ status: "hidden" });
  const service = getPriceReportService(env);

  for (const slug of [hidden.slug, "없는-장소"]) {
    for (const write of [
      () => service.submit(slug, price("김밥"), actor),
      () => service.submitMany(slug, [price("김밥")], actor),
      () => createDatabasePlaceComment(env, slug, { body: "메모" }, actor),
    ]) {
      await assert.rejects(withWorkerDatabaseConnection<unknown>(env, write), { code: "NOT_FOUND" });
    }
  }
  await assert.rejects(
    withWorkerDatabaseConnection(env, () =>
      createDatabaseReportSubmission(env, report("없는-장소"), actor),
    ),
    { code: "NOT_FOUND" },
  );
});

test("SQL에서 만든 제보 키는 JS 키와 같고, 기존 형식을 유지한다", async () => {
  const placeId = "00000000-0000-4000-8000-000000000001";
  const identities = ["김치찌개", 'a"b\\c', "🍜 우동\n"].map((normalizedLabel) => ({
    actor: { ...actor, visitorId: "visitor-a" },
    normalizedLabel,
    amount: 8000,
    unitLabel: "1인분",
  }));

  for (const identity of identities) {
    const [row] = await db((database) =>
      database.execute<{ key: string }>(
        sql`select ${priceReportSubmissionKeySql(
          sql`${placeId}::text`,
          sql`${getPriceReportKeySuffix(identity)}::text`,
        )} as key`,
      ),
    );

    assert.equal(row?.key, getPriceReportSubmissionKey(placeId, identity));
  }

  // 이미 저장된 키와 달라지면 대기 중인 제보가 중복 저장된다.
  assert.equal(getPriceReportSubmissionKey(placeId, identities[0]!), "8ce2c1469db0a6de633f2c95dd1d8d04d3d864a8158440a79d6ab469cb7db587");
});

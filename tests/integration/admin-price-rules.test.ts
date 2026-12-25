import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq } from "drizzle-orm";

import { priceItems, priceReports } from "../../src/db/schema";
import { updateWorkerPriceItem } from "../../src/worker/admin/admin-price-items-repository";
import { moderateWorkerPriceReport } from "../../src/worker/admin/admin-price-review-repository";
import { withWorkerDatabaseConnection } from "../../src/worker/db";
import { createFixtures, db, env } from "./fixtures";

const fixtures = createFixtures();
let admin: { id: string };
after(() => fixtures.cleanup());

const approve = async (reportId: string) => {
  admin ??= await fixtures.user("admin");
  return withWorkerDatabaseConnection(env, () =>
    moderateWorkerPriceReport(env, reportId, { decision: "approve" }, admin),
  );
};
const setRepresentative = async (itemId: string, label: string) => {
  admin ??= await fixtures.user("admin");
  return withWorkerDatabaseConnection(env, () =>
    updateWorkerPriceItem(
      env,
      itemId,
      { label, amount: 5000, unitLabel: "", verificationStatus: "unverified", isRepresentative: true, isActive: true },
      admin,
    ),
  );
};
const itemsOf = (placeId: string) =>
  db((database) => database.select().from(priceItems).where(eq(priceItems.placeId, placeId)));

test("확인된 항목이 있으면 확인 전 항목의 대표 지정은 거부한다", async () => {
  const place = await fixtures.place();
  await fixtures.item(place.id, "확인", "verified");
  const other = await fixtures.item(place.id, "미확인");

  await assert.rejects(setRepresentative(other, "미확인"), { code: "VALIDATION_FAILED" });
});

test("확인된 항목이 없으면 확인 전 항목도 대표가 된다", async () => {
  const place = await fixtures.place();
  const item = await fixtures.item(place.id, "미확인");

  await setRepresentative(item, "미확인");
  assert.equal((await itemsOf(place.id))[0]?.isRepresentative, true);
});

test("같은 제보자의 두 제보가 모두 승인돼도 unverified다", async () => {
  const place = await fixtures.place();
  const reporterVisitorId = crypto.randomUUID();

  for (let index = 0; index < 2; index += 1) {
    await approve(await fixtures.report(place.id, "백반", { reporterVisitorId }));
  }

  const accepted = await db((database) => database.select().from(priceReports).where(eq(priceReports.placeId, place.id)));
  assert.deepEqual(accepted.map((row) => row.reportStatus), ["accepted", "accepted"]);
  assert.deepEqual(
    (await itemsOf(place.id)).map((row) => [row.verificationStatus, row.verifiedReportCount]),
    [["unverified", 1]],
  );
});

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq } from "drizzle-orm";

import { priceItems, priceReports } from "../../src/db/schema";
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
const itemsOf = (placeId: string) =>
  db((database) => database.select().from(priceItems).where(eq(priceItems.placeId, placeId)));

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

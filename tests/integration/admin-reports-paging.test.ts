import assert from "node:assert/strict";
import { after, test } from "node:test";

import { inArray } from "drizzle-orm";

import { contentReports } from "../../src/db/schema";
import { createFixtures, db, request } from "./fixtures";

const fixtures = createFixtures();
const ids: string[] = [];

after(async () => {
  await db((database) => database.delete(contentReports).where(inArray(contentReports.id, ids)));
  await fixtures.cleanup();
});

type ReportPage = {
  items: Array<{ status: string }>;
  count: number;
  returnedCount: number;
  truncated: boolean;
  statusCounts: Record<string, number>;
};

test("신고 큐는 page·limit·status를 따르고 상태별 건수를 준다", async () => {
  const admin = await fixtures.user("admin");
  const place = await fixtures.place();

  for (const status of ["open", "open", "reviewing", "resolved"] as const) {
    const id = crypto.randomUUID();
    ids.push(id);
    await db((database) =>
      database.insert(contentReports).values({ id, targetType: "place", targetId: place.id, reasonType: "other", status }),
    );
  }

  const get = async (query: string) =>
    (await (await request(`/api/admin/reports${query}`, admin.cookie)).json()) as ReportPage;
  const page = await get("?limit=2");

  assert.deepEqual([page.items.length, page.returnedCount, page.truncated, page.count >= 4], [2, 2, true, true]);
  assert.equal((await get("?limit=1000")).items.length <= 100, true);

  const resolved = await get("?status=resolved");
  assert.equal(resolved.items.every((item) => item.status === "resolved"), true);
  assert.equal(resolved.count, resolved.statusCounts.resolved);
  assert.ok(resolved.statusCounts.open! >= 2 && resolved.statusCounts.reviewing! >= 1);
});

import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import { places, users } from "../../src/db/schema";
import { AUTH_SESSION_COOKIE_NAME, issueSession } from "../../src/worker/auth/session";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import app from "../../src/worker/index";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const workerEnv = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "place-approval-integration-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
const adminId = crypto.randomUUID();
const placeId = crypto.randomUUID();
const adminEmail = `approval-${adminId}@example.test`;

before(async () => {
  await assertTestDatabaseReady();
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    await db.insert(users).values({ id: adminId, email: adminEmail, role: "admin", nickname: "admin" });
    await db.insert(places).values({
      id: placeId,
      slug: `approval-${placeId}`,
      name: "승인 좌표 통합 테스트 장소",
      roadAddress: "서울특별시 테스트구 테스트로 1",
      district: "테스트구",
      status: "pending_review",
      primaryCategorySlug: "korean",
    });
  });
});

after(async () => {
  await withWorkerDatabaseConnection(workerEnv, async () => {
    const db = getWorkerDb(workerEnv);
    await db.delete(places).where(eq(places.id, placeId));
    await db.delete(users).where(eq(users.id, adminId));
  });
  await closeWorkerDatabaseConnection();
});

test("좌표 없는 장소 승인은 400이고 장소는 대기 상태로 남는다", async () => {
  const session = await withWorkerDatabaseConnection(workerEnv, () =>
    issueSession(workerEnv, { id: adminId, email: adminEmail, nickname: "admin", role: "admin" }),
  );

  for (const [latitude, longitude] of [[0, 0], [" ", " "], ["", ""]]) {
    const response = await app.fetch(
      new Request(`http://127.0.0.1/api/admin/places/approval-${placeId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: `${AUTH_SESSION_COOKIE_NAME}=${session.value}`,
        },
        body: JSON.stringify({ decision: "approve", latitude, longitude }),
      }),
      workerEnv,
    );

    assert.equal(response.status, 400, JSON.stringify([latitude, longitude]));
  }

  const [row] = await withWorkerDatabaseConnection(workerEnv, () =>
    getWorkerDb(workerEnv)
      .select({ status: places.status, latitude: places.latitude })
      .from(places)
      .where(eq(places.id, placeId)),
  );

  assert.deepEqual(row, { status: "pending_review", latitude: null });
});

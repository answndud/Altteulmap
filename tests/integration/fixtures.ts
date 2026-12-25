import { eq, inArray } from "drizzle-orm";

import { places, priceItems, priceReports, users } from "../../src/db/schema";
import { AUTH_SESSION_COOKIE_NAME, issueSession } from "../../src/worker/auth/session";
import { closeWorkerDatabaseConnection, getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import app from "../../src/worker/index";
import { getTestDatabaseUrl } from "./test-database";

export const env = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "fixture-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};

export function db<T>(load: (database: ReturnType<typeof getWorkerDb>) => Promise<T>) {
  return withWorkerDatabaseConnection(env, () => load(getWorkerDb(env)));
}

export function request(path: string, cookie?: string, bindings: typeof env = env) {
  return app.fetch(new Request(`http://127.0.0.1${path}`, { headers: cookie ? { cookie } : {} }), bindings);
}

/** 테스트가 만든 사용자·장소를 모아 끝에서 지운다. */
export function createFixtures() {
  const prefix = `fx-${crypto.randomUUID()}`;
  const userIds: string[] = [];
  const placeIds: string[] = [];

  return {
    prefix,
    async user(role: "admin" | "user" = "user") {
      const id = crypto.randomUUID();
      const email = `${prefix}-${id}@example.test`;
      await db((database) => database.insert(users).values({ id, email, role }));
      userIds.push(id);
      const session = await withWorkerDatabaseConnection(env, () =>
        issueSession(env, { id, email, nickname: null, role }),
      );
      return { id, cookie: `${AUTH_SESSION_COOKIE_NAME}=${session.value}` };
    },
    async place(values: Partial<typeof places.$inferInsert> = {}) {
      const id = crypto.randomUUID();
      const slug = `${prefix}-${placeIds.length}`;
      await db((database) =>
        database.insert(places).values({
          id,
          slug,
          name: slug,
          roadAddress: "서울특별시 테스트구 테스트로 1",
          district: "테스트구",
          latitude: 37.5,
          longitude: 127,
          status: "active",
          primaryCategorySlug: "korean",
          ...values,
        }),
      );
      placeIds.push(id);
      return { id, slug };
    },
    async item(placeId: string, label: string, verificationStatus: "verified" | "unverified" = "unverified") {
      const [row] = await db((database) =>
        database
          .insert(priceItems)
          .values({ placeId, label, normalizedLabel: label, amount: 5000, verificationStatus })
          .returning({ id: priceItems.id }),
      );
      return row!.id;
    },
    async report(placeId: string, label: string, extra: Partial<typeof priceReports.$inferInsert> = {}) {
      const id = crypto.randomUUID();
      await db((database) =>
        database.insert(priceReports).values({
          id,
          placeId,
          label,
          normalizedLabel: label,
          amount: 6000,
          submissionKey: id,
          reportStatus: "pending_review",
          ...extra,
        }),
      );
      return id;
    },
    async cleanup() {
      await db(async (database) => {
        if (placeIds.length) await database.delete(places).where(inArray(places.id, placeIds));
        for (const id of userIds) await database.delete(users).where(eq(users.id, id));
      });
      await closeWorkerDatabaseConnection();
    },
  };
}

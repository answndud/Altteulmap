import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, test } from "node:test";
import { promisify } from "node:util";

import { eq, inArray } from "drizzle-orm";

import { authAccounts, authSessions, users } from "../../src/db/schema";
import { closeWorkerDatabaseConnection, getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import { issueSession } from "../../src/worker/auth/session";
import { getTestDatabaseUrl } from "./test-database";

const env = { AUTH_SECRET: "script-secret", DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
const emails = ["change", "disable", "other"].map((name) => `script-${crypto.randomUUID()}-${name}@example.test`);
const db = <T>(load: (database: ReturnType<typeof getWorkerDb>) => Promise<T>) =>
  withWorkerDatabaseConnection(env, () => load(getWorkerDb(env)));

async function createSignedInUser(email: string) {
  const id = await db(async (database) => {
    const [user] = await database.insert(users).values({ email }).returning({ id: users.id });
    await database.insert(authAccounts).values({
      userId: user!.id, provider: "credentials", providerAccountId: email, type: "credentials",
    });
    return user!.id;
  });

  for (let index = 0; index < 2; index += 1) {
    await withWorkerDatabaseConnection(env, () => issueSession(env, { id, email, nickname: null, role: "user" }));
  }

  return id;
}

const sessionCount = (userId: string) =>
  db(async (database) =>
    (await database.select().from(authSessions).where(eq(authSessions.userId, userId))).length,
  );

after(async () => {
  await db((database) => database.delete(users).where(inArray(users.email, emails)));
  await closeWorkerDatabaseConnection();
});

test("비밀번호 변경·비활성화는 그 사용자의 세션만 지우고 개수를 알린다", async () => {
  const ids = [];
  for (const email of emails) ids.push(await createSignedInUser(email));

  for (const [index, extra] of [{ NEW_PASSWORD: "new-password-123456" }, { DISABLE_LOGIN: "1" }].entries()) {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "scripts/set-credentials-password.ts"],
      { env: { ...process.env, DATABASE_URL: env.DATABASE_URL, TARGET_EMAIL: emails[index], ...extra } },
    );

    assert.equal(await sessionCount(ids[index]!), 0);
    assert.match(stdout, /revoked 2 session\(s\)/);
  }

  assert.equal(await sessionCount(ids[2]!), 2);
});

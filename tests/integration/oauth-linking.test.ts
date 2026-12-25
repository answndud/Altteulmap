import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq, inArray } from "drizzle-orm";

import { authAccounts, authSessions, users } from "../../src/db/schema";
import { closeWorkerDatabaseConnection, getWorkerDb, withWorkerDatabaseConnection } from "../../src/worker/db";
import { AUTH_SESSION_COOKIE_NAME } from "../../src/worker/auth/session";
import app from "../../src/worker/index";
import { getTestDatabaseUrl } from "./test-database";

const env = {
  ASSETS: { fetch: () => new Response("ok") },
  AUTH_SECRET: "oauth-linking-secret",
  AUTH_KAKAO_CLIENT_ID: "test-client",
  AUTH_KAKAO_CLIENT_SECRET: "test-client-secret",
  DATABASE_URL: getTestDatabaseUrl(),
  USE_MOCK_DATA: "false",
};
const prefix = `oauth-link-${crypto.randomUUID()}`;
const emails = ["password", "linked", "new"].map((name) => `${prefix}-${name}@example.test`);
const db = <T>(load: (database: ReturnType<typeof getWorkerDb>) => Promise<T>) =>
  withWorkerDatabaseConnection(env, () => load(getWorkerDb(env)));

async function socialLogin(email: string, providerAccountId: string) {
  const start = await app.fetch(new Request("http://127.0.0.1/api/auth/signin/kakao"), env);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) =>
    Response.json(
      String(input).includes("/oauth/token")
        ? { access_token: "test-access" }
        : { id: providerAccountId, kakao_account: { email, is_email_valid: true, is_email_verified: true } },
    );

  try {
    return await app.fetch(
      new Request(`http://127.0.0.1/api/auth/callback/kakao?code=c&state=${encodeURIComponent(state)}`, {
        headers: { cookie: start.headers.get("set-cookie")!.split(";")[0]! },
      }),
      env,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function createUser(email: string, provider: string, providerAccountId: string) {
  return db(async (database) => {
    const [user] = await database.insert(users).values({ email }).returning({ id: users.id });
    await database.insert(authAccounts).values({
      userId: user!.id,
      provider,
      providerAccountId,
      type: provider === "credentials" ? "credentials" : "oauth",
    });
    return user!.id;
  });
}

const accountsOf = (userId: string) =>
  db((database) =>
    database.select({ provider: authAccounts.provider }).from(authAccounts).where(eq(authAccounts.userId, userId)),
  );
const hasSession = (response: Response) =>
  (response.headers.get("set-cookie") ?? "").includes(`${AUTH_SESSION_COOKIE_NAME}=`);

after(async () => {
  await db((database) => database.delete(users).where(inArray(users.email, emails)));
  await closeWorkerDatabaseConnection();
});

test("비밀번호 계정이 있는 이메일에는 소셜 계정을 자동 연결하지 않는다", async () => {
  const userId = await createUser(emails[0]!, "credentials", emails[0]!);
  const response = await socialLogin(emails[0]!, `${prefix}-a`);
  const location = new URL(response.headers.get("location")!, "http://127.0.0.1");

  assert.equal(`${location.pathname} ${location.searchParams.get("error")}`, "/login OAuthPasswordAccountExists");
  assert.equal(hasSession(response), false);
  assert.deepEqual(await accountsOf(userId), [{ provider: "credentials" }]);
  const sessions = await db((database) => database.select().from(authSessions).where(eq(authSessions.userId, userId)));
  assert.equal(sessions.length, 0);
});

test("이미 연결된 소셜 계정은 비밀번호 계정이 있어도 로그인된다", async () => {
  const userId = await createUser(emails[1]!, "credentials", emails[1]!);
  await db((database) =>
    database.insert(authAccounts).values({ userId, provider: "kakao", providerAccountId: `${prefix}-b`, type: "oauth" }),
  );
  const response = await socialLogin(emails[1]!, `${prefix}-b`);

  assert.equal(hasSession(response), true);
});

test("새 이메일의 소셜 로그인은 사용자를 만든다", async () => {
  const response = await socialLogin(emails[2]!, `${prefix}-c`);

  assert.equal(hasSession(response), true);
});

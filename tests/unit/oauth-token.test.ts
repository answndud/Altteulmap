import assert from "node:assert/strict";
import test from "node:test";

import { exchangeOAuthToken } from "../../src/worker/routes/auth-oauth-support";

test("expires_in이 문자열인 토큰 응답도 받는다", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ access_token: "test-access", expires_in: "3600" });

  try {
    const token = await exchangeOAuthToken(
      "naver",
      "code",
      { ASSETS: { fetch: () => new Response() } },
      "https://altteulmap.example",
    );
    assert.equal(token.access_token, "test-access");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

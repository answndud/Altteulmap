import type { Hono } from "hono";

import { listWorkerSocialAuthProviders } from "@/worker/auth/auth-repository-support";
import {
  AUTH_CSRF_COOKIE_NAME,
  AUTH_SESSION_COOKIE_NAME,
  getSessionFromRequest,
  revokeSession,
} from "@/worker/auth/session";
import { appendCookie } from "@/worker/http/cookies";
import { getOrigin, normalizeCallbackUrl } from "@/worker/http/urls";
import type {
  AuthBindings,
} from "@/worker/routes/auth-support";

export function registerAuthSessionRoutes(
  app: Hono<{ Bindings: AuthBindings; Variables: { requestId: string } }>,
) {
  app.get("/api/auth/csrf", (c) => {
    const csrfToken = crypto.randomUUID();
    const response = c.json(
      {
        csrfToken,
      }
    );

    appendCookie(response, c.req.raw, {
      name: AUTH_CSRF_COOKIE_NAME,
      value: `${csrfToken}`,
    });

    return response;
  });

  app.get("/api/auth/session", async (c) => {
    const session = await getSessionFromRequest(c.req.raw, c.env);

    if (!session) {
      return c.json({});
    }

    return c.json(session);
  });

  app.post("/api/auth/signout", async (c) => {
    const contentType = c.req.header("content-type") ?? "";
    const body = contentType.includes("application/json")
      ? await c.req.json().catch(() => ({}))
      : Object.fromEntries((await c.req.formData()).entries());
    const origin = getOrigin(c.req.raw, c.env.SITE_URL);
    const callbackUrl = normalizeCallbackUrl(
      typeof body.callbackUrl === "string" ? body.callbackUrl : "/",
      origin,
    );
    // 쿠키만 지우면 탈취된 토큰이 살아 있으므로 서버 세션 행도 삭제한다.
    await revokeSession(c.req.raw, c.env);
    const response = c.json({ url: callbackUrl });

    appendCookie(response, c.req.raw, {
      name: AUTH_SESSION_COOKIE_NAME,
      value: "",
      maxAge: 0,
    });

    return response;
  });

  app.get("/api/auth/providers", (c) => {
    const origin = getOrigin(c.req.raw, c.env.SITE_URL);
    const providers: Record<string, unknown> = {};

    for (const provider of listWorkerSocialAuthProviders(c.env)) {
      if (!provider.enabled) {
        continue;
      }

      providers[provider.id] = {
        id: provider.id,
        name: provider.label,
        type: "oauth",
        signinUrl: `${origin}/api/auth/signin/${provider.id}`,
        callbackUrl: `${origin}/api/auth/callback/${provider.id}`,
      };
    }

    return c.json(providers);
  });
}

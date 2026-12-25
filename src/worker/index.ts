import type { AssetFetcher } from "@/worker/http/bindings";
import { Hono } from "hono";

import { invalidateMapPreviewCache } from "@/features/places/map-preview-cache";
import { invalidatePlacesSnapshot } from "@/worker/places/places-snapshot";
import {
  WorkerDatabaseUnavailableError,
  withExistingOrNewWorkerDatabaseConnection,
  withWorkerDatabaseConnection,
} from "@/worker/db";
import {
  createRequestId,
  createWorkerErrorResponse,
  logWorkerError,
  logWorkerRequest,
} from "@/worker/http/errors";
import {
  applySecurityHeaders,
} from "@/worker/http/security-headers";
import { deleteExpiredSessions } from "@/worker/auth/session";
import { deleteExpiredVisitActivity } from "@/worker/telemetry/telemetry-repository";
import { deleteExpiredRateLimits } from "@/worker/abuse/rate-limit-repository";
import { DomainError, normalizeErrorBody } from "@/worker/http/api-error";
import { rejectCrossSiteMutation } from "@/worker/http/csrf";
import { registerApiDocsRoutes } from "@/worker/http/openapi";
import { readRequestBodyWithinLimit } from "@/worker/http/request-body";
import { getOrigin } from "@/worker/http/urls";
import { registerAdminRoutes } from "@/worker/routes/admin";
import { registerAuthRoutes } from "@/worker/routes/auth";
import { registerBookmarkRoutes } from "@/worker/routes/bookmarks";
import { registerHealthRoute } from "@/worker/routes/health";
import { registerPlacesReadRoutes } from "@/worker/routes/places-read";
import { registerPublicConfigRoutes } from "@/worker/routes/public-config";
import { registerPublicWriteRoutes } from "@/worker/routes/public-write";
import {
  getMockPublicWriteComments,
  isLocalTurnstileBypassAllowed,
} from "@/worker/routes/public-write-support";
import { registerStaticRoutes } from "@/worker/routes/static";
import { registerTelemetryRoutes } from "@/worker/routes/telemetry";

type CloudflareBindings = {
  ASSETS: AssetFetcher;
  AUTH_ADMIN_PASSWORD?: string;
  AUTH_DEMO_PASSWORD?: string;
  AUTH_SECRET?: string;
  AUTH_KAKAO_CLIENT_ID?: string;
  AUTH_KAKAO_CLIENT_SECRET?: string;
  AUTH_NAVER_CLIENT_ID?: string;
  AUTH_NAVER_CLIENT_SECRET?: string;
  DATABASE_URL?: string;
  HYPERDRIVE?: {
    connectionString?: string;
  };
  NAVER_MAP_CLIENT_ID?: string;
  NAVER_MAP_KEY_ID?: string;
  TURNSTILE_SITE_KEY?: string;
  SITE_URL?: string;
  TURNSTILE_BYPASS_TOKEN?: string;
  TURNSTILE_SECRET_KEY?: string;
  USE_MOCK_DATA?: string;
};
type WorkerVariables = {
  requestId: string;
};

const app = new Hono<{
  Bindings: CloudflareBindings;
  Variables: WorkerVariables;
}>();
const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};
const MAX_MUTATION_BODY_BYTES = 256 * 1024;
app.use("*", async (c, next) => {
  const requestId = createRequestId(c.req.raw);
  const startedAt = performance.now();
  c.set("requestId", requestId);

  await next();
  c.header("X-Request-Id", requestId);
  logWorkerRequest(
    c.req.raw,
    requestId,
    c.res.status,
    performance.now() - startedAt,
  );
});

app.use("*", async (c, next) => {
  await next();

  if (c.req.path.startsWith("/api/") && !c.res.headers.has("cache-control")) {
    c.header("Cache-Control", noStoreHeaders["Cache-Control"]);
  }

  c.res = applySecurityHeaders(c.res, c.req.raw);
});

// 요청 하나는 DB 연결 하나만 쓴다. 연결은 첫 쿼리 때 만들어지고(지연 생성) 요청이 끝나면 닫힌다.
// 먼 DB에서는 연결 수립과 쿼리 왕복이 모두 지연이라, 라우트·세션·서비스가 각자 연결을 열면 그만큼 느려진다.
app.use("/api/*", (c, next) => withWorkerDatabaseConnection(c.env, next));

app.onError((error, c) => {
  const requestId = c.get("requestId") || createRequestId(c.req.raw);

  if (error instanceof DomainError) {
    return createWorkerErrorResponse({
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
      requestId,
      headers: noStoreHeaders,
    });
  }

  logWorkerError(error, c.req.raw, requestId);

  return createWorkerErrorResponse({
    status: 500,
    code: "INTERNAL_ERROR",
    message: "서버 오류가 발생했습니다.",
    requestId,
    headers: noStoreHeaders,
  });
});

// 모든 4xx/5xx JSON 에러를 표준 envelope(`error.code`)로 맞추는 경계.
app.use("/api/*", async (c, next) => {
  await next();

  if (
    c.res.status < 400 ||
    !c.res.headers.get("content-type")?.includes("application/json")
  ) {
    return;
  }

  const original = c.res.clone();
  const body = await original.json().catch(() => null);
  const normalized = normalizeErrorBody(
    body,
    c.res.status,
    c.get("requestId"),
  );

  if (!normalized) {
    return;
  }

  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  c.res = new Response(JSON.stringify(normalized), {
    status: c.res.status,
    headers,
  });
});

app.use("/api/*", async (c, next) => {
  const rejection = rejectCrossSiteMutation(c.req.raw);

  if (rejection) {
    return createWorkerErrorResponse({
      status: rejection.status,
      code: rejection.code,
      message: rejection.message,
      requestId: c.get("requestId"),
      headers: noStoreHeaders,
    });
  }

  return await next();
});

app.use("/api/*", async (c, next) => {
  if (["POST", "PUT", "PATCH"].includes(c.req.method)) {
    const contentLength = Number(c.req.header("content-length"));

    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_MUTATION_BODY_BYTES
    ) {
      return createWorkerErrorResponse({
        status: 413,
        code: "REQUEST_BODY_TOO_LARGE",
        message: "요청 본문이 너무 큽니다.",
        requestId: c.get("requestId"),
        headers: noStoreHeaders,
      });
    }

    const bodyResult = await readRequestBodyWithinLimit(
      c.req.raw,
      MAX_MUTATION_BODY_BYTES,
    );

    if (!bodyResult.ok) {
      return createWorkerErrorResponse({
        status: 413,
        code: "REQUEST_BODY_TOO_LARGE",
        message: "요청 본문이 너무 큽니다.",
        requestId: c.get("requestId"),
        headers: noStoreHeaders,
      });
    }

    const requestBody = bodyResult.body.slice();
    c.req.raw = new Request(c.req.raw, {
      body: requestBody.buffer as ArrayBuffer,
    });
  }

  return await next();
});

app.use("/api/*", async (c, next) => {
  await next();

  if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.res.ok) {
    invalidateMapPreviewCache();

    // 방문 기록은 장소를 바꾸지 않는다. 여기서 버리면 방문자마다 스냅샷이 사라진다.
    if (!c.req.path.startsWith("/api/telemetry/")) {
      invalidatePlacesSnapshot();
    }
  }
});

async function runWorkerDatabaseRoute<T>(
  env: CloudflareBindings,
  load: () => Promise<T>,
) {
  return withExistingOrNewWorkerDatabaseConnection(env, load);
}

function isWorkerDatabaseUnavailableError(error: unknown) {
  return error instanceof WorkerDatabaseUnavailableError;
}

function databaseUnavailableResponse(message: string) {
  return createWorkerErrorResponse({
    status: 503,
    code: "DATABASE_UNAVAILABLE",
    message,
    headers: noStoreHeaders,
  });
}

const kstDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
});

function formatDate(date: Date) {
  return kstDateFormatter.format(date);
}

registerHealthRoute(app, {
  getOrigin,
  isLocalTurnstileBypassAllowed,
  noStoreHeaders,
  runWorkerDatabaseRoute,
});

registerPublicConfigRoutes(app, {
  noStoreHeaders,
});

registerAuthRoutes(app, {
  noStoreHeaders,
  runWorkerDatabaseRoute,
});

registerBookmarkRoutes(app, {
  formatDate,
  noStoreHeaders,
});

registerPlacesReadRoutes(app, {
  databaseUnavailableResponse,
  getMockComments: getMockPublicWriteComments,
  isWorkerDatabaseUnavailableError,
  noStoreHeaders,
});

registerPublicWriteRoutes(app);

registerAdminRoutes(app, {
  noStoreHeaders,
});

registerTelemetryRoutes(app, {
  noStoreHeaders,
  runWorkerDatabaseRoute,
});

registerApiDocsRoutes(app);

registerStaticRoutes(app, {
  getOrigin,
});

export default {
  fetch: app.fetch,
  // 만료된 rate limit 버킷·세션 정리는 요청 핫패스가 아니라 cron에서 처리한다.
  async scheduled(
    _controller: { cron: string },
    env: CloudflareBindings,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ) {
    ctx.waitUntil(
      runWorkerDatabaseRoute(env, async () => {
        const deletedRateLimits = await deleteExpiredRateLimits(env);
        const deletedSessions = await deleteExpiredSessions(env);
        const deletedVisits = await deleteExpiredVisitActivity(env);

        console.log(
          JSON.stringify({
            level: "info",
            event: "scheduled_cleanup",
            deletedRateLimits,
            deletedSessions,
            deletedVisits,
          }),
        );
      }),
    );
  },
};

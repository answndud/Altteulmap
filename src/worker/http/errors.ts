import { randomUUID } from "node:crypto";

import { buildErrorBody, type ApiErrorCode } from "@/worker/http/api-error";

export function createRequestId(request: Request) {
  const cloudflareRay = request.headers.get("cf-ray")?.split("-")[0]?.trim();

  return cloudflareRay || randomUUID();
}

/**
 * 로그에 남겨도 되는 오류 요약. DB 오류의 message·detail·query·params에는 사용자 입력과
 * 비밀번호 해시가 담길 수 있으므로, 서버가 응답한 오류는 식별자 필드만 남긴다.
 */
export function describeErrorForLog(error: unknown) {
  if (!(error instanceof Error)) {
    return { errorName: typeof error };
  }

  // drizzle은 원래 오류를 cause에 담아 감싼다.
  let cause = error as Error & Record<string, unknown>;

  for (let depth = 0; depth < 5 && cause.cause instanceof Error; depth += 1) {
    cause = cause.cause as typeof cause;
  }

  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  // severity는 PostgreSQL 서버가 보낸 오류에, params는 drizzle 래퍼에 있다.
  const hasUserValues = Boolean(cause.severity) || "params" in cause;

  return {
    errorName: cause.name,
    code: text(cause.code),
    severity: text(cause.severity),
    constraint: text(cause.constraint_name),
    table: text(cause.table_name),
    routine: text(cause.routine),
    message: hasUserValues ? undefined : cause.message,
  };
}

export function logWorkerError(error: unknown, request: Request, requestId: string) {
  const url = new URL(request.url);

  console.error(
    JSON.stringify({
      level: "error",
      event: "worker_unhandled_error",
      requestId,
      method: request.method,
      path: url.pathname,
      ...describeErrorForLog(error),
    }),
  );
}

export function logWorkerRequest(
  request: Request,
  requestId: string,
  status: number,
  durationMs: number,
) {
  const url = new URL(request.url);

  console.log(
    JSON.stringify({
      level: status >= 500 ? "error" : status >= 400 ? "warn" : "info",
      event: "worker_request_complete",
      requestId,
      method: request.method,
      path: url.pathname,
      status,
      durationMs: Math.round(durationMs),
    }),
  );
}

export function logWorkerOperationalEvent(
  event: string,
  fields: Record<string, string | number | boolean | null | undefined>,
) {
  console.error(
    JSON.stringify({
      level: "error",
      event,
      ...Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
    }),
  );
}

export function createWorkerErrorResponse({
  status,
  code,
  message,
  details,
  requestId,
  headers,
}: {
  status: number;
  code: ApiErrorCode;
  message: string;
  details?: unknown;
  requestId?: string;
  headers: Record<string, string>;
}) {
  return new Response(
    JSON.stringify(buildErrorBody({ code, message, details, requestId })),
    {
      status,
      headers: {
        ...headers,
        "content-type": "application/json; charset=utf-8",
        ...(requestId ? { "X-Request-Id": requestId } : {}),
      },
    },
  );
}

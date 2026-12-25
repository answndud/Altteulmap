import type { Context } from "hono";
import type { z } from "zod";

import type { AssetFetcher } from "@/worker/http/bindings";
import type { PlaceComment, PlaceReactionType } from "@/features/places/types";
import type { RateLimitPolicyName } from "@/lib/rate-limit";
import { describeErrorForLog } from "@/worker/http/errors";
import { getPublicTurnstileSiteKey } from "@/worker/http/public-config";
import {
  applyWorkerWriteHeaders,
  consumeWorkerRateLimit,
  getWorkerPublicWriteActor,
  type WorkerPublicWriteActor,
} from "@/worker/abuse/public-write-actor";
import { getSessionFromRequest } from "@/worker/auth/session";
import { consumeWorkerPersistentRateLimit } from "@/worker/abuse/rate-limit-repository";
import { withExistingOrNewWorkerDatabaseConnection } from "@/worker/db";
import { fetchWithTimeout } from "@/worker/http/fetch";
import type { WorkerDatabaseBindings } from "@/worker/db";

export type PublicWriteBindings = WorkerDatabaseBindings & {
  ASSETS: AssetFetcher;
  AUTH_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_BYPASS_TOKEN?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export type PublicWriteVariables = {
  requestId: string;
};

export const mockCommentStore = new Map<
  string,
  Array<PlaceComment & { ownerVisitorId: string }>
>();
export const mockReactionStore = new Map<string, PlaceReactionType>();

export async function consumePublicWriteRateLimit(
  env: PublicWriteBindings,
  policyName: RateLimitPolicyName,
  actor: WorkerPublicWriteActor,
) {
  return (
    (await withExistingOrNewWorkerDatabaseConnection(env, () =>
      consumeWorkerPersistentRateLimit(env, policyName, actor),
    )) ?? consumeWorkerRateLimit(policyName, actor)
  );
}

function getTurnstileToken(body: unknown) {
  if (!body || typeof body !== "object") {
    return "";
  }

  const value = (body as Record<string, unknown>).turnstileToken;

  return typeof value === "string" ? value.trim() : "";
}

export function isLocalTurnstileBypassAllowed(request: Request) {
  const hostname = new URL(request.url).hostname;

  return hostname === "localhost" || hostname === "127.0.0.1";
}

async function verifyTurnstileForPublicWrite(
  env: PublicWriteBindings,
  request: Request,
  token: string,
) {
  const canUseLocalBypass = isLocalTurnstileBypassAllowed(request);
  const bypassToken = env.TURNSTILE_BYPASS_TOKEN?.trim();

  if (
    canUseLocalBypass &&
    (!getPublicTurnstileSiteKey(env) ||
      !env.TURNSTILE_SECRET_KEY ||
      (Boolean(bypassToken) && token === bypassToken))
  ) {
    return { ok: true as const };
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    return {
      ok: false as const,
      status: 503 as const,
      message: "보안 확인 설정이 필요합니다. 잠시 후 다시 시도해주세요.",
    };
  }

  if (!token) {
    return {
      ok: false as const,
      status: 400 as const,
      message: "보안 확인을 완료해주세요.",
    };
  }

  const formData = new FormData();
  formData.set("secret", env.TURNSTILE_SECRET_KEY);
  formData.set("response", token);

  const remoteIp = request.headers.get("CF-Connecting-IP");
  if (remoteIp) {
    formData.set("remoteip", remoteIp);
  }

  try {
    const response = await fetchWithTimeout(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: formData,
      },
      5_000,
    );
    const result = (await response.json().catch(() => null)) as
      | { success?: boolean; "error-codes"?: string[] }
      | null;

    if (response.ok && result?.success === true) {
      return { ok: true as const };
    }
  } catch (error) {
    console.error("Failed to verify Turnstile token.", {
      ...describeErrorForLog(error),
    });
  }

  return {
    ok: false as const,
    status: 403 as const,
    message: "보안 확인에 실패했습니다. 새로고침 후 다시 시도해주세요.",
  };
}

/**
 * 공개 쓰기의 관문. 순서는 actor → 요청 제한 → 입력 검증 → 보안 확인 → 서비스다.
 * 잘못된 입력도 요청 제한에 계산되어야 하므로 검증 결과는 제한을 센 뒤에 본다.
 */
export async function handlePublicWrite<TSchema extends z.ZodType>(
  c: Context<{ Bindings: PublicWriteBindings; Variables: PublicWriteVariables }>,
  options: {
    policy: RateLimitPolicyName;
    schema: TSchema;
    tooFastMessage: string;
    invalidMessage: string;
  },
  submit: (input: z.output<TSchema>, actor: WorkerPublicWriteActor) => Promise<object>,
) {
  const body = await c.req.json().catch(() => null);
  const parsed = options.schema.safeParse(body);
  const actor = getWorkerPublicWriteActor(
    c.req.raw,
    (await getSessionFromRequest(c.req.raw, c.env))?.user ?? null,
    { env: c.env },
  );
  const rateLimit = await consumePublicWriteRateLimit(c.env, options.policy, actor);
  const respond = (response: Response) =>
    applyWorkerWriteHeaders(response, c.req.raw, actor, rateLimit);

  if (!rateLimit.ok) {
    return respond(
      c.json(
        { ok: false, message: options.tooFastMessage, retryAfterMs: rateLimit.retryAfterMs },
        429,
      ),
    );
  }

  if (!parsed.success) {
    return respond(
      c.json(
        { ok: false, message: options.invalidMessage, error: parsed.error.flatten() },
        400,
      ),
    );
  }

  const turnstile = await verifyTurnstileForPublicWrite(c.env, c.req.raw, getTurnstileToken(body));

  if (!turnstile.ok) {
    return respond(c.json({ ok: false, message: turnstile.message }, turnstile.status));
  }

  // DB/mock/미설정 선택과 도메인 규칙은 서비스가 맡는다. 실패는 DomainError로 던져 envelope가 된다.
  return respond(c.json(await submit(parsed.data, actor)));
}

export function getMockPublicWriteComments(
  placeId: string,
  visitorId: string | null,
) {
  return (mockCommentStore.get(placeId) ?? []).map((comment) => ({
    id: comment.id,
    authorLabel: comment.authorLabel,
    body: comment.body,
    createdAt: comment.createdAt,
    canDelete: Boolean(visitorId && comment.ownerVisitorId === visitorId),
  }));
}

export function getWorkerReactionActorKey(
  placeId: string,
  actor: WorkerPublicWriteActor,
) {
  return `${placeId}:${actor.user?.id ?? actor.visitorId ?? actor.key}`;
}

export function getWorkerPlaceReactionRateLimitActor(
  placeId: string,
  actor: WorkerPublicWriteActor,
): WorkerPublicWriteActor {
  return {
    ...actor,
    key: `${actor.key}:place:${placeId}`,
  };
}

export function getMockReactionSummary(
  placeId: string,
  actor: WorkerPublicWriteActor,
) {
  const actorKey = getWorkerReactionActorKey(placeId, actor);
  let likeCount = 0;
  let dislikeCount = 0;

  for (const [key, reaction] of mockReactionStore) {
    if (!key.startsWith(`${placeId}:`)) {
      continue;
    }

    if (reaction === "like") {
      likeCount += 1;
    } else {
      dislikeCount += 1;
    }
  }

  return {
    dislikeCount,
    likeCount,
    viewerReaction: mockReactionStore.get(actorKey) ?? null,
  };
}

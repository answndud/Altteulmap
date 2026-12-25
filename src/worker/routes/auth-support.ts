import type { AssetFetcher } from "@/worker/http/bindings";
import {
  applyRateLimitHeaders,
  AUTH_IP_LIMITS,
  consumeRateLimit,
  consumeRateLimitPolicy,
  RATE_LIMIT_POLICIES,
  type RateLimitPolicyName,
  type RateLimitResult,
} from "@/lib/rate-limit";
import {
  ACCOUNT_LIMIT_MULTIPLIER,
  consumeWorkerPersistentRateLimit,
} from "@/worker/abuse/rate-limit-repository";

export type AuthBindings = {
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
  SITE_URL?: string;
  USE_MOCK_DATA?: string;
};

export type AuthRouteDependencies<TBindings extends AuthBindings> = {
  noStoreHeaders: Record<string, string>;
  runWorkerDatabaseRoute<T>(env: TBindings, load: () => Promise<T>): Promise<T>;
};

export async function consumeAuthRateLimit(
  env: AuthBindings,
  policyName: Extract<RateLimitPolicyName, "authLogin" | "authSignup">,
  request: Request,
  discriminator: string,
  runWorkerDatabaseRoute: <T>(env: AuthBindings, load: () => Promise<T>) => Promise<T>,
) {
  const ip = request.headers.get("CF-Connecting-IP")?.trim() || null;
  const actorKey = `${ip ?? "unknown"}:${discriminator}`.slice(0, 160);
  const actor = {
    user: null,
    visitorId: null,
    visitorCookieValue: null,
    key: actorKey,
    ip: null,
  };
  const policy = RATE_LIMIT_POLICIES[policyName];
  // 헤더가 없으면 IP를 알 수 없으므로, 모두를 한 버킷에 묶지 않고 IP 버킷을 건너뛴다.
  const ipBucket = ip
    ? { key: `ip:${ip}:${policyName}`, limit: AUTH_IP_LIMITS[policyName] }
    : null;
  const extraKeys: Array<{ key: string; limit: number; gated?: boolean }> = ipBucket ? [ipBucket] : [];

  // 로그인은 IP를 분산해도 같은 계정을 계속 시도할 수 없도록 계정 단위 버킷을 더한다.
  if (policyName === "authLogin") {
    extraKeys.push({
      key: `account:${discriminator}`,
      limit: policy.limit * ACCOUNT_LIMIT_MULTIPLIER,
      // 이미 거부된 시도가 계정 한도를 쓰면 다른 IP의 계정 주인까지 막힌다.
      gated: true,
    });
  }

  const persistent = await runWorkerDatabaseRoute(env, () =>
    consumeWorkerPersistentRateLimit(env, policyName, actor, { extraKeys }),
  );

  if (persistent) {
    return persistent;
  }

  const result = consumeRateLimitPolicy(policyName, actorKey);

  if (!ipBucket) {
    return result;
  }

  const ipResult = consumeRateLimit({ policyName, ...policy, ...ipBucket });

  return ipResult.ok ? result : ipResult;
}

export function applyAuthRateLimitHeaders(
  response: Response,
  rateLimit: RateLimitResult,
) {
  return applyRateLimitHeaders(response, rateLimit);
}

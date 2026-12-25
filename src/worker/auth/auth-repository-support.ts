import type { AppUserRole } from "@/features/auth/constants";
import {
  isWorkerDatabaseEnabled,
  type WorkerDatabaseBindings,
} from "@/worker/db";

export type WorkerAuthBindings = WorkerDatabaseBindings & {
  AUTH_ADMIN_PASSWORD?: string;
  AUTH_DEMO_PASSWORD?: string;
  AUTH_KAKAO_CLIENT_ID?: string;
  AUTH_KAKAO_CLIENT_SECRET?: string;
  AUTH_NAVER_CLIENT_ID?: string;
  AUTH_NAVER_CLIENT_SECRET?: string;
};

export type WorkerAuthUserRecord = {
  id: string;
  email: string;
  nickname: string | null;
  role: AppUserRole;
};

export type WorkerOAuthAccountSyncInput = {
  provider: "kakao" | "naver";
  providerAccountId: string;
  type: string;
  email: string;
  name?: string | null;
};

// mock 모드 전용 계정. 비밀번호는 env로만 받는다.
const mockAccounts = [
  {
    user: { id: "local-demo-user", email: "demo@altteulmap.local", nickname: "근처 주민", role: "user" },
    passwordEnv: "AUTH_DEMO_PASSWORD",
  },
  {
    user: { id: "local-admin-user", email: "admin@altteulmap.local", nickname: "운영자", role: "admin" },
    passwordEnv: "AUTH_ADMIN_PASSWORD",
  },
] as const;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function trimNickname(value: string | null | undefined, email: string) {
  const trimmed = value?.trim();

  if (trimmed) {
    return trimmed.slice(0, 60);
  }

  return normalizeEmail(email).split("@")[0]?.slice(0, 60) ?? "사용자";
}

/** 이메일과 env 비밀번호가 모두 맞는 mock 계정. 비밀번호가 설정되지 않았으면 없다. */
export function findMockUser(
  env: WorkerAuthBindings,
  email: string,
  password: string,
): WorkerAuthUserRecord | null {
  const normalizedEmail = normalizeEmail(email);
  const account = mockAccounts.find((item) => item.user.email === normalizedEmail);
  const configuredPassword = account ? env[account.passwordEnv] : undefined;

  return account && configuredPassword && password === configuredPassword
    ? account.user
    : null;
}

export function listWorkerSocialAuthProviders(env: WorkerAuthBindings) {
  const providers = [
    {
      id: "kakao" as const,
      label: "카카오",
      clientId: env.AUTH_KAKAO_CLIENT_ID,
      clientSecret: env.AUTH_KAKAO_CLIENT_SECRET,
    },
    {
      id: "naver" as const,
      label: "네이버",
      clientId: env.AUTH_NAVER_CLIENT_ID,
      clientSecret: env.AUTH_NAVER_CLIENT_SECRET,
    },
  ];

  return providers.map(({ id, label, clientId, clientSecret }) => ({
    id,
    label,
    enabled: Boolean(isWorkerDatabaseEnabled(env) && clientId && clientSecret),
  }));
}

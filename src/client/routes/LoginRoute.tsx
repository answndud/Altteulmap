import { Link, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useEffect, useState, useTransition } from "react";

import {
  createSignupHref,
  normalizeCallbackUrl,
} from "@/lib/auth-navigation";

const errorMessageMap: Record<string, string> = {
  CredentialsSignin: "이메일 또는 비밀번호가 맞지 않습니다.",
  DatabaseUnavailable:
    "서비스에 일시적으로 연결할 수 없습니다. 잠시 후 다시 시도해주세요.",
  CSRFCheck: "로그인 보안 확인에 실패했습니다. 다시 시도해주세요.",
  OAuthEmailRequired: "소셜 로그인 계정에서 이메일을 가져오지 못했습니다.",
  OAuthAccountSyncFailed:
    "소셜 로그인 계정을 로컬 사용자와 연결하지 못했습니다.",
  OAuthPasswordAccountExists:
    "이미 이메일·비밀번호로 가입된 계정입니다. 이메일과 비밀번호로 로그인해주세요.",
  OAuthSignin: "소셜 로그인 연결에 실패했습니다. 잠시 후 다시 시도해주세요.",
  OAuthCallback:
    "소셜 로그인 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해주세요.",
  default: "로그인 처리에 실패했습니다. 잠시 후 다시 시도해주세요.",
};

const NETWORK_ERROR_MESSAGE =
  "요청을 보내지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해주세요.";

type CredentialsCallbackResponse = {
  url?: string;
};

const loginSchema = z.object({
  email: z.string().email("올바른 이메일 주소를 입력해주세요."),
  password: z.string().min(1, "비밀번호를 입력해주세요."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function getInitialErrorMessage(error: string | null) {
  if (!error) {
    return "";
  }

  return errorMessageMap[error] ?? errorMessageMap.default;
}

type SocialProvider = { id: string; name: string; type: string };

function useSocialProviders() {
  const [providers, setProviders] = useState<SocialProvider[]>([]);

  useEffect(() => {
    let active = true;

    fetch("/api/auth/providers", { cache: "no-store" })
      .then(async (response) =>
        response.ok
          ? ((await response.json()) as Record<string, SocialProvider>)
          : {},
      )
      .then((payload) => {
        if (active) {
          setProviders(
            Object.values(payload).filter((provider) => provider.type === "oauth"),
          );
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  return providers;
}

export function LoginRoute() {
  const [searchParams] = useSearchParams();
  const callbackUrl = normalizeCallbackUrl(searchParams.get("callbackUrl"));
  const signupHref = createSignupHref(callbackUrl);
  const socialProviders = useSocialProviders();
  const [message, setMessage] = useState(
    getInitialErrorMessage(searchParams.get("error")),
  );
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const email = watch("email");
  const password = watch("password");
  const canSubmit = email.trim().length > 0 && password.length > 0;

  async function onSubmit(values: LoginFormValues) {
    startTransition(async () => {
      setMessage("");
      try {
        const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
        const csrfPayload = (await csrfResponse.json().catch(() => null)) as
          | { csrfToken?: string }
          | null;
        if (!csrfResponse.ok || !csrfPayload?.csrfToken) {
          setMessage("로그인 보안 확인을 준비하지 못했습니다. 다시 시도해주세요.");
          return;
        }
        const body = new URLSearchParams({
          csrfToken: csrfPayload.csrfToken,
          email: values.email,
          password: values.password,
          callbackUrl,
          json: "true",
        });
        const response = await fetch("/api/auth/callback/credentials", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        });
        const result =
          (await response
            .json()
            .catch(() => null)) as CredentialsCallbackResponse | null;
        if (!response.ok) {
          const errorUrl = result?.url
            ? new URL(result.url, window.location.origin)
            : null;
          const error = errorUrl?.searchParams.get("error");
          setMessage(errorMessageMap[error ?? ""] ?? errorMessageMap.default);
          return;
        }
        window.location.assign(result?.url ?? callbackUrl);
      } catch {
        setMessage(NETWORK_ERROR_MESSAGE);
      }
    });
  }

  return (
    <main className="bg-[var(--altteul-bg-canvas)] px-4 py-6 sm:px-6 sm:py-8">
      <section className="mx-auto flex min-h-[calc(100dvh-7rem)] max-w-[26rem] flex-col justify-center">
        <form onSubmit={handleSubmit(onSubmit)} data-testid="login-form"
          className="altteulmap-panel p-5 sm:p-6"
        >
          <div className="grid gap-5">
            <div className="grid gap-1.5">
              <p className="altteulmap-section-kicker">계정</p>
              <h1 className="text-2xl font-semibold text-[var(--altteul-text-strong)]">
                로그인
              </h1>
              <p className="text-sm text-[var(--altteul-text-tertiary)]">
                저장한 장소와 북마크를 이어서 봅니다.
              </p>
            </div>

            <section className="grid gap-3">
              <label className="grid gap-2 text-sm text-[var(--altteul-text-secondary)]">
                이메일
                <input
                  type="email"
                  disabled={isPending}
                  data-testid="login-email"
                  aria-invalid={Boolean(errors.email)}
                  className="altteulmap-input px-4 py-3.5 text-[var(--altteul-text-primary)]"
                  placeholder="이메일 주소"
                  autoComplete="email"
                  {...register("email")}
                />
              </label>
              {errors.email ? (
                <p className="text-xs text-[var(--altteul-danger-text)]" role="alert">
                  {errors.email.message}
                </p>
              ) : null}

              <label className="grid gap-2 text-sm text-[var(--altteul-text-secondary)]">
                비밀번호
                <input
                  type="password"
                  disabled={isPending}
                  data-testid="login-password"
                  aria-invalid={Boolean(errors.password)}
                  className="altteulmap-input px-4 py-3.5 text-[var(--altteul-text-primary)]"
                  placeholder="비밀번호"
                  autoComplete="current-password"
                  {...register("password")}
                />
              </label>
              {errors.password ? (
                <p className="text-xs text-[var(--altteul-danger-text)]" role="alert">
                  {errors.password.message}
                </p>
              ) : null}
            </section>

            {message ? (
              <div className="rounded-[1rem] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {message}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isPending || !canSubmit}
              data-testid="login-submit"
              className="altteulmap-accent-solid altteulmap-button whitespace-nowrap px-5 py-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPending ? "로그인 중..." : "로그인"}
            </button>

            {socialProviders.length > 0 ? (
              <div className="grid gap-2">
                {socialProviders.map((provider) => (
                  <a
                    key={provider.id}
                    href={`/api/auth/signin/${provider.id}?${new URLSearchParams({ callbackUrl })}`}
                    className="altteulmap-button border border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] px-5 py-3 text-center text-sm font-medium text-[var(--altteul-text-secondary)]"
                  >
                    {provider.name}로 로그인
                  </a>
                ))}
              </div>
            ) : null}

            <div className="grid gap-2 rounded-2xl border border-[var(--altteul-surface-border)] bg-[var(--altteul-bg-subtle)] px-4 py-3 text-xs leading-5 text-[var(--altteul-text-tertiary)]">
              <p>로그인 후 저장한 장소와 운영자 권한을 계정에 맞게 이용할 수 있습니다.</p>
            </div>

            <div className="flex items-center justify-center border-t border-[var(--altteul-surface-border)] pt-4 text-sm text-[var(--altteul-text-tertiary)]">
              <Link
                to={signupHref}
                className="font-medium text-[var(--altteul-text-secondary)] transition hover:text-[var(--altteul-text-strong)]"
              >
                회원가입
              </Link>
            </div>
          </div>
        </form>
      </section>
    </main>
  );
}

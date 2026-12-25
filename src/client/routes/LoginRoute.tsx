import { Link, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useState, useTransition } from "react";

import { Screen, ScreenHeading } from "@/client/components/Screen";
import { SocialLoginButtons } from "@/client/components/SocialLoginButtons";
import { FormError, FormField } from "@/components/form-feedback";
import {
  createSignupHref,
  normalizeCallbackUrl,
} from "@/lib/auth-navigation";

const errorMessageMap: Record<string, string> = {
  CredentialsSignin: "이메일 또는 비밀번호가 맞지 않습니다.",
  DatabaseUnavailable:
    "서비스에 일시적으로 연결할 수 없습니다. 잠시 후 다시 시도해주세요.",
  CSRFCheck: "로그인 보안 확인에 실패했습니다. 다시 시도해주세요.",
  OAuthEmailRequired:
    "이메일을 확인할 수 없는 계정입니다. 이메일 제공에 동의하거나 이메일로 로그인해 주세요.",
  OAuthAccountSyncFailed:
    "계정을 연결하지 못했습니다. 잠시 후 다시 시도해주세요.",
  OAuthPasswordAccountExists:
    "이미 이메일·비밀번호로 가입한 계정입니다. 이메일과 비밀번호로 로그인해 주세요.",
  OAuthSignin: "지금은 이 방법으로 로그인할 수 없습니다. 이메일로 로그인해 주세요.",
  OAuthCallback:
    "카카오·네이버 로그인을 마치지 못했습니다. 다시 시도해 주세요.",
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

export function LoginRoute() {
  const [searchParams] = useSearchParams();
  const callbackUrl = normalizeCallbackUrl(searchParams.get("callbackUrl"));
  const signupHref = createSignupHref(callbackUrl);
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
    <Screen width="form">
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        data-testid="login-form"
        className="grid gap-5 md:mt-6"
      >
        <ScreenHeading title="로그인">저장한 가게를 어디서든 이어서 봅니다.</ScreenHeading>
        <FormField label="이메일" error={errors.email?.message}>
          {(field) => (
            <input
              {...field}
              type="email"
              disabled={isPending}
              data-testid="login-email"
              autoComplete="email"
              {...register("email")}
            />
          )}
        </FormField>
        <FormField label="비밀번호" error={errors.password?.message}>
          {(field) => (
            <input
              {...field}
              type="password"
              disabled={isPending}
              data-testid="login-password"
              autoComplete="current-password"
              {...register("password")}
            />
          )}
        </FormField>
        {message ? <FormError>{message}</FormError> : null}
        <button
          type="submit"
          disabled={isPending || !canSubmit}
          data-testid="login-submit"
          className="altteulmap-button altteulmap-accent-solid min-h-12 px-5 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "로그인하는 중" : "로그인"}
        </button>
      </form>
      <SocialLoginButtons callbackUrl={callbackUrl} />
      <p className="mt-5 flex items-center gap-2 border-t border-[var(--altteul-surface-border)] pt-3 text-sm text-[var(--altteul-text-secondary)]">
        처음이신가요?
        <Link
          to={signupHref}
          className="flex min-h-11 items-center font-semibold text-[var(--altteul-primary-text)] hover:underline"
        >
          회원가입
        </Link>
      </p>
    </Screen>
  );
}

import { Link, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Screen, ScreenHeading } from "@/client/components/Screen";
import { SocialLoginButtons } from "@/client/components/SocialLoginButtons";
import { FormError, FormField } from "@/components/form-feedback";
import {
  createLoginHref,
  normalizeCallbackUrl,
} from "@/lib/auth-navigation";

type SignupActionResponse = {
  ok: boolean;
  message: string;
};

type CredentialsCallbackResponse = {
  url?: string;
};

const signupSchema = z
  .object({
    nickname: z.string().trim().min(1, "닉네임을 입력해주세요."),
    email: z.string().email("올바른 이메일 주소를 입력해주세요."),
    password: z.string().min(8, "비밀번호는 8자 이상이어야 합니다."),
    passwordConfirm: z.string().min(8, "비밀번호 확인을 입력해주세요."),
  })
  .refine((values) => values.password === values.passwordConfirm, {
    message: "비밀번호 확인이 일치하지 않습니다.",
    path: ["passwordConfirm"],
  });

type SignupFormValues = z.infer<typeof signupSchema>;

export function SignupRoute() {
  const [searchParams] = useSearchParams();
  const callbackUrl = normalizeCallbackUrl(searchParams.get("callbackUrl"));
  const loginHref = createLoginHref(callbackUrl);
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    mode: "onChange",
    defaultValues: {
      nickname: "",
      email: "",
      password: "",
      passwordConfirm: "",
    },
  });
  const values = watch();
  const canSubmit =
    values.email.trim().length > 0 &&
    values.nickname.trim().length > 0 &&
    values.password.length >= 8 &&
    values.passwordConfirm.length >= 8;

  async function onSubmit(formValues: SignupFormValues) {
    startTransition(async () => {
      setMessage("");
      let registered = false;

      try {
        const response = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: formValues.email,
            nickname: formValues.nickname,
            password: formValues.password,
          }),
        });
        const result =
          (await response
            .json()
            .catch(() => null)) as SignupActionResponse | null;

        if (!response.ok || !result?.ok) {
          setMessage(
            result?.message ??
              "회원가입 처리에 실패했습니다. 잠시 후 다시 시도해주세요.",
          );
          return;
        }

        registered = true;
        const loginBody = new URLSearchParams({
          email: formValues.email,
          password: formValues.password,
          callbackUrl,
          json: "true",
        });
        const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
        const csrfPayload = (await csrfResponse.json().catch(() => null)) as
          | { csrfToken?: string }
          | null;
        if (!csrfResponse.ok || !csrfPayload?.csrfToken) {
          setMessage("회원가입은 완료됐지만 자동 로그인 보안 확인을 준비하지 못했습니다.");
          return;
        }
        loginBody.set("csrfToken", csrfPayload.csrfToken);
        const loginResponse = await fetch("/api/auth/callback/credentials", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: loginBody,
        });
        const loginResult =
          (await loginResponse
            .json()
            .catch(() => null)) as CredentialsCallbackResponse | null;

        if (!loginResponse.ok) {
          setMessage(
            "회원가입은 완료됐지만 자동 로그인에 실패했습니다. 로그인 화면에서 다시 시도해주세요.",
          );
          return;
        }

        window.location.assign(loginResult?.url ?? callbackUrl);
      } catch {
        setMessage(
          registered
            ? "회원가입은 완료됐지만 자동 로그인에 실패했습니다. 로그인 화면에서 다시 시도해주세요."
            : "요청을 보내지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해주세요.",
        );
      }
    });
  }

  return (
    <Screen width="form">
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        data-testid="signup-form"
        className="grid gap-5 md:mt-6"
      >
        <ScreenHeading title="회원가입">가게를 저장해 두고 가격을 다시 볼 수 있습니다.</ScreenHeading>
        <FormField label="닉네임" error={errors.nickname?.message}>
          {(field) => (
            <input
              {...field}
              type="text"
              disabled={isPending}
              data-testid="signup-nickname"
              autoComplete="nickname"
              {...register("nickname")}
            />
          )}
        </FormField>
        <FormField label="이메일" error={errors.email?.message}>
          {(field) => (
            <input
              {...field}
              type="email"
              disabled={isPending}
              data-testid="signup-email"
              autoComplete="email"
              {...register("email")}
            />
          )}
        </FormField>
        <FormField label="비밀번호" hint="8자 이상" error={errors.password?.message}>
          {(field) => (
            <input
              {...field}
              type="password"
              disabled={isPending}
              data-testid="signup-password"
              autoComplete="new-password"
              {...register("password")}
            />
          )}
        </FormField>
        <FormField label="비밀번호 확인" error={errors.passwordConfirm?.message}>
          {(field) => (
            <input
              {...field}
              type="password"
              disabled={isPending}
              data-testid="signup-password-confirm"
              autoComplete="new-password"
              {...register("passwordConfirm")}
            />
          )}
        </FormField>
        {message ? <FormError testId="signup-message">{message}</FormError> : null}
        <button
          type="submit"
          disabled={isPending || !canSubmit}
          data-testid="signup-submit"
          className="altteulmap-button altteulmap-accent-solid min-h-12 px-5 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "가입하는 중" : "회원가입"}
        </button>
      </form>
      <SocialLoginButtons callbackUrl={callbackUrl} />
      <p className="mt-5 flex items-center gap-2 border-t border-[var(--altteul-surface-border)] pt-3 text-sm text-[var(--altteul-text-secondary)]">
        이미 가입하셨나요?
        <Link
          to={loginHref}
          className="flex min-h-11 items-center font-semibold text-[var(--altteul-primary-text)] hover:underline"
        >
          로그인
        </Link>
      </p>
    </Screen>
  );
}

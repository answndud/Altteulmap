type CredentialsFields = {
  email: string;
  password: string;
  callbackUrl: string;
};

/**
 * CSRF 토큰을 받아 이메일·비밀번호로 로그인한다.
 * 토큰을 준비하지 못하면 null이고, 네트워크 오류는 그대로 던진다.
 */
export async function submitCredentialsLogin(fields: CredentialsFields) {
  const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
  const csrfPayload = (await csrfResponse.json().catch(() => null)) as
    | { csrfToken?: string }
    | null;

  if (!csrfResponse.ok || !csrfPayload?.csrfToken) {
    return null;
  }

  const response = await fetch("/api/auth/callback/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      csrfToken: csrfPayload.csrfToken,
      ...fields,
      json: "true",
    }),
  });
  const result = (await response.json().catch(() => null)) as { url?: string } | null;

  return { response, url: result?.url };
}

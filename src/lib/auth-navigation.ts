import { normalizeSameOriginPath } from "@/lib/callback-url";

export function normalizeCallbackUrl(
  value: string | null | undefined,
  fallback = "/",
) {
  return normalizeSameOriginPath(value, { fallback });
}

function createAuthEntryHref(pathname: "/login" | "/signup", callbackUrl: string) {
  const safeCallbackUrl = normalizeCallbackUrl(callbackUrl);
  const params = new URLSearchParams({
    callbackUrl: safeCallbackUrl,
  });

  return `${pathname}?${params.toString()}`;
}

export function createLoginHref(callbackUrl: string) {
  return createAuthEntryHref("/login", callbackUrl);
}

export function createCurrentLoginHref() {
  const callbackUrl =
    typeof window === "undefined"
      ? "/"
      : `${window.location.pathname}${window.location.search}`;

  return createLoginHref(callbackUrl);
}

export function createSignupHref(callbackUrl: string) {
  return createAuthEntryHref("/signup", callbackUrl);
}

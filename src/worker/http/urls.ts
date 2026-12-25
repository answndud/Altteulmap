import { normalizeSameOriginPath } from "@/lib/callback-url";

export function getOrigin(request: Request, siteUrl?: string) {
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // Fall through to the request origin.
    }
  }

  return new URL(request.url).origin;
}

export function normalizeCallbackUrl(
  value: string | null | undefined,
  origin?: string,
) {
  return normalizeSameOriginPath(value, { origin });
}

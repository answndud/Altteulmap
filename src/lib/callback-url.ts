// 호출자가 origin을 모를 때 상대 경로를 해석하기 위한 가상 출처.
const PLACEHOLDER_ORIGIN = "https://callback.invalid";

/**
 * 로그인 후 이동할 주소는 항상 같은 출처의 `pathname+search+hash`다.
 * 브라우저와 같은 URL 파서로 해석한 결과를 검사하므로 `\`, 탭·개행처럼
 * 파서가 바꾸거나 버리는 문자도 해석 뒤의 값으로 판정한다.
 */
export function normalizeSameOriginPath(
  value: string | null | undefined,
  { origin, fallback = "/" }: { origin?: string; fallback?: string } = {},
) {
  // origin이 없으면 절대 URL을 비교할 대상이 없으므로 `/`로 시작하는 값만 받는다.
  if (!value || (!origin && !value.startsWith("/"))) {
    return fallback;
  }

  try {
    const base = new URL(origin ?? PLACEHOLDER_ORIGIN);
    const url = new URL(value, base);

    // `/.//host`는 같은 출처로 해석되지만 pathname이 `//host`라 다시 쓰면 외부 주소가 된다.
    if (
      url.origin !== base.origin ||
      url.pathname.startsWith("//") ||
      url.pathname === "/login" ||
      url.pathname === "/signup"
    ) {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

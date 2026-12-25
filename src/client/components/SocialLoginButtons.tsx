import { useEffect, useState } from "react";

const SOCIAL_PROVIDERS = [
  { id: "kakao", label: "카카오 로그인" },
  { id: "naver", label: "네이버 로그인" },
] as const;

type SocialProviderId = (typeof SOCIAL_PROVIDERS)[number]["id"];

/** 서버에 설정된 로그인만 돌려준다. 확인하지 못하면 버튼을 보이지 않는다. */
function useEnabledProviders() {
  const [enabledIds, setEnabledIds] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/auth/providers", { signal: controller.signal })
      .then(async (response) =>
        response.ok ? Object.keys((await response.json()) as object) : [],
      )
      .then(setEnabledIds)
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  return SOCIAL_PROVIDERS.filter(({ id }) => enabledIds.includes(id));
}

function ProviderSymbol({ id }: { id: SocialProviderId }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[1.125rem] w-[1.125rem] shrink-0"
    >
      {id === "kakao" ? (
        <path
          fill="#000"
          d="M9 1.5c-4.6 0-8.25 2.9-8.25 6.45 0 2.3 1.53 4.32 3.83 5.46l-.78 2.87c-.07.26.22.46.44.31l3.42-2.27c.44.06.88.09 1.34.09 4.6 0 8.25-2.9 8.25-6.46C17.25 4.4 13.6 1.5 9 1.5Z"
        />
      ) : (
        <path
          fill="#03c75a"
          d="M11.6 9.6 6.2 1.8H1.8v14.4h4.7V8.4l5.4 7.8h4.3V1.8h-4.6z"
        />
      )}
    </svg>
  );
}

/** 카카오·네이버 로그인. 다른 사이트로 옮겨 가는 동작이라 버튼이 아니라 링크로 둔다. */
export function SocialLoginButtons({ callbackUrl }: { callbackUrl: string }) {
  const providers = useEnabledProviders();

  if (providers.length === 0) {
    return null;
  }

  return (
    <div data-testid="social-login" className="mt-5 grid gap-2.5">
      <p className="flex items-center gap-3 text-sm text-[var(--altteul-text-secondary)] before:h-px before:flex-1 before:bg-[var(--altteul-surface-border)] after:h-px after:flex-1 after:bg-[var(--altteul-surface-border)]">
        또는
      </p>
      {providers.map(({ id, label }) => (
        <a
          key={id}
          href={`/api/auth/signin/${id}?${new URLSearchParams({ callbackUrl }).toString()}`}
          data-testid={`social-login-${id}`}
          className={`altteulmap-social-button altteulmap-social-button--${id}`}
        >
          <ProviderSymbol id={id} />
          {label}
        </a>
      ))}
    </div>
  );
}

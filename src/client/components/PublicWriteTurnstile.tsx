import { useEffect, useRef, useState } from "react";

type PublicConfigResponse = {
  turnstileSiteKey?: string;
};

type TurnstileWidgetId = string;

type TurnstileApi = {
  render(
    container: HTMLElement,
    options: {
      callback(token: string): void;
      "error-callback"(): void;
      "expired-callback"(): void;
      sitekey: string;
      size: "compact" | "normal";
    },
  ): TurnstileWidgetId;
  remove(widgetId: TurnstileWidgetId): void;
  reset(widgetId: TurnstileWidgetId): void;
};

type TurnstileWindow = Window & {
  turnstile?: TurnstileApi;
};

type PublicWriteTurnstileProps = {
  disabled: boolean;
  onRequiredChange(required: boolean): void;
  onTokenChange(token: string): void;
  resetSignal: number;
  testId: string;
};

const TURNSTILE_NORMAL_WIDTH = 300;

let publicConfigPromise: Promise<PublicConfigResponse> | null = null;
let turnstileScriptPromise: Promise<void> | null = null;

function loadPublicConfig() {
  publicConfigPromise ??= fetch("/api/config/public", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error("Public config request failed.");
      }

      return (await response.json()) as PublicConfigResponse;
    })
    .catch(() => {
      // 실패는 캐시하지 않아 다음에 화면을 열면 다시 시도한다.
      publicConfigPromise = null;
      return {};
    });

  return publicConfigPromise;
}

function loadTurnstileScript() {
  const turnstileWindow = window as TurnstileWindow;

  if (turnstileWindow.turnstile) {
    return Promise.resolve();
  }

  turnstileScriptPromise ??= new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    );

    const fail = (script: HTMLScriptElement) => {
      script.remove();
      turnstileScriptPromise = null;
      reject(new Error("Turnstile script failed."));
    };

    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(), { once: true });
      existingScript.addEventListener("error", () => fail(existingScript), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => fail(script), { once: true });
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function PublicWriteTurnstile({
  disabled,
  onRequiredChange,
  onTokenChange,
  resetSignal,
  testId,
}: PublicWriteTurnstileProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<TurnstileWidgetId | null>(null);
  const [siteKey, setSiteKey] = useState("");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isMounted = true;

    loadPublicConfig().then((config) => {
      if (!isMounted) {
        return;
      }

      const nextSiteKey = config.turnstileSiteKey?.trim() ?? "";
      setSiteKey(nextSiteKey);
      onRequiredChange(Boolean(nextSiteKey));
      setHasError(false);
    });

    return () => {
      isMounted = false;
    };
  }, [onRequiredChange]);

  useEffect(() => {
    if (!siteKey || !containerRef.current || disabled) {
      return;
    }

    let isMounted = true;

    loadTurnstileScript()
      .then(() => {
        const turnstile = (window as TurnstileWindow).turnstile;

        if (!isMounted || !turnstile || !containerRef.current || widgetIdRef.current) {
          return;
        }

        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          // 기본 위젯은 폭 300px이 필요하다. 그보다 좁은 칸에서는 잘리지 않게 작은 모양을 쓴다.
          size: containerRef.current.clientWidth < TURNSTILE_NORMAL_WIDTH ? "compact" : "normal",
          callback: (token) => {
            onTokenChange(token);
            setHasError(false);
          },
          "expired-callback": () => {
            onTokenChange("");
            setHasError(false);
          },
          "error-callback": () => {
            onTokenChange("");
            setHasError(true);
          },
        });
      })
      .catch(() => {
        if (isMounted) {
          onTokenChange("");
          setHasError(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [disabled, onTokenChange, siteKey]);

  useEffect(() => {
    const widgetId = widgetIdRef.current;
    const turnstile = (window as TurnstileWindow).turnstile;

    if (!widgetId || !turnstile) {
      return;
    }

    turnstile.reset(widgetId);
    onTokenChange("");
    setHasError(false);
  }, [onTokenChange, resetSignal]);

  useEffect(() => {
    return () => {
      const widgetId = widgetIdRef.current;
      const turnstile = (window as TurnstileWindow).turnstile;

      if (widgetId && turnstile) {
        turnstile.remove(widgetId);
        widgetIdRef.current = null;
      }
    };
  }, []);

  if (!siteKey) {
    return null;
  }

  return (
    <div className="grid gap-2" data-testid={testId}>
      <div ref={containerRef} className={disabled ? "pointer-events-none opacity-60" : ""} />
      {hasError ? (
        <p className="text-sm leading-6 text-[var(--altteul-danger-text)]">
          보안 확인을 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해주세요.
        </p>
      ) : (
        <p className="text-sm text-[var(--altteul-text-secondary)]">
          자동 제출 방지를 위해 보안 확인을 완료해주세요.
        </p>
      )}
    </div>
  );
}

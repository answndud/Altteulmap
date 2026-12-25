import { useEffect } from "react";

const SHARE_SOURCES = ["detail", "detail_sheet", "list", "trending"];
/** 서버가 방문을 30분 버킷으로 합치므로 그 안의 같은 경로는 다시 보내지 않는다. */
const RESEND_AFTER_MS = 30 * 60 * 1000;
const MAP_WAIT_LIMIT_MS = 5000;

// 화면이 쿼리를 고쳐 쓰기 전에, 처음 들어온 주소를 잡아 둔다.
const entrySearch = typeof window === "undefined" ? "" : window.location.search;
const sentAt = new Map<string, number>();
let isEntry = true;
let stopped = false;

function entryShare(): Record<string, string> {
  const params = new URLSearchParams(entrySearch);

  if (params.get("ref") !== "share") {
    return {};
  }

  const source = params.get("source");

  return source && SHARE_SOURCES.includes(source)
    ? { ref: "share", source }
    : { ref: "share" };
}

function whenIdle(run: () => void) {
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(run, { timeout: 2000 });
  } else {
    setTimeout(run, 1000);
  }
}

/** 지도 화면에서는 첫 지도 응답 뒤에 보내 지도 요청과 겹치지 않게 한다. */
function afterFirstMapResponse(run: () => void) {
  let done = false;
  const finish = () => {
    if (!done) {
      done = true;
      observer.disconnect();
      whenIdle(run);
    }
  };
  const observer = new PerformanceObserver((list) => {
    if (list.getEntries().some((entry) => entry.name.includes("/api/places/map"))) {
      finish();
    }
  });

  observer.observe({ type: "resource", buffered: true });
  setTimeout(finish, MAP_WAIT_LIMIT_MS);
}

function send(body: Record<string, string>) {
  if (stopped) {
    return;
  }

  void fetch("/api/telemetry/visit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  })
    .then((response) => {
      stopped ||= response.status === 429;
    })
    .catch(() => undefined);
}

export function useVisitTracking(pathname: string) {
  useEffect(() => {
    const now = Date.now();

    // 모듈에 남긴 기록이라 StrictMode의 이중 effect에도 한 번만 보낸다.
    if (now - (sentAt.get(pathname) ?? -RESEND_AFTER_MS) < RESEND_AFTER_MS) {
      return;
    }

    sentAt.set(pathname, now);
    const body = {
      path: pathname.slice(0, 160),
      scope: pathname === "/admin" || pathname.startsWith("/admin/") ? "admin" : "public",
      ...(isEntry ? entryShare() : {}),
    };
    isEntry = false;
    const run = () => send(body);

    if (pathname === "/" || pathname === "/map") {
      afterFirstMapResponse(run);
    } else {
      whenIdle(run);
    }
  }, [pathname]);
}

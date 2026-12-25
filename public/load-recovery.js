// 배포 직후 몇 초 동안은 HTML과 /assets 파일을 서로 다른 버전이 줄 수 있다.
// 그때는 없는 파일 대신 HTML이 와서 화면이 깨지므로, 새 버전이 퍼질 시간을 두고 한 번만 새로고침한다.
// JS 번들 자체를 못 받는 경우도 다뤄야 해서 번들 밖에 둔다.
(() => {
  const STORAGE_KEY = "altteulmap:load-recovery-at";
  const RELOAD_DELAY_MS = 2_000;
  const RETRY_AFTER_MS = 5 * 60_000;

  function recover(source) {
    // 글꼴은 없어도 시스템 글꼴로 보인다. 오프라인에서 새로고침하면 보던 화면까지 사라진다.
    if (source.includes("/assets/fonts-") || !navigator.onLine) {
      return;
    }

    try {
      const last = Number(sessionStorage.getItem(STORAGE_KEY));

      if (Date.now() - last < RETRY_AFTER_MS) {
        return;
      }

      sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {
      // 횟수를 기억할 수 없으면 무한 새로고침이 될 수 있다.
      return;
    }

    setTimeout(() => location.reload(), RELOAD_DELAY_MS);
  }

  addEventListener(
    "error",
    ({ target }) => {
      const url =
        target instanceof HTMLLinkElement
          ? target.href
          : target instanceof HTMLScriptElement
            ? target.src
            : "";

      if (url.startsWith(`${location.origin}/assets/`)) {
        recover(url);
      }
    },
    true,
  );

  // 화면을 연 뒤에 필요한 chunk를 못 받은 경우. Vite가 알려 준다.
  addEventListener("vite:preloadError", ({ payload }) => {
    recover(String(payload?.message));
  });
})();

import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";

import { RouteErrorBoundary } from "@/client/components/RouteErrorBoundary";

import { useSession } from "@/client/lib/useSession";
import { useVisitTracking } from "@/client/lib/useVisitTracking";
import { BookmarksRoute } from "@/client/routes/BookmarksRoute";
import { MapRoute } from "@/client/routes/MapRoute";
import { LoginRoute } from "@/client/routes/LoginRoute";
import { PlaceDetailRoute } from "@/client/routes/PlaceDetailRoute";
import { ReportRoute } from "@/client/routes/ReportRoute";
import { SignupRoute } from "@/client/routes/SignupRoute";
import { NotFoundRoute } from "@/client/routes/NotFoundRoute";
import { SubmitRoute } from "@/client/routes/SubmitRoute";
import { AdminRoutes } from "@/client/routes/admin/AdminRoutes";

const navItems = [
  { href: "/", label: "지도" },
  { href: "/submit", label: "장소 제보" },
  { href: "/bookmarks", label: "저장한 장소" },
];

function Shell({ children }: { children: React.ReactNode }) {
  const { clearSession, sessionUnknown, sessionUser } = useSession();
  const { pathname } = useLocation();
  useVisitTracking(pathname);

  async function signOut() {
    await fetch("/api/auth/signout", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        callbackUrl: "/",
        json: "true",
      }),
    }).catch(() => null);

    clearSession();
    window.location.assign("/");
  }

  return (
    <div className="min-h-dvh bg-[var(--altteul-bg-canvas)] text-[var(--altteul-text-primary)]">
      <header className="border-b border-[var(--altteul-surface-border)] bg-[var(--altteul-bg-surface)]/95 px-4 py-3">
        <div className="mx-auto flex max-w-[96rem] flex-wrap items-center justify-between gap-3">
          <Link to="/" className="text-base font-bold text-[var(--altteul-text-strong)]">
            알뜰맵
          </Link>
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                className={({ isActive }) =>
                  [
                    "rounded-[0.7rem] px-3 py-2 font-medium transition",
                    isActive
                      ? "bg-[var(--altteul-primary)] text-white"
                      : "text-[var(--altteul-text-secondary)] hover:bg-[var(--altteul-bg-subtle)] hover:text-[var(--altteul-text-strong)]",
                  ].join(" ")
                }
              >
                {item.label}
              </NavLink>
            ))}
            {sessionUser ? (
              <>
                <span
                  data-testid="session-user-badge"
                  className="altteulmap-badge px-3 py-2 text-xs font-medium"
                >
                  {sessionUser.role === "admin"
                    ? "운영자"
                    : sessionUser.name || "내 계정"}
                </span>
                {sessionUser.role === "admin" ? (
                  <Link
                    to="/admin"
                    data-testid="session-admin-link"
                    className="rounded-[0.7rem] bg-[var(--altteul-text-strong)] px-3 py-2 text-sm font-medium text-white transition hover:bg-[var(--altteul-text-primary)]"
                  >
                    운영
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  data-testid="sign-out-button"
                  className="rounded-[0.7rem] px-3 py-2 text-sm font-medium text-[var(--altteul-text-secondary)] transition hover:bg-[var(--altteul-bg-subtle)] hover:text-[var(--altteul-text-strong)]"
                >
                  로그아웃
                </button>
              </>
            ) : sessionUnknown ? (
              <span
                data-testid="session-unknown"
                className="px-3 py-2 text-xs text-[var(--altteul-text-tertiary)]"
              >
                로그인 상태 확인 불가
              </span>
            ) : (
              <Link
                to="/login"
                data-testid="session-login-link"
                className="rounded-[0.7rem] px-3 py-2 text-sm font-medium text-[var(--altteul-text-secondary)] transition hover:bg-[var(--altteul-bg-subtle)] hover:text-[var(--altteul-text-strong)]"
              >
                로그인
              </Link>
            )}
          </nav>
        </div>
      </header>
      <RouteErrorBoundary resetKey={pathname}>{children}</RouteErrorBoundary>
      <footer className="px-4 py-2 text-xs text-[var(--altteul-text-tertiary)]">
        <details className="mx-auto max-w-[96rem]" data-testid="visit-notice">
          <summary className="cursor-pointer">방문 기록 안내</summary>
          <p className="mt-1 max-w-2xl leading-5">
            이용 통계를 위해 방문한 화면 경로, 공유 링크로 들어왔는지와 어떤 공유 버튼이었는지, 방문 시각과
            횟수, 임의로 만든 방문자 식별값(로그인한 경우 계정 식별값)을 120일간 보관합니다. 검색어는
            저장하지 않습니다. 비로그인 방문자 식별값은 브라우저 쿠키에 담기며 마지막 방문부터 1년간 유지됩니다.
          </p>
        </details>
      </footer>
    </div>
  );
}

export function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<MapRoute />} />
        <Route path="/map" element={<MapRoute />} />
        <Route path="/place/:id" element={<PlaceDetailRoute />} />
        <Route path="/submit" element={<SubmitRoute />} />
        <Route path="/report" element={<ReportRoute />} />
        <Route path="/bookmarks" element={<BookmarksRoute />} />
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/signup" element={<SignupRoute />} />
        <Route path="/admin/*" element={<AdminRoutes />} />
        <Route path="*" element={<NotFoundRoute />} />
      </Routes>
    </Shell>
  );
}

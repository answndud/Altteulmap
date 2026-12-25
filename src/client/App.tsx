import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";

import { HeaderSearch } from "@/client/components/HeaderSearch";
import { RouteErrorBoundary } from "@/client/components/RouteErrorBoundary";
import { VisitNotice } from "@/client/components/VisitNotice";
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
  { href: "/submit", label: "새 가게 알리기" },
  { href: "/bookmarks", label: "저장" },
];

const navLinkClassName =
  "flex min-h-11 items-center whitespace-nowrap text-sm font-semibold hover:text-[var(--altteul-primary-text)]";

function getNavLinkClassName({ isActive }: { isActive: boolean }) {
  return `${navLinkClassName} ${
    isActive
      ? "text-[var(--altteul-primary-text)] underline decoration-2 underline-offset-8"
      : "text-[var(--altteul-text-strong)]"
  }`;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { clearSession, sessionUnknown, sessionUser } = useSession();
  const { pathname } = useLocation();
  useVisitTracking(pathname);
  // 지도 화면은 창 높이에 맞추고 목록만 따로 스크롤한다. 나머지 화면은 문서처럼 길어진다.
  const isMapScreen = pathname === "/" || pathname === "/map";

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
    <div
      className={`flex flex-col bg-[var(--altteul-bg-canvas)] text-[var(--altteul-text-primary)] ${
        isMapScreen ? "h-dvh min-h-[36rem]" : "min-h-dvh"
      }`}
    >
      <header className="shrink-0 border-b border-[var(--altteul-surface-border)] bg-[var(--altteul-bg-surface)] px-4 pb-2.5 pt-1 md:px-5 md:py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 md:flex-nowrap md:gap-x-6">
          <Link
            to="/"
            className="flex min-h-11 items-center text-xl font-bold tracking-tight text-[var(--altteul-primary-text)]"
          >
            알뜰맵
          </Link>
          <HeaderSearch />
          <nav
            aria-label="주요 메뉴"
            className="ml-auto flex items-center gap-4 md:gap-6"
          >
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                className={getNavLinkClassName}
              >
                {item.label}
              </NavLink>
            ))}
            {sessionUser ? (
              <>
                <span
                  data-testid="session-user-badge"
                  className="max-w-20 truncate text-sm text-[var(--altteul-text-secondary)] md:max-w-32"
                >
                  {sessionUser.role === "admin"
                    ? "운영자"
                    : sessionUser.name || "내 계정"}
                </span>
                {sessionUser.role === "admin" ? (
                  <NavLink
                    to="/admin"
                    data-testid="session-admin-link"
                    className={getNavLinkClassName}
                  >
                    운영
                  </NavLink>
                ) : null}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  data-testid="sign-out-button"
                  className={`${navLinkClassName} text-[var(--altteul-text-strong)]`}
                >
                  로그아웃
                </button>
              </>
            ) : sessionUnknown ? (
              <span
                data-testid="session-unknown"
                className="text-sm text-[var(--altteul-text-secondary)]"
              >
                로그인 상태 확인 불가
              </span>
            ) : (
              <Link
                to="/login"
                data-testid="session-login-link"
                className={`${navLinkClassName} text-[var(--altteul-text-strong)]`}
              >
                로그인
              </Link>
            )}
          </nav>
        </div>
      </header>
      <RouteErrorBoundary resetKey={pathname}>{children}</RouteErrorBoundary>
      {/* 지도 화면에서는 목록 아래에 같은 안내가 있다. */}
      {isMapScreen ? null : (
        <footer className="mt-auto border-t border-[var(--altteul-surface-border)] px-5 py-1">
          <VisitNotice />
        </footer>
      )}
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

import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { Screen, ScreenHeading } from "@/client/components/Screen";
import {
  ADMIN_PRIMARY_BUTTON_CLASS_NAME,
  ADMIN_SECONDARY_BUTTON_CLASS_NAME,
} from "@/client/routes/admin/AdminShared";
import type { LoadState } from "@/client/routes/admin/types";
import { createLoginHref } from "@/lib/auth-navigation";

const adminNavItems = [
  { href: "/admin", label: "운영 현황" },
  { href: "/admin/places", label: "장소 승인" },
  { href: "/admin/prices", label: "가격 검토" },
  { href: "/admin/reports", label: "신고 검토" },
];

/** 운영 화면의 틀. 운영자로 확인되기 전에는 메뉴와 제목 대신 이유와 할 일을 보여 준다. */
export function AdminFrame<T extends { source: string }>({
  children,
  description,
  state,
  title,
}: {
  children: (data: T) => ReactNode;
  description: string;
  state: LoadState<T>;
  title: string;
}) {
  const { pathname, search } = useLocation();
  const loginHref = createLoginHref(`${pathname}${search}`);

  if (state.status === "unauthenticated") {
    return (
      <Screen width="reading">
        <ScreenHeading title="로그인이 필요합니다">
          운영자 계정으로 로그인해야 볼 수 있는 화면입니다.
        </ScreenHeading>
        <Link to={loginHref} className={`mt-5 ${ADMIN_PRIMARY_BUTTON_CLASS_NAME}`}>
          운영자로 로그인
        </Link>
      </Screen>
    );
  }

  if (state.status === "forbidden") {
    return (
      <Screen width="reading">
        <ScreenHeading title="운영자만 볼 수 있습니다">
          {state.user.name} 계정에는 운영 권한이 없습니다.
        </ScreenHeading>
        <Link to={loginHref} className={`mt-5 ${ADMIN_SECONDARY_BUTTON_CLASS_NAME}`}>
          다른 계정으로 로그인
        </Link>
      </Screen>
    );
  }

  if (state.status === "error") {
    return (
      <Screen width="reading">
        <div role="alert">
          <ScreenHeading title="운영 화면을 불러오지 못했습니다">
            {state.message}
          </ScreenHeading>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={`mt-5 ${ADMIN_SECONDARY_BUTTON_CLASS_NAME}`}
        >
          다시 시도
        </button>
      </Screen>
    );
  }

  return (
    <Screen width="wide">
      {state.status === "ready" ? (
        <nav
          aria-label="운영 메뉴"
          className="-mt-3 mb-6 border-b border-[var(--altteul-surface-border)] md:-mt-5"
        >
          <div className="altteulmap-scroll-row !gap-6">
            {adminNavItems.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                end={item.href === "/admin"}
                className={({ isActive }) =>
                  `flex min-h-12 items-center whitespace-nowrap border-b-[3px] text-sm font-semibold hover:text-[var(--altteul-primary-text)] ${
                    isActive
                      ? "border-[var(--altteul-primary)] text-[var(--altteul-primary-text)]"
                      : "border-transparent text-[var(--altteul-text-strong)]"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      ) : null}
      <ScreenHeading title={title}>
        {state.status === "loading" ? "불러오고 있습니다." : description}
      </ScreenHeading>
      {state.status === "ready" ? (
        <>
          {state.data.source === "database" ? null : (
            <p className="mt-4 border border-[var(--altteul-warning-border)] bg-[var(--altteul-warning-soft)] px-3.5 py-3 text-sm leading-6 text-[var(--altteul-warning-text)]">
              연습용 데이터입니다. 여기서는 처리해도 저장되지 않습니다.
            </p>
          )}
          <div className="mt-8">{children(state.data)}</div>
        </>
      ) : null}
    </Screen>
  );
}

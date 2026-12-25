import { useCallback, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { fetchJson } from "@/client/routes/admin/api";
import { AdminFrame } from "@/client/routes/admin/AdminFrame";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type {
  AdminListResponse,
  AdminReportListResponse,
  AdminStats,
  PendingPlace,
  PendingPriceReport,
} from "@/shared/admin-contracts";

export function AdminDashboardRoute() {
  const loadDashboard = useCallback(async () => {
    const [places, prices, reports, stats] = await Promise.all([
      fetchJson<AdminListResponse<PendingPlace>>("/api/admin/places"),
      fetchJson<AdminListResponse<PendingPriceReport>>("/api/admin/prices"),
      fetchJson<AdminReportListResponse>("/api/admin/reports?limit=1"),
      fetchJson<AdminStats>("/api/admin/stats"),
    ]);

    return { places, prices, reports, source: places.source, stats };
  }, []);
  const { state } = useAdminData(loadDashboard);

  return (
    <AdminFrame
      state={state}
      title="운영 현황"
      description="먼저 처리할 일을 보고, 아래에서 이용 현황을 확인합니다."
    >
      {({ places, prices, reports, stats }) => (
        <div className="grid gap-12">
          <section aria-label="처리할 일" className="grid gap-4 md:grid-cols-3">
            <QueueLink
              label="승인할 장소"
              count={places.count}
              unit="곳"
              href="/admin/places"
              testId="admin-overview-places-link"
            />
            <QueueLink
              label="검토할 가격"
              count={prices.count}
              unit="건"
              href="/admin/prices"
            />
            <QueueLink
              label="처리할 신고"
              count={reports.statusCounts.open + reports.statusCounts.reviewing}
              unit="건"
              href="/admin/reports"
              testId="admin-overview-reports-link"
            />
          </section>

          <DashboardSection title="이용 현황">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-7 md:grid-cols-4">
              <Metric
                testId="admin-metric-today-visits"
                label="오늘 방문"
                value={formatCount(stats.visits.hitsToday)}
                description={`방문자 ${formatCount(stats.visits.visitorsToday)}명`}
              />
              <Metric
                testId="admin-metric-weekly-visits"
                label="최근 7일 방문"
                value={formatCount(stats.visits.hitsLast7Days)}
                description={`방문자 ${formatCount(stats.visits.visitorsLast7Days)}명`}
              />
              <Metric
                testId="admin-metric-returning-rate"
                label="다시 온 사람"
                value={formatRate(stats.visits.returningRate)}
                description="7일 중 이틀 이상 방문"
              />
              <Metric
                testId="admin-metric-dau-wau"
                label="오늘 온 비율"
                value={formatRate(
                  stats.visits.visitorsLast7Days > 0
                    ? stats.visits.visitorsToday / stats.visits.visitorsLast7Days
                    : null,
                )}
                description="오늘 방문자 ÷ 7일 방문자"
              />
              <Metric
                testId="admin-metric-total-users"
                label="전체 사용자"
                value={formatCount(stats.users.total)}
                description={`최근 7일에 ${formatCount(stats.users.newLast7Days)}명 가입`}
              />
              <Metric
                testId="admin-metric-current-sessions"
                label="로그인 세션"
                value={formatCount(stats.sessions.active)}
                description="아직 만료되지 않은 수"
              />
              <Metric
                testId="admin-metric-price-approval"
                label="가격 제보 승인율"
                value={formatRate(stats.priceReports.approvalRate)}
                description={`최근 7일 제보 ${formatCount(stats.priceReports.submittedLast7Days)}건`}
              />
              <Metric
                testId="admin-metric-shared-visits"
                label="오늘 공유 유입"
                value={formatCount(stats.shares.hitsToday)}
                description="공유 링크로 들어온 방문"
              />
            </dl>
          </DashboardSection>

          <div className="grid gap-x-14 gap-y-12 md:grid-cols-2">
            <DashboardSection
              title="최근 7일 공유 유입 경로"
              testId="admin-share-source-breakdown"
            >
              <DashboardRows
                rows={SHARE_SOURCES.map(({ key, label }) => ({
                  key,
                  name: label,
                  value: formatCount(
                    stats.shares.bySource.find((item) => item.source === key)
                      ?.hits ?? 0,
                  ),
                }))}
              />
            </DashboardSection>
            <DashboardSection title="최근 가입" testId="admin-recent-user-list">
              {stats.users.recent.length === 0 ? (
                <p className="text-sm text-[var(--altteul-text-secondary)]">
                  아직 가입한 사용자가 없습니다.
                </p>
              ) : (
                <DashboardRows
                  rows={stats.users.recent.map((user) => ({
                    key: user.id,
                    name:
                      user.role === "admin"
                        ? `${user.nickname} (운영자)`
                        : user.nickname,
                    value: user.createdAt,
                  }))}
                />
              )}
            </DashboardSection>
          </div>
        </div>
      )}
    </AdminFrame>
  );
}

const SHARE_SOURCES = [
  { key: "detail", label: "상세 페이지" },
  { key: "detail_sheet", label: "상세 시트" },
  { key: "list", label: "지도 목록" },
  { key: "trending", label: "인기 장소(예전 화면)" },
];

function formatCount(value: number) {
  return value.toLocaleString("ko-KR");
}

function formatRate(value: number | null) {
  return value === null ? "-" : `${Math.round(value * 100)}%`;
}

function QueueLink({
  count,
  href,
  label,
  testId,
  unit,
}: {
  count: number;
  href: string;
  label: string;
  testId?: string;
  unit: string;
}) {
  return (
    <Link
      to={href}
      data-testid={testId}
      className="block border border-[var(--altteul-surface-border-strong)] px-5 py-4 hover:border-[var(--altteul-primary)] focus-visible:outline-2 focus-visible:outline-[var(--altteul-primary)]"
    >
      <span className="block text-sm font-semibold text-[var(--altteul-primary-text)]">
        {label}
      </span>
      <span
        className={`altteulmap-price-number mt-1 block text-[2.5rem] leading-[3rem] ${
          count === 0 ? "!text-[var(--altteul-text-tertiary)]" : ""
        }`}
      >
        {formatCount(count)}
        <span className="ml-0.5 text-base">{unit}</span>
      </span>
    </Link>
  );
}

function DashboardSection({
  children,
  testId,
  title,
}: {
  children: ReactNode;
  testId?: string;
  title: string;
}) {
  return (
    <section data-testid={testId}>
      <h2 className="mb-4 border-b border-[var(--altteul-surface-border-strong)] pb-2.5 text-base font-bold text-[var(--altteul-text-strong)]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function DashboardRows({
  rows,
}: {
  rows: { key: string; name: string; value: string }[];
}) {
  return (
    <ul className="grid gap-2.5 text-sm">
      {rows.map((row) => (
        <li key={row.key} className="flex justify-between gap-4">
          <span className="min-w-0 break-words">{row.name}</span>
          <span className="shrink-0 font-semibold tabular-nums text-[var(--altteul-text-strong)]">
            {row.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Metric({
  description,
  label,
  testId,
  value,
}: {
  description: string;
  label: string;
  testId: string;
  value: string;
}) {
  return (
    <div data-testid={testId}>
      <dt className="text-sm text-[var(--altteul-text-primary)]">{label}</dt>
      <dd>
        <span className="altteulmap-price-number block text-2xl leading-9">
          {value}
        </span>
        <span className="block text-sm text-[var(--altteul-text-secondary)]">
          {description}
        </span>
      </dd>
    </div>
  );
}

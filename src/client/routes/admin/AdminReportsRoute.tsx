import { useCallback, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { fetchJson } from "@/client/routes/admin/api";
import { AdminAccessGate } from "@/client/routes/admin/AdminAccessGate";
import { AdminFrame } from "@/client/routes/admin/AdminFrame";
import { AdminAiReviewPanel, DataBadge, EmptyPanel } from "@/client/routes/admin/AdminShared";
import { reportStatusMap } from "@/client/routes/admin/labels";
import { reportReasonMap } from "@/features/reports/schema";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type {
  AdminActionResult,
  AdminReport,
  AdminReportListResponse,
} from "@/shared/admin-contracts";

export function AdminReportsRoute() {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [params] = useSearchParams();
  const statusFilter = params.get("status") ?? "all";
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const loadReports = useCallback(
    () => {
      void version;
      const query = new URLSearchParams({ page: String(page) });

      if (statusFilter !== "all") {
        query.set("status", statusFilter);
      }

      return fetchJson<AdminReportListResponse>(`/api/admin/reports?${query}`);
    },
    [page, statusFilter, version],
  );
  const state = useAdminData(loadReports);

  return (
    <AdminFrame
      showNav={state.status === "ready"}
      title="신고 검토 큐"
      description="공개 신고를 상태별로 좁혀 보고 처리 상태를 변경합니다."
    >
      <AdminAccessGate state={state}>
        {(data) => {
          const pageHref = (next: number) => {
            const query = new URLSearchParams(params);
            query.set("page", String(next));
            return `/admin/reports?${query}`;
          };
          const lastPage = Math.max(1, Math.ceil(data.count / data.limit));

          // 처리하거나 필터를 바꿔 지금 쪽이 비면, 남은 신고가 있는 마지막 쪽으로 보낸다.
          // 재조회 중의 이전 데이터로는 옮기지 않도록 응답의 쪽이 주소와 같을 때만 판단한다.
          if (data.page === page && page > lastPage) {
            return <Navigate replace to={pageHref(lastPage)} />;
          }

          return (
            <div className="grid gap-4">
              {notice ? (
                <p role="status" className="text-sm text-[var(--altteul-text-secondary)]">{notice}</p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <DataBadge source={data.source} mock={data.mock} />
                <span className="altteulmap-badge border-[var(--altteul-surface-border)] bg-[var(--altteul-bg-surface)] text-[var(--altteul-text-secondary)]">
                  {data.returnedCount} / {data.count}건
                </span>
              </div>
              <ReportFilterBar statusCounts={data.statusCounts} active={statusFilter} />
              <div className="grid gap-4" data-testid="admin-report-list">
                {data.items.length > 0 ? (
                  data.items.map((report) => (
                    <ReportCard
                      key={report.id}
                      report={report}
                      disabled={data.mock}
                      onChanged={(message) => {
                        setNotice(message);
                        setVersion((value) => value + 1);
                      }}
                    />
                  ))
                ) : (
                  <EmptyPanel message="해당 상태의 신고가 없습니다." />
                )}
              </div>
              {data.count > data.limit ? (
                <nav className="flex items-center gap-3 text-sm text-[var(--altteul-text-secondary)]">
                  {data.page > 1 ? <Link to={pageHref(data.page - 1)}>이전</Link> : null}
                  <span>
                    {data.page} / {lastPage} 쪽
                  </span>
                  {data.page * data.limit < data.count ? (
                    <Link to={pageHref(data.page + 1)}>다음</Link>
                  ) : null}
                </nav>
              ) : null}
            </div>
          );
        }}
      </AdminAccessGate>
    </AdminFrame>
  );
}

function ReportFilterBar({
  statusCounts,
  active,
}: {
  statusCounts: AdminReportListResponse["statusCounts"];
  active: string;
}) {
  const counts = {
    ...statusCounts,
    all: Object.values(statusCounts).reduce((sum, value) => sum + value, 0),
  };
  const filters = [
    { value: "all", label: "전체" },
    { value: "open", label: reportStatusMap.open },
    { value: "reviewing", label: reportStatusMap.reviewing },
    { value: "resolved", label: reportStatusMap.resolved },
    { value: "dismissed", label: reportStatusMap.dismissed },
  ];

  return (
    <div className="altteulmap-segmented flex flex-wrap gap-2">
      {filters.map((filter) => {
        const selected = active === filter.value;
        const href =
          filter.value === "all"
            ? "/admin/reports"
            : `/admin/reports?status=${filter.value}`;

        return (
          <Link
            key={filter.value}
            to={href}
            data-testid={`admin-report-filter-${filter.value}`}
            data-active={selected ? "true" : "false"}
            className={`altteulmap-chip inline-flex items-center gap-2 border px-4 py-2 text-sm ${
              selected
                ? "border-[rgba(151,70,29,0.38)] bg-[rgba(181,90,43,0.12)] text-[var(--altteul-accent-text)]"
                : "border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] text-[var(--altteul-text-secondary)]"
            }`}
          >
            {filter.label}
            <span className="rounded-full bg-[var(--altteul-bg-surface)]/80 px-2 py-0.5 text-xs">
              {counts[filter.value as keyof typeof counts]}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function ReportCard({
  report,
  disabled,
  onChanged,
}: {
  report: AdminReport;
  disabled: boolean;
  onChanged: (message: string) => void;
}) {
  const [status, setStatus] = useState<AdminReport["status"]>(report.status);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(nextStatus: AdminReport["status"]) {
    setMessage("처리 중입니다.");

    try {
      const result = await fetchJson<AdminActionResult<AdminReport>>(
        `/api/admin/reports/${report.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );

      setStatus(result.item?.status ?? nextStatus);
      setMessage(result.message);
      onChanged(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "처리하지 못했습니다.");
    }
  }

  return (
    <article data-testid="admin-report-card" className="altteulmap-panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--altteul-accent-text)]">
            {report.id}
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-[var(--altteul-text-strong)]">
            {report.placeName}
          </h2>
          <p className="mt-2 text-sm text-[var(--altteul-text-tertiary)]">
            {reportReasonMap[report.reasonType]} · 접수 {report.createdAt}
          </p>
        </div>
        <span
          data-testid="admin-report-status-badge"
          className="rounded-full bg-[var(--altteul-bg-muted)] px-3 py-1 text-xs font-semibold text-[var(--altteul-text-secondary)]"
        >
          {reportStatusMap[status]}
        </span>
      </div>
      <p className="mt-4 text-sm leading-6 text-[var(--altteul-text-secondary)]">{report.detail}</p>
      <div className="mt-4">
        <AdminAiReviewPanel
          fallback="신고 사유와 상세 내용을 확인한 뒤 운영자가 상태를 확정합니다."
          suggestion={report.moderationSuggestion}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {Object.entries(reportStatusMap).map(([value, label]) => {
          const nextStatus = value as AdminReport["status"];

          return (
            <button
              key={value}
              type="button"
              disabled={disabled}
              data-testid={`admin-report-status-${value}`}
              onClick={() => void submit(nextStatus)}
              className={`altteulmap-button px-4 py-2 text-sm disabled:opacity-50 ${
                status === nextStatus
                  ? "altteulmap-accent-solid"
                  : "border border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] text-[var(--altteul-text-secondary)]"
              }`}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          disabled={disabled}
          onClick={() => void submit(status)}
          className="altteulmap-button altteulmap-accent-solid px-4 py-2 text-sm disabled:opacity-50"
        >
          상태 변경
        </button>
        <Link
          to={`/place/${report.placeId}`}
          className="altteulmap-button border border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] px-4 py-2 text-sm text-[var(--altteul-text-secondary)]"
        >
          장소 보기
        </Link>
        {message ? <p className="w-full text-sm text-[var(--altteul-text-secondary)]">{message}</p> : null}
      </div>
    </article>
  );
}


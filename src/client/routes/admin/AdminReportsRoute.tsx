import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { fetchJson } from "@/client/routes/admin/api";
import { AdminFrame } from "@/client/routes/admin/AdminFrame";
import {
  ADMIN_PRIMARY_BUTTON_CLASS_NAME,
  ADMIN_SECONDARY_BUTTON_CLASS_NAME,
  AdminActionMessage,
  AdminAiReviewPanel,
  AdminQueue,
  AdminQueueItem,
  EmptyPanel,
} from "@/client/routes/admin/AdminShared";
import { reportReasonMap, reportStatusMap } from "@/client/routes/admin/labels";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type { AdminActionResult, AdminListResponse, AdminReport } from "@/client/routes/admin/types";

export function AdminReportsRoute() {
  const [version, setVersion] = useState(0);
  const [params] = useSearchParams();
  const statusFilter = params.get("status") ?? "all";
  const loadReports = useCallback(
    () => {
      void version;
      return fetchJson<AdminListResponse<AdminReport>>("/api/admin/reports");
    },
    [version],
  );
  const state = useAdminData(loadReports);

  return (
    <AdminFrame
      state={state}
      title="신고 검토"
      description="신고를 확인하고 상태를 고르면 바로 저장됩니다."
    >
      {(data) => {
        const filteredItems =
          statusFilter === "all"
            ? data.items
            : data.items.filter((item) => item.status === statusFilter);

        return (
          <div className="grid gap-6">
            <ReportFilterBar items={data.items} active={statusFilter} />
            <AdminQueue testId="admin-report-list">
              {filteredItems.length > 0 ? (
                filteredItems.map((report) => (
                  <ReportItem
                    key={report.id}
                    report={report}
                    disabled={data.mock}
                    onChanged={() => setVersion((value) => value + 1)}
                  />
                ))
              ) : (
                <EmptyPanel message="이 상태의 신고가 없습니다." />
              )}
            </AdminQueue>
          </div>
        );
      }}
    </AdminFrame>
  );
}

function ReportFilterBar({
  items,
  active,
}: {
  items: AdminReport[];
  active: string;
}) {
  const counts = useMemo(
    () => ({
      all: items.length,
      open: items.filter((item) => item.status === "open").length,
      reviewing: items.filter((item) => item.status === "reviewing").length,
      resolved: items.filter((item) => item.status === "resolved").length,
      dismissed: items.filter((item) => item.status === "dismissed").length,
    }),
    [items],
  );
  const filters = [
    { value: "all", label: "전체" },
    { value: "open", label: reportStatusMap.open },
    { value: "reviewing", label: reportStatusMap.reviewing },
    { value: "resolved", label: reportStatusMap.resolved },
    { value: "dismissed", label: reportStatusMap.dismissed },
  ];

  return (
    <nav aria-label="신고 상태" className="altteulmap-scroll-row !gap-5">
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
            aria-current={selected ? "page" : undefined}
            className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-[3px] text-sm hover:text-[var(--altteul-primary-text)] ${
              selected
                ? "border-[var(--altteul-primary)] font-bold text-[var(--altteul-primary-text)]"
                : "border-transparent text-[var(--altteul-text-primary)]"
            }`}
          >
            {filter.label}
            <span className="tabular-nums">
              {counts[filter.value as keyof typeof counts]}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

function ReportItem({
  report,
  disabled,
  onChanged,
}: {
  report: AdminReport;
  disabled: boolean;
  onChanged: () => void;
}) {
  const [status, setStatus] = useState<AdminReport["status"]>(report.status);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(nextStatus: AdminReport["status"]) {
    setMessage("처리하고 있습니다.");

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
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "처리하지 못했습니다.");
    }
  }

  return (
    <AdminQueueItem
      testId="admin-report-card"
      title={report.placeName}
      meta={`${reportReasonMap[report.reasonType]}, ${report.createdAt} 접수`}
      actions={
        <>
          <p className="text-sm">
            지금 상태{" "}
            <strong
              data-testid="admin-report-status-badge"
              className="ml-1 text-[var(--altteul-text-strong)]"
            >
              {reportStatusMap[status]}
            </strong>
          </p>
          <div role="group" aria-label="상태 바꾸기" className="grid grid-cols-2 gap-2">
            {Object.entries(reportStatusMap).map(([value, label]) => {
              const nextStatus = value as AdminReport["status"];
              const isCurrent = status === nextStatus;

              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={isCurrent}
                  data-testid={`admin-report-status-${value}`}
                  onClick={() => void submit(nextStatus)}
                  className={
                    isCurrent
                      ? ADMIN_PRIMARY_BUTTON_CLASS_NAME
                      : ADMIN_SECONDARY_BUTTON_CLASS_NAME
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
          <Link
            to={`/place/${report.placeId}`}
            className="flex min-h-11 items-center justify-self-start text-sm underline underline-offset-2"
          >
            가게 보기
          </Link>
          <AdminActionMessage>{message}</AdminActionMessage>
        </>
      }
    >
      <p className="whitespace-pre-line text-base leading-7">{report.detail}</p>
      <AdminAiReviewPanel
        fallback="신고 이유와 내용을 직접 확인한 뒤 상태를 골라 주세요."
        suggestion={report.moderationSuggestion}
      />
    </AdminQueueItem>
  );
}

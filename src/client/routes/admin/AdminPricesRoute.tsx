import { useCallback, useState } from "react";
import { Link } from "react-router-dom";

import { PriceLeaderRow } from "@/client/features/map/PriceLeaderRow";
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
import { formatKrw } from "@/client/routes/admin/labels";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type { AdminActionResult, AdminListResponse, PendingPriceReport } from "@/client/routes/admin/types";
import {
  formatPriceDifference,
  getPriceDifference,
} from "@/features/places/price-catalog";

export function AdminPricesRoute() {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const loadPrices = useCallback(
    () => {
      void version;
      return fetchJson<AdminListResponse<PendingPriceReport>>("/api/admin/prices");
    },
    [version],
  );
  const state = useAdminData(loadPrices);
  const count = state.status === "ready" ? state.data.count : 0;

  return (
    <AdminFrame
      state={state}
      title={count > 0 ? `검토할 가격 ${count}건` : "검토할 가격"}
      description="지금 가격과 제보한 가격을 견주어 보고 승인하거나 반려합니다."
    >
      {(data) => (
        <div className="grid gap-5">
          <AdminActionMessage>{result}</AdminActionMessage>
          <AdminQueue testId="admin-price-report-list">
            {data.items.length > 0 ? (
              data.items.map((report) => (
                <PendingPriceItem
                  key={report.id}
                  report={report}
                  disabled={data.mock}
                  onDone={(message) => {
                    setResult(`${report.placeName} ${report.label}: ${message}`);
                    setVersion((value) => value + 1);
                  }}
                />
              ))
            ) : (
              <EmptyPanel message="검토를 기다리는 가격이 없습니다." />
            )}
          </AdminQueue>
        </div>
      )}
    </AdminFrame>
  );
}

function formatChange(report: PendingPriceReport) {
  if (typeof report.existingPriceAmount !== "number") {
    return "새 품목";
  }

  const change = report.amount - report.existingPriceAmount;

  if (change === 0) {
    return "지금 가격과 같음";
  }

  return `${formatKrw(Math.abs(change))}원 ${change > 0 ? "오름" : "내림"}`;
}

function PriceRow({
  amount,
  heading,
  isStrong = false,
  label,
  unitLabel,
}: {
  amount: number;
  heading: string;
  isStrong?: boolean;
  label?: string;
  unitLabel?: string;
}) {
  return (
    <PriceLeaderRow
      name={
        <span className="min-w-0 break-words text-base">
          <span className="mr-3 inline-block w-8 text-sm text-[var(--altteul-text-secondary)]">
            {heading}
          </span>
          {label}
          {unitLabel ? ` (${unitLabel})` : ""}
        </span>
      }
      price={
        <span
          className={`altteulmap-price-number shrink-0 ${isStrong ? "text-xl" : "text-base"}`}
        >
          {formatKrw(amount)}
        </span>
      }
    />
  );
}

function PendingPriceItem({
  disabled,
  onDone,
  report,
}: {
  disabled: boolean;
  onDone: (message: string) => void;
  report: PendingPriceReport;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const difference = getPriceDifference(report.label, report.amount);

  async function submit(decision: "approve" | "reject") {
    setStatus("처리하고 있습니다.");

    try {
      const result = await fetchJson<AdminActionResult<PendingPriceReport>>(
        `/api/admin/prices/${report.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision }),
        },
      );

      setStatus(null);
      onDone(result.message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "처리하지 못했습니다.");
    }
  }

  return (
    <AdminQueueItem
      testId="admin-price-report-card"
      title={report.placeName}
      meta={`${report.district}, ${report.createdAt} 접수`}
      actions={
        <>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void submit("approve")}
              className={ADMIN_PRIMARY_BUTTON_CLASS_NAME}
            >
              승인
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void submit("reject")}
              data-testid="admin-price-reject-button"
              className={ADMIN_SECONDARY_BUTTON_CLASS_NAME}
            >
              반려
            </button>
          </div>
          <Link
            to={`/admin/prices/places/${report.placeId}`}
            className="flex min-h-11 items-center justify-self-start text-sm underline underline-offset-2"
          >
            이 가게 가격표 고치기
          </Link>
          <AdminActionMessage>{status}</AdminActionMessage>
        </>
      }
    >
      <div className="grid gap-1.5">
        {typeof report.existingPriceAmount === "number" ? (
          <PriceRow
            heading="지금"
            label={report.existingPriceLabel}
            unitLabel={report.existingPriceUnitLabel}
            amount={report.existingPriceAmount}
          />
        ) : null}
        <PriceRow
          isStrong
          heading="제보"
          label={report.label}
          unitLabel={report.unitLabel}
          amount={report.amount}
        />
        <p className="flex justify-between gap-4 text-sm">
          <span className="font-semibold text-[var(--altteul-text-strong)]">
            {formatChange(report)}
          </span>
          {difference === null ? null : (
            <span
              className={
                difference < 0
                  ? "font-bold text-[var(--altteul-accent-text)]"
                  : ""
              }
            >
              {formatPriceDifference(difference)}
            </span>
          )}
        </p>
      </div>
      <p
        className={
          report.comment
            ? "whitespace-pre-line text-base leading-7"
            : "text-sm text-[var(--altteul-text-secondary)]"
        }
      >
        {report.comment || "남긴 말이 없습니다."}
      </p>
      <AdminAiReviewPanel
        fallback="지금 가격과의 차이와 남긴 말을 직접 확인해 주세요."
        suggestion={report.moderationSuggestion}
      />
    </AdminQueueItem>
  );
}

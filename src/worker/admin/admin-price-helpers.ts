import { and, asc, eq, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { places, priceItems } from "@/db/schema";
import type {
  AdminPriceItem,
  ModerationSuggestion,
} from "@/shared/admin-contracts";
import { getWorkerDb } from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import { parseModerationSuggestion } from "@/worker/admin/moderation-suggestion-validation";

type WorkerDb = ReturnType<typeof getWorkerDb>;
type WorkerDbTransaction = Parameters<Parameters<WorkerDb["transaction"]>[0]>[0];
type WorkerDbExecutor = WorkerDb | WorkerDbTransaction;
type VerificationStatus = "verified" | "unverified";

type ModerationSuggestionRecord = ModerationSuggestion;
type AdminPriceItemRecord = AdminPriceItem;

const dateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
});
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function formatDate(value: Date | string | null) {
  if (!value) {
    return "";
  }

  const normalized = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(normalized.getTime())) {
    return "";
  }

  return dateFormatter.format(normalized);
}

export function toAdminActionUserId(adminUserId?: string | null) {
  if (!adminUserId || !UUID_PATTERN.test(adminUserId)) {
    return null;
  }

  return adminUserId;
}

export function toModerationSuggestionRecord(row: {
  suggestedAction: "approve" | "review" | "reject";
  confidence: number;
  summary: string;
  checks: string[];
  flags: string[];
}): ModerationSuggestionRecord {
  return (
    parseModerationSuggestion(row) ?? {
      suggestedAction: "review",
      confidence: 0,
      summary: "검수 제안을 표시할 수 없습니다.",
      checks: [],
      flags: ["malformed_suggestion"],
    }
  );
}

export function toAdminPriceItemRecord(item: {
  id: string;
  label: string;
  amount: number;
  unitLabel: string | null;
  verificationStatus: VerificationStatus;
  verifiedReportCount: number;
  latestReportedAt: Date | null;
  isRepresentative: boolean;
  isActive: boolean;
}): AdminPriceItemRecord {
  return {
    id: item.id,
    label: item.label,
    amount: item.amount,
    unitLabel: item.unitLabel ?? undefined,
    verificationStatus: item.verificationStatus,
    verifiedReportCount: item.verifiedReportCount,
    reportedAt: formatDate(item.latestReportedAt),
    isRepresentative: item.isRepresentative,
    isActive: item.isActive,
  };
}

function selectRepresentativePriceItem(
  items: Array<{
    id: string;
    label: string;
    amount: number;
    latestReportedAt: Date | null;
    verificationStatus: VerificationStatus;
    isRepresentative: boolean;
  }>,
) {
  return (
    items.find(
      (item) => item.isRepresentative && item.verificationStatus === "verified",
    ) ??
    items.find((item) => item.verificationStatus === "verified") ??
    items.find((item) => item.isRepresentative) ??
    items[0] ??
    null
  );
}

export async function refreshWorkerPlacePricingSummary(
  db: WorkerDbExecutor,
  placeId: string,
  changedAt: Date,
  lastPriceUpdatedAt: Date | SQL = changedAt,
) {
  const currentPriceItems = await db
    .select({
      id: priceItems.id,
      label: priceItems.label,
      amount: priceItems.amount,
      latestReportedAt: priceItems.latestReportedAt,
      verificationStatus: priceItems.verificationStatus,
      isRepresentative: priceItems.isRepresentative,
    })
    .from(priceItems)
    .where(and(eq(priceItems.placeId, placeId), eq(priceItems.isActive, true)))
    .orderBy(asc(priceItems.amount), asc(priceItems.label));

  if (currentPriceItems.length === 0) {
    await db
      .update(places)
      .set({
        representativePriceAmount: null,
        representativePriceLabel: null,
        verifiedPriceItemCount: 0,
        lastPriceUpdatedAt,
        updatedAt: changedAt,
      })
      .where(eq(places.id, placeId));
    return;
  }

  const representativeItem = selectRepresentativePriceItem(currentPriceItems);

  if (!representativeItem) {
    return;
  }

  const verifiedPriceItemCount = currentPriceItems.filter(
    (item) => item.verificationStatus === "verified",
  ).length;

  await db
    .update(priceItems)
    .set({
      isRepresentative: false,
      updatedAt: changedAt,
    })
    .where(eq(priceItems.placeId, placeId));
  await db
    .update(priceItems)
    .set({
      isRepresentative: true,
      updatedAt: changedAt,
    })
    .where(eq(priceItems.id, representativeItem.id));
  await db
    .update(places)
    .set({
      representativePriceAmount: representativeItem.amount,
      representativePriceLabel: representativeItem.label,
      verifiedPriceItemCount,
      lastPriceUpdatedAt,
      updatedAt: changedAt,
    })
    .where(eq(places.id, placeId));
}

/** lock_timeout(55P03)은 DB 장애가 아니라 같은 장소의 변경이 겹친 것이므로 409로 답한다. */
export function rethrowPlaceBusy(error: unknown): never {
  let current = error;

  // drizzle은 원래 오류를 cause에 담아 감싼다.
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };

    if (code === "55P03") {
      throw new DomainError(
        "CONFLICT",
        "같은 장소의 다른 변경을 처리하고 있습니다. 잠시 후 다시 시도해주세요.",
      );
    }

    current = cause;
  }

  throw error;
}

// price_items와 장소 가격 요약을 바꾸는 모든 transaction은 이 장소 잠금을 가장 먼저 잡는다.
export function placePricingLock(placeId: AnyColumn) {
  return sql`pg_advisory_xact_lock(hashtextextended(${placeId}::text, 0))`;
}

import { and, eq, ne, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { places, priceItems } from "@/db/schema";
import type {
  AdminPriceItem,
  ModerationSuggestion,
} from "@/shared/admin-contracts";
import { DomainError } from "@/worker/http/api-error";
import { parseModerationSuggestion } from "@/worker/admin/moderation-suggestion-validation";
import type { WorkerDbExecutor } from "@/worker/places/places-write-support";
import { isUuid } from "@/worker/http/uuid";
import { formatDate } from "@/worker/places/places-read-mappers";

type VerificationStatus = "verified" | "unverified";

export function toAdminActionUserId(adminUserId?: string | null) {
  if (!adminUserId || !isUuid(adminUserId)) {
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
}): ModerationSuggestion {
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
}): AdminPriceItem {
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

type ChangedPriceItem = {
  id: string;
  label: string;
  amount: number;
  verificationStatus: VerificationStatus;
  isRepresentative: boolean;
  isActive: boolean;
};

/**
 * 대표 항목을 골라 항목 표시와 장소 요약을 갱신하는 CTE. 먼 DB에서는 왕복이 곧 지연이라 한 문장으로 끝낸다.
 * 한 문장 안에서는 같은 행을 두 번 바꿀 수 없고 다른 CTE의 변경도 보이지 않는다. 그래서 같은 문장에서 바꾸는
 * 항목은 changedItem으로 받아 바뀐 값으로 비교하고, 그 행의 대표 표시는 호출자가 representative로 직접 쓴다.
 */
export function placePricingSummaryCtes(
  db: WorkerDbExecutor,
  placeId: string,
  changedAt: Date,
  lastPriceUpdatedAt: Date | SQL,
  changedItem?: ChangedPriceItem,
) {
  const changedRow = changedItem?.isActive
    ? sql`
        union all
        select ${changedItem.id}::uuid, ${changedItem.label}::varchar, ${changedItem.amount}::int,
          ${changedItem.verificationStatus}::verification_status, ${changedItem.isRepresentative}::boolean`
    : sql``;
  // 활성 항목이 없으면 빈 결과다. 우선순위는 확인된 대표, 확인된 항목, 기존 대표, 최저가 순이다.
  const representative = db
    .$with("representative", {
      id: sql<string>`id`.as("id"),
    })
    .as(sql`
      select id, label, amount,
        (count(*) filter (where verification_status = 'verified') over ())::int as verified_count
      from (
        select id, label, amount, verification_status, is_representative
        from price_items
        where place_id = ${placeId}::uuid and is_active
          ${changedItem ? sql`and id <> ${changedItem.id}::uuid` : sql``}
        ${changedRow}
      ) items
      order by (is_representative and verification_status = 'verified') desc,
        (verification_status = 'verified') desc, is_representative desc, amount, label
      limit 1`);
  const flagged = db.$with("flagged").as(
    db
      .update(priceItems)
      .set({
        isRepresentative: sql`${priceItems.id} = (select id from representative)`,
        updatedAt: changedAt,
      })
      .where(
        and(
          eq(priceItems.placeId, placeId),
          changedItem ? ne(priceItems.id, changedItem.id) : undefined,
          sql`exists (select 1 from representative)`,
        ),
      )
      .returning({ id: priceItems.id }),
  );
  const summary = db.$with("summary").as(
    db
      .update(places)
      .set({
        representativePriceAmount: sql`(select amount from representative)`,
        representativePriceLabel: sql`(select label from representative)`,
        verifiedPriceItemCount: sql`coalesce((select verified_count from representative), 0)`,
        lastPriceUpdatedAt,
        updatedAt: changedAt,
      })
      .where(eq(places.id, placeId))
      .returning({ id: places.id }),
  );

  return { representative, flagged, summary };
}

export async function refreshWorkerPlacePricingSummary(
  db: WorkerDbExecutor,
  placeId: string,
  changedAt: Date,
) {
  const { representative, flagged, summary } = placePricingSummaryCtes(
    db,
    placeId,
    changedAt,
    changedAt,
  );

  await db
    .with(representative, flagged, summary)
    .select({ id: summary.id })
    .from(summary);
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

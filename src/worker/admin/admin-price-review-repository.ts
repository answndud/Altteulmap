import { and, eq, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { adminActions, places, priceItems, priceReports } from "@/db/schema";
import type { PriceReportModerationInput } from "@/features/places/write-schema";
import {
  placePricingLock,
  placePricingSummaryCtes,
  rethrowPlaceBusy,
  toAdminActionUserId,
} from "@/worker/admin/admin-price-helpers";
import { DomainError } from "@/worker/http/api-error";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import {
  applyApprovedReport,
  canTransitionPriceReport,
  decideVerificationStatus,
} from "@/worker/services/price-report-rules";

type AdminUser = {
  id: string;
};

export async function moderateWorkerPriceReport(
  env: WorkerDatabaseBindings,
  reportId: string,
  input: PriceReportModerationInput,
  adminUser: AdminUser,
) {
  const db = getWorkerDb(env);

  return await db.transaction(async (tx) => {
    await tx
      .select({ lock: placePricingLock(priceReports.placeId) })
      .from(priceReports)
      .where(eq(priceReports.id, reportId));

    // 잠금을 기다린 뒤의 값을 읽도록 잠금과 다른 statement로, 판단에 필요한 것을 한 번에 읽는다.
    const sameReport = alias(priceReports, "same_report");
    const labelItem = alias(priceItems, "label_item");
    const [existing] = await tx
      .select({
        report: {
          id: priceReports.id,
          placeId: priceReports.placeId,
          reporterUserId: priceReports.reporterUserId,
          label: priceReports.label,
          normalizedLabel: priceReports.normalizedLabel,
          amount: priceReports.amount,
          unitLabel: priceReports.unitLabel,
          reportStatus: priceReports.reportStatus,
          createdAt: priceReports.createdAt,
        },
        placeSlug: places.slug,
        item: {
          id: priceItems.id,
          label: priceItems.label,
          amount: priceItems.amount,
          unitLabel: priceItems.unitLabel,
          isActive: priceItems.isActive,
          isRepresentative: priceItems.isRepresentative,
          verificationStatus: priceItems.verificationStatus,
          verifiedReportCount: priceItems.verifiedReportCount,
          latestReportedAt: priceItems.latestReportedAt,
        },
        // 이번 제보까지 승인됐을 때, 같은 가격을 제보한 서로 다른 사람 수.
        reporterCount: sql<number>`${tx
          .select({
            count: sql`count(distinct coalesce(${sameReport.reporterUserId}::text, ${sameReport.reporterVisitorId}, ${sameReport.id}::text))::int`,
          })
          .from(sameReport)
          .where(
            and(
              eq(sameReport.placeId, priceReports.placeId),
              eq(sameReport.normalizedLabel, priceReports.normalizedLabel),
              eq(sameReport.amount, priceReports.amount),
              or(eq(sameReport.reportStatus, "accepted"), eq(sameReport.id, priceReports.id)),
            ),
          )}`,
      })
      .from(priceReports)
      .innerJoin(places, eq(priceReports.placeId, places.id))
      .leftJoin(
        priceItems,
        eq(
          priceItems.id,
          sql`coalesce(${priceReports.priceItemId}, ${tx
            .select({ id: labelItem.id })
            .from(labelItem)
            .where(
              and(
                eq(labelItem.placeId, priceReports.placeId),
                eq(labelItem.normalizedLabel, priceReports.normalizedLabel),
              ),
            )})`,
        ),
      )
      .where(and(eq(priceReports.id, reportId), eq(places.status, "active")))
      .limit(1);

    if (!existing) {
      throw new DomainError("NOT_FOUND", "가격 정보를 찾지 못했습니다.");
    }

    const { report, item, placeSlug, reporterCount } = existing;
    const nextStatus = input.decision === "reject" ? "rejected" : "accepted";

    if (!canTransitionPriceReport(report.reportStatus, nextStatus)) {
      throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
    }

    const isPendingReport = and(
      eq(priceReports.id, report.id),
      eq(priceReports.reportStatus, "pending_review"),
    );
    // 감사 로그와 부속 변경을 CTE로 묶어 제보 상태와 한 문장에 쓴다. 갱신된 제보가 없으면 전부 되돌린다.
    const auditLog = (actionType: string, metadata: Record<string, unknown> = {}) =>
      tx.$with("audit").as(
        tx
          .insert(adminActions)
          .values({
            adminUserId: toAdminActionUserId(adminUser.id),
            actionType,
            targetType: "price_report",
            targetId: report.id,
            metadataJson: {
              placeId: placeSlug,
              label: report.label,
              amount: report.amount,
              ...metadata,
            },
          })
          .returning({ id: adminActions.id }),
      );

    if (nextStatus === "rejected") {
      const [claimedReport] = await tx
        .with(auditLog("reject_price_report"))
        .update(priceReports)
        .set({ reportStatus: nextStatus })
        .where(isPendingReport)
        .returning({ id: priceReports.id });

      if (!claimedReport) {
        throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
      }

      return {
        ok: true,
        message: "가격 정보를 반려했습니다.",
        source: "database" as const,
      };
    }

    const changedAt = new Date();
    const verificationStatus = decideVerificationStatus(reporterCount);
    const nextPrice = applyApprovedReport(item, report, reporterCount);
    const itemReportedAt = nextPrice.latestReportedAt ?? report.createdAt;
    const itemId = item?.id ?? crypto.randomUUID();
    const { representative, flagged, summary } = placePricingSummaryCtes(
      tx,
      report.placeId,
      changedAt,
      sql`greatest(${places.lastPriceUpdatedAt}, ${itemReportedAt.toISOString()}::timestamptz)`,
      {
        id: itemId,
        // 제보 뒤에 운영자가 항목 이름을 바꿨을 수 있어 기존 항목의 이름은 덮어쓰지 않는다.
        label: item?.label ?? report.label,
        isRepresentative: item?.isRepresentative ?? false,
        ...nextPrice,
      },
    );
    const isRepresentative = sql`${itemId}::uuid = (select id from representative)`;
    const savedItem = tx.$with("saved_item").as(
      item
        ? tx
            .update(priceItems)
            .set({
              ...nextPrice,
              isRepresentative: sql`coalesce(${isRepresentative}, ${priceItems.isRepresentative})`,
              updatedAt: changedAt,
            })
            .where(eq(priceItems.id, itemId))
            .returning({ id: priceItems.id })
        : tx
            .insert(priceItems)
            .values({
              ...nextPrice,
              id: itemId,
              placeId: report.placeId,
              label: report.label,
              normalizedLabel: report.normalizedLabel,
              currency: "KRW",
              isRepresentative,
              createdByUserId: report.reporterUserId,
              updatedAt: changedAt,
            })
            .returning({ id: priceItems.id }),
    );
    // 검증된 가격이면 먼저 승인된 같은 가격 제보의 이력도 검증됨으로 바꾼다.
    const verifiedHistory = tx.$with("verified_history").as(
      tx
        .update(priceReports)
        .set({ snapshotVerificationStatus: "verified" })
        .where(
          and(
            sql`${verificationStatus} = 'verified'`,
            eq(priceReports.placeId, report.placeId),
            eq(priceReports.normalizedLabel, report.normalizedLabel),
            eq(priceReports.amount, report.amount),
            eq(priceReports.reportStatus, "accepted"),
          ),
        )
        .returning({ id: priceReports.id }),
    );
    const [claimedReport] = await tx
      .with(
        representative,
        flagged,
        summary,
        savedItem,
        verifiedHistory,
        auditLog("approve_price_report", {
          verifiedReportCount: reporterCount,
          verificationStatus,
        }),
      )
      .update(priceReports)
      .set({
        reportStatus: nextStatus,
        priceItemId: itemId,
        snapshotVerificationStatus: verificationStatus,
      })
      .where(isPendingReport)
      .returning({ id: priceReports.id });

    if (!claimedReport) {
      throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
    }

    return {
      ok: true,
      message:
        itemReportedAt > report.createdAt
          ? "더 최근 가격이 있어 이력으로만 남기고 현재 가격은 유지했습니다."
          : "가격 정보를 반영했습니다.",
      source: "database" as const,
    };
  }).catch(rethrowPlaceBusy);
}

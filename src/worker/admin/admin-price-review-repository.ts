import { and, eq, sql, type AnyColumn } from "drizzle-orm";

import { adminActions, places, priceItems, priceReports } from "@/db/schema";
import type { PriceReportModerationInput } from "@/features/places/write-schema";
import {
  formatDate,
  placePricingLock,
  rethrowPlaceBusy,
  refreshWorkerPlacePricingSummary,
  toAdminActionUserId,
} from "@/worker/admin/admin-price-helpers";
import { DomainError } from "@/worker/http/api-error";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import {
  canTransitionPriceReport,
  decideVerificationStatus,
} from "@/worker/services/price-report-rules";

type DataSource = "database";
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

    const [existingReport] = await tx
      .select({
        id: priceReports.id,
        placeId: places.id,
        placeSlug: places.slug,
        placeName: places.name,
        district: places.district,
        reporterUserId: priceReports.reporterUserId,
        reporterVisitorId: priceReports.reporterVisitorId,
        priceItemId: priceReports.priceItemId,
        label: priceReports.label,
        normalizedLabel: priceReports.normalizedLabel,
        amount: priceReports.amount,
        unitLabel: priceReports.unitLabel,
        comment: priceReports.comment,
        reportStatus: priceReports.reportStatus,
        createdAt: priceReports.createdAt,
      })
      .from(priceReports)
      .innerJoin(places, eq(priceReports.placeId, places.id))
      .where(and(eq(priceReports.id, reportId), eq(places.status, "active")))
      .limit(1);

    if (!existingReport) {
      throw new DomainError("NOT_FOUND", "가격 정보를 찾지 못했습니다.");
    }

    if (
      !canTransitionPriceReport(
        existingReport.reportStatus,
        input.decision === "reject" ? "rejected" : "accepted",
      )
    ) {
      throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
    }

    const changedAt = new Date();

    if (input.decision === "reject") {
      const [claimedReport] = await tx
        .update(priceReports)
        .set({ reportStatus: "rejected" })
        .where(
          and(
            eq(priceReports.id, existingReport.id),
            eq(priceReports.reportStatus, "pending_review"),
          ),
        )
        .returning({ id: priceReports.id });

      if (!claimedReport) {
        throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
      }

      await tx.insert(adminActions).values({
        adminUserId: toAdminActionUserId(adminUser.id),
        actionType: "reject_price_report",
        targetType: "price_report",
        targetId: existingReport.id,
        metadataJson: {
          placeId: existingReport.placeSlug,
          label: existingReport.label,
          amount: existingReport.amount,
        },
      });

      return {
        ok: true,
      message: "가격 정보를 반려했습니다.",
        source: "database" as DataSource,
        item: {
          id: existingReport.id,
          placeId: existingReport.placeSlug,
          placeName: existingReport.placeName,
          district: existingReport.district,
          label: existingReport.label,
          amount: existingReport.amount,
          unitLabel: existingReport.unitLabel ?? undefined,
          comment: existingReport.comment ?? undefined,
          createdAt: formatDate(existingReport.createdAt),
        },
      };
    }

    const [claimedReport] = await tx
      .update(priceReports)
      .set({
        reportStatus: "accepted",
        snapshotVerificationStatus: "unverified",
      })
      .where(
        and(
          eq(priceReports.id, existingReport.id),
          eq(priceReports.reportStatus, "pending_review"),
        ),
      )
      .returning({ id: priceReports.id });

    if (!claimedReport) {
      throw new DomainError("CONFLICT", "이미 처리된 가격 정보입니다.");
    }

    let matchedPriceItemId = existingReport.priceItemId;

    if (!matchedPriceItemId) {
      const [matchedPriceItem] = await tx
        .select({ id: priceItems.id })
        .from(priceItems)
        .where(
          and(
            eq(priceItems.placeId, existingReport.placeId),
            eq(priceItems.normalizedLabel, existingReport.normalizedLabel),
          ),
        )
        .limit(1);

      matchedPriceItemId = matchedPriceItem?.id ?? null;
    }

    const [acceptedCountRow] = await tx
      .select({
        count: sql<number>`count(distinct coalesce(${priceReports.reporterUserId}::text, ${priceReports.reporterVisitorId}, ${priceReports.id}::text))::int`,
      })
      .from(priceReports)
      .where(
        and(
          eq(priceReports.placeId, existingReport.placeId),
          eq(priceReports.normalizedLabel, existingReport.normalizedLabel),
          eq(priceReports.amount, existingReport.amount),
          eq(priceReports.reportStatus, "accepted"),
        ),
      )
      .limit(1);
    const nextVerifiedReportCount = Number(acceptedCountRow?.count ?? 0);
    const nextVerificationStatus = decideVerificationStatus(
      nextVerifiedReportCount,
    );

    // 가격의 기준일은 승인 시각이 아니라 제보 시각이다.
    const reportedAt = existingReport.createdAt;
    let itemReportedAt = reportedAt;

    if (matchedPriceItemId) {
      // 항목보다 오래된 제보는 이력으로만 남기고 현재 가격을 되돌리지 않는다.
      const isOlder = sql`${priceItems.latestReportedAt} > ${reportedAt.toISOString()}::timestamptz`;
      const unlessOlder = (column: AnyColumn, next: unknown) =>
        sql`case when ${isOlder} then ${column} else ${next} end`;
      // 오래된 제보라도 현재 가격과 금액이 같으면 검증 근거가 된다.
      const isOtherPrice = sql`${isOlder} and ${priceItems.amount} <> ${existingReport.amount}`;
      const [updatedPriceItem] = await tx
        .update(priceItems)
        .set({
          label: unlessOlder(priceItems.label, existingReport.label),
          normalizedLabel: unlessOlder(
            priceItems.normalizedLabel,
            existingReport.normalizedLabel,
          ),
          amount: unlessOlder(priceItems.amount, existingReport.amount),
          unitLabel: unlessOlder(priceItems.unitLabel, existingReport.unitLabel),
          isActive: unlessOlder(priceItems.isActive, true),
          verificationStatus: sql`case when ${isOtherPrice} then ${priceItems.verificationStatus} else ${nextVerificationStatus} end`,
          verifiedReportCount: sql`case when ${isOtherPrice} then ${priceItems.verifiedReportCount} else ${nextVerifiedReportCount}::int end`,
          latestReportedAt: sql`greatest(${priceItems.latestReportedAt}, ${reportedAt.toISOString()}::timestamptz)`,
          updatedAt: changedAt,
        })
        .where(eq(priceItems.id, matchedPriceItemId))
        .returning({ latestReportedAt: priceItems.latestReportedAt });

      itemReportedAt = updatedPriceItem?.latestReportedAt ?? reportedAt;
    } else {
      const [createdPriceItem] = await tx
        .insert(priceItems)
        .values({
          placeId: existingReport.placeId,
          label: existingReport.label,
          normalizedLabel: existingReport.normalizedLabel,
          amount: existingReport.amount,
          currency: "KRW",
          unitLabel: existingReport.unitLabel,
          isActive: true,
          isRepresentative: false,
          verificationStatus: nextVerificationStatus,
          verifiedReportCount: nextVerifiedReportCount,
          latestReportedAt: reportedAt,
          createdByUserId: existingReport.reporterUserId ?? null,
        })
        .returning({ id: priceItems.id });

      matchedPriceItemId = createdPriceItem.id;
    }

    await tx
      .update(priceReports)
      .set({
        priceItemId: matchedPriceItemId,
        snapshotVerificationStatus: nextVerificationStatus,
      })
      .where(eq(priceReports.id, existingReport.id));

    if (nextVerificationStatus === "verified") {
      await tx
        .update(priceReports)
        .set({ snapshotVerificationStatus: "verified" })
        .where(
          and(
            eq(priceReports.placeId, existingReport.placeId),
            eq(priceReports.normalizedLabel, existingReport.normalizedLabel),
            eq(priceReports.amount, existingReport.amount),
            eq(priceReports.reportStatus, "accepted"),
          ),
        );
    }

    await refreshWorkerPlacePricingSummary(
      tx,
      existingReport.placeId,
      changedAt,
      sql`greatest(${places.lastPriceUpdatedAt}, ${itemReportedAt.toISOString()}::timestamptz)`,
    );
    const [refreshedPriceItem] = await tx
      .select({
        label: priceItems.label,
        amount: priceItems.amount,
        unitLabel: priceItems.unitLabel,
        verificationStatus: priceItems.verificationStatus,
      })
      .from(priceItems)
      .where(eq(priceItems.id, matchedPriceItemId))
      .limit(1);

    await tx.insert(adminActions).values({
      adminUserId: toAdminActionUserId(adminUser.id),
      actionType: "approve_price_report",
      targetType: "price_report",
      targetId: existingReport.id,
      metadataJson: {
        placeId: existingReport.placeSlug,
        label: existingReport.label,
        amount: existingReport.amount,
        verifiedReportCount: nextVerifiedReportCount,
        verificationStatus: nextVerificationStatus,
      },
    });

    return {
      ok: true,
      message:
        itemReportedAt > reportedAt
          ? "더 최근 가격이 있어 이력으로만 남기고 현재 가격은 유지했습니다."
          : "가격 정보를 반영했습니다.",
      source: "database" as DataSource,
      item: {
        id: existingReport.id,
        placeId: existingReport.placeSlug,
        placeName: existingReport.placeName,
        district: existingReport.district,
        label: existingReport.label,
        amount: existingReport.amount,
        unitLabel: existingReport.unitLabel ?? undefined,
        comment: existingReport.comment ?? undefined,
        createdAt: formatDate(existingReport.createdAt),
        existingPriceLabel: refreshedPriceItem?.label ?? undefined,
        existingPriceAmount: refreshedPriceItem?.amount ?? undefined,
        existingPriceUnitLabel: refreshedPriceItem?.unitLabel ?? undefined,
        existingPriceVerificationStatus:
          refreshedPriceItem?.verificationStatus ?? undefined,
      },
    };
  }).catch(rethrowPlaceBusy);
}

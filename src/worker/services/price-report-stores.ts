import { and, eq, sql } from "drizzle-orm";

import { priceItems, priceReports } from "@/db/schema";
import { getPlaceById } from "@/features/places/queries";
import {
  getWorkerDb,
  isWorkerDatabaseEnabled,
  isWorkerMockDataEnabled,
  withExistingOrNewWorkerDatabaseConnection,
  type WorkerDatabaseBindings,
} from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import { getActivePlaceIdentityBySlug } from "@/worker/places/places-write-support";
import {
  createPriceReportService,
  type PriceReportStore,
} from "@/worker/services/price-report-service";

function createDatabasePriceReportStore(
  env: WorkerDatabaseBindings,
): PriceReportStore {
  return {
    source: "database",
    findActivePlace: (slug) =>
      withExistingOrNewWorkerDatabaseConnection(env, () =>
        getActivePlaceIdentityBySlug(getWorkerDb(env), slug),
      ),
    createIfAbsent: (report) =>
      withExistingOrNewWorkerDatabaseConnection(env, async () => {
        const db = getWorkerDb(env);
        const [matchedPriceItem] = await db
          .select({ id: priceItems.id })
          .from(priceItems)
          .where(
            and(
              eq(priceItems.placeId, report.placeId),
              eq(priceItems.normalizedLabel, report.normalizedLabel),
            ),
          )
          .limit(1);
        const [created] = await db
          .insert(priceReports)
          .values({
            placeId: report.placeId,
            priceItemId: matchedPriceItem?.id ?? null,
            reporterUserId: report.actor.user?.id ?? null,
            reporterVisitorId: report.actor.visitorId,
            submissionKey: report.submissionKey,
            label: report.label,
            normalizedLabel: report.normalizedLabel,
            amount: report.amount,
            currency: "KRW",
            unitLabel: report.unitLabel,
            comment: report.comment,
            reportStatus: "pending_review",
            snapshotVerificationStatus: "unverified",
          })
          .onConflictDoNothing({ target: priceReports.submissionKey })
          .returning({ id: priceReports.id });
        const existing =
          created ??
          (
            await db
              .select({ id: priceReports.id })
              .from(priceReports)
              .where(eq(priceReports.submissionKey, report.submissionKey))
              .limit(1)
          )[0];

        if (!existing) {
          throw new DomainError(
            "INTERNAL_ERROR",
            "가격 정보를 저장하지 못했습니다.",
          );
        }

        return existing;
      }),
    // 먼 DB에서는 왕복이 곧 지연이라, 건수와 무관하게 insert 한 문장으로 끝낸다.
    createManyIfAbsent: (reports) =>
      withExistingOrNewWorkerDatabaseConnection(env, async () => {
        await getWorkerDb(env)
          .insert(priceReports)
          .values(
            reports.map((report) => ({
              placeId: report.placeId,
              priceItemId: sql<string | null>`(
                select i.id from price_items i
                 where i.place_id = ${report.placeId}
                   and i.normalized_label = ${report.normalizedLabel}
                 limit 1
              )`,
              reporterUserId: report.actor.user?.id ?? null,
              reporterVisitorId: report.actor.visitorId,
              submissionKey: report.submissionKey,
              label: report.label,
              normalizedLabel: report.normalizedLabel,
              amount: report.amount,
              currency: "KRW",
              unitLabel: report.unitLabel,
              comment: report.comment,
              reportStatus: "pending_review" as const,
              snapshotVerificationStatus: "unverified" as const,
            })),
          )
          .onConflictDoNothing({ target: priceReports.submissionKey });
      }),
  };
}

function createMockPriceReportStore(): PriceReportStore {
  return {
    source: "mock",
    async findActivePlace(slug) {
      const place = getPlaceById(slug);

      return place ? { id: place.id, slug: place.id, name: place.name } : null;
    },
    async createIfAbsent() {
      return { id: `vite-price-report-${crypto.randomUUID()}` };
    },
    async createManyIfAbsent() {},
  };
}

/** DB/mock/미설정 분기는 여기 한 곳에서만 고른다. 라우트는 이 분기를 알지 못한다. */
export function getPriceReportService(env: WorkerDatabaseBindings) {
  if (isWorkerDatabaseEnabled(env)) {
    return createPriceReportService(createDatabasePriceReportStore(env));
  }

  if (isWorkerMockDataEnabled(env)) {
    return createPriceReportService(createMockPriceReportStore());
  }

  throw new DomainError(
    "DATABASE_UNAVAILABLE",
    "가격 정보를 저장하지 못했습니다.",
  );
}

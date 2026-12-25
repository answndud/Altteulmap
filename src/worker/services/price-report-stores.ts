import { sql } from "drizzle-orm";

import { getPlaceById } from "@/features/places/queries";
import {
  getWorkerDb,
  withExistingOrNewWorkerDatabaseConnection,
  type WorkerDatabaseBindings,
} from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import type { WorkerDbExecutor } from "@/worker/places/places-write-support";
import { priceReportSubmissionKeySql } from "@/worker/places/price-report-identity";
import {
  createPriceReportService,
  type NewPriceReport,
  type PriceReportPlace,
  type PriceReportStore,
} from "@/worker/services/price-report-service";
import { selectBackend } from "@/worker/services/backend";

type SavedRow = PriceReportPlace & { report_id: string | null };

const activePlace = (slug: string) =>
  sql`select id, slug, name from places where slug = ${slug} and status = 'active'`;
const submissionKey = (keySuffix: string) =>
  priceReportSubmissionKeySql(sql`place.id::text`, sql`${keySuffix}::text`);

/**
 * 장소·항목 조회와 저장을 한 문장으로 끝낸다. 먼 DB에서는 왕복이 곧 지연이다.
 * 활성 장소가 없으면 빈 결과, 같은 키의 제보가 이미 있으면 report_id가 null이다.
 */
async function insertReports(
  db: WorkerDbExecutor,
  placeSlug: string,
  reports: NewPriceReport[],
) {
  const rows = reports.map(
    (report) => sql`
      select place.id, ${submissionKey(report.keySuffix)},
        (select i.id from price_items i
          where i.place_id = place.id and i.normalized_label = ${report.normalizedLabel}::varchar),
        ${report.actor.user?.id ?? null}::uuid, ${report.actor.visitorId}::varchar,
        ${report.label}::varchar, ${report.normalizedLabel}::varchar, ${report.amount}::int,
        ${report.unitLabel}::varchar, ${report.comment}::text,
        'pending_review'::price_report_status, 'unverified'::verification_status
      from place`,
  );

  return await db.execute<SavedRow>(sql`
    with place as (${activePlace(placeSlug)}),
    created as (
      insert into price_reports (place_id, submission_key, price_item_id, reporter_user_id,
        reporter_visitor_id, label, normalized_label, amount, unit_label, comment, report_status,
        snapshot_verification_status)
      ${sql.join(rows, sql` union all `)}
      on conflict (submission_key) do nothing
      returning id
    )
    select place.id, place.slug, place.name, created.id as report_id
    from place left join created on true`);
}

async function findByKey(db: WorkerDbExecutor, placeSlug: string, report: NewPriceReport) {
  const [found] = await db.execute<PriceReportPlace & { report_id: string; report_status: string }>(sql`
    with place as (${activePlace(placeSlug)})
    select place.id, place.slug, place.name, r.id as report_id, r.report_status
    from place join price_reports r on r.submission_key = ${submissionKey(report.keySuffix)}`);

  return found;
}

const toPlace = ({ id, slug, name }: PriceReportPlace) => ({ id, slug, name });

function createDatabasePriceReportStore(
  env: WorkerDatabaseBindings,
): PriceReportStore {
  return {
    source: "database",
    createIfAbsent: (placeSlug, report) =>
      withExistingOrNewWorkerDatabaseConnection(env, async () => {
        const db = getWorkerDb(env);
        const [saved] = await insertReports(db, placeSlug, [report]);

        if (!saved) {
          return null;
        }

        const place = toPlace(saved);

        if (saved.report_id) {
          return { id: saved.report_id, place };
        }

        const conflicting = await findByKey(db, placeSlug, report);

        if (conflicting?.report_status === "pending_review") {
          return { id: conflicting.report_id, place };
        }

        // 처리가 끝난 제보는 키를 내려놓고 새 제보를 받는다. 동시 재전송은 행 잠금과 unique로 한 건이 된다.
        const id = await db.transaction(async (tx) => {
          await tx.execute(sql`
            update price_reports r set submission_key = null
            from (${activePlace(placeSlug)}) place
            where r.submission_key = ${submissionKey(report.keySuffix)}
              and r.report_status <> 'pending_review'`);

          const [created] = await insertReports(tx, placeSlug, [report]);

          return created?.report_id ?? (await findByKey(tx, placeSlug, report))?.report_id;
        });

        if (!id) {
          throw new DomainError(
            "INTERNAL_ERROR",
            "가격 정보를 저장하지 못했습니다.",
          );
        }

        return { id, place };
      }),
    createManyIfAbsent: (placeSlug, reports) =>
      withExistingOrNewWorkerDatabaseConnection(env, async () => {
        const [saved] = await insertReports(getWorkerDb(env), placeSlug, reports);

        return saved ? toPlace(saved) : null;
      }),
  };
}

function createMockPriceReportStore(): PriceReportStore {
  const findPlace = (slug: string) => {
    const place = getPlaceById(slug);

    return place ? { id: place.id, slug: place.id, name: place.name } : null;
  };

  return {
    source: "mock",
    async createIfAbsent(placeSlug) {
      const place = findPlace(placeSlug);

      return place && { id: `vite-price-report-${crypto.randomUUID()}`, place };
    },
    async createManyIfAbsent(placeSlug) {
      return findPlace(placeSlug);
    },
  };
}

/** DB/mock/미설정 분기는 여기 한 곳에서만 고른다. 라우트는 이 분기를 알지 못한다. */
export function getPriceReportService(env: WorkerDatabaseBindings) {
  return selectBackend(
    env,
    {
      database: () => createPriceReportService(createDatabasePriceReportStore(env)),
      mock: () => createPriceReportService(createMockPriceReportStore()),
    },
    "가격 정보를 저장하지 못했습니다.",
  );
}

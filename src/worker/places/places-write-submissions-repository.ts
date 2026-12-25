import { sql } from "drizzle-orm";

import {
  placeCategories,
  places,
  priceItems,
  priceReports,
} from "@/db/schema";
import {
  normalizePriceLabel,
  slugifyPlaceName,
} from "@/features/places/normalization";
import type { PlaceSubmissionInput } from "@/features/submission/schema";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";
import { getPriceReportSubmissionKey } from "@/worker/places/price-report-identity";

/** 분류 id와, 이름이 겹치면 -2, -3을 붙인 첫 빈 slug를 한 번에 읽는다. */
async function readSubmissionTarget(
  db: ReturnType<typeof getWorkerDb>,
  categorySlug: string,
  baseSlug: string,
) {
  const rootSlug = baseSlug || `place-${Date.now()}`;
  const [target] = await db.execute<{ category_id: string | null; slug: string | null }>(sql`
    select
      (select id from categories where slug = ${categorySlug}) as category_id,
      (
        select candidate.slug
        from (
          select n, ${rootSlug}::text || case when n = 1 then '' else '-' || n end as slug
          from generate_series(1, 1000) n
        ) candidate
        where not exists (select 1 from places p where p.slug = candidate.slug)
        order by candidate.n
        limit 1
      ) as slug`);

  return target;
}

const SLUG_ATTEMPTS = 8;

/** 조회와 삽입 사이에 다른 등록이 같은 slug를 차지한 경우만 골라낸다. */
function isSlugConflict(error: unknown) {
  let current = error;

  // drizzle은 원래 오류를 cause에 담아 감싼다.
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const { code, constraint_name, cause } = current as Record<string, unknown>;

    if (code === "23505") {
      return constraint_name === "places_slug_unique";
    }

    current = cause;
  }

  return false;
}

export async function createDatabasePlaceSubmission(
  env: WorkerDatabaseBindings,
  input: PlaceSubmissionInput,
  actor: WorkerPublicWriteActor,
) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await insertPlaceSubmission(env, input, actor);
    } catch (error) {
      if (attempt >= SLUG_ATTEMPTS || !isSlugConflict(error)) {
        throw error;
      }
    }
  }
}

async function insertPlaceSubmission(
  env: WorkerDatabaseBindings,
  input: PlaceSubmissionInput,
  actor: WorkerPublicWriteActor,
) {
  const db = getWorkerDb(env);
  const target = await readSubmissionTarget(db, input.categorySlug, slugifyPlaceName(input.name));

  if (!target?.category_id) {
    throw new Error("Selected category does not exist.");
  }

  if (!target.slug) {
    throw new Error("No place slug is available.");
  }

  let representativeIndex = 0;

  input.priceItems.forEach((item, index) => {
    if (item.amount < input.priceItems[representativeIndex].amount) {
      representativeIndex = index;
    }
  });

  const slug = target.slug;
  const now = new Date();
  const createdByUserId = actor.user?.id ?? null;
  // id를 미리 만들어 서로 참조하는 네 테이블을 한 문장으로 쓴다. 먼 DB에서는 왕복이 곧 지연이다.
  const placeId = crypto.randomUUID();
  const items = input.priceItems.map((item) => ({
    id: crypto.randomUUID(),
    label: item.label,
    normalizedLabel: normalizePriceLabel(item.label),
    amount: item.amount,
    currency: "KRW" as const,
    unitLabel: item.unitLabel || null,
  }));
  const createdPlace = db.$with("created_place").as(
    db
      .insert(places)
      .values({
        id: placeId,
        slug,
        name: input.name,
        businessName: input.businessName || null,
        description: null,
        note: input.note || null,
        roadAddress: input.roadAddress,
        district: input.district,
        latitude: null,
        longitude: null,
        status: "pending_review",
        primaryCategorySlug: input.categorySlug,
        representativePriceAmount: items[representativeIndex].amount,
        representativePriceLabel: items[representativeIndex].label,
        likeCount: 0,
        dislikeCount: 0,
        verifiedPriceItemCount: 0,
        lastPriceUpdatedAt: now,
        createdByUserId,
      })
      .returning({ id: places.id }),
  );
  const createdCategory = db.$with("created_category").as(
    db
      .insert(placeCategories)
      .values({ placeId, categoryId: target.category_id, isPrimary: true })
      .returning({ placeId: placeCategories.placeId }),
  );
  const createdItems = db.$with("created_items").as(
    db
      .insert(priceItems)
      .values(
        items.map((item, index) => ({
          ...item,
          placeId,
          isActive: true,
          isRepresentative: index === representativeIndex,
          verificationStatus: "unverified" as const,
          verifiedReportCount: 0,
          latestReportedAt: now,
          createdByUserId,
        })),
      )
      .returning({ id: priceItems.id }),
  );

  await db
    .with(createdPlace, createdCategory, createdItems)
    .insert(priceReports)
    .values(
      items.map(({ id: priceItemId, ...item }) => ({
        ...item,
        placeId,
        priceItemId,
        comment: "신규 제보 등록",
        reportStatus: "pending_review" as const,
        snapshotVerificationStatus: "unverified" as const,
        reporterUserId: createdByUserId,
        reporterVisitorId: actor.visitorId,
        submissionKey: getPriceReportSubmissionKey(placeId, { ...item, actor }),
        createdAt: now,
      })),
    );

  return {
    ok: true,
    message: "장소 등록 요청이 접수되었습니다. 검토 후 공개 목록에 반영됩니다.",
    mock: false,
    source: "database" as const,
    preview: {
      id: slug,
      name: input.name,
      categorySlug: input.categorySlug,
      roadAddress: input.roadAddress,
      district: input.district,
      priceItems: input.priceItems.map((item) => ({
        label: item.label,
        amount: item.amount,
        unitLabel: item.unitLabel || undefined,
      })),
    },
  };
}

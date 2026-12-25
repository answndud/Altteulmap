import { config } from "dotenv";
import { eq } from "drizzle-orm";

import { hashPassword } from "../features/auth/password";
import { categoryGroups } from "../features/categories/catalog";
import { mockPlaces } from "../features/places/catalog-data";
import { normalizePriceLabel } from "../features/places/normalization";
import { mockReports } from "../features/reports/mock-data";

// .env를 읽기 전에 확인한다. 로컬 시드 허용은 실행한 쪽의 환경 변수로만 받는다.
const allowLocalSeed = process.env.ALLOW_LOCAL_SEED === "1";
config({ quiet: true });

process.env.USE_MOCK_DATA = "false";

function assertSeedTarget() {
  const rawUrl = process.env.DATABASE_URL;

  if (!rawUrl) {
    throw new Error("DATABASE_URL is required to run the seed.");
  }

  const url = new URL(rawUrl);
  const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const viaTunnel = process.env.PRODUCTION_VIA_SSH_TUNNEL === "1";
  const productionConfirmed =
    process.env.ALLOW_NONLOCAL_SEED === "1" &&
    process.env.PRODUCTION_SEED_CONFIRM === "I_UNDERSTAND_DESTRUCTIVE_SEED";

  if (viaTunnel && allowLocalSeed) {
    throw new Error(
      "Refusing to run seed: ALLOW_LOCAL_SEED=1 cannot be combined with PRODUCTION_VIA_SSH_TUNNEL=1. Use npm run db:seed:production for production.",
    );
  }

  // loopback은 운영으로 가는 SSH 터널일 수도 있으므로 host만으로는 로컬이라고 판단하지 않는다.
  if (isLoopback && !viaTunnel) {
    if (!allowLocalSeed) {
      throw new Error(
        "Refusing to run destructive seed without ALLOW_LOCAL_SEED=1. For the local database use npm run db:local:seed.",
      );
    }
  } else if (!productionConfirmed) {
    throw new Error(
      "Refusing to run destructive seed against a non-local database. Use db:seed:production only after its empty-database preflight and explicit confirmation.",
    );
  }
}

assertSeedTarget();

function toDate(value: string) {
  return new Date(`${value}T12:00:00+09:00`);
}

async function main() {
  const { getDb } = await import("./client");
  const {
    adminActions,
    authAccounts,
    authSessions,
    bookmarks,
    categories,
    comments,
    contentReports,
    placeCategories,
    places,
    placeReactions,
    priceItems,
    priceReports,
    users,
  } = await import("./schema");

  const db = getDb();

  await db.transaction(async (tx) => {
    await tx.delete(adminActions);
    await tx.delete(contentReports);
    await tx.delete(bookmarks);
    await tx.delete(placeReactions);
    await tx.delete(comments);
    await tx.delete(priceReports);
    await tx.delete(priceItems);
    await tx.delete(placeCategories);
    await tx.delete(places);
    await tx.delete(authAccounts);
    await tx.delete(authSessions);
    await tx.delete(categories);
    await tx.delete(users);

    const adminUserId = crypto.randomUUID();
    const demoUserId = crypto.randomUUID();
    const adminPasswordHash = await hashPassword(
      process.env.AUTH_ADMIN_PASSWORD ?? "admin1234",
    );
    const demoPasswordHash = await hashPassword(
      process.env.AUTH_DEMO_PASSWORD ?? "demo1234",
    );

    await tx.insert(users).values([
      {
        id: adminUserId,
        email: "admin@altteulmap.local",
        nickname: "운영자",
        role: "admin",
      },
      {
        id: demoUserId,
        email: "demo@altteulmap.local",
        nickname: "근처 주민",
        role: "user",
      },
    ]);

    await tx.insert(authAccounts).values([
      {
        userId: adminUserId,
        provider: "credentials",
        providerAccountId: "admin@altteulmap.local",
        type: "credentials",
        passwordHash: adminPasswordHash,
      },
      {
        userId: demoUserId,
        provider: "credentials",
        providerAccountId: "demo@altteulmap.local",
        type: "credentials",
        passwordHash: demoPasswordHash,
      },
    ]);

    const categoryRows = categoryGroups.flatMap((group, groupIndex) => {
      const parentId = crypto.randomUUID();

      return [
        {
          id: parentId,
          parentId: null,
          slug: group.slug,
          name: group.name,
          sortOrder: groupIndex,
          isActive: true,
        },
        ...group.children.map((category, childIndex) => ({
          id: crypto.randomUUID(),
          parentId,
          slug: category.slug,
          name: category.name,
          sortOrder: childIndex,
          isActive: true,
        })),
      ];
    });

    await tx.insert(categories).values(categoryRows);

    const categoryIdBySlug = new Map(
      categoryRows.map((category) => [category.slug, category.id]),
    );
    const placeInternalIdBySlug = new Map<string, string>();

    for (const place of mockPlaces) {
      const placeId = crypto.randomUUID();
      const isImportedGoodprice = place.id.startsWith("goodprice-");
      const sourceProvider = isImportedGoodprice ? "goodprice" : "seed";
      const sourceImportBatch = isImportedGoodprice
        ? place.lastPriceUpdatedAt
        : "local-seed";
      const validPriceItems = place.priceItems.filter((item) => item.amount > 0);
      // 최신 가격과 같은 이력(이름·금액·날짜)은 아래에서 최신 가격으로 한 번만 넣는다.
      const priceKey = (label: string, amount: number, date: string) =>
        JSON.stringify([normalizePriceLabel(label), amount, date]);
      const currentPriceKeys = new Set(
        validPriceItems.map((item) => priceKey(item.label, item.amount, item.reportedAt)),
      );
      const validHistory = place.history.filter(
        (entry) =>
          entry.amount > 0 &&
          !currentPriceKeys.has(priceKey(entry.label, entry.amount, entry.recordedAt)),
      );
      placeInternalIdBySlug.set(place.id, placeId);

      await tx.insert(places).values({
        id: placeId,
        slug: place.id,
        name: place.name,
        businessName: place.businessName ?? null,
        description: place.description,
        note: place.note,
        roadAddress: place.address,
        district: place.district,
        sourceProvider,
        sourceExternalId: place.id,
        sourceImportBatch,
        latitude: place.latitude,
        longitude: place.longitude,
        status: "active",
        primaryCategorySlug: place.categorySlug,
        representativePriceAmount: place.representativePriceAmount,
        representativePriceLabel: place.representativePriceLabel,
        likeCount: place.likeCount,
        dislikeCount: place.dislikeCount,
        verifiedPriceItemCount: validPriceItems.filter(
          (item) => item.verificationStatus === "verified",
        ).length,
        lastPriceUpdatedAt: toDate(place.lastPriceUpdatedAt),
        createdByUserId: demoUserId,
      });

      const categoryId = categoryIdBySlug.get(place.categorySlug);

      if (categoryId) {
        await tx.insert(placeCategories).values({
          placeId,
          categoryId,
          isPrimary: true,
        });
      }

      const priceItemRows = await tx
        .insert(priceItems)
        .values(
          validPriceItems.map((item) => ({
            placeId,
            sourceProvider,
            sourceExternalId: `${place.id}:${item.id}`,
            sourceImportBatch,
            label: item.label,
            normalizedLabel: normalizePriceLabel(item.label),
            amount: item.amount,
            currency: "KRW" as const,
            unitLabel: item.unitLabel ?? null,
            isActive: true,
            isRepresentative: item.label === place.representativePriceLabel,
            verificationStatus: item.verificationStatus,
            verifiedReportCount: item.verificationStatus === "verified" ? 2 : 0,
            latestReportedAt: toDate(item.reportedAt),
            createdByUserId: demoUserId,
          })),
        )
        .returning({
          id: priceItems.id,
          normalizedLabel: priceItems.normalizedLabel,
        });

      const priceItemIdByNormalizedLabel = new Map(
        priceItemRows.map((item) => [item.normalizedLabel, item.id]),
      );

      await tx.insert(priceReports).values([
        ...validHistory.map((entry) => ({
          placeId,
          sourceProvider,
          sourceExternalId: `${place.id}:${entry.id}`,
          sourceImportBatch,
          priceItemId:
            priceItemIdByNormalizedLabel.get(normalizePriceLabel(entry.label)) ??
            null,
          reporterUserId: demoUserId,
          label: entry.label,
          normalizedLabel: normalizePriceLabel(entry.label),
          amount: entry.amount,
          currency: "KRW",
          unitLabel: null,
          comment: "이력 시드 데이터",
          reportStatus: "accepted" as const,
          snapshotVerificationStatus: entry.verificationStatus,
          createdAt: toDate(entry.recordedAt),
        })),
        ...validPriceItems.map((item) => ({
          placeId,
          sourceProvider,
          sourceExternalId: `${place.id}:${item.id}:current`,
          sourceImportBatch,
          priceItemId:
            priceItemIdByNormalizedLabel.get(normalizePriceLabel(item.label)) ??
            null,
          reporterUserId: demoUserId,
          label: item.label,
          normalizedLabel: normalizePriceLabel(item.label),
          amount: item.amount,
          currency: "KRW",
          unitLabel: item.unitLabel ?? null,
          comment: "최신 가격 시드 데이터",
          reportStatus: "accepted" as const,
          snapshotVerificationStatus: item.verificationStatus,
          createdAt: toDate(item.reportedAt),
        })),
      ]);

      if (place.comments.length > 0) {
        await tx.insert(comments).values(
          place.comments.map((comment) => ({
            placeId,
            userId: demoUserId,
            body: comment.body,
            status: "visible" as const,
            createdAt: toDate(comment.createdAt),
            updatedAt: toDate(comment.createdAt),
          })),
        );
      }
    }

    for (const report of mockReports) {
      const targetId = placeInternalIdBySlug.get(report.placeId);

      if (!targetId) {
        continue;
      }

      await tx.insert(contentReports).values({
        reporterUserId: demoUserId,
        targetType: "place",
        targetId,
        reasonType: report.reasonType,
        detail: report.detail,
        status: report.status,
        createdAt: toDate(report.createdAt),
      });
    }

    const [schoolGimbapPlace] = await tx
      .select({
        id: places.id,
      })
      .from(places)
      .where(eq(places.slug, "school-gimbap"))
      .limit(1);

    if (schoolGimbapPlace) {
      await tx.insert(bookmarks).values({
        userId: demoUserId,
        placeId: schoolGimbapPlace.id,
      });
    }
  });

  process.stdout.write("Seed complete.\n");
}

main().catch((error) => {
  console.error("Seed failed.", error);
  process.exit(1);
});

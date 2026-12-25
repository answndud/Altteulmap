import type {
  PlacePreviewRecord,
  PlaceRecord,
} from "@/features/places/types";
import type { DatabasePlaceRow } from "@/worker/places/places-read-types";

export { sortPlaceRecords as sortPlacePreviewRecords } from "@/features/places/queries";

const dateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
});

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

export function toAuthorLabel(
  nickname: string | null,
  email: string | null,
  fallback: string,
) {
  if (nickname) {
    return nickname;
  }

  if (email) {
    return email.split("@")[0];
  }

  return fallback;
}

export function toPlacePreviewRecord(row: DatabasePlaceRow): PlacePreviewRecord {
  return {
    id: row.slug,
    name: row.name,
    businessName: row.businessName ?? undefined,
    categorySlug: row.primaryCategorySlug ?? "other-service",
    address: row.roadAddress,
    district: row.district,
    latitude: row.latitude ?? 37.5665,
    longitude: row.longitude ?? 126.978,
    representativePriceAmount: row.representativePriceAmount,
    representativePriceLabel: row.representativePriceLabel ?? "가격 정보 준비 중",
    verificationStatus:
      row.verifiedPriceItemCount > 0 ? "verified" : "unverified",
    lastPriceUpdatedAt: formatDate(row.lastPriceUpdatedAt),
    description:
      row.description ??
      "아직 장소 설명이 등록되지 않았습니다. 이후 정보가 쌓이면 내용을 보강할 수 있습니다.",
    note:
      row.note ??
      "운영 검토 전 단계이거나 추가 메모가 아직 등록되지 않았습니다.",
    likeCount: row.likeCount,
    dislikeCount: row.dislikeCount,
    viewerReaction: null,
  };
}

export function toPlaceRecord(
  row: DatabasePlaceRow,
  detail: Pick<PlaceRecord, "comments" | "commentCount" | "commentsNextCursor" | "history" | "priceItems"> & {
    reactionSummary: Pick<PlaceRecord, "likeCount" | "dislikeCount" | "viewerReaction">;
  },
): PlaceRecord {
  const { reactionSummary, ...rest } = detail;

  return { ...toPlacePreviewRecord(row), ...reactionSummary, ...rest };
}

export function toPlacePreviewRecords(rows: DatabasePlaceRow[]) {
  return rows.map((row) => toPlacePreviewRecord(row));
}

import type { PlacePreviewRecord } from "@/features/places/types";

export function formatKrw(amount: number) {
  return amount.toLocaleString("ko-KR");
}

/** 가격을 모르는 곳(0원)은 숫자 대신 말로 알린다. */
export function formatPriceOrUnknown(amount: number) {
  return amount > 0 ? formatKrw(amount) : "가격 모름";
}

/** 목록에 쓰는 짧은 동네 이름. 주소 끝 괄호에 적힌 법정동을 쓰고, 없으면 자치구를 쓴다. */
export function getNeighborhoodName(address: string, district: string) {
  const dongNames = [...address.matchAll(/\(([^)]*)\)/gu)]
    .map((match) => match[1]?.split(",")[0]?.trim() ?? "")
    .filter((name) => /(동|가|로)\d*$/u.test(name));

  return dongNames.at(-1) ?? district.split(" ").at(-1) ?? district;
}

/** 앞말 받침에 맞춰 을/를을 붙인다. */
export function withObjectParticle(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hasFinalConsonant = code >= 0 && code <= 11171 && code % 28 !== 0;

  return `${word}${hasFinalConsonant ? "을" : "를"}`;
}

export function formatKoreanDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);

  return year && month && day ? `${year}년 ${month}월 ${day}일` : null;
}

export function getPriceDateText(
  place: Pick<PlacePreviewRecord, "lastPriceUpdatedAt">,
  collectedAt: string | null,
) {
  const updatedAt = formatKoreanDate(place.lastPriceUpdatedAt);

  if (!updatedAt) {
    return "가격을 언제 확인했는지 알 수 없습니다.";
  }

  return collectedAt && place.lastPriceUpdatedAt.slice(0, 10) <= collectedAt
    ? `${updatedAt} 공공데이터 가격입니다. 그 뒤로 확인된 새 가격은 아직 없습니다.`
    : `${updatedAt}에 확인한 가격입니다.`;
}

/** 카카오맵이 공개한 길찾기 링크 형식(/link/to/이름,위도,경도)을 쓴다. */
export function createDirectionsHref(
  place: Pick<PlacePreviewRecord, "latitude" | "longitude" | "name">,
) {
  const name = encodeURIComponent(place.name.replaceAll(",", " "));

  return `https://map.kakao.com/link/to/${name},${place.latitude},${place.longitude}`;
}

export function createPhoneHref(phone: string | null) {
  return phone ? `tel:${phone.replace(/[^\d+]/gu, "")}` : null;
}

export function createReportHref(place: Pick<PlacePreviewRecord, "id" | "name">) {
  return `/report?${new URLSearchParams({
    placeId: place.id,
    placeName: place.name,
  }).toString()}`;
}

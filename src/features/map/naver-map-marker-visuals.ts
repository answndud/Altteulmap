import type { getLoadedNaverMapSdk } from "@/features/map/naver-map-sdk";
import type { PlacePreviewRecord } from "@/features/places/types";
import { formatPriceText } from "@/features/places/price";

type PlaceMarkerPriceInput = Pick<
  PlacePreviewRecord,
  "representativePriceAmount" | "verificationStatus"
>;

export function formatMarkerCount(count: number) {
  return new Intl.NumberFormat("ko-KR").format(count);
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function getPlaceMarkerVisual(
  place: PlaceMarkerPriceInput,
  isActive: boolean,
) {
  const label = formatPriceText(place.representativePriceAmount);
  const labelWidth = label.length * (isActive ? 9.3 : 8.9) + 24;
  const width = Math.ceil(Math.max(isActive ? 78 : 72, labelWidth));
  const height = isActive ? 34 : 31;
  const tailSize = isActive ? 9 : 8;

  return {
    label,
    canvasWidth: width + 16,
    canvasHeight: height + tailSize + 11,
    width,
    height,
    tailSize,
  };
}

export function getClusterMarkerVisual(placeCount: number) {
  if (placeCount >= 100) {
    return {
      hitSize: 52,
      badgeSize: 38,
      fontSize: 12,
      ringInset: 2.5,
    };
  }

  if (placeCount >= 20) {
    return {
      hitSize: 46,
      badgeSize: 34,
      fontSize: 11,
      ringInset: 2.5,
    };
  }

  return {
    hitSize: 40,
    badgeSize: 30,
    fontSize: 10,
    ringInset: 2,
  };
}

function createPlaceMarkerIconHtml(
  place: PlaceMarkerPriceInput,
  isActive: boolean,
) {
  const safeLabel = escapeHtml(formatPriceText(place.representativePriceAmount));
  const toneClass = isActive
    ? "altteulmap-marker-icon--active"
    : place.verificationStatus === "verified"
      ? "altteulmap-marker-icon--verified"
      : "altteulmap-marker-icon--unverified";

  return `
    <div class="altteulmap-marker-icon ${toneClass}">
      <span class="altteulmap-marker-icon__tail"></span>
      <span class="altteulmap-marker-icon__label">
        ${safeLabel}
      </span>
    </div>
  `;
}

export function createMapMarkerIcon(
  place: PlaceMarkerPriceInput,
  isActive: boolean,
  naver: ReturnType<typeof getLoadedNaverMapSdk>,
  offset = { x: 0, y: 0 },
) {
  const Point = naver?.maps.Point;
  const Size = naver?.maps.Size;

  if (!Point || !Size) {
    return undefined;
  }

  const visual = getPlaceMarkerVisual(place, isActive);

  return {
    content: createPlaceMarkerIconHtml(place, isActive),
    size: new Size(visual.canvasWidth, visual.canvasHeight),
    anchor: new Point(
      visual.canvasWidth / 2 - offset.x,
      visual.canvasHeight - offset.y,
    ),
  };
}

/** 묶음 마커 아래에 보이는 최저가 문구. 예: 6,000원~ */
export function formatClusterMinPrice(amount: number | undefined) {
  return amount && amount > 0 ? `${amount.toLocaleString("ko-KR")}원~` : null;
}

function createClusterIconHtml(placeCount: number, minPriceAmount?: number) {
  const priceLabel = formatClusterMinPrice(minPriceAmount);

  const sizeClass =
    placeCount >= 100
      ? "altteulmap-cluster-marker--lg"
      : placeCount >= 20
        ? "altteulmap-cluster-marker--md"
        : "altteulmap-cluster-marker--sm";

  return `
    <div class="altteulmap-cluster-marker ${sizeClass}">
      <span class="altteulmap-cluster-marker__badge">
        ${formatMarkerCount(placeCount)}
      </span>
      ${priceLabel ? `<span class="altteulmap-cluster-marker__price">${priceLabel}</span>` : ""}
    </div>
  `;
}

export function createClusterMarkerIcon(
  placeCount: number,
  naver: ReturnType<typeof getLoadedNaverMapSdk>,
  minPriceAmount?: number,
) {
  const Point = naver?.maps.Point;
  const Size = naver?.maps.Size;

  if (!Point || !Size) {
    return undefined;
  }

  const visual = getClusterMarkerVisual(placeCount);

  return {
    content: createClusterIconHtml(placeCount, minPriceAmount),
    size: new Size(visual.hitSize, visual.hitSize),
    anchor: new Point(visual.hitSize / 2, visual.hitSize / 2),
  };
}

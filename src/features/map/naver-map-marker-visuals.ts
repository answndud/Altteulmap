import { getCategoryBySlug } from "@/features/categories/catalog";
import type { getLoadedNaverMapSdk } from "@/features/map/naver-map-sdk";
import {
  classifyPriceLabel,
  getPriceDifference,
} from "@/features/places/price-catalog";
import { formatPriceOrUnknown } from "@/features/places/price";
import type { PlacePreviewRecord } from "@/features/places/types";

type PlaceMarkerSource = Pick<
  PlacePreviewRecord,
  "categorySlug" | "representativePriceAmount" | "representativePriceLabel"
>;

export type PlaceMarkerTag = {
  text: string;
  width: number;
  /** 보통 가격보다 싸다. */
  isCheap: boolean;
};

type PlaceMarkerState = {
  tag: PlaceMarkerTag;
  isActive: boolean;
  isDot: boolean;
};

export const PLACE_MARKER_HEIGHT = 32;
export const PLACE_MARKER_TAIL_HEIGHT = 7;
const PLACE_DOT_HIT_SIZE = 24;
const MAX_ITEM_NAME_LENGTH = 5;
const HANGUL_WIDTH = 12.5;
const LATIN_WIDTH = 7.8;
const TAG_PADDING = 20;

export function formatMarkerCount(count: number) {
  return count.toLocaleString("ko-KR");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getItemName(place: PlaceMarkerSource) {
  const label = place.representativePriceLabel;
  const itemName = classifyPriceLabel(label)?.item.name;

  if (itemName) {
    return itemName;
  }

  return label.length <= MAX_ITEM_NAME_LENGTH
    ? label
    : (getCategoryBySlug(place.categorySlug)?.name ?? label);
}

function estimateTextWidth(text: string) {
  return [...text].reduce(
    (width, character) =>
      width + (/[가-힣]/u.test(character) ? HANGUL_WIDTH : LATIN_WIDTH),
    0,
  );
}

/** 지도에 붙는 가격표. 품목을 고른 화면에서는 모두 같은 품목이므로 가격만 적는다. */
export function getPlaceMarkerTag(
  place: PlaceMarkerSource,
  showItemName: boolean,
): PlaceMarkerTag {
  const amount = place.representativePriceAmount;
  const price = formatPriceOrUnknown(amount);
  // 가격을 모르면 대표 품목도 없다.
  const text = showItemName && amount ? `${getItemName(place)} ${price}` : price;
  const difference = getPriceDifference(place.representativePriceLabel, amount);

  return {
    text,
    width: Math.ceil(estimateTextWidth(text) + TAG_PADDING),
    isCheap: difference !== null && difference < 0,
  };
}

export function getPlaceMarkerClassName({
  isActive,
  isDot,
  tag,
}: PlaceMarkerState) {
  return [
    isDot ? "altteulmap-place-dot" : "altteulmap-place-tag",
    isActive ? "is-active" : tag.isCheap ? "is-cheap" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** 가격표는 꼬리 끝이, 점은 한가운데가 가게 위치에 놓인다. */
export function getPlaceMarkerBox({ isDot, tag }: PlaceMarkerState) {
  return isDot
    ? {
        width: PLACE_DOT_HIT_SIZE,
        height: PLACE_DOT_HIT_SIZE,
        anchorX: PLACE_DOT_HIT_SIZE / 2,
        anchorY: PLACE_DOT_HIT_SIZE / 2,
      }
    : {
        width: tag.width,
        height: PLACE_MARKER_HEIGHT,
        anchorX: tag.width / 2,
        anchorY: PLACE_MARKER_HEIGHT + PLACE_MARKER_TAIL_HEIGHT,
      };
}

export function createMapMarkerIcon(
  marker: PlaceMarkerState,
  naver: ReturnType<typeof getLoadedNaverMapSdk>,
  offset = { x: 0, y: 0 },
) {
  const Point = naver?.maps.Point;
  const Size = naver?.maps.Size;

  if (!Point || !Size) {
    return undefined;
  }

  const box = getPlaceMarkerBox(marker);

  return {
    content: `<div class="${getPlaceMarkerClassName(marker)}">${
      marker.isDot ? "" : escapeHtml(marker.tag.text)
    }</div>`,
    size: new Size(box.width, box.height),
    anchor: new Point(box.anchorX - offset.x, box.anchorY - offset.y),
  };
}

/** 크기를 바꾸면 styles.css의 `.altteulmap-cluster-marker--<크기>`도 함께 바꾼다. */
export function getClusterMarkerSize(placeCount: number) {
  if (placeCount >= 100) {
    return 52;
  }

  return placeCount >= 20 ? 46 : 40;
}

/** 묶음 마커 아래에 보이는 최저가 문구. 예: 6,000원~ */
export function formatClusterMinPrice(amount: number | undefined) {
  return amount && amount > 0 ? `${amount.toLocaleString("ko-KR")}원~` : null;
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

  const size = getClusterMarkerSize(placeCount);
  const priceLabel = formatClusterMinPrice(minPriceAmount);

  return {
    content: `
      <div class="altteulmap-cluster-marker altteulmap-cluster-marker--${size}">
        <span>${formatMarkerCount(placeCount)}</span>
        ${priceLabel ? `<span class="altteulmap-cluster-marker__price">${priceLabel}</span>` : ""}
      </div>
    `,
    size: new Size(size, size),
    anchor: new Point(size / 2, size / 2),
  };
}

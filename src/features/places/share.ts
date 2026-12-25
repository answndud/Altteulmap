import type { PlacePreviewRecord } from "@/features/places/types";
import { formatPriceText, MISSING_PRICE_TEXT } from "@/features/places/price";

type PlaceShareSource = "detail" | "detail_sheet" | "list" | "trending";

type PlaceShareSummary = Pick<
  PlacePreviewRecord,
  | "id"
  | "name"
  | "district"
  | "address"
  | "representativePriceAmount"
  | "representativePriceLabel"
>;

function createPlaceSharePath(
  placeId: string,
  source: PlaceShareSource,
) {
  const search = new URLSearchParams({
    ref: "share",
    source,
  });

  return `/place/${placeId}?${search.toString()}`;
}

function createPlaceShareTitle(place: PlaceShareSummary) {
  return `${place.name} · ${place.district} · ${formatPriceText(place.representativePriceAmount)}`;
}

function createPlaceShareText(place: PlaceShareSummary) {
  const price =
    place.representativePriceAmount === null
      ? MISSING_PRICE_TEXT
      : `${place.representativePriceLabel} ${formatPriceText(place.representativePriceAmount)}`;

  return `${price} · ${place.address}`;
}

export function createPlaceSharePayload(
  place: PlaceShareSummary,
  source: PlaceShareSource,
) {
  return {
    path: createPlaceSharePath(place.id, source),
    title: createPlaceShareTitle(place),
    text: createPlaceShareText(place),
  };
}

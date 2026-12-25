import {
  formatPriceDifference,
  getPriceDifference,
} from "@/features/places/price-catalog";
import type { PlacePreviewRecord } from "@/features/places/types";
import { formatPriceOrUnknown } from "@/features/places/price";

import { getNeighborhoodName } from "./map-format";
import { PriceLeaderRow } from "./PriceLeaderRow";

type PlacePriceRowPlace = Pick<
  PlacePreviewRecord,
  | "address"
  | "district"
  | "name"
  | "representativePriceAmount"
  | "representativePriceLabel"
>;

/** 가격표 한 줄. 지도 목록, 저장 목록, 등록 미리보기가 같은 모양을 쓴다. */
export function PlacePriceRow({ place }: { place: PlacePriceRowPlace }) {
  const difference = getPriceDifference(
    place.representativePriceLabel,
    place.representativePriceAmount,
  );

  return (
    <>
      <PriceLeaderRow
        name={
          <span className="truncate text-base font-semibold text-[var(--altteul-text-strong)]">
            {place.name}
          </span>
        }
        price={
          <span
            className={
              place.representativePriceAmount
                ? "altteulmap-price-number shrink-0 text-xl leading-7"
                : "shrink-0 text-sm text-[var(--altteul-text-secondary)]"
            }
          >
            {formatPriceOrUnknown(place.representativePriceAmount)}
          </span>
        }
      />
      <span className="mt-0.5 flex justify-between gap-3 text-sm text-[var(--altteul-text-secondary)]">
        <span className="truncate">
          {place.representativePriceAmount ? (
            <span className="mr-2.5">{place.representativePriceLabel}</span>
          ) : null}
          <span className="text-[var(--altteul-text-tertiary)]">
            {getNeighborhoodName(place.address, place.district)}
          </span>
        </span>
        {difference === null ? null : (
          <span
            className={`shrink-0 ${
              difference < 0
                ? "font-bold text-[var(--altteul-accent-text)]"
                : ""
            }`}
          >
            {formatPriceDifference(difference)}
          </span>
        )}
      </span>
    </>
  );
}

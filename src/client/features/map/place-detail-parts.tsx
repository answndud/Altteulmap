import type { Ref } from "react";

import { ViteBookmarkToggleButton } from "@/client/components/ViteBookmarkToggleButton";
import {
  formatPriceDifference,
  getPriceDifference,
} from "@/features/places/price-catalog";
import type {
  PlacePreviewRecord,
  PlacePriceItem,
} from "@/features/places/types";

import {
  createDirectionsHref,
  createPhoneHref,
} from "./map-format";
import { formatPriceOrUnknown } from "@/features/places/price";
import { PriceLeaderRow } from "./PriceLeaderRow";

export function PlacePriceSummary({
  headingRef,
  place,
}: {
  headingRef?: Ref<HTMLHeadingElement>;
  place: PlacePreviewRecord;
}) {
  const difference = getPriceDifference(
    place.representativePriceLabel,
    place.representativePriceAmount,
  );

  return (
    <div>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="break-keep text-2xl font-bold leading-8 text-[var(--altteul-text-strong)] outline-none"
      >
        {place.name}
      </h1>
      {place.representativePriceAmount ? (
        <p className="mt-1 text-sm text-[var(--altteul-text-secondary)]">
          {place.representativePriceLabel}
        </p>
      ) : null}
      <p className="altteulmap-price-number mt-3 text-[2.5rem] leading-none">
        {formatPriceOrUnknown(place.representativePriceAmount)}
        {place.representativePriceAmount ? "원" : ""}
      </p>
      {difference === null ? null : (
        <p
          className={`mt-2 text-base font-bold ${
            difference < 0
              ? "text-[var(--altteul-accent-text)]"
              : "text-[var(--altteul-text-strong)]"
          }`}
        >
          {formatPriceDifference(difference)}
        </p>
      )}
    </div>
  );
}

export function PlacePriceTable({
  items,
}: {
  items: Pick<PlacePriceItem, "amount" | "id" | "label" | "unitLabel">[];
}) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} className="py-1.5 text-base">
          <PriceLeaderRow
            name={
              <span className="min-w-0 break-keep">
                {item.label}
                {item.unitLabel ? (
                  <span className="ml-1.5 text-sm text-[var(--altteul-text-secondary)]">
                    {item.unitLabel}
                  </span>
                ) : null}
              </span>
            }
            price={
              <span className="altteulmap-price-number shrink-0">
                {formatPriceOrUnknown(item.amount)}
              </span>
            }
          />
        </li>
      ))}
    </ul>
  );
}

export function PlaceActions({
  bookmarked,
  loginHref,
  onBookmarkUpdate,
  phone,
  place,
}: {
  bookmarked: boolean;
  loginHref: string;
  onBookmarkUpdate: (placeId: string, bookmarked: boolean) => void;
  phone: string | null;
  place: PlacePreviewRecord;
}) {
  const phoneHref = createPhoneHref(phone);

  return (
    <div className="grid auto-cols-fr grid-flow-col items-start gap-2">
      <a
        href={createDirectionsHref(place)}
        target="_blank"
        rel="noreferrer"
        className="altteulmap-button altteulmap-accent-solid flex min-h-12 items-center justify-center px-3 text-sm font-semibold"
      >
        길찾기
      </a>
      {phoneHref ? (
        <a
          href={phoneHref}
          className="altteulmap-button flex min-h-12 items-center justify-center !border-[var(--altteul-surface-border-strong)] px-3 text-sm font-semibold"
        >
          전화
        </a>
      ) : null}
      <ViteBookmarkToggleButton
        fullWidth
        bookmarked={bookmarked}
        loginHref={loginHref}
        placeId={place.id}
        onUpdate={(nextBookmarked) => onBookmarkUpdate(place.id, nextBookmarked)}
      />
    </div>
  );
}

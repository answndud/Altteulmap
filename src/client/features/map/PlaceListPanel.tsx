import { memo } from "react";
import { Link } from "react-router-dom";

import { VisitNotice } from "@/client/components/VisitNotice";
import { formatKrw } from "@/features/places/price";
import { getPriceGroup, PRICE_GROUPS } from "@/features/places/price-catalog";
import type { PlacePreviewRecord, PlaceSort } from "@/features/places/types";

import { createMapHref } from "./map-query";
import { PlacePriceRow } from "./PlacePriceRow";

const NORMAL_PRICE_NOTE =
  "보통 가격은 2026년 4월 행정안전부 착한가격업소 자료에서 같은 품목을 파는 가게들의 가운데 값입니다.";

type PlaceListState =
  | { status: "loading" | "success"; error: null }
  | { status: "error"; error: string };

function PlaceRow({
  onSelect,
  place,
}: {
  onSelect: (place: PlacePreviewRecord) => void;
  place: PlacePreviewRecord;
}) {
  return (
    <li
      data-testid={`place-list-item-${place.id}`}
      className="border-t border-[var(--altteul-surface-border)] first:border-t-0"
    >
      <button
        type="button"
        id={`place-row-${place.id}`}
        data-testid={`place-list-item-open-${place.id}`}
        onClick={() => onSelect(place)}
        className="block w-full px-5 py-3 text-left hover:bg-[var(--altteul-bg-subtle)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--altteul-primary)]"
      >
        <PlacePriceRow place={place} />
      </button>
    </li>
  );
}

function PlaceListPanelBase({
  activeItem,
  category,
  categoryLabel,
  hidden,
  onRetry,
  onSelect,
  places,
  query,
  sort,
  state,
  totalCount,
}: {
  activeItem: string | null;
  category: string | null;
  categoryLabel: string | null;
  hidden: boolean;
  onRetry: () => void;
  onSelect: (place: PlacePreviewRecord) => void;
  places: PlacePreviewRecord[] | null;
  query: string;
  sort: PlaceSort;
  state: PlaceListState;
  /** 지금 조건의 결과가 아직 오지 않았으면 null이다. */
  totalCount: number | null;
}) {
  const activeGroup = getPriceGroup(activeItem);
  const isUnfiltered = !activeGroup && !categoryLabel && !query;
  const scopeLabel = query
    ? `'${query}' 검색`
    : (activeGroup?.name ?? categoryLabel ?? "이 화면에서");
  const nextSort = sort === "value" ? "price" : "value";
  const filters = [
    { slug: null, name: "전체", isActive: isUnfiltered },
    ...PRICE_GROUPS.map((group) => ({
      slug: group.slug,
      name: group.name,
      isActive: group.slug === activeItem,
    })),
  ];

  return (
    <div
      className={hidden ? "hidden" : "flex min-h-0 flex-1 flex-col"}
      data-testid="map-search-controls"
    >
      <nav
        aria-label="품목"
        className="altteulmap-scroll-row shrink-0 !gap-0 border-b border-[var(--altteul-surface-border)] px-1.5 lg:px-2.5"
      >
        {filters.map((filter) => (
          <Link
            key={filter.name}
            to={createMapHref({ item: filter.slug, sort })}
            aria-current={filter.isActive ? "true" : undefined}
            data-testid={`price-item-filter-${filter.slug ?? "all"}`}
            className={`flex min-h-12 shrink-0 items-center border-b-[3px] px-2.5 text-base ${
              filter.isActive
                ? "border-[var(--altteul-primary)] font-bold text-[var(--altteul-primary-text)]"
                : "border-transparent text-[var(--altteul-text-strong)] hover:text-[var(--altteul-primary-text)]"
            }`}
          >
            {filter.name}
          </Link>
        ))}
      </nav>

      <div className="flex shrink-0 items-center justify-between gap-3 px-5 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <h1
            className="truncate text-base font-bold text-[var(--altteul-text-strong)]"
            data-testid="map-place-count"
            aria-live="polite"
          >
            {totalCount === null
              ? scopeLabel
              : `${scopeLabel} ${formatKrw(totalCount)}곳`}
          </h1>
          {query || categoryLabel ? (
            <Link
              to={createMapHref({ sort })}
              className="flex min-h-10 shrink-0 items-center text-sm text-[var(--altteul-text-secondary)] underline underline-offset-2"
            >
              전체 보기
            </Link>
          ) : null}
        </div>
        <Link
          to={createMapHref({
            category,
            item: activeItem,
            query,
            sort: nextSort,
          })}
          data-testid="place-sort-toggle"
          aria-label={`정렬: ${sort === "value" ? "보통보다 싼 순" : "가격 낮은 순"}. 누르면 ${
            nextSort === "price" ? "가격 낮은 순" : "보통보다 싼 순"
          }으로 바꿉니다`}
          className="flex min-h-10 shrink-0 items-center text-sm font-semibold text-[var(--altteul-primary-text)] hover:underline"
        >
          {sort === "value" ? "보통보다 싼 순" : "가격 낮은 순"}
        </Link>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--altteul-surface-border)]"
        aria-busy={state.status === "loading"}
      >
        {state.status === "error" ? (
          <div
            role="alert"
            className="border-b border-[var(--altteul-surface-border)] px-5 py-4 text-sm leading-6 text-[var(--altteul-text-primary)]"
          >
            <p>
              {places
                ? "새 목록을 불러오지 못해 이전 목록을 보여 줍니다."
                : state.error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="altteulmap-button mt-2 min-h-11 px-4 text-sm font-semibold"
            >
              다시 시도
            </button>
          </div>
        ) : null}
        {!places && state.status === "loading" ? (
          <p className="px-5 py-5 text-sm text-[var(--altteul-text-secondary)]">
            가격을 불러오고 있습니다.
          </p>
        ) : null}
        {places?.length === 0 && state.status === "success" ? (
          <p className="px-5 py-5 text-sm leading-6 text-[var(--altteul-text-primary)]">
            {query
              ? `'${query}'에 맞는 가게가 없습니다. 다른 품목이나 가게 이름으로 찾아 보세요.`
              : "이 화면에는 찾는 곳이 없습니다. 지도를 옮기거나 다른 품목을 골라 보세요."}
          </p>
        ) : null}
        {places && places.length > 0 ? (
          <ul data-testid="place-list">
            {places.map((place) => (
              <PlaceRow key={place.id} onSelect={onSelect} place={place} />
            ))}
          </ul>
        ) : null}
        {places && places.length > 0 && (totalCount ?? 0) > places.length ? (
          <p className="border-t border-[var(--altteul-surface-border)] px-5 py-4 text-sm leading-6 text-[var(--altteul-text-secondary)]">
            앞에서부터 {formatKrw(places.length)}곳을 보여 줍니다. 지도를 확대하면
            범위를 좁혀 볼 수 있습니다.
          </p>
        ) : null}
        <div className="border-t border-[var(--altteul-surface-border)] px-5 pt-4 lg:hidden">
          <ListNotes />
        </div>
      </div>

      <div className="hidden shrink-0 border-t border-[var(--altteul-surface-border)] px-5 pt-2.5 lg:block">
        <ListNotes />
      </div>
    </div>
  );
}

function ListNotes() {
  return (
    <>
      <p className="text-xs leading-5 text-[var(--altteul-text-secondary)]">
        {NORMAL_PRICE_NOTE}
      </p>
      <VisitNotice />
    </>
  );
}

export const PlaceListPanel = memo(PlaceListPanelBase);

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";

import { getMapSort } from "@/client/features/map/map-query";
import { deriveMapMarkers } from "@/client/features/map/map-route-derived";
import { PlaceListPanel } from "@/client/features/map/PlaceListPanel";
import { SelectedPlacePanel } from "@/client/features/map/SelectedPlacePanel";
import { useBookmarkedPlaceIds } from "@/client/features/map/use-bookmarked-place-ids";
import { useMapRoutePlaces } from "@/client/features/map/use-map-route-places";
import { getCategoryBySlug } from "@/features/categories/catalog";
import { getPriceGroup } from "@/features/places/price-catalog";
import type {
  PlacePreviewRecord,
  PlaceSearchScope,
} from "@/features/places/types";
import { createCurrentLoginHref } from "@/lib/auth-navigation";

const NaverMapPanel = lazy(() =>
  import("@/features/map/naver-map-panel").then((module) => ({
    default: module.NaverMapPanel,
  })),
);

export function MapRoute() {
  const [searchParams] = useSearchParams();
  const query = searchParams.get("q")?.trim() ?? "";
  const activeGroup = getPriceGroup(searchParams.get("item"));
  const category = searchParams.get("category");
  const searchScope: PlaceSearchScope =
    query && searchParams.get("scope") === "global" ? "global" : "viewport";
  const [selectedPlace, setSelectedPlace] = useState<PlacePreviewRecord | null>(
    null,
  );
  const [isReporting, setIsReporting] = useState(false);
  const returnFocusPlaceIdRef = useRef<string | null>(null);
  const { bookmarkedPlaceIds, updateBookmark } = useBookmarkedPlaceIds();
  const {
    handleClusterFocusViewport,
    handleViewportChange,
    optimisticClusterPlaces,
    refreshViewportPlaces,
    state,
  } = useMapRoutePlaces({ searchParams, searchScope });

  const selectPlace = useCallback((place: PlacePreviewRecord) => {
    returnFocusPlaceIdRef.current = place.id;
    setSelectedPlace(place);
    setIsReporting(false);
  }, []);
  const closePlace = useCallback(() => {
    setSelectedPlace(null);
    setIsReporting(false);
  }, []);

  // 지도를 옮겨 목록이 새로 와도 상세는 그대로 둔다. 검색이나 품목을 바꿀 때만 목록으로 돌아간다.
  useEffect(() => closePlace(), [closePlace, searchParams]);

  useEffect(() => {
    if (!selectedPlace && returnFocusPlaceIdRef.current) {
      document
        .getElementById(`place-row-${returnFocusPlaceIdRef.current}`)
        ?.focus();
      returnFocusPlaceIdRef.current = null;
    }
  }, [selectedPlace]);

  const loadedFilters = state.data?.filters;
  // 조건을 바꾼 직후에는 이전 결과가 남아 있다. 새 이름 옆에 이전 개수를 붙이지 않는다.
  const isResultCurrent =
    loadedFilters !== undefined &&
    loadedFilters.item === (activeGroup?.slug ?? null) &&
    (loadedFilters.query ?? "") === query;
  const loadedMarkers = state.data?.mapMarkers;
  const mapMarkers = useMemo(
    () =>
      deriveMapMarkers(
        loadedMarkers ?? [],
        optimisticClusterPlaces,
        selectedPlace,
      ),
    [loadedMarkers, optimisticClusterPlaces, selectedPlace],
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
      <section
        aria-label={selectedPlace ? "가게 정보" : "가격 목록"}
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--altteul-bg-surface)] lg:w-[26.25rem] lg:flex-none lg:border-r lg:border-[var(--altteul-surface-border)]"
      >
        <PlaceListPanel
          activeItem={activeGroup?.slug ?? null}
          category={category}
          categoryLabel={getCategoryBySlug(category)?.name ?? null}
          hidden={selectedPlace !== null}
          onRetry={refreshViewportPlaces}
          onSelect={selectPlace}
          places={state.data?.items ?? null}
          query={query}
          sort={getMapSort(searchParams)}
          state={state}
          totalCount={isResultCurrent ? (state.data?.count ?? null) : null}
        />
        {selectedPlace ? (
          <SelectedPlacePanel
            key={selectedPlace.id}
            backLabel={activeGroup ? `${activeGroup.name} 목록으로` : "목록으로"}
            bookmarked={bookmarkedPlaceIds.has(selectedPlace.id)}
            loginHref={createCurrentLoginHref()}
            onBack={closePlace}
            onBookmarkUpdate={updateBookmark}
            onReportingChange={setIsReporting}
            place={selectedPlace}
          />
        ) : null}
      </section>

      <div
        className={`relative min-w-0 shrink-0 lg:block lg:h-auto lg:flex-1 ${
          isReporting ? "hidden" : selectedPlace ? "h-[11.875rem]" : "h-[18.75rem]"
        }`}
      >
        <Suspense
          fallback={
            <div
              className="flex h-full items-center justify-center bg-[var(--altteul-bg-subtle)] text-sm text-[var(--altteul-text-secondary)]"
              data-testid="map-panel-shell"
            >
              지도를 준비하는 중입니다.
            </div>
          }
        >
          <NaverMapPanel
            activePlaceId={selectedPlace?.id ?? null}
            focusPlacesKey={
              loadedFilters?.searchScope === "global"
                ? loadedFilters.query
                : null
            }
            initialBounds={state.data?.bounds ?? null}
            mapMarkers={mapMarkers}
            showItemNames={!activeGroup}
            onClusterFocusViewport={handleClusterFocusViewport}
            onSelectPlace={selectPlace}
            onViewportChange={handleViewportChange}
          />
        </Suspense>
      </div>
    </main>
  );
}

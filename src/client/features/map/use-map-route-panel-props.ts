import { useMemo } from "react";

import type { NaverMapPanelProps } from "@/features/map/naver-map-panel";
import type { MapViewport } from "@/features/map/naver-map-sdk";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
  PlaceSearchScope,
} from "@/features/places/types";

type MapRoutePanelState = {
  status: "loading" | "success" | "error";
  data: {
    bounds: PlaceBounds | null;
    count: number;
    filters: {
      category: string | null;
      query: string | null;
      searchScope: PlaceSearchScope;
    };
  } | null;
};

type UseMapRoutePanelPropsInput = {
  isManualRefreshPending: boolean;
  mapMarkers: PlaceMapMarkerRecord[];
  searchScope: PlaceSearchScope;
  selectedCategoryLabel: string | null;
  selectedPlace: PlacePreviewRecord | null;
  state: MapRoutePanelState;
  viewport: MapViewport | null;
  onClusterFocusViewport: (
    viewport: MapViewport,
    previewPlaces?: PlacePreviewRecord[],
  ) => void;
  onRefreshViewportPlaces: () => void;
  onSelectPlace: (place: PlacePreviewRecord) => void;
  onViewportChange: (viewport: MapViewport) => void;
};

export function useMapRoutePanelProps({
  isManualRefreshPending,
  mapMarkers,
  onClusterFocusViewport,
  onRefreshViewportPlaces,
  onSelectPlace,
  onViewportChange,
  searchScope,
  selectedCategoryLabel,
  selectedPlace,
  state,
  viewport,
}: UseMapRoutePanelPropsInput): NaverMapPanelProps {
  return useMemo(
    () => ({
      activePlaceId: selectedPlace?.id ?? null,
      // 요청 조건이 아니라 받은 결과 기준이어야 새 마커가 온 뒤에 한 번만 옮긴다.
      focusPlacesKey:
        state.data?.filters.searchScope === "global" && state.data.filters.query
          ? `${state.data.filters.query}:${state.data.filters.category ?? "all"}`
          : null,
      initialBounds: state.data?.bounds ?? null,
      isLoading: state.status === "loading",
      mapMarkers,
      placeCount: state.data?.count ?? 0,
      refreshAction:
        searchScope === "global" || (searchScope === "viewport" && viewport)
          ? {
              isVisible: true,
              isLoading: isManualRefreshPending,
              onRefresh: onRefreshViewportPlaces,
            }
          : null,
      selectedCategoryLabel,
      onClusterFocusViewport,
      onSelectPlace,
      onViewportChange,
    }),
    [
      isManualRefreshPending,
      mapMarkers,
      onClusterFocusViewport,
      onRefreshViewportPlaces,
      onSelectPlace,
      onViewportChange,
      searchScope,
      selectedCategoryLabel,
      selectedPlace?.id,
      state.data?.bounds,
      state.data?.count,
      state.data?.filters,
      state.status,
      viewport,
    ],
  );
}

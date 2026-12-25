"use client";

import { getClusterViewport } from "@/features/map/naver-map-display-markers";
import { PreviewMap } from "@/features/map/naver-map-preview";
import type { MapViewport } from "@/features/map/naver-map-sdk";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

type NaverMapFallbackProps = {
  activePlaceId: string | null;
  bounds?: PlaceBounds | null;
  mapMarkers: PlaceMapMarkerRecord[];
  onSelectPlace: (place: PlacePreviewRecord) => void;
  onClusterFocusViewport?: (
    viewport: MapViewport,
    previewPlaces?: PlacePreviewRecord[],
  ) => void;
  showItemNames: boolean;
};

export function NaverMapFallback({
  activePlaceId,
  bounds,
  mapMarkers,
  onSelectPlace,
  onClusterFocusViewport,
  showItemNames,
}: NaverMapFallbackProps) {
  return (
    <section
      className="relative isolate h-full overflow-hidden"
      data-testid="map-panel-shell"
    >
      <div className="altteulmap-map-viewport relative">
        <PreviewMap
          activePlaceId={activePlaceId}
          bounds={bounds}
          mapMarkers={mapMarkers}
          onSelectPlace={onSelectPlace}
          onActivateCluster={(marker) =>
            onClusterFocusViewport?.(
              getClusterViewport(marker, 16),
              marker.previewPlaces,
            )
          }
          showItemNames={showItemNames}
        />
        <p className="altteulmap-map-overlay absolute left-3 top-3 z-10 px-3 py-2 text-xs text-[var(--altteul-text-primary)]">
          지도를 불러오지 못해 임시 미리보기로 표시합니다.
        </p>
      </div>
    </section>
  );
}

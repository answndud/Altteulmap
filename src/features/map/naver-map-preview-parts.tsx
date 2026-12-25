import type {
  ClusterDisplayMarker,
  MapDisplayMarker,
} from "@/features/map/naver-map-display-markers";
import {
  formatMarkerCount,
  formatClusterMinPrice,
  getClusterMarkerSize,
  getPlaceMarkerBox,
  getPlaceMarkerClassName,
} from "@/features/map/naver-map-marker-visuals";
import {
  getLocalFallbackTiles,
  LOCAL_FALLBACK_TILE_SIZE,
} from "@/features/map/naver-map-local-tiles";
import type { PlacePreviewRecord } from "@/features/places/types";

export type PreviewMarkerDisplayItem = {
  marker: MapDisplayMarker;
  top: number;
  left: number;
  zIndex: number;
};

export function LocalFallbackTileLayer({
  center,
  zoom,
  viewportSize,
}: {
  center: { latitude: number; longitude: number };
  zoom: number;
  viewportSize: { width: number; height: number };
}) {
  const tiles = getLocalFallbackTiles(center, zoom);
  const viewBoxWidth = Math.max(1, viewportSize.width);
  const viewBoxHeight = Math.max(1, viewportSize.height);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[var(--altteul-bg-surface)]">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
        preserveAspectRatio="none"
        viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
      >
        {tiles.map((tile) => (
          <image
            key={tile.key}
            href={tile.url}
            height={LOCAL_FALLBACK_TILE_SIZE}
            preserveAspectRatio="none"
            width={LOCAL_FALLBACK_TILE_SIZE}
            x={tile.left}
            y={tile.top}
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 bg-white/10" />
    </div>
  );
}

export function PreviewMarkerLayer({
  markerCanvasHeight,
  markerCanvasWidth,
  markerDisplayItems,
  onActivateCluster,
  onSelectPlace,
}: {
  markerCanvasHeight: number;
  markerCanvasWidth: number;
  markerDisplayItems: PreviewMarkerDisplayItem[];
  onActivateCluster?: (marker: ClusterDisplayMarker) => void;
  onSelectPlace: (place: PlacePreviewRecord) => void;
}) {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      preserveAspectRatio="none"
      viewBox={`0 0 ${markerCanvasWidth} ${markerCanvasHeight}`}
    >
      {markerDisplayItems.map(({ left, marker, top }) => {
        if (marker.kind === "cluster") {
          const size = getClusterMarkerSize(marker.placeCount);
          const minPrice = formatClusterMinPrice(marker.minPriceAmount);

          return (
            <foreignObject
              key={marker.id}
              overflow="visible"
              height={size}
              width={size}
              x={left - size / 2}
              y={top - size / 2}
            >
              <button
                type="button"
                data-testid={`map-preview-marker-${marker.id}`}
                data-marker-kind="cluster"
                onClick={() => onActivateCluster?.(marker)}
                className="altteulmap-cluster-marker pointer-events-auto h-full w-full"
              >
                <span>{formatMarkerCount(marker.placeCount)}</span>
                {minPrice ? (
                  <span className="altteulmap-cluster-marker__price">
                    {minPrice}
                  </span>
                ) : null}
              </button>
            </foreignObject>
          );
        }

        const box = getPlaceMarkerBox(marker);

        return (
          <foreignObject
            key={marker.id}
            overflow="visible"
            height={box.height}
            width={box.width}
            x={left - box.anchorX + marker.offsetX}
            y={top - box.anchorY + marker.offsetY}
          >
            <button
              type="button"
              data-testid={`map-preview-marker-${marker.id}`}
              data-marker-kind="place"
              onClick={() => onSelectPlace(marker.place)}
              aria-label={`${marker.place.name} ${marker.tag.text}`}
              className={`pointer-events-auto h-full w-full ${getPlaceMarkerClassName(marker)}`}
            >
              {marker.isDot ? null : marker.tag.text}
            </button>
          </foreignObject>
        );
      })}
    </svg>
  );
}

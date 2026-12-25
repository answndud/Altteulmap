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
  LOCAL_FALLBACK_TILE_SIZE,
  type TilePoint,
} from "@/features/map/naver-map-local-tiles";
import type { PlacePreviewRecord } from "@/features/places/types";

export type PreviewMarkerDisplayItem = {
  marker: MapDisplayMarker;
  top: number;
  left: number;
  zIndex: number;
};

/** 로컬에서는 네이버 지도를 쓸 수 없어 배경 지도 대신 격자를 그린다. 끌기와 확대가 보이도록 지도 좌표에 맞춰 움직인다. */
export function LocalFallbackGrid({
  centerTilePoint,
  viewportSize,
}: {
  centerTilePoint: TilePoint;
  viewportSize: { width: number; height: number };
}) {
  const cell = LOCAL_FALLBACK_TILE_SIZE / 2;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <pattern
        id="local-fallback-grid"
        height={cell}
        patternUnits="userSpaceOnUse"
        width={cell}
        x={viewportSize.width / 2 - (centerTilePoint.x % 1) * LOCAL_FALLBACK_TILE_SIZE}
        y={viewportSize.height / 2 - (centerTilePoint.y % 1) * LOCAL_FALLBACK_TILE_SIZE}
      >
        <path
          className="stroke-[var(--altteul-surface-border-strong)]"
          d={`M${cell} 0H0V${cell}`}
          fill="none"
        />
      </pattern>
      <rect fill="url(#local-fallback-grid)" height="100%" width="100%" />
    </svg>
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

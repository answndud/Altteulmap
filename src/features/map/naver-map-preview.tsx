"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";

import {
  getDisplayMarkers,
  type ClusterDisplayMarker,
} from "@/features/map/naver-map-display-markers";
import {
  getPointFromTilePoint,
  getTilePoint,
  LOCAL_FALLBACK_MAX_ZOOM,
  LOCAL_FALLBACK_MIN_ZOOM,
  LOCAL_FALLBACK_TILE_SIZE,
  LOCAL_FALLBACK_TILE_ZOOM,
  type TilePoint,
} from "@/features/map/naver-map-local-tiles";
import {
  getCenterFromBounds,
  getMapCenter,
  isLocalMapFallbackHost,
} from "@/features/map/naver-map-panel-helpers";
import {
  LocalFallbackTileLayer,
  PreviewMarkerLayer,
  type PreviewMarkerDisplayItem,
} from "@/features/map/naver-map-preview-parts";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

type LocalFallbackCenter = {
  latitude: number;
  longitude: number;
};

type LocalFallbackDragState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startCenterTile: TilePoint;
};

export function PreviewMap({
  activePlaceId,
  bounds,
  mapMarkers,
  onSelectPlace,
  onActivateCluster,
  enableLocalWheelZoom = false,
  showItemNames,
}: {
  activePlaceId: string | null;
  bounds?: PlaceBounds | null;
  mapMarkers: PlaceMapMarkerRecord[];
  onSelectPlace: (place: PlacePreviewRecord) => void;
  onActivateCluster?: (marker: ClusterDisplayMarker) => void;
  enableLocalWheelZoom?: boolean;
  showItemNames: boolean;
}) {
  const [localFallbackZoom, setLocalFallbackZoom] = useState(
    LOCAL_FALLBACK_TILE_ZOOM,
  );
  const fallbackCenter = bounds
    ? getCenterFromBounds(bounds)
    : getMapCenter(mapMarkers);
  const fallbackInitialCenter = useMemo(
    () => ({
      latitude: fallbackCenter.lat,
      longitude: fallbackCenter.lng,
    }),
    [fallbackCenter.lat, fallbackCenter.lng],
  );
  const [localFallbackCenter, setLocalFallbackCenter] =
    useState<LocalFallbackCenter>(fallbackInitialCenter);
  const previewMapRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<LocalFallbackDragState | null>(null);
  const [localFallbackViewportSize, setLocalFallbackViewportSize] = useState({
    width: 0,
    height: 0,
  });
  const shouldShowLocalTiles = isLocalMapFallbackHost();
  const displayMarkers = useMemo(
    () =>
      getDisplayMarkers(mapMarkers, activePlaceId, {
        showItemNames,
        zoom: localFallbackZoom,
      }),
    [activePlaceId, localFallbackZoom, mapMarkers, showItemNames],
  );
  const centerTilePoint = getTilePoint(localFallbackCenter, localFallbackZoom);
  const markerDisplayItems: PreviewMarkerDisplayItem[] = displayMarkers
    .map((marker) => {
      const markerTilePoint = getTilePoint(marker, localFallbackZoom);

      return {
        marker,
        top:
          localFallbackViewportSize.height / 2 +
          (markerTilePoint.y - centerTilePoint.y) * LOCAL_FALLBACK_TILE_SIZE,
        left:
          localFallbackViewportSize.width / 2 +
          (markerTilePoint.x - centerTilePoint.x) * LOCAL_FALLBACK_TILE_SIZE,
        zIndex: marker.kind === "cluster" ? 10 : marker.zIndex,
      };
    })
    .sort((leftItem, rightItem) => leftItem.zIndex - rightItem.zIndex);
  const zoomLocalFallback = useCallback((deltaY: number) => {
    const direction = deltaY < 0 ? 1 : -1;

    setLocalFallbackZoom((currentZoom) =>
      Math.max(
        LOCAL_FALLBACK_MIN_ZOOM,
        Math.min(LOCAL_FALLBACK_MAX_ZOOM, currentZoom + direction),
      ),
    );
  }, []);

  useEffect(() => {
    setLocalFallbackCenter(fallbackInitialCenter);
  }, [fallbackInitialCenter]);

  const activeItem = markerDisplayItems.find(
    ({ marker }) => marker.kind === "place" && marker.isActive,
  );
  const isActiveOutside =
    activeItem !== undefined &&
    localFallbackViewportSize.width > 0 &&
    (activeItem.left < 0 ||
      activeItem.left > localFallbackViewportSize.width ||
      activeItem.top < 0 ||
      activeItem.top > localFallbackViewportSize.height);
  const focusActivePlace = useEffectEvent(() => {
    if (activeItem && isActiveOutside) {
      setLocalFallbackCenter({
        latitude: activeItem.marker.latitude,
        longitude: activeItem.marker.longitude,
      });
    }
  });

  // 실제 지도와 같이, 고른 장소가 화면 밖일 때만 옮긴다.
  useEffect(() => {
    focusActivePlace();
  }, [
    activePlaceId,
    localFallbackViewportSize.height,
    localFallbackViewportSize.width,
  ]);

  useEffect(() => {
    const previewMap = previewMapRef.current;

    if (!previewMap) {
      return;
    }

    const updateSize = () => {
      setLocalFallbackViewportSize({
        width: previewMap.clientWidth,
        height: previewMap.clientHeight,
      });
    };

    updateSize();

    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(previewMap);

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    const previewMap = previewMapRef.current;

    if (!previewMap || !shouldShowLocalTiles || !enableLocalWheelZoom) {
      return;
    }

    const handleWheel = (event: globalThis.WheelEvent) => {
      if (!shouldShowLocalTiles || !enableLocalWheelZoom) {
        return;
      }

      event.preventDefault();
      zoomLocalFallback(event.deltaY);
    };

    previewMap.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      previewMap.removeEventListener("wheel", handleWheel);
    };
  }, [enableLocalWheelZoom, shouldShowLocalTiles, zoomLocalFallback]);

  const handleLocalPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!shouldShowLocalTiles || !enableLocalWheelZoom || event.button !== 0) {
        return;
      }

      const target = event.target as HTMLElement | null;

      if (target?.closest("button")) {
        return;
      }

      event.currentTarget.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCenterTile: getTilePoint(localFallbackCenter, localFallbackZoom),
      };
    },
    [
      enableLocalWheelZoom,
      localFallbackCenter,
      localFallbackZoom,
      shouldShowLocalTiles,
    ],
  );

  const handleLocalPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const dragState = dragStateRef.current;

      if (
        !dragState ||
        dragState.pointerId !== event.pointerId ||
        !shouldShowLocalTiles ||
        !enableLocalWheelZoom
      ) {
        return;
      }

      const deltaX = event.clientX - dragState.startClientX;
      const deltaY = event.clientY - dragState.startClientY;
      const nextCenterTile = {
        x: dragState.startCenterTile.x - deltaX / LOCAL_FALLBACK_TILE_SIZE,
        y: dragState.startCenterTile.y - deltaY / LOCAL_FALLBACK_TILE_SIZE,
      };

      setLocalFallbackCenter(
        getPointFromTilePoint(nextCenterTile, localFallbackZoom),
      );
    },
    [enableLocalWheelZoom, localFallbackZoom, shouldShowLocalTiles],
  );

  const finishLocalPointerDrag = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (dragStateRef.current?.pointerId !== event.pointerId) {
        return;
      }

      dragStateRef.current = null;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    [],
  );

  return (
    <div
      ref={previewMapRef}
      className={`${enableLocalWheelZoom ? "pointer-events-auto cursor-grab touch-none active:cursor-grabbing" : "pointer-events-none"} altteulmap-map-viewport relative overflow-hidden bg-[var(--altteul-bg-subtle)]`}
      data-testid="map-panel-preview"
      data-local-zoom={shouldShowLocalTiles ? localFallbackZoom : undefined}
      data-local-center={
        shouldShowLocalTiles
          ? `${localFallbackCenter.latitude.toFixed(5)},${localFallbackCenter.longitude.toFixed(5)}`
          : undefined
      }
      onPointerDown={handleLocalPointerDown}
      onPointerMove={handleLocalPointerMove}
      onPointerUp={finishLocalPointerDrag}
      onPointerCancel={finishLocalPointerDrag}
    >
      {shouldShowLocalTiles ? (
        <LocalFallbackTileLayer
          center={localFallbackCenter}
          viewportSize={localFallbackViewportSize}
          zoom={localFallbackZoom}
        />
      ) : null}
      <PreviewMarkerLayer
        markerCanvasHeight={Math.max(1, localFallbackViewportSize.height)}
        markerCanvasWidth={Math.max(1, localFallbackViewportSize.width)}
        markerDisplayItems={markerDisplayItems}
        onActivateCluster={onActivateCluster}
        onSelectPlace={onSelectPlace}
      />
    </div>
  );
}

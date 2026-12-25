"use client";

import {
  Component,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type MapViewport,
  type NaverMapInstance,
  type NaverMarkerInstance,
} from "@/features/map/naver-map-sdk";
import { NaverMapFallback } from "@/features/map/naver-map-fallback";
import { useNaverMapActions } from "@/features/map/use-naver-map-actions";
import { useNaverMapCleanup } from "@/features/map/use-naver-map-cleanup";
import { useNaverMapInitialization } from "@/features/map/use-naver-map-initialization";
import { useNaverMapContainerSize } from "@/features/map/use-naver-map-container-size";
import { useNaverMapKeyState } from "@/features/map/use-naver-map-key-state";
import { useNaverMapMarkerRendering } from "@/features/map/use-naver-map-marker-rendering";
import { useNaverMapPendingActions } from "@/features/map/use-naver-map-pending-actions";
import { useNaverMapRuntimeError } from "@/features/map/use-naver-map-runtime-error";
import { useNaverMapViewportFocus } from "@/features/map/use-naver-map-viewport-focus";
import { useNaverMapWindowResizeSync } from "@/features/map/use-naver-map-window-resize-sync";
import { useTransientMapMessage } from "@/features/map/use-transient-map-message";
import {
  getDisplayMarkers,
  type ClusterDisplayMarker,
} from "@/features/map/naver-map-display-markers";
import { PreviewMap } from "@/features/map/naver-map-preview";
import { emitNaverMapViewportChange } from "@/features/map/naver-map-viewport";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlaceMapPlaceMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

const DEFAULT_DISPLAY_ZOOM = 14;

type NaverMapPanelProps = {
  initialBounds?: PlaceBounds | null;
  /** 상세 화면의 작은 위치 지도: 내 위치 버튼과 안내 문구를 숨긴다. */
  compact?: boolean;
  mapMarkers: PlaceMapMarkerRecord[];
  /** 마커에 품목 이름도 적는다. 품목을 골라 모두 같은 품목일 때만 끈다. */
  showItemNames?: boolean;
  activePlaceId?: string | null;
  focusPlacesKey?: string | null;
  onSelectPlace?: (place: PlacePreviewRecord) => void;
  onClusterFocusViewport?: (
    viewport: MapViewport,
    previewPlaces?: PlacePreviewRecord[],
  ) => void;
  onViewportChange?: (viewport: MapViewport) => void;
};

type NaverMapPanelBoundaryState = {
  hasError: boolean;
};

class NaverMapPanelBoundary extends Component<
  NaverMapPanelProps,
  NaverMapPanelBoundaryState
> {
  override state: NaverMapPanelBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError() {
    return {
      hasError: true,
    };
  }

  override componentDidCatch(error: unknown) {
    console.error("NAVER map panel crashed. Falling back to preview.", error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <NaverMapFallback
          bounds={this.props.initialBounds}
          mapMarkers={this.props.mapMarkers}
          activePlaceId={this.props.activePlaceId ?? null}
          showItemNames={this.props.showItemNames ?? true}
          onSelectPlace={this.props.onSelectPlace ?? (() => {})}
          onClusterFocusViewport={this.props.onClusterFocusViewport}
        />
      );
    }

    return <NaverMapPanelContent {...this.props} />;
  }
}

export function NaverMapPanel(props: NaverMapPanelProps) {
  return <NaverMapPanelBoundary {...props} />;
}

function NaverMapPanelContent({
  initialBounds,
  compact = false,
  mapMarkers,
  showItemNames = true,
  activePlaceId: controlledActivePlaceId,
  focusPlacesKey,
  onSelectPlace,
  onClusterFocusViewport,
  onViewportChange,
}: NaverMapPanelProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<NaverMapInstance | null>(null);
  const markerInstancesRef = useRef<NaverMarkerInstance[]>([]);
  const currentLocationMarkerRef = useRef<NaverMarkerInstance | null>(null);
  const lastViewportKeyRef = useRef<string | null>(null);
  const lastFocusPlacesKeyRef = useRef<string | null>(null);
  const pendingClusterFocusRef = useRef<ClusterDisplayMarker | null>(null);
  const pendingLocateCurrentPositionRef = useRef(false);
  const containerSize = useNaverMapContainerSize(mapContainerRef);
  const {
    naverMapKeyId,
    shouldBootMap,
    shouldUseLocalTileFallback,
    setShouldBootMap,
    setStatus,
    status,
  } = useNaverMapKeyState();
  const [internalActivePlaceId, setInternalActivePlaceId] = useState<string | null>(
    mapMarkers.find((marker) => marker.kind === "place")?.id ?? null,
  );
  const activePlaceId =
    controlledActivePlaceId === undefined
      ? internalActivePlaceId
      : controlledActivePlaceId;
  const activePlace = useMemo(
    () =>
      mapMarkers.find(
        (marker): marker is PlaceMapPlaceMarkerRecord =>
          marker.kind === "place" && marker.id === activePlaceId,
      ) ?? null,
    [activePlaceId, mapMarkers],
  );
  const [mapZoom, setMapZoom] = useState(DEFAULT_DISPLAY_ZOOM);
  const displayMarkers = useMemo(
    () =>
      getDisplayMarkers(mapMarkers, activePlaceId ?? null, {
        showItemNames,
        zoom: mapZoom,
      }),
    [activePlaceId, mapMarkers, mapZoom, showItemNames],
  );
  const showPreview = status !== "ready";

  const selectPlace = useCallback(
    (place: PlacePreviewRecord) => {
      if (naverMapKeyId) {
        setShouldBootMap(true);
      }

      if (controlledActivePlaceId === undefined) {
        setInternalActivePlaceId(place.id);
      }

      onSelectPlace?.(place);
    },
    [controlledActivePlaceId, naverMapKeyId, onSelectPlace, setShouldBootMap],
  );
  const emitPlaceSelect = useCallback(
    (place: PlacePreviewRecord) => {
      selectPlace(place);
    },
    [selectPlace],
  );
  const requestMapBoot = useCallback(() => {
    if (!naverMapKeyId) {
      return false;
    }

    setShouldBootMap(true);
    return true;
  }, [naverMapKeyId, setShouldBootMap]);
  const clearMapInstance = useCallback(() => {
    markerInstancesRef.current.forEach((marker) => marker.setMap?.(null));
    markerInstancesRef.current = [];
    currentLocationMarkerRef.current?.setMap?.(null);
    currentLocationMarkerRef.current = null;
    mapInstanceRef.current?.destroy?.();
    mapInstanceRef.current = null;
    lastViewportKeyRef.current = null;
    lastFocusPlacesKeyRef.current = null;
    pendingClusterFocusRef.current = null;
    pendingLocateCurrentPositionRef.current = false;
  }, []);
  const failMap = useCallback(
    (message: string, error?: unknown) => {
      console.error(message, error);
      clearMapInstance();
      setStatus("error");
    },
    [clearMapInstance, setStatus],
  );
  const emitViewportChange = useCallback(() => {
    const viewport = emitNaverMapViewportChange({
      lastViewportKeyRef,
      map: mapInstanceRef.current,
      onViewportChange,
    });

    if (viewport) {
      setMapZoom(viewport.zoom);
    }

    return viewport;
  }, [onViewportChange]);

  const {
    clearLocationMessage,
    focusCluster,
    handlePreviewClusterActivate,
    isLocating,
    locateCurrentPosition,
    locationMessage,
    runLocateCurrentPosition,
  } = useNaverMapActions({
    currentLocationMarkerRef,
    emitViewportChange,
    failMap,
    isReady: status === "ready",
    mapInstanceRef,
    markerInstancesRef,
    onClusterFocusViewport,
    pendingClusterFocusRef,
    pendingLocateCurrentPositionRef,
    requestMapBoot,
  });

  useNaverMapRuntimeError({
    failMap,
    naverMapKeyId,
  });

  useNaverMapInitialization({
    containerSize,
    emitViewportChange,
    failMap,
    initialBounds,
    mapContainerRef,
    mapInstanceRef,
    mapMarkers,
    naverMapKeyId,
    setStatus,
    shouldBootMap,
  });

  useNaverMapPendingActions({
    focusCluster,
    isReady: status === "ready",
    mapInstanceRef,
    pendingClusterFocusRef,
    pendingLocateCurrentPositionRef,
    runLocateCurrentPosition,
  });

  useNaverMapMarkerRendering({
    displayMarkers,
    failMap,
    isReady: status === "ready",
    mapInstanceRef,
    markerInstancesRef,
    onClusterClick: focusCluster,
    onPlaceClick: emitPlaceSelect,
  });

  useNaverMapWindowResizeSync({
    containerSize,
    emitViewportChange,
    isReady: status === "ready",
    mapInstanceRef,
  });

  useNaverMapViewportFocus({
    activePlace,
    containerSize,
    emitViewportChange,
    failMap,
    focusPlacesKey,
    initialBounds,
    isReady: status === "ready",
    lastFocusPlacesKeyRef,
    mapInstanceRef,
    mapMarkers,
  });

  useTransientMapMessage({
    clearMessage: clearLocationMessage,
    message: locationMessage,
  });

  useNaverMapCleanup(clearMapInstance);

  const statusMessage =
    shouldUseLocalTileFallback
      ? "로컬 서버에서는 지도 타일 미리보기로 표시합니다."
      : status === "missing-key"
      ? "지도 설정이 아직 준비되지 않아 임시 미리보기로 표시합니다."
      : status === "error"
        ? "지도를 불러오지 못해 임시 미리보기로 표시합니다."
        : showPreview
          ? shouldBootMap
            ? "지도를 불러오는 중입니다."
            : "지도를 준비하는 중입니다."
          : null;
  const canLocateCurrentPosition =
    Boolean(naverMapKeyId) && (status === "loading" || status === "ready");
  return (
    <section
      className="relative isolate h-full overflow-hidden"
      data-map-canvas
      data-testid="map-panel-shell"
    >
      <div className="altteulmap-map-viewport relative isolate z-0">
        <div
          ref={mapContainerRef}
          data-testid="map-panel"
          className="altteulmap-naver-map relative z-0 h-full w-full overflow-hidden bg-[var(--altteul-bg-subtle)]"
        />

        {showPreview ? (
          <div
            className="pointer-events-none absolute inset-0"
            onPointerDownCapture={requestMapBoot}
            onKeyDownCapture={requestMapBoot}
          >
            <PreviewMap
              activePlaceId={activePlaceId ?? null}
              bounds={initialBounds}
              mapMarkers={mapMarkers}
              showItemNames={showItemNames}
              onSelectPlace={selectPlace}
              onActivateCluster={handlePreviewClusterActivate}
              enableLocalWheelZoom={shouldUseLocalTileFallback}
            />
          </div>
        ) : null}

        {compact ? null : (
          <>
            {statusMessage ? (
              <p className="altteulmap-map-overlay pointer-events-none absolute left-3 top-3 z-10 hidden px-3 py-2 text-xs text-[var(--altteul-text-primary)] sm:block">
                {statusMessage}
              </p>
            ) : null}
            <div className="pointer-events-none absolute bottom-3 right-3 z-10 grid justify-items-end gap-2">
              {locationMessage ? (
                <p
                  role="status"
                  className="altteulmap-map-overlay max-w-[15rem] px-3 py-2 text-sm leading-5 text-[var(--altteul-text-primary)]"
                >
                  {locationMessage}
                </p>
              ) : null}
              <button
                type="button"
                onClick={locateCurrentPosition}
                disabled={!canLocateCurrentPosition || isLocating}
                aria-label="내 위치로 이동"
                data-testid="map-current-location-button"
                className="altteulmap-map-overlay pointer-events-auto flex min-h-11 min-w-11 items-center justify-center gap-2 px-3 text-sm font-semibold text-[var(--altteul-text-strong)] hover:border-[var(--altteul-primary)] disabled:cursor-not-allowed disabled:text-[var(--altteul-text-tertiary)]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="8" cy="8" r="4.5" />
                  <path d="M8 0v3M8 13v3M0 8h3M13 8h3" />
                </svg>
                <span className="hidden sm:inline">
                  {isLocating ? "찾는 중" : "내 위치"}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { MapViewport } from "@/features/map/naver-map-sdk";
import type {
  PlaceBounds,
  PlaceMapMarkerMode,
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
  PlaceSearchScope,
} from "@/features/places/types";

import {
  buildMapApiPath,
  CLUSTER_FOCUS_VIEWPORT_LOCK_MS,
  createBootstrapViewport,
  VIEWPORT_FETCH_DEBOUNCE_MS,
} from "./map-query";

export type MapPlacesResponse = {
  bounds: PlaceBounds | null;
  count: number;
  filters: {
    bounds: PlaceBounds | null;
    category: string | null;
    query: string | null;
    searchScope: PlaceSearchScope;
  };
  items: PlacePreviewRecord[];
  trendingPlaces?: PlacePreviewRecord[];
  mapMarkers: PlaceMapMarkerRecord[];
  markerMode: PlaceMapMarkerMode;
  mapMarkerCount: number;
  returnedCount: number;
  source: "database" | "mock";
  mock: boolean;
};

export type MapPlacesLoadState =
  | { status: "loading"; data: MapPlacesResponse | null; error: null }
  | { status: "success"; data: MapPlacesResponse; error: null }
  | { status: "error"; data: MapPlacesResponse | null; error: string };

function toMapLoadError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "장소 목록을 불러오지 못했습니다.";
}

async function loadPlaces(apiPath: string, signal?: AbortSignal) {
  const response = await fetch(apiPath, {
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw new Error("장소 목록을 불러오지 못했습니다.");
  }

  return (await response.json()) as MapPlacesResponse;
}

export function useMapRoutePlaces({
  onResetSelectedPlace,
  searchParams,
  searchScope,
}: {
  onResetSelectedPlace: () => void;
  searchParams: URLSearchParams;
  searchScope: PlaceSearchScope;
}) {
  const [state, setState] = useState<MapPlacesLoadState>({
    status: "loading",
    data: null,
    error: null,
  });
  const [optimisticClusterPlaces, setOptimisticClusterPlaces] = useState<
    PlacePreviewRecord[] | null
  >(null);
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  // 검색 조건이 바뀌어도 보던 화면을 유지한다.
  const viewportRef = useRef<MapViewport | null>(null);
  const lastViewportRequestPathRef = useRef<string | null>(null);
  const requestSequenceRef = useRef(0);
  const activeRequestControllerRef = useRef<AbortController | null>(null);
  const clusterFocusViewportLockUntilRef = useRef(0);
  // 검색 조건 변경 요청이 지도 이동 요청에 밀려 취소돼도 선택 해제는 한 번 적용한다.
  const pendingSelectionResetRef = useRef(false);
  const [isManualRefreshPending, setIsManualRefreshPending] = useState(false);

  /** 가장 나중에 시작한 요청의 결과만 반영한다. */
  const requestPlaces = useCallback(
    (
      apiPath: string,
      controller: AbortController,
      {
        onSuccess,
        onError,
        onSettled,
      }: { onSuccess: () => void; onError?: () => void; onSettled?: () => void },
    ) => {
      const requestSequence = ++requestSequenceRef.current;
      const isLatest = () => requestSequenceRef.current === requestSequence;
      lastViewportRequestPathRef.current = apiPath;
      activeRequestControllerRef.current = controller;
      setState((current) => ({
        status: "loading",
        data: current.data,
        error: null,
      }));

      loadPlaces(apiPath, controller.signal)
        .then((data) => {
          if (!isLatest()) {
            return;
          }

          activeRequestControllerRef.current = null;
          setState({ status: "success", data, error: null });
          onSuccess();
          setOptimisticClusterPlaces(null);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || !isLatest()) {
            return;
          }

          activeRequestControllerRef.current = null;
          onError?.();
          setState((current) => ({
            status: "error",
            data: current.data,
            error: toMapLoadError(error),
          }));
        })
        .finally(() => {
          if (isLatest()) {
            onSettled?.();
          }
        });
    },
    [],
  );

  useEffect(() => {
    return () => {
      activeRequestControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    activeRequestControllerRef.current?.abort();

    const controller = new AbortController();
    setIsManualRefreshPending(false);
    const initialViewport =
      searchScope === "viewport"
        ? (viewportRef.current ?? createBootstrapViewport())
        : null;

    pendingSelectionResetRef.current = true;
    // 전체 지역 검색 중에도 마지막으로 본 화면은 남겨 둔다.
    if (initialViewport) {
      setViewport(initialViewport);
    }
    requestPlaces(buildMapApiPath(searchParams, initialViewport), controller, {
      onSuccess: () => {
        pendingSelectionResetRef.current = false;
        onResetSelectedPlace();
      },
    });

    return () => {
      controller.abort();
      if (activeRequestControllerRef.current === controller) {
        activeRequestControllerRef.current = null;
      }
    };
  }, [onResetSelectedPlace, requestPlaces, searchParams, searchScope]);

  const forgetLastViewportRequest = useCallback(() => {
    lastViewportRequestPathRef.current = null;
  }, []);

  const refreshViewportPlaces = useCallback(() => {
    if (searchScope === "viewport" && !viewport) {
      return;
    }

    activeRequestControllerRef.current?.abort();
    setIsManualRefreshPending(true);
    const apiPath = buildMapApiPath(
      searchParams,
      searchScope === "viewport" ? viewport : null,
      { forceRefresh: true },
    );
    requestPlaces(apiPath, new AbortController(), {
      onSuccess: onResetSelectedPlace,
      onError: forgetLastViewportRequest,
      onSettled: () => setIsManualRefreshPending(false),
    });
  }, [
    forgetLastViewportRequest,
    onResetSelectedPlace,
    requestPlaces,
    searchParams,
    searchScope,
    viewport,
  ]);

  useEffect(() => {
    if (searchScope !== "viewport" || !viewport) {
      return;
    }

    const apiPath = buildMapApiPath(searchParams, viewport);

    if (lastViewportRequestPathRef.current === apiPath) {
      return;
    }

    if (activeRequestControllerRef.current) {
      activeRequestControllerRef.current.abort();
      activeRequestControllerRef.current = null;
      // 중단한 요청의 결과는 화면에 없으므로 같은 영역으로 돌아오면 다시 보낸다.
      lastViewportRequestPathRef.current = null;
    }
    const fetchTimeoutId = window.setTimeout(() => {
      setIsManualRefreshPending(false);
      requestPlaces(apiPath, new AbortController(), {
        onSuccess: () => {
          if (pendingSelectionResetRef.current) {
            pendingSelectionResetRef.current = false;
            onResetSelectedPlace();
          }
        },
        onError: forgetLastViewportRequest,
      });
    }, VIEWPORT_FETCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(fetchTimeoutId);
    };
  }, [
    forgetLastViewportRequest,
    onResetSelectedPlace,
    requestPlaces,
    searchParams,
    searchScope,
    viewport,
  ]);

  const handleViewportChange = useCallback((nextViewport: MapViewport) => {
    if (Date.now() >= clusterFocusViewportLockUntilRef.current) {
      setViewport(nextViewport);
    }
  }, []);

  const handleClusterFocusViewport = useCallback(
    (nextViewport: MapViewport, previewPlaces?: PlacePreviewRecord[]) => {
      activeRequestControllerRef.current?.abort();
      const apiPath = buildMapApiPath(searchParams, nextViewport, {
        forceViewportScope: true,
      });

      clusterFocusViewportLockUntilRef.current =
        Date.now() + CLUSTER_FOCUS_VIEWPORT_LOCK_MS;
      setIsManualRefreshPending(false);
      setOptimisticClusterPlaces(
        previewPlaces && previewPlaces.length > 0 ? previewPlaces : null,
      );
      setViewport(nextViewport);
      requestPlaces(apiPath, new AbortController(), {
        onSuccess: onResetSelectedPlace,
        onError: () => {
          forgetLastViewportRequest();
          setOptimisticClusterPlaces(null);
        },
      });
    },
    [forgetLastViewportRequest, onResetSelectedPlace, requestPlaces, searchParams],
  );

  const updatePlaceInResults = useCallback(
    (
      placeId: string,
      updatePlace: (place: PlacePreviewRecord) => PlacePreviewRecord,
    ) => {
      setState((current) => {
        if (current.status !== "success") {
          return current;
        }

        return {
          ...current,
          data: {
            ...current.data,
            items: current.data.items.map((place) =>
              place.id === placeId ? updatePlace(place) : place,
            ),
            trendingPlaces: current.data.trendingPlaces?.map((place) =>
              place.id === placeId ? updatePlace(place) : place,
            ),
          },
        };
      });
    },
    [],
  );

  return {
    handleClusterFocusViewport,
    handleViewportChange,
    isManualRefreshPending,
    optimisticClusterPlaces,
    refreshViewportPlaces,
    state,
    updatePlaceInResults,
    viewport,
  };
}

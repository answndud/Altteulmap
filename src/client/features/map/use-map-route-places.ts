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

type MapPlacesResponse = {
  bounds: PlaceBounds | null;
  count: number;
  filters: {
    bounds: PlaceBounds | null;
    category: string | null;
    item: string | null;
    query: string | null;
    searchScope: PlaceSearchScope;
  };
  items: PlacePreviewRecord[];
  mapMarkers: PlaceMapMarkerRecord[];
  markerMode: PlaceMapMarkerMode;
  mapMarkerCount: number;
  returnedCount: number;
  source: "database" | "mock";
  mock: boolean;
};

type MapPlacesLoadState =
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
  searchParams,
  searchScope,
}: {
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
  /** 품목이나 정렬을 바꿔도 지금 보고 있는 동네에서 다시 찾는다. */
  const lastMapViewportRef = useRef<MapViewport | null>(null);
  const lastViewportRequestPathRef = useRef<string | null>(null);
  const requestSequenceRef = useRef(0);
  const activeRequestControllerRef = useRef<AbortController | null>(null);
  const clusterFocusViewportLockUntilRef = useRef(0);

  /** 가장 나중에 시작한 요청의 결과만 반영한다. */
  const requestPlaces = useCallback(
    (apiPath: string, controller: AbortController, onError?: () => void) => {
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
          setOptimisticClusterPlaces(null);
          setState({ status: "success", data, error: null });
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
        });
    },
    [],
  );

  // 마지막 경로를 잊게 해 같은 영역에서 다시 보낼 수 있게 한다.
  const forgetLastViewportRequest = useCallback(() => {
    lastViewportRequestPathRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      activeRequestControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    activeRequestControllerRef.current?.abort();

    const controller = new AbortController();
    const initialViewport =
      searchScope === "viewport"
        ? (lastMapViewportRef.current ?? createBootstrapViewport())
        : null;

    setViewport(initialViewport);
    requestPlaces(buildMapApiPath(searchParams, initialViewport), controller);

    return () => {
      controller.abort();
      if (activeRequestControllerRef.current === controller) {
        activeRequestControllerRef.current = null;
      }
    };
  }, [requestPlaces, searchParams, searchScope]);

  const refreshViewportPlaces = useCallback(() => {
    if (searchScope === "viewport" && !viewport) {
      return;
    }

    activeRequestControllerRef.current?.abort();
    const apiPath = buildMapApiPath(
      searchParams,
      searchScope === "viewport" ? viewport : null,
      { forceRefresh: true },
    );
    requestPlaces(apiPath, new AbortController(), forgetLastViewportRequest);
  }, [forgetLastViewportRequest, requestPlaces, searchParams, searchScope, viewport]);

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
      requestPlaces(apiPath, new AbortController(), forgetLastViewportRequest);
    }, VIEWPORT_FETCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(fetchTimeoutId);
    };
  }, [forgetLastViewportRequest, requestPlaces, searchParams, searchScope, viewport]);

  const handleViewportChange = useCallback(
    (nextViewport: MapViewport) => {
      if (Date.now() < clusterFocusViewportLockUntilRef.current) {
        return;
      }

      lastMapViewportRef.current = nextViewport;
      setViewport(nextViewport);
    },
    [],
  );

  const handleClusterFocusViewport = useCallback(
    (nextViewport: MapViewport, previewPlaces?: PlacePreviewRecord[]) => {
      activeRequestControllerRef.current?.abort();
      const apiPath = buildMapApiPath(searchParams, nextViewport, {
        forceViewportScope: true,
      });

      lastMapViewportRef.current = nextViewport;
      clusterFocusViewportLockUntilRef.current =
        Date.now() + CLUSTER_FOCUS_VIEWPORT_LOCK_MS;
      setOptimisticClusterPlaces(
        previewPlaces && previewPlaces.length > 0 ? previewPlaces : null,
      );
      setViewport(nextViewport);
      requestPlaces(apiPath, new AbortController(), () => {
        forgetLastViewportRequest();
        setOptimisticClusterPlaces(null);
      });
    },
    [forgetLastViewportRequest, requestPlaces, searchParams],
  );

  return {
    handleClusterFocusViewport,
    handleViewportChange,
    optimisticClusterPlaces,
    refreshViewportPlaces,
    state,
  };
}

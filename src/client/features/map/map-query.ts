import type { MapViewport } from "@/features/map/naver-map-sdk";
import type {
  PlaceBounds,
  PlaceSearchScope,
  PlaceSort,
} from "@/features/places/types";

/** 첫 화면은 묶음 숫자가 아니라 가게별 가격이 바로 읽히는 종로·중구 일대다. */
const BOOTSTRAP_BOUNDS: PlaceBounds = {
  minLat: 37.553,
  maxLat: 37.585,
  minLng: 126.96,
  maxLng: 127.012,
};
const BOOTSTRAP_ZOOM = 14;
export const VIEWPORT_FETCH_DEBOUNCE_MS = 320;
export const CLUSTER_FOCUS_VIEWPORT_LOCK_MS = 360;

/** 검색어 없는 '전체 지역'은 없다. 화면 상태와 API 경로가 같은 판정을 쓴다. */
export function getSearchScope(searchParams: URLSearchParams): PlaceSearchScope {
  return searchParams.get("q")?.trim() && searchParams.get("scope") === "global"
    ? "global"
    : "viewport";
}

/** 주소에 따로 적지 않으면 보통 가격보다 싼 순이다. */
export function getMapSort(searchParams: URLSearchParams): PlaceSort {
  return searchParams.get("sort") === "price" ? "price" : "value";
}

export function buildMapApiPath(
  searchParams: URLSearchParams,
  viewport?: MapViewport | null,
  options?: {
    forceRefresh?: boolean;
    forceViewportScope?: boolean;
  },
) {
  const apiParams = new URLSearchParams();
  const category = searchParams.get("category");
  const query = searchParams.get("q")?.trim() || "";
  const scope = options?.forceViewportScope
    ? "viewport"
    : getSearchScope(searchParams);

  if (category) {
    apiParams.set("category", category);
  }

  const item = searchParams.get("item");

  if (item) {
    apiParams.set("item", item);
  }

  apiParams.set("sort", getMapSort(searchParams));

  if (query) {
    apiParams.set("query", query);
    apiParams.set("scope", scope);
  }

  if (scope === "viewport" && viewport) {
    const snappedBounds = isBootstrapBounds(viewport.bounds)
      ? viewport.bounds
      : snapViewportBounds(viewport.bounds, viewport.zoom);

    apiParams.set("minLat", String(snappedBounds.minLat));
    apiParams.set("maxLat", String(snappedBounds.maxLat));
    apiParams.set("minLng", String(snappedBounds.minLng));
    apiParams.set("maxLng", String(snappedBounds.maxLng));
    apiParams.set("zoom", String(Math.round(viewport.zoom)));
  }

  if (options?.forceRefresh) {
    apiParams.set("refresh", String(Date.now()));
  }

  const queryString = apiParams.toString();

  return queryString ? `/api/places/map?${queryString}` : "/api/places/map";
}

function isBootstrapBounds(bounds: PlaceBounds) {
  return (
    bounds.minLat === BOOTSTRAP_BOUNDS.minLat &&
    bounds.maxLat === BOOTSTRAP_BOUNDS.maxLat &&
    bounds.minLng === BOOTSTRAP_BOUNDS.minLng &&
    bounds.maxLng === BOOTSTRAP_BOUNDS.maxLng
  );
}

function getViewportBoundsSnapFactor(zoom: number) {
  if (zoom <= 12) {
    return 200;
  }

  if (zoom <= 14) {
    return 500;
  }

  return 1_000;
}

function snapViewportBounds(bounds: PlaceBounds, zoom: number): PlaceBounds {
  const snapFactor = getViewportBoundsSnapFactor(zoom);

  return {
    minLat: Math.floor(bounds.minLat * snapFactor) / snapFactor,
    maxLat: Math.ceil(bounds.maxLat * snapFactor) / snapFactor,
    minLng: Math.floor(bounds.minLng * snapFactor) / snapFactor,
    maxLng: Math.ceil(bounds.maxLng * snapFactor) / snapFactor,
  };
}

export function createBootstrapViewport(): MapViewport {
  return {
    bounds: BOOTSTRAP_BOUNDS,
    center: {
      lat: (BOOTSTRAP_BOUNDS.minLat + BOOTSTRAP_BOUNDS.maxLat) / 2,
      lng: (BOOTSTRAP_BOUNDS.minLng + BOOTSTRAP_BOUNDS.maxLng) / 2,
    },
    zoom: BOOTSTRAP_ZOOM,
  };
}

export function createMapHref(params: {
  category?: string | null;
  item?: string | null;
  query?: string | null;
  sort?: PlaceSort;
}) {
  const search = new URLSearchParams();
  const query = params.query?.trim();

  if (query) {
    search.set("q", query);
    search.set("scope", "global");
  }

  if (params.category) {
    search.set("category", params.category);
  }

  if (params.item) {
    search.set("item", params.item);
  }

  if (params.sort === "price") {
    search.set("sort", "price");
  }

  const queryString = search.toString();

  return queryString ? `/?${queryString}` : "/";
}

import type { PlaceBounds, PlaceSort } from "@/features/places/types";

const MAP_PREVIEW_CACHE_TTL_MS = 12_000;
const MAP_PREVIEW_CACHE_MAX_ENTRIES = 48;

type MapPreviewCacheEntry<TValue> = {
  value: TValue;
  expiresAt: number;
};

const store = new Map<string, MapPreviewCacheEntry<unknown>>();

export function buildMapPreviewCacheKey({
  bounds,
  category,
  item,
  markerLimit,
  normalizedQuery,
  sort,
  zoom,
}: {
  bounds: PlaceBounds;
  category?: string | null;
  item?: string | null;
  markerLimit: number;
  normalizedQuery?: string | null;
  sort?: PlaceSort | null;
  zoom?: number | null;
}) {
  return [
    "map-preview-v3",
    sort ?? "price",
    category ?? "",
    item ?? "",
    normalizedQuery?.toLowerCase() ?? "",
    markerLimit,
    zoom === null || zoom === undefined ? "" : zoom.toFixed(2),
    bounds.minLat.toFixed(4),
    bounds.maxLat.toFixed(4),
    bounds.minLng.toFixed(4),
    bounds.maxLng.toFixed(4),
  ].join("|");
}

export function getCachedMapPreviewResult<TValue>(key: string) {
  const cached = store.get(key) as MapPreviewCacheEntry<TValue> | undefined;

  if (!cached) {
    return null;
  }

  if (cached.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }

  return cached.value;
}

export function setCachedMapPreviewResult<TValue>(
  key: string,
  value: TValue,
) {

  store.delete(key);
  store.set(key, {
    value,
    expiresAt: Date.now() + MAP_PREVIEW_CACHE_TTL_MS,
  });

  while (store.size > MAP_PREVIEW_CACHE_MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;

    if (!oldestKey) {
      break;
    }

    store.delete(oldestKey);
  }
}

export function invalidateMapPreviewCache() {
  store.clear();
}

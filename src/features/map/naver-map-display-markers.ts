import { getTilePoint } from "@/features/map/naver-map-local-tiles";
import {
  getPlaceMarkerTag,
  PLACE_MARKER_HEIGHT,
  PLACE_MARKER_TAIL_HEIGHT,
  type PlaceMarkerTag,
} from "@/features/map/naver-map-marker-visuals";
import type { MapViewport } from "@/features/map/naver-map-sdk";
import type {
  PlaceMapClusterMarkerRecord,
  PlaceMapMarkerRecord,
  PlaceMapPlaceMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

export type PlaceDisplayMarker = {
  kind: "place";
  id: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
  offsetX: number;
  offsetY: number;
  zIndex: number;
  place: PlacePreviewRecord;
  tag: PlaceMarkerTag;
  /** 다른 가격표와 겹쳐서 점으로 줄여 그린다. */
  isDot: boolean;
};

export type ClusterDisplayMarker = PlaceMapClusterMarkerRecord;

export type MapDisplayMarker = PlaceDisplayMarker | ClusterDisplayMarker;

const PLACE_MARKER_OVERLAP_COORDINATE_PRECISION = 4;

export function getClusterFocusZoom(
  marker: ClusterDisplayMarker,
  currentZoom: number,
) {
  if (marker.placeCount <= 6) {
    return Math.max(currentZoom + 3, 16);
  }

  if (marker.placeCount <= 40) {
    return Math.max(currentZoom + 2, 15);
  }

  return Math.max(currentZoom + 2, 14);
}

const TILE_SIZE = 256;
const PLACE_MARKER_GAP = 2;

type PixelRect = { left: number; right: number; top: number; bottom: number };

function getMarkerRect(marker: PlaceDisplayMarker, zoom: number): PixelRect {
  const tilePoint = getTilePoint(marker, zoom);
  const x = tilePoint.x * TILE_SIZE + marker.offsetX;
  const bottom =
    tilePoint.y * TILE_SIZE + marker.offsetY - PLACE_MARKER_TAIL_HEIGHT;

  return {
    left: x - marker.tag.width / 2 - PLACE_MARKER_GAP,
    right: x + marker.tag.width / 2 + PLACE_MARKER_GAP,
    top: bottom - PLACE_MARKER_HEIGHT - PLACE_MARKER_GAP,
    bottom: bottom + PLACE_MARKER_GAP,
  };
}

function isOverlapping(left: PixelRect, right: PixelRect) {
  return (
    left.left < right.right &&
    right.left < left.right &&
    left.top < right.bottom &&
    right.top < left.bottom
  );
}

/**
 * 가격표가 서로 가리면 뒤쪽 것을 점으로 줄인다.
 * 고른 장소가 가장 먼저 자리를 잡고, 그다음은 목록 순서(보통보다 싼 순)다.
 */
function collapseOverlappingMarkers(
  markers: MapDisplayMarker[],
  zoom: number,
): MapDisplayMarker[] {
  const placedRects: PixelRect[] = [];
  const dotIds = new Set<string>();
  const placeMarkers = markers
    .filter((marker): marker is PlaceDisplayMarker => marker.kind === "place")
    .sort((left, right) => Number(right.isActive) - Number(left.isActive));

  for (const marker of placeMarkers) {
    const rect = getMarkerRect(marker, zoom);

    if (placedRects.some((placedRect) => isOverlapping(rect, placedRect))) {
      dotIds.add(marker.id);
    } else {
      placedRects.push(rect);
    }
  }

  return markers.map((marker) =>
    marker.kind === "place" && dotIds.has(marker.id)
      ? { ...marker, isDot: true, zIndex: 50 }
      : marker,
  );
}

export function getDisplayMarkers(
  mapMarkers: PlaceMapMarkerRecord[],
  activePlaceId: string | null,
  { showItemNames, zoom }: { showItemNames: boolean; zoom: number },
) {
  const coordinateGroups = new Map<string, PlaceMapPlaceMarkerRecord[]>();

  mapMarkers.forEach((marker) => {
    if (marker.kind === "cluster") {
      return;
    }

    const coordinateKey = [
      marker.latitude.toFixed(PLACE_MARKER_OVERLAP_COORDINATE_PRECISION),
      marker.longitude.toFixed(PLACE_MARKER_OVERLAP_COORDINATE_PRECISION),
    ].join(":");
    const group = coordinateGroups.get(coordinateKey) ?? [];

    group.push(marker);
    coordinateGroups.set(coordinateKey, group);
  });

  const offsets = new Map<string, { x: number; y: number; zIndex: number }>();

  coordinateGroups.forEach((group) => {
    if (group.length <= 1) {
      return;
    }

    const sortedGroup = [...group].sort((left, right) =>
      left.id.localeCompare(right.id),
    );
    const stepAngle = (Math.PI * 2) / sortedGroup.length;
    const radius = Math.min(34, 14 + sortedGroup.length * 4);

    sortedGroup.forEach((marker, index) => {
      const angle = -Math.PI / 2 + stepAngle * index;

      offsets.set(marker.id, {
        x: Math.round(Math.cos(angle) * radius),
        y: Math.round(Math.sin(angle) * radius),
        zIndex: 100 + index,
      });
    });
  });

  const displayMarkers = mapMarkers.map((marker): MapDisplayMarker => {
    if (marker.kind === "cluster") {
      return marker;
    }

    const isActive = marker.id === activePlaceId;
    const offset = offsets.get(marker.id) ?? { x: 0, y: 0, zIndex: 100 };

    return {
      kind: "place",
      id: marker.id,
      latitude: marker.latitude,
      longitude: marker.longitude,
      isActive,
      offsetX: offset.x,
      offsetY: offset.y,
      zIndex: isActive ? 1000 : offset.zIndex,
      place: marker,
      tag: getPlaceMarkerTag(marker, showItemNames),
      isDot: false,
    };
  });

  return collapseOverlappingMarkers(displayMarkers, zoom);
}

export function serializeViewport(viewport: MapViewport) {
  return [
    viewport.center.lat.toFixed(4),
    viewport.center.lng.toFixed(4),
    viewport.zoom.toFixed(2),
    viewport.bounds.minLat.toFixed(4),
    viewport.bounds.maxLat.toFixed(4),
    viewport.bounds.minLng.toFixed(4),
    viewport.bounds.maxLng.toFixed(4),
  ].join(":");
}

export function isPlaceInsideViewport(
  place: Pick<PlacePreviewRecord, "latitude" | "longitude">,
  viewport: MapViewport | null,
  padding = 0.0003,
) {
  if (!viewport) {
    return false;
  }

  return (
    place.latitude >= viewport.bounds.minLat - padding &&
    place.latitude <= viewport.bounds.maxLat + padding &&
    place.longitude >= viewport.bounds.minLng - padding &&
    place.longitude <= viewport.bounds.maxLng + padding
  );
}

export function getClusterViewport(
  marker: ClusterDisplayMarker,
  zoom: number,
): MapViewport {
  return {
    bounds: marker.bounds,
    center: {
      lat: marker.latitude,
      lng: marker.longitude,
    },
    zoom,
  };
}

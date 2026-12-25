import { getTilePoint } from "@/features/map/naver-map-local-tiles";
import {
  getClusterMarkerSize,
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

const TILE_SIZE = 256;
const PLACE_MARKER_GAP = 2;
/** 묶음 아래에 붙는 최저가 문구까지 넣은 크기. */
const CLUSTER_LABEL_WIDTH = 68;
const CLUSTER_LABEL_HEIGHT = 20;
/** 묶음을 눌렀을 때 그 안의 가게가 이 폭 안에 들어오게 확대한다. 좁은 화면의 지도 칸보다 작다. */
const CLUSTER_FOCUS_SPAN = 260;

function getPreferredClusterZoom(placeCount: number, currentZoom: number) {
  if (placeCount <= 6) {
    return Math.max(currentZoom + 3, 16);
  }

  if (placeCount <= 40) {
    return Math.max(currentZoom + 2, 15);
  }

  return Math.max(currentZoom + 2, 14);
}

export function getClusterFocusZoom(
  marker: ClusterDisplayMarker,
  currentZoom: number,
) {
  const { minLat, maxLat, minLng, maxLng } = marker.bounds;
  const start = getTilePoint({ latitude: maxLat, longitude: minLng }, 0);
  const end = getTilePoint({ latitude: minLat, longitude: maxLng }, 0);
  const span = Math.max(end.x - start.x, end.y - start.y) * TILE_SIZE;
  const fittingZoom =
    span > 0 ? Math.floor(Math.log2(CLUSTER_FOCUS_SPAN / span)) : Infinity;

  return Math.max(
    currentZoom + 1,
    Math.min(
      getPreferredClusterZoom(marker.placeCount, currentZoom),
      fittingZoom,
    ),
  );
}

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

function getClusterRect(marker: ClusterDisplayMarker, zoom: number): PixelRect {
  const tilePoint = getTilePoint(marker, zoom);
  const x = tilePoint.x * TILE_SIZE;
  const y = tilePoint.y * TILE_SIZE;
  const size = getClusterMarkerSize(marker.placeCount);
  const halfWidth = Math.max(size, CLUSTER_LABEL_WIDTH) / 2 + PLACE_MARKER_GAP;

  return {
    left: x - halfWidth,
    right: x + halfWidth,
    top: y - size / 2 - PLACE_MARKER_GAP,
    bottom: y + size / 2 + CLUSTER_LABEL_HEIGHT + PLACE_MARKER_GAP,
  };
}

function mergeClusters(
  left: ClusterDisplayMarker,
  right: ClusterDisplayMarker,
): ClusterDisplayMarker {
  const placeCount = left.placeCount + right.placeCount;
  const prices = [left.minPriceAmount, right.minPriceAmount].filter(
    (amount) => amount !== undefined,
  );

  return {
    kind: "cluster",
    id: left.id,
    latitude:
      (left.latitude * left.placeCount + right.latitude * right.placeCount) /
      placeCount,
    longitude:
      (left.longitude * left.placeCount + right.longitude * right.placeCount) /
      placeCount,
    bounds: {
      minLat: Math.min(left.bounds.minLat, right.bounds.minLat),
      maxLat: Math.max(left.bounds.maxLat, right.bounds.maxLat),
      minLng: Math.min(left.bounds.minLng, right.bounds.minLng),
      maxLng: Math.max(left.bounds.maxLng, right.bounds.maxLng),
    },
    placeCount,
    ...(prices.length > 0 ? { minPriceAmount: Math.min(...prices) } : {}),
    previewPlaces:
      left.previewPlaces && right.previewPlaces
        ? [...left.previewPlaces, ...right.previewPlaces]
        : undefined,
  };
}

/**
 * 서버는 지도 축척을 모른 채 묶을 수 있어(전체 지역 검색) 멀리서 보면 묶음이 서로 가린다.
 * 화면에서 겹치는 묶음은 더 합치고, 확대하면 다시 나뉜다. 합치면 자리가 바뀌므로 겹침이 없을 때까지 되풀이한다.
 */
function mergeOverlappingClusters(
  clusters: ClusterDisplayMarker[],
  zoom: number,
) {
  let current = [...clusters].sort(
    (left, right) =>
      right.placeCount - left.placeCount || left.id.localeCompare(right.id),
  );
  let previousLength: number;

  do {
    previousLength = current.length;
    const merged: Array<{ marker: ClusterDisplayMarker; rect: PixelRect }> = [];

    for (const marker of current) {
      const rect = getClusterRect(marker, zoom);
      const target = merged.find((item) => isOverlapping(item.rect, rect));

      if (target) {
        target.marker = mergeClusters(target.marker, marker);
        target.rect = getClusterRect(target.marker, zoom);
      } else {
        merged.push({ marker, rect });
      }
    }

    current = merged.map((item) => item.marker);
  } while (current.length < previousLength);

  return current;
}

/** 화면 축척에 맞게 묶음을 정리한다. 한 곳뿐인 묶음은 가게 가격표로 바꾼다. */
function resolveClusters(mapMarkers: PlaceMapMarkerRecord[], zoom: number) {
  const places = mapMarkers.filter((marker) => marker.kind === "place");
  const clusters = mapMarkers.filter((marker) => marker.kind === "cluster");

  return [
    ...places,
    ...mergeOverlappingClusters(clusters, zoom).map(
      (cluster): PlaceMapMarkerRecord => {
        const place = cluster.previewPlaces?.[0];

        return cluster.placeCount === 1 && place
          ? { ...place, kind: "place" }
          : cluster;
      },
    ),
  ];
}

/**
 * 가격표가 서로 가리면 뒤쪽 것을 점으로 줄인다.
 * 고른 장소가 가장 먼저 자리를 잡고, 그다음은 목록 순서(보통보다 싼 순)다.
 */
function collapseOverlappingMarkers(
  markers: MapDisplayMarker[],
  zoom: number,
): MapDisplayMarker[] {
  const placedRects: PixelRect[] = markers
    .filter(
      (marker): marker is ClusterDisplayMarker => marker.kind === "cluster",
    )
    .map((marker) => getClusterRect(marker, zoom));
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
  receivedMarkers: PlaceMapMarkerRecord[],
  activePlaceId: string | null,
  { showItemNames, zoom }: { showItemNames: boolean; zoom: number },
) {
  const mapMarkers = resolveClusters(receivedMarkers, zoom);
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

/** 묶음 안의 가게가 고르게 보이도록 평균 위치가 아니라 범위의 한가운데를 쓴다. */
function getClusterCenter({ bounds }: ClusterDisplayMarker) {
  return {
    lat: (bounds.minLat + bounds.maxLat) / 2,
    lng: (bounds.minLng + bounds.maxLng) / 2,
  };
}

export function getClusterViewport(
  marker: ClusterDisplayMarker,
  zoom: number,
): MapViewport {
  return {
    bounds: marker.bounds,
    center: getClusterCenter(marker),
    zoom,
  };
}

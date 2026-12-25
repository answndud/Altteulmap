import type {
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

/**
 * 지도에 그릴 마커. 고른 장소는 목록 범위 밖이거나 묶음 마커 안에 있어도 항상 따로 그려,
 * 상세를 보는 동안 지도에서 위치를 잃지 않게 한다.
 */
export function deriveMapMarkers(
  mapMarkers: PlaceMapMarkerRecord[],
  optimisticClusterPlaces: PlacePreviewRecord[] | null,
  selectedPlace: PlacePreviewRecord | null,
): PlaceMapMarkerRecord[] {
  const markers = optimisticClusterPlaces?.length
    ? optimisticClusterPlaces.map((place) => ({
        ...place,
        kind: "place" as const,
      }))
    : mapMarkers;

  if (
    !selectedPlace ||
    markers.some(
      (marker) => marker.kind === "place" && marker.id === selectedPlace.id,
    )
  ) {
    return markers;
  }

  return [...markers, { ...selectedPlace, kind: "place" }];
}

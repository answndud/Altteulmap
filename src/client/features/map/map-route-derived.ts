import type {
  PlaceMapMarkerRecord,
  PlacePreviewRecord,
} from "@/features/places/types";

export function deriveMapMarkers(
  mapMarkers: PlaceMapMarkerRecord[],
  optimisticClusterPlaces: PlacePreviewRecord[] | null,
): PlaceMapMarkerRecord[] {
  if (optimisticClusterPlaces?.length) {
    return optimisticClusterPlaces.map((place) => ({
      ...place,
      kind: "place",
    }));
  }

  return mapMarkers;
}

export function mergeSelectedPlaceIntoList(
  places: PlacePreviewRecord[],
  selectedPlace: PlacePreviewRecord | null,
) {
  if (!selectedPlace) {
    return places;
  }

  return places.map((place) =>
    place.id === selectedPlace.id ? selectedPlace : place,
  );
}

export { deriveTrendingPlaces } from "@/features/places/trending";

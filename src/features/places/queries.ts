import { getCategoryBySlug } from "@/features/categories/catalog";
import { mockPlaces } from "@/features/places/catalog-data";
import type {
  PlaceBounds,
  PlaceQueryBounds,
  PlaceRecord,
} from "@/features/places/types";
import { comparePriceAmount } from "@/features/places/price";

type PlaceQuery = {
  category?: string | null;
  bounds?: PlaceQueryBounds | null;
  query?: string | null;
};

/** 가격순. 가격이 없는 곳은 뒤로 간다. */
export function sortPlacesByPrice<
  TPlace extends Pick<PlaceRecord, "representativePriceAmount">,
>(items: TPlace[]) {
  return [...items].sort((left, right) =>
    comparePriceAmount(left.representativePriceAmount, right.representativePriceAmount),
  );
}

export function getBoundsFromPlaces(
  items: Array<Pick<PlaceRecord, "latitude" | "longitude">>,
): PlaceBounds {
  const latitudes = items.map((place) => place.latitude);
  const longitudes = items.map((place) => place.longitude);

  return {
    minLat: Math.min(...latitudes),
    maxLat: Math.max(...latitudes),
    minLng: Math.min(...longitudes),
    maxLng: Math.max(...longitudes),
  };
}

function normalizeSearchText(value: string | null | undefined) {
  return (value ?? "").trim().toLocaleLowerCase("ko-KR");
}

function matchesPlaceQuery(place: PlaceRecord, query: string) {
  const category = getCategoryBySlug(place.categorySlug);
  const haystack = [
    place.name,
    place.businessName,
    place.address,
    place.district,
    place.representativePriceLabel,
    place.description,
    place.note,
    category?.name,
    category?.parentName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("ko-KR");

  return haystack.includes(query);
}

export function getFilteredPlaces({
  category,
  bounds,
  query,
}: PlaceQuery = {}) {
  const normalizedQuery = normalizeSearchText(query);
  const filtered = mockPlaces.filter((place) => {
    const categoryMatches = category ? place.categorySlug === category : true;
    const boundsMatch = bounds
      ? place.latitude >= bounds.minLat &&
        place.latitude <= bounds.maxLat &&
        place.longitude >= bounds.minLng &&
        place.longitude <= bounds.maxLng
      : true;
    const queryMatches = normalizedQuery
      ? matchesPlaceQuery(place, normalizedQuery)
      : true;

    return categoryMatches && boundsMatch && queryMatches;
  });

  return sortPlacesByPrice(filtered);
}

export function getPlaceById(id: string) {
  return mockPlaces.find((place) => place.id === id) ?? null;
}

export function getMapBounds() {
  return getBoundsFromPlaces(mockPlaces);
}

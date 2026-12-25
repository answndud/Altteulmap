import { getCategoryBySlug } from "@/features/categories/catalog";
import { mockPlaces } from "@/features/places/catalog-data";
import {
  comparePlacesByPrice,
  comparePlacesByValue,
  findCheapestGroupItem,
} from "@/features/places/price-catalog";
import type {
  PlaceBounds,
  PlaceQueryBounds,
  PlaceRecord,
  PlaceSort,
} from "@/features/places/types";

type PlaceQuery = {
  category?: string | null;
  item?: string | null;
  sort?: PlaceSort;
  bounds?: PlaceQueryBounds | null;
  query?: string | null;
};

export function sortPlaceRecords<
  TPlace extends Pick<
    PlaceRecord,
    "representativePriceAmount" | "representativePriceLabel" | "lastPriceUpdatedAt"
  >,
>(items: TPlace[], sort: PlaceSort) {
  return [...items].sort((left, right) => {
    if (sort === "recent") {
      return (
        new Date(right.lastPriceUpdatedAt).getTime() -
        new Date(left.lastPriceUpdatedAt).getTime()
      );
    }

    return sort === "value"
      ? comparePlacesByValue(left, right)
      : comparePlacesByPrice(left, right);
  });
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
  item,
  sort = "price",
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

  const priced = item
    ? filtered.flatMap((place) => {
        const matched = findCheapestGroupItem(place.priceItems, item);

        return matched
          ? [
              {
                ...place,
                representativePriceAmount: matched.amount,
                representativePriceLabel: matched.label,
              },
            ]
          : [];
      })
    : filtered;

  return sortPlaceRecords(priced, sort);
}

export function getPlaceById(id: string) {
  return mockPlaces.find((place) => place.id === id) ?? null;
}

export function getMapBounds() {
  return getBoundsFromPlaces(mockPlaces);
}

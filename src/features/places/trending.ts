import type { PlacePreviewRecord } from "@/features/places/types";

export function deriveTrendingPlaces(
  places: PlacePreviewRecord[],
  query: string,
) {
  if (query) {
    return [];
  }

  return [...places]
    .sort((left, right) => {
      if (right.likeCount !== left.likeCount) {
        return right.likeCount - left.likeCount;
      }

      return (
        new Date(right.lastPriceUpdatedAt).getTime() -
        new Date(left.lastPriceUpdatedAt).getTime()
      );
    })
    .slice(0, 6);
}

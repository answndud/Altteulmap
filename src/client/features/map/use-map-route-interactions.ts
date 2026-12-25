import { useCallback, useEffect, useRef, useState } from "react";

import type { PlaceReactionUpdate } from "@/client/components/VitePlaceReactionButtons";
import type { UpdatePlaceInResults } from "./use-map-route-action-handlers";
import type { PlacePreviewRecord } from "@/features/places/types";

type BookmarksResponse = {
  items?: Array<{ placeId: string }>;
};

export function useMapRouteInteractions() {
  const [selectedPlace, setSelectedPlace] = useState<PlacePreviewRecord | null>(
    null,
  );
  const [bookmarkedPlaceIds, setBookmarkedPlaceIds] = useState<Set<string>>(
    () => new Set(),
  );

  // 목록이 늦게 와도 그 사이 사용자가 바꾼 값은 유지한다.
  const bookmarkChangesRef = useRef(new Map<string, boolean>());

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/bookmarks", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          return null;
        }

        return (await response.json()) as BookmarksResponse;
      })
      .then((payload) => {
        if (!payload?.items) {
          return;
        }

        const loaded = new Set(payload.items.map((bookmark) => bookmark.placeId));

        bookmarkChangesRef.current.forEach((bookmarked, placeId) => {
          if (bookmarked) {
            loaded.add(placeId);
          } else {
            loaded.delete(placeId);
          }
        });
        setBookmarkedPlaceIds(loaded);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.debug("Bookmarks are unavailable for this visitor.", error);
        }
      });

    return () => controller.abort();
  }, []);

  const resetSelectedPlace = useCallback(() => setSelectedPlace(null), []);

  const selectPlace = useCallback((place: PlacePreviewRecord) => {
    setSelectedPlace(place);
  }, []);

  const updateBookmark = useCallback((placeId: string, bookmarked: boolean) => {
    bookmarkChangesRef.current.set(placeId, bookmarked);
    setBookmarkedPlaceIds((current) => {
      const next = new Set(current);

      if (bookmarked) {
        next.add(placeId);
      } else {
        next.delete(placeId);
      }

      return next;
    });
  }, []);

  const updateReactionState = useCallback(
    (
      update: PlaceReactionUpdate,
      updatePlaceInResults: UpdatePlaceInResults,
    ) => {
      setSelectedPlace((current) =>
        current?.id === update.placeId
          ? {
              ...current,
              dislikeCount: update.dislikeCount,
              likeCount: update.likeCount,
              viewerReaction: update.viewerReaction,
            }
          : current,
      );
      updatePlaceInResults(update.placeId, (place) => ({
        ...place,
        dislikeCount: update.dislikeCount,
        likeCount: update.likeCount,
        viewerReaction: update.viewerReaction,
      }));
    },
    [],
  );

  return {
    bookmarkedPlaceIds,
    resetSelectedPlace,
    selectedPlace,
    selectPlace,
    updateBookmark,
    updateReactionState,
  };
}

import { useCallback, useEffect, useState } from "react";

type BookmarksResponse = {
  items?: Array<{ placeId: string }>;
};

export function useBookmarkedPlaceIds() {
  const [bookmarkedPlaceIds, setBookmarkedPlaceIds] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/bookmarks", { cache: "no-store", signal: controller.signal })
      .then(async (response) =>
        response.ok ? ((await response.json()) as BookmarksResponse) : null,
      )
      .then((payload) => {
        if (payload?.items) {
          setBookmarkedPlaceIds(
            new Set(payload.items.map((bookmark) => bookmark.placeId)),
          );
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.debug("Bookmarks are unavailable for this visitor.", error);
        }
      });

    return () => controller.abort();
  }, []);

  const updateBookmark = useCallback((placeId: string, bookmarked: boolean) => {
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

  return { bookmarkedPlaceIds, updateBookmark };
}

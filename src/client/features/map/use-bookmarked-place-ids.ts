import { useCallback, useEffect, useRef, useState } from "react";

type BookmarksResponse = {
  items?: Array<{ placeId: string }>;
};

export function useBookmarkedPlaceIds() {
  const [bookmarkedPlaceIds, setBookmarkedPlaceIds] = useState<Set<string>>(
    () => new Set(),
  );

  // 목록이 늦게 와도 그 사이 사용자가 바꾼 값은 유지한다.
  const changesRef = useRef(new Map<string, boolean>());

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/bookmarks", { cache: "no-store", signal: controller.signal })
      .then(async (response) =>
        response.ok ? ((await response.json()) as BookmarksResponse) : null,
      )
      .then((payload) => {
        if (payload?.items) {
          const loaded = new Set(
            payload.items.map((bookmark) => bookmark.placeId),
          );

          changesRef.current.forEach((bookmarked, placeId) => {
            if (bookmarked) {
              loaded.add(placeId);
            } else {
              loaded.delete(placeId);
            }
          });
          setBookmarkedPlaceIds(loaded);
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
    changesRef.current.set(placeId, bookmarked);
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

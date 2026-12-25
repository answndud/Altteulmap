import { useCallback, useEffect, useRef, useState } from "react";

import type { PlaceRecord } from "@/features/places/types";

type BookmarkedPlace = {
  bookmarkCreatedAt: string;
  place: Pick<
    PlaceRecord,
    | "id"
    | "name"
    | "address"
    | "district"
    | "categorySlug"
    | "representativePriceAmount"
    | "representativePriceLabel"
  >;
};

type BookmarkPage = {
  items: BookmarkedPlace[];
  nextCursor: string | null;
};

type BookmarkedPlacesState =
  | { status: "loading"; data: null; error: null }
  | { status: "success"; data: BookmarkPage; error: null }
  | { status: "unauthorized"; data: null; error: string }
  | { status: "error"; data: null; error: string };

const LOADING: BookmarkedPlacesState = {
  status: "loading",
  data: null,
  error: null,
};
const LOAD_ERROR = "저장한 가게를 불러오지 못했습니다.";

async function fetchBookmarkPage(cursor: string | null, signal: AbortSignal) {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  const response = await fetch(`/api/bookmarks/places${query}`, {
    cache: "no-store",
    signal,
  });

  if (response.status === 401) {
    throw new Error("UNAUTHORIZED");
  }

  if (!response.ok) {
    throw new Error(LOAD_ERROR);
  }

  return (await response.json()) as BookmarkPage;
}

function isUnauthorized(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

export function useBookmarkedPlaces() {
  const [state, setState] = useState<BookmarkedPlacesState>(LOADING);
  const [more, setMore] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;

    fetchBookmarkPage(null, controller.signal)
      .then((data) => {
        setState({ status: "success", data, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        setState(
          isUnauthorized(error)
            ? {
                status: "unauthorized",
                data: null,
                error: "로그인이 필요합니다.",
              }
            : { status: "error", data: null, error: LOAD_ERROR },
        );
      });

    return () => {
      controller.abort();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState(LOADING);
    setAttempt((current) => current + 1);
  }, []);

  const cursor = state.status === "success" ? state.data.nextCursor : null;

  const loadMore = useCallback(() => {
    const signal = controllerRef.current?.signal;

    if (!cursor || !signal || loadingMoreRef.current) {
      return;
    }

    loadingMoreRef.current = true;
    setMore({ loading: true, error: null });

    fetchBookmarkPage(cursor, signal)
      .then((page) => {
        setState((current) => {
          if (current.status !== "success") {
            return current;
          }

          // 다른 탭에서 해제 후 다시 저장한 장소는 뒤 페이지에 또 나올 수 있다.
          const seen = new Set(current.data.items.map((item) => item.place.id));

          return {
            ...current,
            data: {
              items: [
                ...current.data.items,
                ...page.items.filter((item) => !seen.has(item.place.id)),
              ],
              nextCursor: page.nextCursor,
            },
          };
        });
        setMore({ loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (signal.aborted) {
          return;
        }

        setMore({
          loading: false,
          error: isUnauthorized(error)
            ? "로그인이 만료되었습니다. 다시 로그인해 주세요."
            : "다음 가게를 불러오지 못했습니다.",
        });
      })
      .finally(() => {
        loadingMoreRef.current = false;
      });
  }, [cursor]);

  const removePlace = useCallback((placeId: string) => {
    setState((current) =>
      current.status === "success"
        ? {
            ...current,
            data: {
              ...current.data,
              items: current.data.items.filter(
                (item) => item.place.id !== placeId,
              ),
            },
          }
        : current,
    );
  }, []);

  return { loadMore, more, removePlace, retry, state };
}

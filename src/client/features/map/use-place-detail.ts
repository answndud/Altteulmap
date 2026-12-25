import { useCallback, useEffect, useState } from "react";

import type { PlaceRecord } from "@/features/places/types";

type PlaceDetailState =
  | { status: "loading"; data: null }
  | { status: "success"; data: PlaceRecord }
  | { status: "error"; data: null };

const LOADING_STATE: PlaceDetailState = { status: "loading", data: null };

export function usePlaceDetail(placeId: string) {
  const [state, setState] = useState<PlaceDetailState>(LOADING_STATE);
  const [requestCount, setRequestCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/places/${encodeURIComponent(placeId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Place detail failed with ${response.status}.`);
        }

        return (await response.json()) as { item: PlaceRecord };
      })
      .then((payload) => setState({ status: "success", data: payload.item }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.debug("Place detail is unavailable.", error);
          setState({ status: "error", data: null });
        }
      });

    return () => controller.abort();
  }, [placeId, requestCount]);

  const retry = useCallback(() => {
    setState(LOADING_STATE);
    setRequestCount((count) => count + 1);
  }, []);

  return { retry, state };
}

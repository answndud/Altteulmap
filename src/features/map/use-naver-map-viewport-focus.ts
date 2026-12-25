"use client";

import { useEffect, type MutableRefObject } from "react";

import {
  focusNaverMapPlaces,
  panNaverMapToActivePlace,
} from "@/features/map/naver-map-focus";
import type { NaverMapInstance } from "@/features/map/naver-map-sdk";
import type { NaverMapContainerSize } from "@/features/map/use-naver-map-container-size";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlaceMapPlaceMarkerRecord,
} from "@/features/places/types";

type UseNaverMapViewportFocusOptions = {
  activePlace: PlaceMapPlaceMarkerRecord | null;
  containerSize: NaverMapContainerSize;
  emitViewportChange: () => unknown;
  failMap: (message: string, error?: unknown) => void;
  focusPlacesKey: string | null | undefined;
  initialBounds: PlaceBounds | null | undefined;
  isReady: boolean;
  lastFocusPlacesKeyRef: MutableRefObject<string | null>;
  mapInstanceRef: MutableRefObject<NaverMapInstance | null>;
  mapMarkers: PlaceMapMarkerRecord[];
};

export function useNaverMapViewportFocus({
  activePlace,
  containerSize,
  emitViewportChange,
  failMap,
  focusPlacesKey,
  initialBounds,
  isReady,
  lastFocusPlacesKeyRef,
  mapInstanceRef,
  mapMarkers,
}: UseNaverMapViewportFocusOptions) {
  const activePlaceId = activePlace?.id;
  const latitude = activePlace?.latitude;
  const longitude = activePlace?.longitude;
  const hasSize = containerSize.width > 0 && containerSize.height > 0;

  // 고른 장소가 화면 밖일 때만 옮긴다. 목록이 새로 와서 객체가 바뀌어도 지도를 도로 끌어오지 않도록
  // 객체가 아니라 id와 좌표가 바뀔 때, 그리고 지도 칸의 크기가 바뀔 때만 확인한다.
  useEffect(() => {
    if (
      !isReady ||
      !hasSize ||
      !activePlaceId ||
      latitude === undefined ||
      longitude === undefined
    ) {
      return;
    }

    try {
      if (
        !panNaverMapToActivePlace({
          activePlace: { latitude, longitude },
          map: mapInstanceRef.current,
        })
      ) {
        failMap("NAVER Maps LatLng API is unavailable.");
      }
    } catch (error) {
      failMap("Failed to move the NAVER map viewport.", error);
    }
  }, [
    activePlaceId,
    containerSize.height,
    containerSize.width,
    failMap,
    hasSize,
    isReady,
    latitude,
    longitude,
    mapInstanceRef,
  ]);

  useEffect(() => {
    if (!isReady || !mapInstanceRef.current) {
      return;
    }

    try {
      if (
        !focusNaverMapPlaces({
          emitViewportChange,
          focusPlacesKey,
          initialBounds,
          lastFocusPlacesKeyRef,
          map: mapInstanceRef.current,
          mapMarkers,
        })
      ) {
        failMap("NAVER Maps LatLng API is unavailable.");
      }
    } catch (error) {
      failMap("Failed to focus the NAVER map viewport.", error);
    }
  }, [
    emitViewportChange,
    failMap,
    focusPlacesKey,
    initialBounds,
    isReady,
    lastFocusPlacesKeyRef,
    mapInstanceRef,
    mapMarkers,
  ]);
}

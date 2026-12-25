import type { MutableRefObject } from "react";

import {
  getLoadedNaverMapSdk,
  getViewportFromMap,
  type NaverMapInstance,
} from "@/features/map/naver-map-sdk";
import {
  isPlaceInsideViewport,
} from "@/features/map/naver-map-display-markers";
import {
  getMapCenter,
  getMapZoom,
} from "@/features/map/naver-map-panel-helpers";
import type {
  PlaceBounds,
  PlaceMapMarkerRecord,
  PlaceMapPlaceMarkerRecord,
} from "@/features/places/types";

type PanToActivePlaceOptions = {
  activePlace: PlaceMapPlaceMarkerRecord;
  map: NaverMapInstance;
};

export function panNaverMapToActivePlace({
  activePlace,
  map,
}: PanToActivePlaceOptions) {
  // 지도가 준비된 뒤에만 호출되므로 SDK와 LatLng는 있다.
  const { LatLng } = getLoadedNaverMapSdk()!.maps;

  const currentViewport = getViewportFromMap(map);

  if (!isPlaceInsideViewport(activePlace, currentViewport)) {
    map.panTo?.(new LatLng(activePlace.latitude, activePlace.longitude));
  }
}

type FocusNaverMapPlacesOptions = {
  emitViewportChange: () => unknown;
  focusPlacesKey: string | null | undefined;
  initialBounds: PlaceBounds | null | undefined;
  lastFocusPlacesKeyRef: MutableRefObject<string | null>;
  map: NaverMapInstance;
  mapMarkers: PlaceMapMarkerRecord[];
};

export function focusNaverMapPlaces({
  emitViewportChange,
  focusPlacesKey,
  initialBounds,
  lastFocusPlacesKeyRef,
  map,
  mapMarkers,
}: FocusNaverMapPlacesOptions) {
  if (!focusPlacesKey || mapMarkers.length === 0) {
    return;
  }

  if (lastFocusPlacesKeyRef.current === focusPlacesKey) {
    return;
  }

  const { maps } = getLoadedNaverMapSdk()!;
  const { LatLng } = maps;

  lastFocusPlacesKeyRef.current = focusPlacesKey;

  if (initialBounds && maps.LatLngBounds) {
    const southWest = new LatLng(
      initialBounds.minLat,
      initialBounds.minLng,
    );
    const northEast = new LatLng(
      initialBounds.maxLat,
      initialBounds.maxLng,
    );
    map.fitBounds?.(new maps.LatLngBounds(southWest, northEast));
  } else {
    const focusCenter = getMapCenter(mapMarkers);
    const point = new LatLng(focusCenter.lat, focusCenter.lng);
    map.setCenter?.(point);
    map.setZoom?.(getMapZoom(mapMarkers.length));
    map.panTo?.(point);
  }
  window.setTimeout(() => {
    emitViewportChange();
  }, 100);
}

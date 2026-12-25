"use client";

import { useEffect, type MutableRefObject } from "react";

import type { NaverMapInstance } from "@/features/map/naver-map-sdk";
import type { NaverMapContainerSize } from "@/features/map/use-naver-map-container-size";

type UseNaverMapWindowResizeSyncOptions = {
  containerSize: NaverMapContainerSize;
  emitViewportChange: () => unknown;
  isReady: boolean;
  mapInstanceRef: MutableRefObject<NaverMapInstance | null>;
};

export function useNaverMapWindowResizeSync({
  containerSize,
  emitViewportChange,
  isReady,
  mapInstanceRef,
}: UseNaverMapWindowResizeSyncOptions) {
  useEffect(() => {
    // 모바일에서 가격 제보 중에는 지도를 숨긴다. 크기 0인 화면 범위로 목록을 다시 찾지 않는다.
    if (
      !isReady ||
      !mapInstanceRef.current ||
      containerSize.width === 0 ||
      containerSize.height === 0
    ) {
      return;
    }

    const syncViewport = () => {
      mapInstanceRef.current?.autoResize?.();
      emitViewportChange();
    };

    syncViewport();
    window.addEventListener("resize", syncViewport);

    return () => {
      window.removeEventListener("resize", syncViewport);
    };
  }, [
    containerSize.height,
    containerSize.width,
    emitViewportChange,
    isReady,
    mapInstanceRef,
  ]);
}

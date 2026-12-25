import { useState } from "react";

import type { PlacePreviewRecord } from "@/features/places/types";

import { PlaceDetailPanel } from "./PlaceDetailPanel";
import { PriceReportPanel } from "./PriceReportPanel";
import { usePlaceDetail } from "./use-place-detail";

/** 고른 가게의 상세와 가격 제보. 같은 자리에서 바뀌므로 지도와 목록 위치를 잃지 않는다. */
export function SelectedPlacePanel({
  backLabel,
  bookmarked,
  loginHref,
  onBack,
  onBookmarkUpdate,
  onReportingChange,
  place,
}: {
  backLabel: string;
  bookmarked: boolean;
  loginHref: string;
  onBack: () => void;
  onBookmarkUpdate: (placeId: string, bookmarked: boolean) => void;
  onReportingChange: (isReporting: boolean) => void;
  place: PlacePreviewRecord;
}) {
  const [isReporting, setIsReporting] = useState(false);
  const { retry, state } = usePlaceDetail(place.id);

  function changeReporting(nextIsReporting: boolean) {
    setIsReporting(nextIsReporting);
    onReportingChange(nextIsReporting);
  }

  if (isReporting && state.data) {
    return (
      <PriceReportPanel
        place={state.data}
        onBack={() => changeReporting(false)}
      />
    );
  }

  return (
    <PlaceDetailPanel
      backLabel={backLabel}
      bookmarked={bookmarked}
      detail={state.data}
      detailStatus={state.status}
      loginHref={loginHref}
      onBack={onBack}
      onBookmarkUpdate={onBookmarkUpdate}
      onRetryDetail={retry}
      onStartReport={() => changeReporting(true)}
      place={place}
    />
  );
}

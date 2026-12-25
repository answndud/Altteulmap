import { Link, useSearchParams } from "react-router-dom";

import {
  Screen,
  ScreenBackLink,
  ScreenHeading,
} from "@/client/components/Screen";
import { ReportSubmitForm } from "@/features/reports/report-submit-form";

export function ReportRoute() {
  const [searchParams] = useSearchParams();
  const placeId = searchParams.get("placeId")?.trim() ?? "";
  const placeName = searchParams.get("placeName")?.trim() ?? "";

  if (!placeId || !placeName) {
    return (
      <Screen width="reading">
        <ScreenHeading title="어느 가게인지 먼저 골라 주세요">
          지도에서 가게를 열고 맨 아래의 &lsquo;문을 닫았거나 정보가
          틀렸어요&rsquo;를 누르면 됩니다.
        </ScreenHeading>
        <Link
          to="/"
          className="altteulmap-button altteulmap-accent-solid mt-5 inline-flex min-h-12 items-center px-5 text-sm font-semibold"
        >
          지도에서 찾기
        </Link>
      </Screen>
    );
  }

  return (
    <Screen width="reading">
      <ScreenBackLink
        label={placeName}
        to={`/place/${encodeURIComponent(placeId)}`}
      />
      <ReportSubmitForm placeId={placeId} placeName={placeName} />
    </Screen>
  );
}

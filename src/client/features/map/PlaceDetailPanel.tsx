import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { VitePlaceReactionButtons } from "@/client/components/VitePlaceReactionButtons";
import { formatKrw } from "@/features/places/price";
import { parsePlaceNote } from "@/features/places/note";
import { PlaceShareButton } from "@/features/places/place-share-button";
import { createPlaceSharePayload } from "@/features/places/share";
import type { PlacePreviewRecord, PlaceRecord } from "@/features/places/types";

import {
  createPhoneHref,
  createReportHref,
  getPriceDateText,
} from "./map-format";
import { PanelBackButton } from "./PanelBackButton";
import {
  PlaceActions,
  PlacePriceSummary,
  PlacePriceTable,
} from "./place-detail-parts";
import { PriceDistribution } from "./PriceDistribution";

export function PlaceDetailPanel({
  backLabel,
  bookmarked,
  detail,
  detailStatus,
  loginHref,
  onBack,
  onBookmarkUpdate,
  onRetryDetail,
  onStartReport,
  place,
}: {
  backLabel: string;
  bookmarked: boolean;
  detail: PlaceRecord | null;
  detailStatus: "loading" | "success" | "error";
  loginHref: string;
  onBack: () => void;
  onBookmarkUpdate: (placeId: string, bookmarked: boolean) => void;
  onRetryDetail: () => void;
  onStartReport: () => void;
  place: PlacePreviewRecord;
}) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const commentCount = detail?.commentCount ?? detail?.comments.length ?? 0;
  const note = parsePlaceNote(place.note);
  const phoneHref = createPhoneHref(note.phone);
  const sharePayload = createPlaceSharePayload(place, "detail_sheet");
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [place.id]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="place-detail-sheet"
    >
      <PanelBackButton
        label={backLabel}
        onClick={onBack}
        testId="place-detail-close"
      />
      <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto px-5 pb-6 pt-5">
        <PlacePriceSummary headingRef={headingRef} place={place} />

        <PriceDistribution
          amount={place.representativePriceAmount}
          label={place.representativePriceLabel}
        />

        <PlaceActions
          bookmarked={bookmarked}
          loginHref={loginHref}
          onBookmarkUpdate={onBookmarkUpdate}
          phone={note.phone}
          place={place}
        />

        <section data-testid="place-detail-inline-details">
          <h2 className="mb-1 text-base font-bold text-[var(--altteul-text-strong)]">
            가격표
          </h2>
          {detailStatus === "loading" ? (
            <p className="py-2 text-sm text-[var(--altteul-text-secondary)]">
              가격표를 불러오고 있습니다.
            </p>
          ) : null}
          {detailStatus === "error" ? (
            <div
              role="alert"
              className="py-2 text-sm text-[var(--altteul-text-primary)]"
            >
              <p>가격표를 불러오지 못했습니다.</p>
              <button
                type="button"
                onClick={onRetryDetail}
                className="altteulmap-button mt-2 min-h-11 px-4 font-semibold"
              >
                다시 시도
              </button>
            </div>
          ) : null}
          {detail ? <PlacePriceTable items={detail.priceItems} /> : null}
          <div className="mt-3 bg-[var(--altteul-primary-soft)] px-4 py-3.5">
            <p className="text-sm leading-6 text-[var(--altteul-text-primary)]">
              {getPriceDateText(place, note.collectedAt)}
            </p>
            <button
              type="button"
              onClick={onStartReport}
              disabled={!detail}
              data-testid="price-report-start"
              className="mt-2.5 min-h-11 border border-[var(--altteul-primary)] bg-[var(--altteul-bg-surface)] px-4 text-sm font-semibold text-[var(--altteul-primary-text)] hover:bg-[var(--altteul-primary-soft)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              지금 가격 알려주기
            </button>
          </div>
        </section>

        <dl className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm leading-6 [&_dt]:text-[var(--altteul-text-secondary)]">
          <dt>영업시간</dt>
          <dd>{note.hours ?? "아직 모릅니다"}</dd>
          <dt>주소</dt>
          <dd className="break-keep">{place.address}</dd>
          <dt>전화</dt>
          <dd>
            {phoneHref ? (
              <a href={phoneHref} className="underline underline-offset-2">
                {note.phone}
              </a>
            ) : (
              "아직 모릅니다"
            )}
          </dd>
        </dl>

        <div className="flex flex-wrap items-start gap-2 border-t border-[var(--altteul-surface-border)] pt-5">
          {detail ? (
            <VitePlaceReactionButtons
              key={detail.id}
              placeId={detail.id}
              initialDislikeCount={detail.dislikeCount}
              initialLikeCount={detail.likeCount}
              initialViewerReaction={detail.viewerReaction}
            />
          ) : null}
          <PlaceShareButton
            path={sharePayload.path}
            title={sharePayload.title}
            text={sharePayload.text}
            testId="place-detail-share-button"
            messageTestId="place-detail-share-message"
          />
        </div>

        <ul className="grid justify-items-start text-sm text-[var(--altteul-text-secondary)] [&_a]:flex [&_a]:min-h-10 [&_a]:items-center [&_a]:underline [&_a]:underline-offset-2">
          <li>
            <Link to={`/place/${encodeURIComponent(place.id)}`}>
              {commentCount > 0
                ? `이용 메모 ${formatKrw(commentCount)}개 보기`
                : "이용 메모 보기"}
            </Link>
          </li>
          <li>
            <Link to={createReportHref(place)}>문을 닫았거나 정보가 틀렸어요</Link>
          </li>
        </ul>
      </div>
    </div>
  );
}

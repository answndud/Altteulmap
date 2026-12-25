import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { PlaceLocationMap } from "@/client/components/PlaceLocationMap";
import {
  Screen,
  ScreenBackLink,
  ScreenHeading,
} from "@/client/components/Screen";
import { VitePlaceReactionButtons } from "@/client/components/VitePlaceReactionButtons";
import {
  createPhoneHref,
  createReportHref,
  formatKoreanDate,
  getPriceDateText,
} from "@/client/features/map/map-format";
import {
  PlaceActions,
  PlacePriceSummary,
  PlacePriceTable,
} from "@/client/features/map/place-detail-parts";
import { PriceDistribution } from "@/client/features/map/PriceDistribution";
import { useBookmarkedPlaceIds } from "@/client/features/map/use-bookmarked-place-ids";
import { getCategoryBySlug } from "@/features/categories/catalog";
import { parsePlaceNote } from "@/features/places/note";
import { PlaceCommentsSection } from "@/features/places/place-comments-section";
import { PlacePriceReportForm } from "@/features/places/place-price-report-form";
import { PlaceShareButton } from "@/features/places/place-share-button";
import { createPlaceSharePayload } from "@/features/places/share";
import type { PlaceRecord } from "@/features/places/types";
import { createLoginHref } from "@/lib/auth-navigation";

type LoadState =
  | { status: "loading" }
  | { status: "success"; place: PlaceRecord }
  | { status: "not-found" }
  | { status: "error" };

function InfoRow({
  href,
  label,
  value,
}: {
  href?: string | null;
  label: string;
  value: string | null | undefined;
}) {
  if (!value) {
    return null;
  }

  return (
    <>
      <dt>{label}</dt>
      <dd className="break-keep">
        {href ? (
          <a href={href} className="underline underline-offset-2">
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </>
  );
}

function PlacePage({ place }: { place: PlaceRecord }) {
  const { bookmarkedPlaceIds, updateBookmark } = useBookmarkedPlaceIds();
  const note = parsePlaceNote(place.note);
  const sharePayload = createPlaceSharePayload(place, "detail");
  // 공공데이터로 들여온 가게의 소개는 업종과 대표 가격을 되풀이한 자동 문구라 보여 주지 않는다.
  const description = note.source ? null : place.description;

  return (
    <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_23.5rem] lg:grid-rows-[auto_1fr]">
      <div className="grid content-start gap-8">
        <div className="grid items-end gap-x-10 gap-y-6 md:grid-cols-[minmax(0,1fr)_20rem]">
          <PlacePriceSummary place={place} />
          <PriceDistribution
            amount={place.representativePriceAmount}
            label={place.representativePriceLabel}
          />
        </div>

        <section>
          <h2 className="mb-1 text-base font-bold text-[var(--altteul-text-strong)]">
            가격표
          </h2>
          <PlacePriceTable items={place.priceItems} />
          <p className="mt-2 text-sm leading-6 text-[var(--altteul-text-secondary)]">
            {getPriceDateText(place, note.collectedAt)}
          </p>
        </section>

        {description ? (
          <section>
            <h2 className="mb-1.5 text-base font-bold text-[var(--altteul-text-strong)]">
              소개
            </h2>
            <p className="text-base leading-7">{description}</p>
          </section>
        ) : null}
      </div>

      <aside className="grid content-start gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <PlaceLocationMap place={place} />
        <PlaceActions
          bookmarked={bookmarkedPlaceIds.has(place.id)}
          loginHref={createLoginHref(`/place/${place.id}`)}
          onBookmarkUpdate={updateBookmark}
          phone={note.phone}
          place={place}
        />
        <dl
          data-testid="place-info-panel"
          className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm leading-6 [&_dt]:text-[var(--altteul-text-secondary)]"
        >
          <InfoRow label="영업시간" value={note.hours ?? "아직 모릅니다"} />
          <InfoRow label="주소" value={place.address} />
          <InfoRow
            label="전화"
            value={note.phone ?? "아직 모릅니다"}
            href={createPhoneHref(note.phone)}
          />
          <InfoRow
            label="업종"
            value={getCategoryBySlug(place.categorySlug)?.name}
          />
          <InfoRow label="참고" value={note.rest} />
          <InfoRow label="출처" value={note.source} />
          <InfoRow
            label="수집일"
            value={note.collectedAt ? formatKoreanDate(note.collectedAt) : null}
          />
        </dl>
        <div className="flex flex-wrap items-start gap-2 border-t border-[var(--altteul-surface-border)] pt-5">
          <VitePlaceReactionButtons
            key={place.id}
            placeId={place.id}
            initialLikeCount={place.likeCount}
            initialDislikeCount={place.dislikeCount}
            initialViewerReaction={place.viewerReaction}
          />
          <PlaceShareButton
            path={sharePayload.path}
            title={sharePayload.title}
            text={sharePayload.text}
            testId="place-page-share-button"
            messageTestId="place-page-share-message"
          />
        </div>
        <Link
          to={createReportHref(place)}
          className="-mt-2 flex min-h-10 items-center justify-self-start text-sm text-[var(--altteul-text-secondary)] underline underline-offset-2"
        >
          문을 닫았거나 정보가 틀렸어요
        </Link>
      </aside>

      <div className="grid content-start gap-10">
        <PlacePriceReportForm
          key={`${place.id}-price-form`}
          placeId={place.id}
          suggestedItems={place.priceItems}
        />
        <PlaceCommentsSection
          key={`${place.id}-comments`}
          placeId={place.id}
          initialComments={place.comments}
          initialCount={place.commentCount ?? place.comments.length}
          initialNextCursor={place.commentsNextCursor ?? null}
        />
      </div>
    </div>
  );
}

export function PlaceDetailRoute() {
  const { id = "" } = useParams();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [requestCount, setRequestCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/places/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) {
          setState({ status: "not-found" });
          return;
        }

        if (!response.ok) {
          throw new Error(`Place page failed with ${response.status}.`);
        }

        const payload = (await response.json()) as { item: PlaceRecord };

        setState({ status: "success", place: payload.item });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.debug("Place page is unavailable.", error);
          setState({ status: "error" });
        }
      });

    return () => controller.abort();
  }, [id, requestCount]);

  return (
    <Screen width="wide">
      <ScreenBackLink label="지도로 돌아가기" to="/" />
      {state.status === "loading" ? (
        <p className="text-sm text-[var(--altteul-text-secondary)]">
          가게를 불러오고 있습니다.
        </p>
      ) : null}
      {state.status === "not-found" ? (
        <ScreenHeading title="가게를 찾을 수 없습니다">
          주소가 바뀌었거나 지워진 가게입니다. 위에서 이름으로 찾아 보세요.
        </ScreenHeading>
      ) : null}
      {state.status === "error" ? (
        <div role="alert">
          <ScreenHeading title="가게를 불러오지 못했습니다">
            인터넷 연결을 확인한 뒤 다시 시도해 주세요.
          </ScreenHeading>
          <button
            type="button"
            onClick={() => {
              setState({ status: "loading" });
              setRequestCount((count) => count + 1);
            }}
            className="altteulmap-button altteulmap-accent-solid mt-4 min-h-12 px-5 text-sm font-semibold"
          >
            다시 시도
          </button>
        </div>
      ) : null}
      {state.status === "success" ? <PlacePage place={state.place} /> : null}
    </Screen>
  );
}

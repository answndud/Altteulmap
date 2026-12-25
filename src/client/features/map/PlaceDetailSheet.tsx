import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { ViteBookmarkToggleButton } from "@/client/components/ViteBookmarkToggleButton";
import { VitePlaceReactionButtons } from "@/client/components/VitePlaceReactionButtons";
import { getCategoryBySlug } from "@/features/categories/catalog";
import { parsePlaceNote } from "@/features/places/note";
import { PlaceShareButton } from "@/features/places/place-share-button";
import { createPlaceSharePayload } from "@/features/places/share";
import type { PlacePreviewRecord, PlaceRecord } from "@/features/places/types";

import { formatKrw } from "./map-format";
import { formatPriceText } from "@/features/places/price";

export type PlaceReactionUpdate = {
  dislikeCount: number;
  likeCount: number;
  placeId: string;
  viewerReaction: PlacePreviewRecord["viewerReaction"];
};

type PlaceDetailResponse = {
  item: PlaceRecord;
  source: "database" | "mock";
  mock: boolean;
};

type PlaceDetailLoadState =
  | { status: "idle"; data: null; error: null }
  | { status: "loading"; data: null; error: null }
  | { status: "success"; data: PlaceRecord; error: null }
  | { status: "error"; data: null; error: string };

export function PlaceDetailSheet({
  bookmarked,
  closeTestId = "place-detail-close",
  loginHref,
  place,
  testId = "place-detail-sheet",
  onBookmarkUpdate,
  onClose,
  onReactionUpdate,
}: {
  bookmarked: boolean;
  closeTestId?: string;
  loginHref: string;
  place: PlacePreviewRecord;
  testId?: string;
  onBookmarkUpdate: (placeId: string, bookmarked: boolean) => void;
  onClose: () => void;
  onReactionUpdate: (update: PlaceReactionUpdate) => void;
}) {
  const category = getCategoryBySlug(place.categorySlug);
  const parsedNote = parsePlaceNote(place.note);
  const sharePayload = createPlaceSharePayload(place, "detail_sheet");
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [detailState, setDetailState] = useState<PlaceDetailLoadState>({
    status: "idle",
    data: null,
    error: null,
  });
  const [detailRetryCount, setDetailRetryCount] = useState(0);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    setDetailState({ status: "loading", data: null, error: null });

    fetch(`/api/places/${encodeURIComponent(place.id)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("상세 정보를 불러오지 못했습니다.");
        }

        return (await response.json()) as PlaceDetailResponse;
      })
      .then((payload) => {
        setDetailState({ status: "success", data: payload.item, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        setDetailState({
          status: "error",
          data: null,
          error:
            error instanceof Error
              ? error.message
              : "상세 정보를 불러오지 못했습니다.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [detailRetryCount, place.id]);

  const detailPlace = detailState.status === "success" ? detailState.data : null;

  return (
    <aside
      data-testid={testId}
      className="altteulmap-panel fixed inset-x-2 bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] z-30 max-h-[78dvh] overflow-auto p-3 shadow-[var(--altteul-shadow-overlay)] xl:static xl:max-h-none xl:p-4 xl:shadow-none"
    >
      <button
        type="button"
        aria-label="상세 시트 닫기"
        data-testid="place-detail-drag-handle"
        className="mx-auto flex h-11 w-20 touch-none items-center justify-center rounded-full xl:hidden"
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          dragCleanupRef.current?.();

          const pointerId = event.pointerId;
          const dragStartY = event.clientY;
          let didClose = false;
          const closeOnce = () => {
            if (didClose) {
              return;
            }

            didClose = true;
            dragCleanupRef.current?.();
            onClose();
          };
          const handlePointerMove = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) {
              return;
            }

            moveEvent.preventDefault();
            if (moveEvent.clientY - dragStartY > 120) {
              closeOnce();
            }
          };
          const handlePointerUp = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== pointerId) {
              return;
            }

            if (upEvent.clientY - dragStartY > 80) {
              closeOnce();
              return;
            }

            dragCleanupRef.current?.();
          };
          const cleanup = () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", cleanup);

            if (dragCleanupRef.current === cleanup) {
              dragCleanupRef.current = null;
            }
          };

          dragCleanupRef.current = cleanup;
          window.addEventListener("pointermove", handlePointerMove, {
            passive: false,
          });
          window.addEventListener("pointerup", handlePointerUp);
          window.addEventListener("pointercancel", cleanup);
        }}
      >
        <span className="h-1.5 w-12 rounded-full bg-[var(--altteul-bg-muted)]" />
      </button>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="altteulmap-section-kicker hidden sm:block">선택한 장소</p>
          <h2 className="text-base font-bold text-[var(--altteul-text-strong)] sm:mt-1 sm:text-2xl">
            {place.name}
          </h2>
          <p className="mt-1 text-xs text-[var(--altteul-text-secondary)] sm:text-sm">
            {[category?.name ?? "기타", place.district].join(" · ")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-testid={closeTestId}
          aria-label="상세 닫기"
          className="altteulmap-button flex h-11 w-11 shrink-0 items-center justify-center px-0 text-base font-semibold leading-none"
        >
          ×
        </button>
      </div>

      <div className="mt-3 rounded-[0.85rem] border border-[var(--altteul-primary-border)] bg-[var(--altteul-primary-soft)] px-3.5 py-3 sm:mt-4 sm:px-4">
        <p className="text-xs font-semibold text-[var(--altteul-primary-text)]">
          대표 가격
          {place.representativePriceAmount === null
            ? null
            : ` · ${place.representativePriceLabel}`}
        </p>
        <p className="altteulmap-price-number mt-1 text-2xl sm:text-2xl">
          {formatPriceText(place.representativePriceAmount)}
        </p>
        <p className="mt-2 text-xs text-[var(--altteul-primary-text)]">
          {place.verificationStatus === "verified"
            ? "확인된 가격"
            : "확인 중인 가격"}{" "}
          · 갱신 {place.lastPriceUpdatedAt}
        </p>
      </div>

      <p className="mt-3 text-sm leading-6 text-[var(--altteul-text-secondary)] sm:mt-4">
        {place.description || parsedNote.rest || place.address}
      </p>
      <p className="mt-2 text-xs leading-5 text-[var(--altteul-text-tertiary)]">
        {[place.address, parsedNote.phone].filter(Boolean).join(" · ")}
      </p>
      {parsedNote.source ? (
        <p className="mt-1 text-xs leading-5 text-[var(--altteul-text-tertiary)]">
          출처 {parsedNote.source}
          {parsedNote.collectedAt ? ` · 수집 ${parsedNote.collectedAt}` : ""}
        </p>
      ) : null}

      <div className="mt-3 grid gap-2.5 sm:mt-4 sm:gap-3" data-testid="place-detail-inline-details">
        {detailState.status === "loading" ? (
          <div className="rounded-[0.85rem] border border-dashed border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-subtle)] px-4 py-3 text-sm text-[var(--altteul-text-tertiary)]">
            상세 정보를 불러오는 중입니다.
          </div>
        ) : null}

        {detailState.status === "error" ? (
          <div className="rounded-[0.85rem] border border-[var(--altteul-warning-border)] bg-[var(--altteul-warning-soft)] px-4 py-3 text-sm text-[var(--altteul-warning-text)]">
            <p>일부 정보를 불러오지 못했습니다. 기본 정보는 표시하고 있습니다.</p>
            <button
              type="button"
              onClick={() => setDetailRetryCount((count) => count + 1)}
              className="mt-2 underline underline-offset-2"
            >
              다시 시도
            </button>
          </div>
        ) : null}

        {detailPlace ? (
          <>
            <section className="border-t border-[var(--altteul-surface-border)] pt-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="altteulmap-section-kicker text-xs">가격</p>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--altteul-text-strong)]">
                    가격 항목
                  </h3>
                </div>
                <span className="altteulmap-badge px-2.5 py-1 text-xs font-medium">
                  {detailPlace.priceItems.length}개
                </span>
              </div>
              <div className="mt-3 divide-y divide-[var(--altteul-surface-border)]">
                {detailPlace.priceItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--altteul-text-strong)]">
                        {item.label}
                      </p>
                      <p className="mt-1 text-xs text-[var(--altteul-text-tertiary)]">
                        마지막 가격 확인 {item.reportedAt}
                      </p>
                    </div>
                    <p className="altteulmap-price-number shrink-0 text-base">
                      {formatKrw(item.amount)}원
                      {item.unitLabel ? ` / ${item.unitLabel}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {detailPlace.history.length > 0 ? (
              <section className="border-t border-[var(--altteul-surface-border)] pt-3">
                <p className="altteulmap-section-kicker text-xs">이력</p>
                <h3 className="mt-1 text-sm font-semibold text-[var(--altteul-text-strong)]">
                  최근 가격 이력
                </h3>
                <div className="mt-3 grid gap-2">
                  {detailPlace.history.slice(0, 4).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 truncate text-[var(--altteul-text-secondary)]">
                        {entry.label}
                      </span>
                      <span className="shrink-0 font-semibold text-[var(--altteul-text-strong)]">
                        {formatKrw(entry.amount)}원 · {entry.recordedAt}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {detailPlace.comments.length > 0 ? (
              <section className="border-t border-[var(--altteul-surface-border)] pt-3">
                <p className="altteulmap-section-kicker text-xs">코멘트</p>
                <h3 className="mt-1 text-sm font-semibold text-[var(--altteul-text-strong)]">
                  이용 메모
                </h3>
                <div className="mt-3 grid gap-2">
                  {detailPlace.comments.slice(0, 3).map((comment) => (
                    <div
                      key={comment.id}
                      className="border-l-2 border-[var(--altteul-surface-border-strong)] pl-3"
                    >
                      <p className="text-xs font-medium text-[var(--altteul-text-primary)]">
                        {comment.authorLabel} · {comment.createdAt}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-[var(--altteul-text-secondary)]">
                        {comment.body}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-2 sm:mt-4">
        <VitePlaceReactionButtons
          placeId={place.id}
          initialDislikeCount={(detailPlace ?? place).dislikeCount}
          initialLikeCount={(detailPlace ?? place).likeCount}
          initialViewerReaction={(detailPlace ?? place).viewerReaction}
          onUpdate={onReactionUpdate}
        />
        <ViteBookmarkToggleButton
          initialBookmarked={bookmarked}
          loginHref={loginHref}
          placeId={place.id}
          onUpdate={(nextBookmarked) =>
            onBookmarkUpdate(place.id, nextBookmarked)
          }
        />
        <PlaceShareButton
          path={sharePayload.path}
          title={sharePayload.title}
          text={sharePayload.text}
          testId="place-detail-share-button"
          messageTestId="place-detail-share-message"
        />
      </div>

      <div className="mt-3 grid gap-2 sm:mt-4">
        <Link
          to={`/report?placeId=${encodeURIComponent(
            place.id,
          )}&placeName=${encodeURIComponent(place.name)}`}
          className="altteulmap-button inline-flex items-center justify-center px-4 py-2 text-sm font-medium"
        >
          신고/수정 요청
        </Link>
      </div>
    </aside>
  );
}

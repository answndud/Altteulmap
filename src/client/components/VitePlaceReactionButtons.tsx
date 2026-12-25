import { useRef, useState, useTransition } from "react";

import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";
import type { PlaceReactionType } from "@/features/places/types";

type PlaceReactionUpdate = {
  placeId: string;
  likeCount: number;
  dislikeCount: number;
  viewerReaction: PlaceReactionType | null;
};

type VitePlaceReactionButtonsProps = {
  placeId: string;
  initialDislikeCount: number;
  initialLikeCount: number;
  initialViewerReaction: PlaceReactionType | null;
  onUpdate?: (nextState: PlaceReactionUpdate) => void;
};

type ReactionState = {
  dislikeCount: number;
  likeCount: number;
  viewerReaction: PlaceReactionType | null;
};

const ACTIVE_CLASS_NAME =
  "border-[var(--altteul-primary)] bg-[var(--altteul-primary-soft)] text-[var(--altteul-primary-text)]";
const IDLE_CLASS_NAME =
  "border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] hover:border-[var(--altteul-primary)]";

function getNextReaction(
  currentReaction: PlaceReactionType | null,
  targetReaction: PlaceReactionType,
) {
  return currentReaction === targetReaction ? null : targetReaction;
}

function ThumbUpIcon({ active }: { active: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M7 11v9" />
      <path d="M10 11 13.5 4.5c.4-.8 1.5-1 2.2-.5.5.4.8 1 .7 1.6L15.8 11H20a2 2 0 0 1 2 2l-1 5.5A2.5 2.5 0 0 1 18.5 21H9.5A2.5 2.5 0 0 1 7 18.5V11Z" />
      <path d="M3 11h4v10H3z" />
    </svg>
  );
}

function ThumbDownIcon({ active }: { active: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 13V4" />
      <path d="m14 13-3.5 6.5c-.4.8-1.5 1-2.2.5-.5-.4-.8-1-.7-1.6L8.2 13H4a2 2 0 0 1-2-2l1-5.5A2.5 2.5 0 0 1 5.5 3h9A2.5 2.5 0 0 1 17 5.5V13Z" />
      <path d="M17 3h4v10h-4z" />
    </svg>
  );
}

export function VitePlaceReactionButtons({
  placeId,
  initialDislikeCount,
  initialLikeCount,
  initialViewerReaction,
  onUpdate,
}: VitePlaceReactionButtonsProps) {
  const [reactionState, setReactionState] = useState<ReactionState>({
    dislikeCount: initialDislikeCount,
    likeCount: initialLikeCount,
    viewerReaction: initialViewerReaction,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const reactionRequestInFlightRef = useRef(false);

  const submitReaction = (targetReaction: PlaceReactionType) => {
    if (reactionRequestInFlightRef.current) {
      return;
    }

    reactionRequestInFlightRef.current = true;
    startTransition(async () => {
      try {
        const nextReaction = getNextReaction(
          reactionState.viewerReaction,
          targetReaction,
        );
        const response = await fetch(
          `/api/places/${encodeURIComponent(placeId)}/reaction`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              reaction: nextReaction,
            }),
          },
        );
        const result = (await response.json()) as {
          ok: boolean;
          message: string;
          retryAfterMs?: number;
          likeCount: number;
          dislikeCount: number;
          reaction: PlaceReactionType | null;
        };

        if (result.ok) {
          const nextState = {
            placeId,
            likeCount: result.likeCount,
            dislikeCount: result.dislikeCount,
            viewerReaction: result.reaction,
          };

          setReactionState(nextState);
          onUpdate?.(nextState);
        }

        setMessage(
          getRateLimitFeedbackMessage({
            response,
            message: result.message,
            retryAfterMs: result.retryAfterMs,
            defaultMessage: "반응 요청이 너무 빠릅니다.",
          }),
        );
      } catch {
        setMessage("반응을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.");
      } finally {
        reactionRequestInFlightRef.current = false;
      }
    });
  };

  const isLiked = reactionState.viewerReaction === "like";
  const isDisliked = reactionState.viewerReaction === "dislike";

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => submitReaction("like")}
          disabled={isPending}
          aria-label="좋아요"
          data-testid="reaction-like-button"
          className={`flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
            isLiked
              ? ACTIVE_CLASS_NAME
              : IDLE_CLASS_NAME
          }`}
        >
          <ThumbUpIcon active={isLiked} />
          <span>좋아요</span>
          <span
            className="tabular-nums"
            data-testid="reaction-like-count"
          >
            {reactionState.likeCount}
          </span>
        </button>
        <button
          type="button"
          onClick={() => submitReaction("dislike")}
          disabled={isPending}
          aria-label="아쉬워요"
          data-testid="reaction-dislike-button"
          className={`flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
            isDisliked
              ? ACTIVE_CLASS_NAME
              : IDLE_CLASS_NAME
          }`}
        >
          <ThumbDownIcon active={isDisliked} />
          <span>아쉬워요</span>
          <span className="tabular-nums">
            {reactionState.dislikeCount}
          </span>
        </button>
      </div>
      {message ? <p className="text-sm text-[var(--altteul-text-secondary)]">{message}</p> : null}
    </div>
  );
}

import { useState, useTransition, type FormEvent } from "react";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import { FormError, FormField } from "@/components/form-feedback";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";
import type { PlaceComment } from "@/features/places/types";

type PlaceCommentsSectionProps = {
  placeId: string;
  initialComments: PlaceComment[];
  /** 아직 불러오지 않은 메모까지 포함한 전체 개수. */
  initialCount: number;
  initialNextCursor: string | null;
};

type CommentActionResponse = {
  ok: boolean;
  message: string;
  retryAfterMs?: number;
  item?: PlaceComment | null;
  deletedCommentId?: string | null;
};

export function PlaceCommentsSection({
  placeId,
  initialComments,
  initialCount,
  initialNextCursor,
}: PlaceCommentsSectionProps) {
  const [comments, setComments] = useState(initialComments);
  const [body, setBody] = useState("");
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [isPending, startTransition] = useTransition();
  const [totalCount, setTotalCount] = useState(initialCount);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [more, setMore] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });

  const loadMore = async () => {
    if (!nextCursor || more.loading) {
      return;
    }

    setMore({ loading: true, error: null });

    try {
      const response = await fetch(
        `/api/places/${encodeURIComponent(placeId)}/comments?${new URLSearchParams({ cursor: nextCursor })}`,
        { cache: "no-store" },
      );

      if (!response.ok) {
        throw new Error(`Comments failed with ${response.status}.`);
      }

      const page = (await response.json()) as {
        items: PlaceComment[];
        nextCursor: string | null;
      };

      setComments((currentComments) => {
        const seen = new Set(currentComments.map((comment) => comment.id));

        return [
          ...currentComments,
          ...page.items.filter((comment) => !seen.has(comment.id)),
        ];
      });
      setNextCursor(page.nextCursor);
      setMore({ loading: false, error: null });
    } catch {
      setMore({ loading: false, error: "다음 메모를 불러오지 못했습니다." });
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      try {
        const response = await fetch(`/api/places/${encodeURIComponent(placeId)}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body, turnstileToken }),
        });
        const result = (await response.json().catch(() => null)) as CommentActionResponse | null;
        setMessage(
          getRateLimitFeedbackMessage({
            response,
            message: result?.message,
            retryAfterMs: result?.retryAfterMs,
            defaultMessage: "메모 등록에 실패했습니다.",
          }),
        );

        if (!response.ok || !result?.ok || !result.item) {
          return;
        }

        setComments((currentComments) => [result.item!, ...currentComments]);
        setTotalCount((count) => count + 1);
        setBody("");
      } catch {
        setMessage("네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력 내용은 유지됩니다.");
      } finally {
        setTurnstileResetSignal((current) => current + 1);
      }
    });
  };

  const handleDelete = (commentId: string) => {
    startTransition(async () => {
      try {
        const response = await fetch(
          `/api/places/${encodeURIComponent(placeId)}/comments/${encodeURIComponent(commentId)}`,
          { method: "DELETE" },
        );
        const result = (await response.json().catch(() => null)) as CommentActionResponse | null;
        setMessage(result?.message ?? "메모를 삭제하지 못했습니다.");

        if (!response.ok || !result?.ok || !result.deletedCommentId) {
          return;
        }

        setComments((currentComments) =>
          currentComments.filter((comment) => comment.id !== result.deletedCommentId),
        );
        setTotalCount((count) => Math.max(0, count - 1));
      } catch {
        setMessage("네트워크 연결을 확인한 뒤 다시 시도해주세요.");
      }
    });
  };

  return (
    <section data-testid="place-comments-section">
      <h2 className="text-base font-bold text-[var(--altteul-text-strong)]">
        이용 메모{totalCount > 0 ? ` ${totalCount}` : ""}
      </h2>

      {comments.length > 0 ? (
        <ul className="mt-2">
          {comments.map((comment) => (
            <li
              key={comment.id}
              data-testid="comment-item"
              className="border-b border-[var(--altteul-surface-border)] py-3"
            >
              <div className="flex min-h-10 items-center justify-between gap-3 text-sm text-[var(--altteul-text-secondary)]">
                <p>
                  <span className="font-semibold text-[var(--altteul-text-strong)]">
                    {comment.authorLabel}
                  </span>
                  <span className="ml-2.5">{comment.createdAt}</span>
                </p>
                {comment.canDelete ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(comment.id)}
                    disabled={isPending}
                    data-testid={`comment-delete-${comment.id}`}
                    className="min-h-10 px-2 underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    삭제
                  </button>
                ) : null}
              </div>
              <p className="break-words text-base leading-7">{comment.body}</p>
            </li>
          ))}
        </ul>
      ) : nextCursor ? null : (
        <p className="mt-1 text-sm leading-6 text-[var(--altteul-text-secondary)]">
          아직 메모가 없습니다. 가 본 사람만 아는 것을 남겨 주세요.
        </p>
      )}

      {nextCursor ? (
        <div className="mt-4 grid justify-items-start gap-3">
          {more.error ? <FormError>{more.error}</FormError> : null}
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={more.loading}
            data-testid="comments-more"
            className="altteulmap-button min-h-11 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {more.loading ? "불러오는 중" : more.error ? "다시 시도" : "더 보기"}
          </button>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 grid gap-4">
        <FormField label="메모 남기기">
          {(control) => (
            <textarea
              {...control}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={3}
              disabled={isPending}
              data-testid="comment-body"
              placeholder="예: 점심에는 금방 다 팔려요. 현금만 받습니다."
            />
          )}
        </FormField>
        <PublicWriteTurnstile
          disabled={isPending}
          onRequiredChange={setIsTurnstileRequired}
          onTokenChange={setTurnstileToken}
          resetSignal={turnstileResetSignal}
          testId="comment-turnstile"
        />
        {message ? (
          <p role="status" className="text-sm leading-6 text-[var(--altteul-text-strong)]">
            {message}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={
            isPending ||
            body.trim().length < 2 ||
            (isTurnstileRequired && !turnstileToken)
          }
          data-testid="comment-submit"
          className="altteulmap-button min-h-12 justify-self-start !border-[var(--altteul-primary)] px-6 text-base font-bold !text-[var(--altteul-primary-text)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "남기는 중" : "메모 남기기"}
        </button>
      </form>
    </section>
  );
}

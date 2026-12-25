"use client";

import { useState, useTransition, type FormEvent } from "react";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import { FormField } from "@/components/form-feedback";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";
import type { PlaceComment } from "@/features/places/types";

type PlaceCommentsSectionProps = {
  placeId: string;
  initialComments: PlaceComment[];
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
}: PlaceCommentsSectionProps) {
  const [comments, setComments] = useState(initialComments);
  const [body, setBody] = useState("");
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [isPending, startTransition] = useTransition();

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
      } catch {
        setMessage("네트워크 연결을 확인한 뒤 다시 시도해주세요.");
      }
    });
  };

  return (
    <section data-testid="place-comments-section">
      <h2 className="text-base font-bold text-[var(--altteul-text-strong)]">
        이용 메모{comments.length > 0 ? ` ${comments.length}` : ""}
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
      ) : (
        <p className="mt-1 text-sm leading-6 text-[var(--altteul-text-secondary)]">
          아직 메모가 없습니다. 가 본 사람만 아는 것을 남겨 주세요.
        </p>
      )}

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

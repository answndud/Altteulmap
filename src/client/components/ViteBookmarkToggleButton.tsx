import { useState, useTransition } from "react";
import { useNavigate } from "react-router-dom";

type ViteBookmarkToggleButtonProps = {
  placeId: string;
  initialBookmarked: boolean;
  /** 다른 행동 버튼과 한 줄에 나란히 놓을 때 칸을 가득 채운다. */
  fullWidth?: boolean;
  loginHref?: string;
  onUpdate?: (nextBookmarked: boolean) => void;
};

function BookmarkIcon({ active }: { active: boolean }) {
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
      <path d="M6 4.5h12a1 1 0 0 1 1 1V21l-7-4-7 4V5.5a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

export function ViteBookmarkToggleButton({
  placeId,
  initialBookmarked,
  fullWidth = false,
  loginHref,
  onUpdate,
}: ViteBookmarkToggleButtonProps) {
  const navigate = useNavigate();
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const toggleBookmark = () => {
    startTransition(async () => {
      try {
        setMessage(null);
        const nextBookmarked = !bookmarked;
        const response = await fetch(
          `/api/bookmarks/${encodeURIComponent(placeId)}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              bookmarked: nextBookmarked,
            }),
          },
        );
        const result = (await response.json()) as {
          ok: boolean;
          bookmarked: boolean;
          message: string;
          requiresAuth?: boolean;
        };

        if (response.status === 401 || result.requiresAuth) {
          if (loginHref) {
            navigate(loginHref);
            return;
          }

          setMessage(result.message);
          return;
        }

        if (result.ok) {
          setBookmarked(result.bookmarked);
          onUpdate?.(result.bookmarked);
          return;
        }

        setMessage(result.message);
      } catch (error) {
        console.error("Failed to toggle bookmark.", error);
        setMessage("저장 상태를 업데이트하지 못했습니다.");
      }
    });
  };

  return (
    <div className={fullWidth ? "grid gap-2" : "grid shrink-0 justify-items-end gap-2"}>
      <button
        type="button"
        onClick={toggleBookmark}
        aria-label={bookmarked ? "저장 해제" : "장소 저장"}
        disabled={isPending}
        data-testid={`bookmark-toggle-${placeId}`}
        className={`altteulmap-button inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
          fullWidth ? "min-h-12" : "min-h-11"
        } ${
          bookmarked
            ? "!border-[var(--altteul-primary)] !bg-[var(--altteul-primary-soft)] !text-[var(--altteul-primary-text)]"
            : "!border-[var(--altteul-surface-border-strong)]"
        }`}
      >
        <BookmarkIcon active={bookmarked} />
        {isPending ? "저장 중" : bookmarked ? "저장됨" : "저장"}
      </button>
      {message ? (
        <p
          data-testid={`bookmark-message-${placeId}`}
          className="text-sm text-[var(--altteul-text-secondary)]"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

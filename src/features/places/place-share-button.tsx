"use client";

import { useState } from "react";

type PlaceShareButtonProps = {
  path: string;
  text?: string;
  title: string;
  messageTestId?: string;
  testId?: string;
};

function ShareIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4" />
      <path d="m15.4 6.5-6.8 4" />
    </svg>
  );
}

export function PlaceShareButton({
  path,
  text,
  title,
  messageTestId = "place-share-message",
  testId = "place-share-button",
}: PlaceShareButtonProps) {
  const [message, setMessage] = useState<string | null>(null);

  const handleShare = async () => {
    const url = new URL(path, window.location.origin).toString();
    const clipboardText = [title, text, url]
      .filter((item): item is string => Boolean(item))
      .join("\n");

    try {
      if (navigator.share) {
        await navigator.share({
          title,
          text,
          url,
        });
        setMessage("공유 문구를 준비했습니다.");
        return;
      }

      await navigator.clipboard.writeText(clipboardText);
      setMessage("공유 문구를 복사했습니다.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }

      setMessage("공유 문구를 준비하지 못했습니다.");
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={handleShare}
        data-testid={testId}
        className="flex min-h-11 items-center gap-1.5 whitespace-nowrap border border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] px-3 text-sm font-semibold hover:border-[var(--altteul-primary)]"
      >
        <ShareIcon />
        <span>공유</span>
      </button>
      {message ? (
        <p
          className="text-sm text-[var(--altteul-text-secondary)]"
          data-testid={messageTestId}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

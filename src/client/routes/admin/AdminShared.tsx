import type { ReactNode } from "react";

import { moderationActionMap } from "@/client/routes/admin/labels";
import type { ModerationSuggestion } from "@/client/routes/admin/types";

export const ADMIN_PRIMARY_BUTTON_CLASS_NAME =
  "altteulmap-button altteulmap-accent-solid inline-flex min-h-11 items-center justify-center px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60";

export const ADMIN_SECONDARY_BUTTON_CLASS_NAME =
  "altteulmap-button inline-flex min-h-11 items-center justify-center px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60";

/** 처리할 일을 선으로만 나눈 목록. */
export function AdminQueue({
  children,
  testId,
}: {
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="border-b border-[var(--altteul-surface-border-strong)]"
    >
      {children}
    </div>
  );
}

/** 왼쪽은 판단할 내용, 오른쪽은 할 일. */
export function AdminQueueItem({
  actions,
  children,
  meta,
  testId,
  title,
}: {
  actions: ReactNode;
  children: ReactNode;
  meta: ReactNode;
  testId?: string;
  title: string;
}) {
  return (
    <article
      data-testid={testId}
      className="grid gap-x-14 gap-y-5 border-t border-[var(--altteul-surface-border-strong)] py-7 lg:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <div className="grid min-w-0 content-start gap-4">
        <div>
          <h2 className="break-keep text-xl font-bold leading-7 text-[var(--altteul-text-strong)]">
            {title}
          </h2>
          <p className="mt-0.5 text-sm leading-6 text-[var(--altteul-text-secondary)]">
            {meta}
          </p>
        </div>
        {children}
      </div>
      <div className="grid content-start gap-4">{actions}</div>
    </article>
  );
}

export function AdminActionMessage({ children }: { children: string | null }) {
  return (
    <p
      role="status"
      className="text-sm leading-6 text-[var(--altteul-text-strong)] empty:hidden"
    >
      {children}
    </p>
  );
}

export function AdminAiReviewPanel({
  fallback,
  suggestion,
}: {
  fallback: string;
  suggestion?: ModerationSuggestion;
}) {
  const hasFlags = Boolean(suggestion && suggestion.flags.length > 0);
  const notes = suggestion
    ? (hasFlags ? suggestion.flags : suggestion.checks).slice(0, 2)
    : [];

  return (
    <div
      data-testid="admin-ai-review-panel"
      className="bg-[var(--altteul-bg-subtle)] px-4 py-3 text-sm leading-6 text-[var(--altteul-text-primary)]"
    >
      <p className="font-semibold text-[var(--altteul-text-strong)]">
        AI 1차 검수
        <span className="ml-2.5 font-normal">
          {suggestion
            ? `${moderationActionMap[suggestion.suggestedAction]} (확신 ${suggestion.confidence}%)`
            : "결과 없음"}
        </span>
      </p>
      <p>{suggestion?.summary ?? fallback}</p>
      {notes.length > 0 ? (
        <ul className={hasFlags ? "text-[var(--altteul-danger-text)]" : ""}>
          {notes.map((note) => (
            <li key={note}>
              {hasFlags ? "주의: " : "확인: "}
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function EmptyPanel({ message }: { message: string }) {
  return (
    <p className="border-t border-[var(--altteul-surface-border-strong)] py-7 text-base text-[var(--altteul-text-secondary)]">
      {message}
    </p>
  );
}

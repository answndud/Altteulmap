"use client";

import { useState, useTransition, type FormEvent } from "react";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import { FormError, FormField } from "@/components/form-feedback";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";
import type { PlacePriceItem } from "@/features/places/types";

type PlacePriceReportFormProps = {
  placeId: string;
  suggestedItems: PlacePriceItem[];
};

type PriceReportActionResponse = {
  ok: boolean;
  message: string;
  retryAfterMs?: number;
};

type PriceReportFeedback = {
  tone: "success" | "error";
  text: string;
};

export function PlacePriceReportForm({
  placeId,
  suggestedItems,
}: PlacePriceReportFormProps) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [unitLabel, setUnitLabel] = useState("");
  const [comment, setComment] = useState("");
  const [feedback, setFeedback] = useState<PriceReportFeedback | null>(null);
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      setFeedback(null);
      try {
        const response = await fetch(`/api/places/${encodeURIComponent(placeId)}/prices`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label, amount, unitLabel, comment, turnstileToken }),
        });
        const result = (await response.json().catch(() => null)) as PriceReportActionResponse | null;
        const resolvedMessage = getRateLimitFeedbackMessage({
          response,
          message: result?.message,
          retryAfterMs: result?.retryAfterMs,
          defaultMessage: "가격 정보 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
        });

        if (!response.ok || !result?.ok) {
          setFeedback({ tone: "error", text: resolvedMessage });
          return;
        }

        setFeedback({ tone: "success", text: resolvedMessage });
        setLabel("");
        setAmount("");
        setUnitLabel("");
        setComment("");
      } catch {
        setFeedback({
          tone: "error",
          text: "네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력 내용은 유지됩니다.",
        });
      } finally {
        setTurnstileResetSignal((current) => current + 1);
      }
    });
  };

  return (
    <section data-testid="place-price-report-form">
      <h2 className="text-base font-bold text-[var(--altteul-text-strong)]">
        지금 가격 알려주기
      </h2>
      <p className="mb-3 mt-1 break-keep text-sm leading-6 text-[var(--altteul-text-secondary)]">
        가격표에 있는 품목을 고르거나 새 품목을 적어 주세요. 로그인하지 않아도
        됩니다.
      </p>

      {suggestedItems.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {suggestedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={label === item.label}
              onClick={() => {
                setLabel(item.label);
                setUnitLabel(item.unitLabel ?? "");
              }}
              disabled={isPending}
              className={`min-h-11 max-w-full border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-60 ${
                label === item.label
                  ? "border-[var(--altteul-primary)] bg-[var(--altteul-primary-soft)] font-bold text-[var(--altteul-primary-text)]"
                  : "border-[var(--altteul-surface-border-strong)] text-[var(--altteul-text-strong)] hover:border-[var(--altteul-primary)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="grid gap-4">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <FormField label="품목">
            {(control) => (
              <input
                {...control}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                disabled={isPending}
                data-testid="price-report-label"
                placeholder="예: 야채김밥"
              />
            )}
          </FormField>
          <FormField label="가격(원)">
            {(control) => (
              <input
                {...control}
                type="number"
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                disabled={isPending}
                data-testid="price-report-amount"
                placeholder="예: 3500"
              />
            )}
          </FormField>
          <FormField label="단위" isOptional>
            {(control) => (
              <input
                {...control}
                value={unitLabel}
                onChange={(event) => setUnitLabel(event.target.value)}
                disabled={isPending}
                data-testid="price-report-unit"
                placeholder="예: 1줄"
              />
            )}
          </FormField>
        </div>
        <FormField label="어떻게 확인했나요" isOptional>
          {(control) => (
            <textarea
              {...control}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              rows={2}
              disabled={isPending}
              data-testid="price-report-comment"
              placeholder="예: 오늘 점심에 메뉴판을 봤습니다"
            />
          )}
        </FormField>
        <PublicWriteTurnstile
          disabled={isPending}
          onRequiredChange={setIsTurnstileRequired}
          onTokenChange={setTurnstileToken}
          resetSignal={turnstileResetSignal}
          testId="price-report-turnstile"
        />
        {feedback?.tone === "error" ? (
          <FormError testId="price-report-message">{feedback.text}</FormError>
        ) : null}
        {feedback?.tone === "success" ? (
          <p
            role="status"
            data-testid="price-report-message"
            className="bg-[var(--altteul-primary-soft)] px-3.5 py-3 text-sm leading-6 text-[var(--altteul-text-strong)]"
          >
            {feedback.text}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="submit"
            disabled={
              isPending ||
              label.trim().length === 0 ||
              amount.trim().length === 0 ||
              (isTurnstileRequired && !turnstileToken)
            }
            data-testid="price-report-submit"
            className="altteulmap-button altteulmap-accent-solid min-h-12 px-6 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? "보내는 중" : "가격 보내기"}
          </button>
          <p className="text-sm text-[var(--altteul-text-secondary)]">
            운영자가 확인한 뒤 가격표에 반영합니다.
          </p>
        </div>
      </form>
    </section>
  );
}

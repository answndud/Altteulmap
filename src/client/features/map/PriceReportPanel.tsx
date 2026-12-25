import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import type { PlaceRecord } from "@/features/places/types";
import { formatKrw } from "@/features/places/price";
import { PRICE_REPORT_BATCH_LIMIT } from "@/features/places/write-schema";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";

import { PanelBackButton } from "./PanelBackButton";

type Answer = { kind: "same" } | { kind: "changed"; amount: string };

type PriceReportResponse = {
  ok?: boolean;
  message?: string;
  retryAfterMs?: number;
};

const MAX_PRICE = 1_000_000;

function parseAmount(value: string) {
  const amount = Number(value.replaceAll(",", "").trim());

  return Number.isInteger(amount) && amount > 0 && amount <= MAX_PRICE
    ? amount
    : null;
}

/** "달라졌어요"를 누르면 바로 새 가격을 적을 수 있게 한다. */
function focusOnMount(input: HTMLInputElement | null) {
  input?.focus();
}

function getAnswerClassName(isActive: boolean) {
  return `min-h-12 border text-sm ${
    isActive
      ? "border-[var(--altteul-primary)] bg-[var(--altteul-primary-soft)] font-bold text-[var(--altteul-primary-text)]"
      : "border-[var(--altteul-surface-border-strong)] bg-[var(--altteul-bg-surface)] text-[var(--altteul-text-strong)] hover:border-[var(--altteul-primary)]"
  }`;
}

/** 지도를 떠나지 않고, 가격표의 각 줄이 그대로인지 달라졌는지만 고르는 제보. */
export function PriceReportPanel({
  onBack,
  place,
}: {
  onBack: () => void;
  place: PlaceRecord;
}) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const items = place.priceItems
    .filter((item) => item.amount > 0)
    .slice(0, PRICE_REPORT_BATCH_LIMIT);
  const reports = items.flatMap((item) => {
    const answer = answers[item.id];

    return answer
      ? [
          {
            label: item.label,
            amount:
              answer.kind === "same" ? item.amount : parseAmount(answer.amount),
            unitLabel: item.unitLabel ?? "",
          },
        ]
      : [];
  });
  const canSend =
    reports.length > 0 &&
    reports.every((report) => report.amount !== null) &&
    !isSending &&
    (!isTurnstileRequired || Boolean(turnstileToken));

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [isSent]);

  function setAnswer(itemId: string, answer: Answer) {
    setAnswers((current) => ({ ...current, [itemId]: answer }));
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSend) {
      return;
    }

    setIsSending(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/places/${encodeURIComponent(place.id)}/prices/batch`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reports, turnstileToken }),
        },
      );
      const result = (await response
        .json()
        .catch(() => null)) as PriceReportResponse | null;

      if (response.ok && result?.ok) {
        setIsSent(true);
        return;
      }

      setError(
        getRateLimitFeedbackMessage({
          response,
          message: result?.message,
          retryAfterMs: result?.retryAfterMs,
          defaultMessage: "가격을 보내지 못했습니다. 잠시 후 다시 보내 주세요.",
        }),
      );
      setTurnstileResetSignal((current) => current + 1);
    } catch {
      setError(
        "인터넷 연결을 확인한 뒤 다시 보내 주세요. 고른 내용은 그대로 있습니다.",
      );
      setTurnstileResetSignal((current) => current + 1);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="price-report-panel"
    >
      <PanelBackButton
        label={place.name}
        onClick={onBack}
        testId="price-report-back"
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-5">
        {isSent ? (
          <div role="status">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold text-[var(--altteul-text-strong)] outline-none"
            >
              가격을 보냈습니다
            </h1>
            <p className="mb-4 mt-2 text-sm leading-6 text-[var(--altteul-text-primary)]">
              운영자가 확인하면 이 가게의 가격과 날짜가 바뀝니다.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="altteulmap-button altteulmap-accent-solid min-h-12 px-5 text-sm font-semibold"
            >
              가게로 돌아가기
            </button>
          </div>
        ) : (
          <form onSubmit={(event) => void send(event)}>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold text-[var(--altteul-text-strong)] outline-none"
            >
              지금 가격이 어떤가요?
            </h1>
            <p className="mb-4 mt-1.5 text-sm leading-6 text-[var(--altteul-text-secondary)]">
              본 것만 골라 주세요. 로그인하지 않아도 됩니다.
            </p>
            {items.map((item) => {
              const answer = answers[item.id];
              const isInvalid =
                answer?.kind === "changed" &&
                answer.amount !== "" &&
                parseAmount(answer.amount) === null;

              return (
                <div
                  key={item.id}
                  role="group"
                  aria-label={item.label}
                  className="border-t border-[var(--altteul-surface-border)] py-4"
                >
                  <div className="flex justify-between gap-3 text-base font-semibold text-[var(--altteul-text-strong)]">
                    <span className="min-w-0 break-keep">
                      {item.label}
                      {item.unitLabel ? ` ${item.unitLabel}` : ""}
                    </span>
                    <span className="altteulmap-price-number shrink-0">
                      {formatKrw(item.amount)}원
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={answer?.kind === "same"}
                      onClick={() => setAnswer(item.id, { kind: "same" })}
                      className={getAnswerClassName(answer?.kind === "same")}
                    >
                      그대로예요
                    </button>
                    <button
                      type="button"
                      aria-pressed={answer?.kind === "changed"}
                      onClick={() =>
                        setAnswer(item.id, { kind: "changed", amount: "" })
                      }
                      className={getAnswerClassName(answer?.kind === "changed")}
                    >
                      달라졌어요
                    </button>
                  </div>
                  {answer?.kind === "changed" ? (
                    <>
                      <label className="mt-2.5 flex items-center gap-2.5 text-sm text-[var(--altteul-text-strong)]">
                        바뀐 가격
                        <input
                          ref={focusOnMount}
                          inputMode="numeric"
                          value={answer.amount}
                          placeholder={formatKrw(item.amount)}
                          aria-invalid={isInvalid}
                          onChange={(event) =>
                            setAnswer(item.id, {
                              kind: "changed",
                              amount: event.target.value,
                            })
                          }
                          className="altteulmap-input h-12 !w-auto min-w-0 flex-1 px-3 text-right text-base font-semibold"
                        />
                        원
                      </label>
                      {isInvalid ? (
                        <p className="mt-1.5 text-sm text-[var(--altteul-danger-text)]">
                          1원부터 1,000,000원까지 숫자로 적어 주세요.
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </div>
              );
            })}
            <div className="grid gap-3 border-t border-[var(--altteul-surface-border)] pt-4">
              <PublicWriteTurnstile
                disabled={isSending}
                onRequiredChange={setIsTurnstileRequired}
                onTokenChange={setTurnstileToken}
                resetSignal={turnstileResetSignal}
                testId="price-report-turnstile"
              />
              {error ? (
                <p
                  role="alert"
                  className="text-sm leading-6 text-[var(--altteul-danger-text)]"
                >
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={!canSend}
                data-testid="price-report-send"
                className="altteulmap-button altteulmap-accent-solid min-h-12 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSending ? "보내는 중" : "가격 보내기"}
              </button>
              <p className="text-sm leading-6 text-[var(--altteul-text-secondary)]">
                운영자가 확인한 뒤 지도에 반영합니다. 가격표에 없는 품목은{" "}
                <Link
                  to={`/place/${encodeURIComponent(place.id)}`}
                  className="underline underline-offset-2"
                >
                  가게 페이지
                </Link>
                에서 추가할 수 있습니다.
              </p>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

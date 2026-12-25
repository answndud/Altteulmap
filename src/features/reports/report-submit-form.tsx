"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useState, useTransition } from "react";
import { Link } from "react-router-dom";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import { ScreenHeading } from "@/client/components/Screen";
import { FormError, FormField } from "@/components/form-feedback";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";
import {
  reportReasonMap,
  reportReasonOptions,
  type ReportSubmissionFormInput,
  type ReportSubmissionInput,
  reportSubmissionSchema,
} from "@/features/reports/schema";

type SubmitResult = {
  ok: boolean;
  message: string;
  retryAfterMs?: number;
  source?: "mock" | "database";
  preview?: {
    id: string;
    placeId: string;
    placeName: string;
    reasonType: keyof typeof reportReasonMap;
    detail: string;
  };
};

type ReportSubmitFormProps = {
  placeId: string;
  placeName: string;
};

export function ReportSubmitForm({
  placeId,
  placeName,
}: ReportSubmitFormProps) {
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<
    ReportSubmissionFormInput,
    undefined,
    ReportSubmissionInput
  >({
    resolver: zodResolver(reportSubmissionSchema),
    defaultValues: {
      placeId,
      placeName,
      reasonType: "price_error",
      detail: "",
    },
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = form;

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      try {
        const response = await fetch("/api/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...values, turnstileToken }),
        });
        const result = (await response.json().catch(() => null)) as SubmitResult | null;
        setSubmitResult({
          ...(result ?? { ok: false }),
          message: getRateLimitFeedbackMessage({
            response,
            message: result?.message,
            retryAfterMs: result?.retryAfterMs,
            defaultMessage: "신고 요청에 실패했습니다. 잠시 후 다시 시도해주세요.",
          }),
        });
      } catch {
        setSubmitResult({
          ok: false,
          message: "네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력 내용은 유지됩니다.",
        });
      } finally {
        setTurnstileResetSignal((current) => current + 1);
      }
    });
  });

  if (submitResult?.ok) {
    return (
      <div data-testid="report-result">
        <ScreenHeading title="알려 주신 내용을 보냈습니다" />
        <p
          role="status"
          data-testid="report-result-message"
          className="mt-1.5 text-sm leading-6"
        >
          {submitResult.message}
        </p>
        {submitResult.preview ? (
          <dl className="mt-6 grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 border-y border-[var(--altteul-surface-border)] py-5 text-sm leading-6 [&_dt]:text-[var(--altteul-text-secondary)]">
            <dt>가게</dt>
            <dd>{placeName}</dd>
            <dt>종류</dt>
            <dd>{reportReasonMap[submitResult.preview.reasonType]}</dd>
            <dt>내용</dt>
            <dd data-testid="report-result-detail" className="break-words">
              {submitResult.preview.detail}
            </dd>
          </dl>
        ) : null}
        <Link
          to={`/place/${encodeURIComponent(placeId)}`}
          className="altteulmap-button altteulmap-accent-solid mt-6 inline-flex min-h-12 items-center px-5 text-sm font-semibold"
        >
          가게로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      data-testid="report-submit-form"
      className="grid gap-5"
    >
      <ScreenHeading title="무엇이 틀렸나요?" />

      <input type="hidden" {...register("placeId")} />
      <input type="hidden" {...register("placeName")} />

      <FormField label="종류" error={errors.reasonType?.message}>
        {(field) => (
          <select
            {...field}
            {...register("reasonType")}
            data-testid="report-reason"
            disabled={isPending}
          >
            {reportReasonOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <FormField label="내용" error={errors.detail?.message}>
        {(field) => (
          <textarea
            {...field}
            {...register("detail")}
            rows={5}
            data-testid="report-detail"
            disabled={isPending}
            placeholder="예: 지난주에 가 보니 문을 닫았습니다"
          />
        )}
      </FormField>

      <PublicWriteTurnstile
        disabled={isPending}
        onRequiredChange={setIsTurnstileRequired}
        onTokenChange={setTurnstileToken}
        resetSignal={turnstileResetSignal}
        testId="report-turnstile"
      />
      {submitResult ? (
        <FormError testId="report-result-message">
          {submitResult.message}
        </FormError>
      ) : null}
      <button
        type="submit"
        disabled={isPending || (isTurnstileRequired && !turnstileToken)}
        data-testid="report-submit-button"
        className="altteulmap-button altteulmap-accent-solid min-h-12 justify-self-start px-6 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "보내는 중" : "보내기"}
      </button>
    </form>
  );
}

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";

import { PublicWriteTurnstile } from "@/client/components/PublicWriteTurnstile";
import { ScreenHeading } from "@/client/components/Screen";
import { FormError, FormField } from "@/components/form-feedback";
import { categoryGroups } from "@/features/categories/catalog";
import {
  PriceItemFields,
  PlaceSubmitPreview,
  SubmitSuccess,
  type SubmitResult,
} from "@/features/submission/place-submit-form-parts";
import {
  type PlaceSubmissionFormInput,
  type PlaceSubmissionFormValues,
  MAX_SUBMISSION_PRICE_ITEMS,
  placeSubmissionFormSchema,
} from "@/features/submission/schema";
import { getRateLimitFeedbackMessage } from "@/lib/rate-limit-feedback";

const defaultValues: PlaceSubmissionFormInput = {
  name: "",
  categorySlug: "",
  roadAddress: "",
  district: "",
  note: "",
  priceItems: [
    {
      label: "",
      amount: undefined,
      unitLabel: "",
    },
  ],
};

export function PlaceSubmitForm() {
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [isTurnstileRequired, setIsTurnstileRequired] = useState(true);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [isPending, startTransition] = useTransition();

  const form = useForm<
    PlaceSubmissionFormInput,
    undefined,
    PlaceSubmissionFormValues
  >({
    resolver: zodResolver(placeSubmissionFormSchema),
    defaultValues,
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = form;

  const { fields, append, remove } = useFieldArray({
    control,
    name: "priceItems",
  });

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      setSubmitResult(null);

      try {
        const response = await fetch("/api/places", {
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
            defaultMessage: "가게를 보내지 못했습니다. 잠시 후 다시 보내 주세요.",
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
      <SubmitSuccess
        submitResult={submitResult}
        onRestart={() => {
          reset(defaultValues);
          setSubmitResult(null);
        }}
      />
    );
  }

  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_23.5rem]">
      <div>
        <ScreenHeading title="새 가게 알리기">
          이름, 주소, 가격 하나면 됩니다. 로그인하지 않아도 됩니다.
        </ScreenHeading>

        <form
          onSubmit={onSubmit}
          noValidate
          data-testid="place-submit-form"
          className="mt-7 grid gap-9"
        >
          <section className="grid gap-5 md:grid-cols-2">
            <h2 className="text-base font-bold text-[var(--altteul-text-strong)] md:col-span-2">
              어떤 가게인가요?
            </h2>
            <FormField label="가게 이름" error={errors.name?.message}>
              {(field) => (
                <input
                  {...field}
                  {...register("name")}
                  data-testid="submit-name"
                  placeholder="예: 학교앞김밥"
                  disabled={isPending}
                />
              )}
            </FormField>
            <FormField label="업종" error={errors.categorySlug?.message}>
              {(field) => (
                <select
                  {...field}
                  {...register("categorySlug")}
                  data-testid="submit-category"
                  disabled={isPending}
                >
                  <option value="">골라 주세요</option>
                  {categoryGroups.map((group) => (
                    <optgroup key={group.slug} label={group.name}>
                      {group.children.map((category) => (
                        <option key={category.slug} value={category.slug}>
                          {category.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
            </FormField>
            <FormField label="시·군·구" error={errors.district?.message}>
              {(field) => (
                <input
                  {...field}
                  {...register("district")}
                  data-testid="submit-district"
                  placeholder="예: 서울 성북구"
                  disabled={isPending}
                />
              )}
            </FormField>
            <FormField label="도로명 주소" error={errors.roadAddress?.message}>
              {(field) => (
                <input
                  {...field}
                  {...register("roadAddress")}
                  data-testid="submit-road-address"
                  placeholder="예: 서울 성북구 동소문로22길 31"
                  disabled={isPending}
                />
              )}
            </FormField>
          </section>

          <section className="grid gap-5">
            <div>
              <h2 className="text-base font-bold text-[var(--altteul-text-strong)]">
                얼마인가요?
              </h2>
              <p className="mt-1 text-sm leading-6 text-[var(--altteul-text-secondary)]">
                여러 개를 적으면 가장 싼 가격이 지도에 보입니다.
              </p>
            </div>
            {fields.map((field, index) => (
              <PriceItemFields
                key={field.id}
                errors={errors.priceItems?.[index]}
                index={index}
                isPending={isPending}
                register={register}
                onRemove={index > 0 ? () => remove(index) : undefined}
              />
            ))}
            <button
              type="button"
              data-testid="submit-add-price"
              disabled={isPending || fields.length >= MAX_SUBMISSION_PRICE_ITEMS}
              onClick={() =>
                append({ label: "", amount: undefined, unitLabel: "" })
              }
              className="altteulmap-button min-h-11 justify-self-start !border-[var(--altteul-surface-border-strong)] px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              다른 가격도 적기
            </button>
          </section>

          <section>
            <FormField
              label="운영자에게 남길 말"
              isOptional
              error={errors.note?.message}
            >
              {(field) => (
                <textarea
                  {...field}
                  {...register("note")}
                  data-testid="submit-note"
                  rows={3}
                  placeholder="예: 오늘 메뉴판을 보고 적었습니다"
                  disabled={isPending}
                />
              )}
            </FormField>
          </section>

          <div className="grid gap-4 border-t border-[var(--altteul-surface-border)] pt-6">
            <PublicWriteTurnstile
              disabled={isPending}
              onRequiredChange={setIsTurnstileRequired}
              onTokenChange={setTurnstileToken}
              resetSignal={turnstileResetSignal}
              testId="submit-turnstile"
            />
            {submitResult ? (
              <FormError testId="submit-result-message">
                {submitResult.message}
              </FormError>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button
                type="submit"
                disabled={isPending || (isTurnstileRequired && !turnstileToken)}
                data-testid="submit-place-button"
                className="altteulmap-button altteulmap-accent-solid min-h-12 px-6 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isPending ? "보내는 중" : "가게 알리기"}
              </button>
              <p className="text-sm text-[var(--altteul-text-secondary)]">
                운영자가 확인한 뒤 지도에 올립니다.
              </p>
            </div>
          </div>
        </form>
      </div>

      <PlaceSubmitPreview control={control} />
    </div>
  );
}

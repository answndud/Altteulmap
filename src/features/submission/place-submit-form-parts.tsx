import { useWatch, type Control, type UseFormRegister } from "react-hook-form";
import { Link } from "react-router-dom";

import { ScreenHeading } from "@/client/components/Screen";
import { PlacePriceRow } from "@/client/features/map/PlacePriceRow";
import { PlacePriceTable } from "@/client/features/map/place-detail-parts";
import { FormField } from "@/components/form-feedback";
import {
  getPlaceMarkerClassName,
  getPlaceMarkerTag,
} from "@/features/map/naver-map-marker-visuals";
import {
  type PlaceSubmissionFormInput,
  type PlaceSubmissionFormValues,
} from "@/features/submission/schema";

export type SubmitResult = {
  ok: boolean;
  message: string;
  retryAfterMs?: number;
  preview?: {
    name: string;
    roadAddress: string;
    district: string;
    priceItems: Array<{
      label: string;
      amount: number;
      unitLabel?: string;
    }>;
  };
};

type PriceItemFieldsProps = {
  errors?: Partial<
    Record<"amount" | "label" | "unitLabel", { message?: string }>
  >;
  index: number;
  isPending: boolean;
  onRemove?: () => void;
  register: UseFormRegister<PlaceSubmissionFormInput>;
};

export function PriceItemFields({
  errors,
  index,
  isPending,
  onRemove,
  register,
}: PriceItemFieldsProps) {
  return (
    <div
      role="group"
      aria-label={`가격 ${index + 1}`}
      className={`grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] ${
        index > 0
          ? "border-t border-[var(--altteul-surface-border)] pt-5"
          : ""
      }`}
    >
      <FormField label="품목" error={errors?.label?.message}>
        {(field) => (
          <input
            {...field}
            {...register(`priceItems.${index}.label`)}
            data-testid={`submit-price-label-${index}`}
            placeholder="예: 김치찌개"
            disabled={isPending}
          />
        )}
      </FormField>
      <FormField label="가격(원)" error={errors?.amount?.message}>
        {(field) => (
          <input
            {...field}
            type="number"
            inputMode="numeric"
            {...register(`priceItems.${index}.amount`)}
            data-testid={`submit-price-amount-${index}`}
            placeholder="예: 7000"
            disabled={isPending}
          />
        )}
      </FormField>
      <FormField label="단위" isOptional error={errors?.unitLabel?.message}>
        {(field) => (
          <input
            {...field}
            {...register(`priceItems.${index}.unitLabel`)}
            data-testid={`submit-price-unit-${index}`}
            placeholder="예: 1인분"
            disabled={isPending}
          />
        )}
      </FormField>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          disabled={isPending}
          className="-mt-2 min-h-10 justify-self-start text-sm text-[var(--altteul-text-secondary)] underline underline-offset-2 md:col-span-3"
        >
          이 가격 지우기
        </button>
      ) : null}
    </div>
  );
}

/** 적는 대로 지도와 목록에서 보일 모습을 보여 준다. */
export function PlaceSubmitPreview({
  control,
}: {
  control: Control<PlaceSubmissionFormInput, undefined, PlaceSubmissionFormValues>;
}) {
  const [name, categorySlug, district, roadAddress, priceItems] = useWatch({
    control,
    name: ["name", "categorySlug", "district", "roadAddress", "priceItems"],
  });
  // 서버와 같이 가장 싼 가격을 대표로 보여 준다.
  const cheapest = priceItems
    .map((item) => ({ amount: Number(item.amount), label: item.label }))
    .filter((item) => Number.isFinite(item.amount) && item.amount > 0)
    .reduce<{ amount: number; label: string } | null>(
      (lowest, item) => (!lowest || item.amount < lowest.amount ? item : lowest),
      null,
    );
  const place = {
    address: roadAddress,
    categorySlug,
    district: district.trim() || "동네",
    name: name.trim() || "가게 이름",
    representativePriceAmount: cheapest?.amount ?? null,
    representativePriceLabel:
      (cheapest ?? priceItems[0])?.label.trim() || "품목",
  };
  const tag = getPlaceMarkerTag(place, true);

  return (
    <aside
      aria-label="미리보기"
      data-testid="submit-preview"
      className="hidden lg:block"
    >
      <div className="sticky top-8">
        <h2 className="text-base font-bold text-[var(--altteul-text-strong)]">
          이렇게 보입니다
        </h2>
        <div className="mt-3 border border-[var(--altteul-surface-border)]">
          <div className="flex h-44 items-center justify-center bg-[var(--altteul-bg-subtle)]">
            <div className="w-fit">
              <div
                className={`${getPlaceMarkerClassName({ isActive: false, isDot: false, tag })} !cursor-default px-2.5`}
              >
                {place.representativePriceAmount
                  ? tag.text
                  : `${place.representativePriceLabel} 가격`}
              </div>
            </div>
          </div>
          <div className="border-t border-[var(--altteul-surface-border)] px-5 py-3">
            <PlacePriceRow place={place} />
          </div>
        </div>
        <p className="mt-2.5 text-sm leading-6 text-[var(--altteul-text-secondary)]">
          위는 지도, 아래는 목록에서 보이는 모습입니다.
        </p>
      </div>
    </aside>
  );
}

function focusOnMount(element: HTMLElement | null) {
  element?.focus();
}

export function SubmitSuccess({
  onRestart,
  submitResult,
}: {
  onRestart: () => void;
  submitResult: SubmitResult;
}) {
  const { message, preview } = submitResult;

  return (
    <div
      ref={focusOnMount}
      tabIndex={-1}
      data-testid="submit-result"
      className="max-w-[35rem] outline-none"
    >
      <ScreenHeading title="가게를 알렸습니다" />
      <p
        role="status"
        data-testid="submit-result-message"
        className="mt-1.5 text-sm leading-6 text-[var(--altteul-text-primary)]"
      >
        {message}
      </p>
      {preview ? (
        <div className="mt-6 border-y border-[var(--altteul-surface-border)] py-5">
          <p
            data-testid="submit-result-name"
            className="text-base font-bold text-[var(--altteul-text-strong)]"
          >
            {preview.name}
          </p>
          <p className="mb-2 mt-1 text-sm text-[var(--altteul-text-secondary)]">
            {preview.roadAddress}
          </p>
          <PlacePriceTable
            items={preview.priceItems.map((item) => ({
              ...item,
              id: item.label,
            }))}
          />
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2">
        <Link
          to="/"
          className="altteulmap-button altteulmap-accent-solid flex min-h-12 items-center px-5 text-sm font-semibold"
        >
          지도로 돌아가기
        </Link>
        <button
          type="button"
          onClick={onRestart}
          className="altteulmap-button min-h-12 !border-[var(--altteul-surface-border-strong)] px-5 text-sm font-semibold"
        >
          다른 가게 알리기
        </button>
      </div>
    </div>
  );
}

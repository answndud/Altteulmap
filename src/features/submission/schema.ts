import { z } from "zod";

import { normalizePriceLabel } from "@/features/places/normalization";

function normalizeCoordinateInput(value: unknown) {
  if (value === null || value === undefined) {
    return undefined;
  }

  if (typeof value === "string") {
    // Number(" ")는 0이 되므로 공백만 있는 값은 미입력으로 본다.
    const trimmed = value.trim();

    return trimmed ? Number(trimmed) : undefined;
  }

  return value;
}

// 승인한 장소는 지도에 바로 노출되므로 국내 좌표만 받는다.
const KOREA_BOUNDS = {
  latitude: { label: "위도", min: 33, max: 39 },
  longitude: { label: "경도", min: 124, max: 132 },
} as const;

const optionalLatitudeSchema = z.preprocess(
  normalizeCoordinateInput,
  z
    .number({
      error: "위도 범위가 올바르지 않습니다.",
    })
    .min(-90, "위도 범위가 올바르지 않습니다.")
    .max(90, "위도 범위가 올바르지 않습니다.")
    .optional(),
);

const optionalLongitudeSchema = z.preprocess(
  normalizeCoordinateInput,
  z
    .number({
      error: "경도 범위가 올바르지 않습니다.",
    })
    .min(-180, "경도 범위가 올바르지 않습니다.")
    .max(180, "경도 범위가 올바르지 않습니다.")
    .optional(),
);

const placePriceItemInputSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "가격 항목명을 입력해주세요.")
    .max(120, "가격 항목명은 120자 이하로 입력해주세요."),
  amount: z.coerce
    .number()
    .int("가격은 정수로 입력해주세요.")
    .positive("가격은 0원보다 커야 합니다.")
    .max(1_000_000, "가격이 너무 큽니다."),
  unitLabel: z
    .string()
    .trim()
    .max(50, "단위는 50자 이하로 입력해주세요.")
    .optional()
    .or(z.literal("")),
});

export const MAX_SUBMISSION_PRICE_ITEMS = 30;

const placeSubmissionBaseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "장소 이름을 입력해주세요.")
    .max(120, "장소 이름은 120자 이하로 입력해주세요."),
  businessName: z
    .string()
    .trim()
    .max(120, "사업장 이름은 120자 이하로 입력해주세요.")
    .optional()
    .or(z.literal("")),
  categorySlug: z.string().min(1, "카테고리를 선택해주세요."),
  roadAddress: z
    .string()
    .trim()
    .min(1, "주소를 입력해주세요.")
    .max(255, "주소는 255자 이하로 입력해주세요."),
  district: z
    .string()
    .trim()
    .min(1, "지역 구분을 입력해주세요.")
    .max(80, "지역 구분은 80자 이하로 입력해주세요."),
  note: z
    .string()
    .trim()
    .max(500, "메모는 500자 이하로 입력해주세요.")
    .optional()
    .or(z.literal("")),
  priceItems: z
    .array(placePriceItemInputSchema)
    .min(1, "가격 항목을 최소 1개 이상 입력해주세요.")
    .max(
      MAX_SUBMISSION_PRICE_ITEMS,
      `가격 항목은 ${MAX_SUBMISSION_PRICE_ITEMS}개까지 입력할 수 있습니다.`,
    ),
});

function refinePlaceSubmissionLabels(
  value: z.infer<typeof placeSubmissionBaseSchema>,
  context: z.RefinementCtx,
) {
  const seenLabels = new Set<string>();

  value.priceItems.forEach((item, index) => {
    const normalizedLabel = normalizePriceLabel(item.label);

    if (seenLabels.has(normalizedLabel)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "같은 가격 항목명은 한 번만 입력해주세요.",
        path: ["priceItems", index, "label"],
      });
      return;
    }

    seenLabels.add(normalizedLabel);
  });
}

function createPlaceSubmissionSchema() {
  return placeSubmissionBaseSchema.superRefine(refinePlaceSubmissionLabels);
}

export const placeSubmissionFormSchema = createPlaceSubmissionSchema();

export const placeSubmissionSchema = createPlaceSubmissionSchema();

export const placeModerationSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    latitude: optionalLatitudeSchema,
    longitude: optionalLongitudeSchema,
  })
  .superRefine((value, context) => {
    if (value.decision !== "approve") {
      return;
    }

    for (const axis of ["latitude", "longitude"] as const) {
      const coordinate = value[axis];
      const { label, min, max } = KOREA_BOUNDS[axis];

      if (typeof coordinate !== "number") {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `승인하려면 ${label}를 입력해주세요.`,
          path: [axis],
        });
      } else if (coordinate < min || coordinate > max) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label}는 국내 범위(${min}~${max}) 안에서 입력해주세요.`,
          path: [axis],
        });
      }
    }
  });

export type PlaceSubmissionFormInput = z.input<typeof placeSubmissionFormSchema>;
export type PlaceSubmissionFormValues = z.output<typeof placeSubmissionFormSchema>;
export type PlaceSubmissionInput = z.output<typeof placeSubmissionSchema>;
export type PlaceModerationInput = z.output<typeof placeModerationSchema>;

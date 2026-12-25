import { normalizePriceLabel } from "@/features/places/normalization";
import type { PlacePriceReportInput } from "@/features/places/write-schema";
import { DomainError } from "@/worker/http/api-error";
import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";
import { getPriceReportKeySuffix } from "@/worker/places/price-report-identity";

export type PriceReportPlace = {
  id: string;
  slug: string;
  name: string;
};

export type NewPriceReport = {
  /** 장소 id와 합쳐 멱등 키가 된다. 같은 사람이 같은 메뉴·가격·단위를 다시 보내면 같은 값이다. */
  keySuffix: string;
  label: string;
  normalizedLabel: string;
  amount: number;
  unitLabel: string | null;
  comment: string | null;
  actor: WorkerPublicWriteActor;
};

/** 저장소 경계. DB 구현과 mock 구현, 테스트용 in-memory fake가 같은 계약을 따른다. 활성 장소가 없으면 null이다. */
export type PriceReportStore = {
  readonly source: "database" | "mock";
  /** 같은 키의 검토 대기 제보가 있으면 그 id를 돌려준다(멱등). 처리된 제보만 있으면 새로 만든다. */
  createIfAbsent(
    placeSlug: string,
    report: NewPriceReport,
  ): Promise<{ id: string; place: PriceReportPlace } | null>;
  /** 여러 제보를 한 번에 저장한다. 이미 있는 키는 조용히 건너뛴다(멱등). */
  createManyIfAbsent(placeSlug: string, reports: NewPriceReport[]): Promise<PriceReportPlace | null>;
};

type SubmitPriceReportResult = {
  ok: true;
  message: string;
  source: "database" | "mock";
  mock: boolean;
  item: {
    id: string;
    placeId: string;
    placeName: string;
    label: string;
    amount: number;
    unitLabel?: string;
    comment?: string;
  };
};

type SubmitPriceReportBatchResult = {
  ok: true;
  message: string;
  source: "database" | "mock";
  mock: boolean;
  count: number;
};

function toNewPriceReport(
  input: PlacePriceReportInput,
  actor: WorkerPublicWriteActor,
): NewPriceReport {
  const normalizedLabel = normalizePriceLabel(input.label);
  const unitLabel = input.unitLabel || null;

  return {
    keySuffix: getPriceReportKeySuffix({
      actor,
      normalizedLabel,
      amount: input.amount,
      unitLabel,
    }),
    label: input.label,
    normalizedLabel,
    amount: input.amount,
    unitLabel,
    comment: input.comment || null,
    actor,
  };
}

export function createPriceReportService(store: PriceReportStore) {
  return {
    async submit(
      placeSlug: string,
      input: PlacePriceReportInput,
      actor: WorkerPublicWriteActor,
    ): Promise<SubmitPriceReportResult> {
      const newReport = toNewPriceReport(input, actor);
      const report = await store.createIfAbsent(placeSlug, newReport);

      if (!report) {
        throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
      }

      return {
        ok: true,
        message: "가격 정보가 등록되었습니다. 확인 후 상세 화면에 반영됩니다.",
        source: store.source,
        mock: store.source === "mock",
        item: {
          id: report.id,
          placeId: report.place.slug,
          placeName: report.place.name,
          label: input.label,
          amount: input.amount,
          unitLabel: newReport.unitLabel ?? undefined,
          comment: input.comment || undefined,
        },
      };
    },

    async submitMany(
      placeSlug: string,
      inputs: PlacePriceReportInput[],
      actor: WorkerPublicWriteActor,
    ): Promise<SubmitPriceReportBatchResult> {
      const place = await store.createManyIfAbsent(
        placeSlug,
        inputs.map((input) => toNewPriceReport(input, actor)),
      );

      if (!place) {
        throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
      }

      return {
        ok: true,
        message: "가격을 보냈습니다. 운영자가 확인한 뒤 지도에 반영합니다.",
        source: store.source,
        mock: store.source === "mock",
        count: inputs.length,
      };
    },
  };
}

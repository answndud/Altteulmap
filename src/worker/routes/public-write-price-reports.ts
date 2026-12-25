import type { Hono } from "hono";

import {
  placePriceReportBatchSchema,
  placePriceReportSchema,
} from "@/features/places/write-schema";
import { getPriceReportService } from "@/worker/services/price-report-stores";
import {
  handlePublicWrite,
  type PublicWriteBindings,
  type PublicWriteVariables,
} from "@/worker/routes/public-write-support";

// 한 건 제보와 묶음 제보가 같은 요청 제한과 문구를 쓴다.
const GATE = {
  policy: "placePriceSubmission",
  tooFastMessage: "가격 정보 등록이 너무 잦습니다. 잠시 후 다시 시도해 주세요.",
  invalidMessage: "가격 정보 입력값을 확인해 주세요.",
} as const;

export function registerPublicWritePriceReportRoutes(
  app: Hono<{
    Bindings: PublicWriteBindings;
    Variables: PublicWriteVariables;
  }>,
) {
  app.post("/api/places/:id/prices", (c) =>
    handlePublicWrite(c, { ...GATE, schema: placePriceReportSchema }, (input, actor) =>
      getPriceReportService(c.env).submit(c.req.param("id"), input, actor),
    ),
  );

  app.post("/api/places/:id/prices/batch", (c) =>
    handlePublicWrite(c, { ...GATE, schema: placePriceReportBatchSchema }, (input, actor) =>
      getPriceReportService(c.env).submitMany(c.req.param("id"), input.reports, actor),
    ),
  );
}

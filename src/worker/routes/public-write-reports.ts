import type { Hono } from "hono";

import { reportSubmissionSchema } from "@/features/reports/schema";
import { getReportService } from "@/worker/services/report-service";
import {
  handlePublicWrite,
  type PublicWriteBindings,
  type PublicWriteVariables,
} from "@/worker/routes/public-write-support";

export function registerPublicWriteReportRoutes(
  app: Hono<{
    Bindings: PublicWriteBindings;
    Variables: PublicWriteVariables;
  }>,
) {
  app.post("/api/reports", (c) =>
    handlePublicWrite(
      c,
      {
        policy: "contentReportSubmission",
        schema: reportSubmissionSchema,
        tooFastMessage: "신고 요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.",
        invalidMessage: "신고 입력값 검증에 실패했습니다.",
      },
      (input, actor) => getReportService(c.env).submit(input, actor),
    ),
  );
}

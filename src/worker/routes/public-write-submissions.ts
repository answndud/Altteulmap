import type { Hono } from "hono";

import { placeSubmissionSchema } from "@/features/submission/schema";
import { getSubmissionService } from "@/worker/services/submission-service";
import {
  handlePublicWrite,
  type PublicWriteBindings,
  type PublicWriteVariables,
} from "@/worker/routes/public-write-support";

export function registerPublicWriteSubmissionRoutes(
  app: Hono<{
    Bindings: PublicWriteBindings;
    Variables: PublicWriteVariables;
  }>,
) {
  app.post("/api/places", (c) =>
    handlePublicWrite(
      c,
      {
        policy: "placeSubmission",
        schema: placeSubmissionSchema,
        tooFastMessage: "장소 등록 요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.",
        invalidMessage: "입력값 검증에 실패했습니다.",
      },
      (input, actor) => getSubmissionService(c.env).submit(input, actor),
    ),
  );
}

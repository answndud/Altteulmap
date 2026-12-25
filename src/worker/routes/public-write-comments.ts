import type { Hono } from "hono";

import { placeCommentSchema } from "@/features/places/write-schema";
import { getSessionFromRequest } from "@/worker/auth/session";
import {
  getWorkerPublicWriteActor,
} from "@/worker/abuse/public-write-actor";
import { getCommentService } from "@/worker/services/comment-service";
import {
  handlePublicWrite,
  type PublicWriteBindings,
  type PublicWriteVariables,
} from "@/worker/routes/public-write-support";

export function registerPublicWriteCommentRoutes(
  app: Hono<{
    Bindings: PublicWriteBindings;
    Variables: PublicWriteVariables;
  }>,
) {
  app.post("/api/places/:id/comments", (c) =>
    handlePublicWrite(
      c,
      {
        policy: "placeCommentSubmission",
        schema: placeCommentSchema,
        tooFastMessage: "메모 등록 요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.",
        invalidMessage: "메모 입력값 검증에 실패했습니다.",
      },
      (input, actor) => getCommentService(c.env).create(c.req.param("id"), input, actor),
    ),
  );

  app.delete("/api/places/:id/comments/:commentId", async (c) => {
    const placeId = c.req.param("id");
    const commentId = c.req.param("commentId");
    const actor = getWorkerPublicWriteActor(
      c.req.raw,
      (await getSessionFromRequest(c.req.raw, c.env))?.user ?? null,
      {
        createVisitorIfMissing: false,
        env: c.env,
      },
    );

    return c.json(
      await getCommentService(c.env).delete(placeId, commentId, actor),
    );
  });
}

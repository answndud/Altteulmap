import { z } from "zod";

/** 상세 응답과 `GET /api/places/:id/comments`가 함께 쓰는 한 번의 코멘트 수. */
export const COMMENT_PAGE_SIZE = 50;

/** `<작성 시각 UTC, 마이크로초>|<코멘트 id>`. 마지막으로 받은 코멘트를 가리킨다. */
const commentCursorSchema = z
  .string()
  .max(80)
  .regex(/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  .transform((value) => {
    const [createdAt, id] = value.split("|");
    return { createdAt, id };
  })
  // 2월 31일처럼 형식만 맞는 값은 DB 오류(503)가 되기 전에 여기서 거른다.
  .refine(({ createdAt }) => {
    const parsed = new Date(createdAt);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 19) === createdAt.slice(0, 19)
    );
  });

export const commentPageQuerySchema = z.object({
  cursor: commentCursorSchema.optional(),
});

export type CommentCursor = NonNullable<z.output<typeof commentPageQuerySchema>["cursor"]>;

import { z } from "zod";

export const bookmarkToggleSchema = z.object({
  bookmarked: z.boolean(),
});

const BOOKMARK_PAGE_SIZE = 50;
const BOOKMARK_PAGE_MAX_SIZE = 100;

/** `<저장 시각 UTC, 마이크로초>|<장소 slug>`. 마지막으로 받은 행을 가리킨다. */
const bookmarkCursorSchema = z
  .string()
  .max(200)
  .regex(/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[^|]+$/)
  .transform((value) => {
    const [createdAt, placeId] = value.split("|");
    return { createdAt, placeId };
  })
  // NUL 문자나 2월 31일처럼 형식만 맞는 값은 DB 오류(503)가 되기 전에 여기서 거른다.
  .refine(({ createdAt, placeId }) => {
    const parsed = new Date(createdAt);
    return (
      !placeId.includes("\u0000") &&
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 19) === createdAt.slice(0, 19)
    );
  });

export const bookmarkPageQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(BOOKMARK_PAGE_MAX_SIZE)
    .default(BOOKMARK_PAGE_SIZE),
  cursor: bookmarkCursorSchema.optional(),
});

export type BookmarkPageQuery = z.output<typeof bookmarkPageQuerySchema>;
export type BookmarkCursor = NonNullable<BookmarkPageQuery["cursor"]>;

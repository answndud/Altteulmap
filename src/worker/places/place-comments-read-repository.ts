import { sql } from "drizzle-orm";

import { COMMENT_PAGE_SIZE, type CommentCursor } from "@/features/places/comment-page-schema";
import type { PlaceComment } from "@/features/places/types";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import { formatDate, toAuthorLabel } from "@/worker/places/places-read-mappers";
import type { WorkerPlaceViewer } from "@/worker/places/places-read-types";

export type CommentRow = {
  id: string;
  userId: string | null;
  visitorId: string | null;
  body: string;
  createdAt: string;
  cursorAt: string;
  nickname: string | null;
  email: string | null;
};

/**
 * 바깥 쿼리의 `places p` 한 곳에 대한 최신 코멘트 JSON 배열.
 * 다음 페이지가 있는지 알 수 있게 한 건을 더 읽는다. 정렬은 (작성 시각, id) 역순이라 keyset이 안정적이다.
 */
export function commentRowsSql(cursor?: CommentCursor) {
  const after = cursor
    ? sql`and (created_at, id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
    : sql``;

  return sql`coalesce((
    select json_agg(json_build_object(
      'id', c.id, 'userId', c.user_id, 'visitorId', c.visitor_id, 'body', c.body,
      'createdAt', c.created_at, 'nickname', u.nickname, 'email', u.email,
      'cursorAt', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by c.created_at desc, c.id desc)
    from (
      select id, user_id, visitor_id, body, created_at
      from comments
      where place_id = p.id and status = 'visible' ${after}
      order by created_at desc, id desc
      limit ${COMMENT_PAGE_SIZE + 1}
    ) c left join users u on u.id = c.user_id
  ), '[]'::json)`;
}

export function toCommentPage(rows: CommentRow[], viewer: WorkerPlaceViewer) {
  const pageRows = rows.slice(0, COMMENT_PAGE_SIZE);
  const last = pageRows.at(-1);
  const items: PlaceComment[] = pageRows.map((comment) => ({
    id: comment.id,
    authorLabel: toAuthorLabel(comment.nickname, comment.email, "익명"),
    body: comment.body,
    createdAt: formatDate(comment.createdAt),
    canDelete:
      viewer?.role === "admin" ||
      (Boolean(comment.userId) && viewer?.userId === comment.userId) ||
      (Boolean(comment.visitorId) && viewer?.visitorId === comment.visitorId),
  }));

  return {
    items,
    nextCursor: rows.length > COMMENT_PAGE_SIZE && last ? `${last.cursorAt}|${last.id}` : null,
  };
}

/** 장소가 없거나 비활성이면 null. */
export async function listDatabasePlaceComments(
  env: WorkerDatabaseBindings,
  slug: string,
  cursor: CommentCursor | undefined,
  viewer: WorkerPlaceViewer,
) {
  const [row] = await getWorkerDb(env).execute<{ comments: CommentRow[] }>(sql`
    select ${commentRowsSql(cursor)} as comments
    from places p
    where p.slug = ${slug} and p.status = 'active'
    limit 1
  `);

  return row ? toCommentPage(row.comments, viewer) : null;
}

import { and, eq, sql } from "drizzle-orm";

import { comments } from "@/db/schema";
import type { PlaceCommentInput } from "@/features/places/write-schema";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import { canDeleteComment } from "@/worker/services/comment-rules";
import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";
import {
  getActivePlaceIdentityBySlug,
} from "@/worker/places/places-write-support";
import { formatDate, toAuthorLabel } from "@/worker/places/places-read-mappers";

export async function createDatabasePlaceComment(
  env: WorkerDatabaseBindings,
  slug: string,
  input: PlaceCommentInput,
  actor: WorkerPublicWriteActor,
) {
  // 활성 장소가 있을 때만 저장한다. 먼 DB에서는 왕복이 곧 지연이라 조회와 저장을 한 문장으로 끝낸다.
  const [createdComment] = await getWorkerDb(env).execute<{ id: string; created_at: string }>(sql`
    insert into comments (place_id, user_id, visitor_id, body, status)
    select id, ${actor.user?.id ?? null}::uuid, ${actor.visitorId}::varchar, ${input.body}::text, 'visible'
    from places
    where slug = ${slug} and status = 'active'
    returning id, created_at`);

  if (!createdComment) {
    throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
  }

  return {
    ok: true,
    message: "메모를 등록했습니다.",
    source: "database" as const,
    mock: false,
    item: {
      id: createdComment.id,
      authorLabel: actor.user
        ? toAuthorLabel(actor.user.name, actor.user.email, "나")
        : "익명",
      body: input.body,
      createdAt: formatDate(new Date(createdComment.created_at)),
      canDelete: true,
    },
  };
}

export async function deleteDatabasePlaceComment(
  env: WorkerDatabaseBindings,
  slug: string,
  commentId: string,
  actor: WorkerPublicWriteActor,
) {
  const db = getWorkerDb(env);
  const placeRow = await getActivePlaceIdentityBySlug(db, slug);

  if (!placeRow) {
    throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
  }

  const [existingComment] = await db
    .select({
      id: comments.id,
      userId: comments.userId,
      visitorId: comments.visitorId,
      status: comments.status,
    })
    .from(comments)
    .where(and(eq(comments.id, commentId), eq(comments.placeId, placeRow.id)))
    .limit(1);

  if (!existingComment || existingComment.status !== "visible") {
    throw new DomainError("NOT_FOUND", "메모를 찾지 못했습니다.");
  }

  if (
    !canDeleteComment(
      {
        userId: actor.user?.id ?? null,
        role: actor.user?.role ?? null,
        visitorId: actor.visitorId,
      },
      { userId: existingComment.userId, visitorId: existingComment.visitorId },
    )
  ) {
    throw new DomainError("FORBIDDEN", "삭제 권한이 없습니다.");
  }

  await db
    .update(comments)
    .set({
      status: "hidden",
      updatedAt: new Date(),
    })
    .where(eq(comments.id, existingComment.id));

  return {
    ok: true,
    message: "메모를 삭제했습니다.",
    source: "database" as const,
    mock: false,
    deletedCommentId: existingComment.id,
  };
}

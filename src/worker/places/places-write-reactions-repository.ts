import { sql } from "drizzle-orm";

import type { PlaceReactionType } from "@/features/places/types";
import { DomainError } from "@/worker/http/api-error";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";
import type { DataSource } from "@/worker/places/places-write-support";

function getReactionActorKey(actor: WorkerPublicWriteActor) {
  if (actor.user?.id) {
    return `user:${actor.user.id}`;
  }

  if (actor.visitorId) {
    return `visitor:${actor.visitorId}`;
  }

  return null;
}

function getPlaceReactionMessage(reaction: PlaceReactionType | null) {
  if (reaction === "like") {
    return "좋아요를 남겼습니다.";
  }

  if (reaction === "dislike") {
    return "싫어요를 남겼습니다.";
  }

  return "반응을 취소했습니다.";
}

/**
 * 반응 변경과 카운터 증감을 한 문장으로 처리해, 장소 행 잠금이 DB 왕복 동안 유지되지 않게 한다.
 * 증감은 문장 시작 시점의 스냅샷이 아니라 실제로 잠그고 바꾼 행에서만 계산한다.
 * - upsert는 값이 달라질 때만 갱신한다. 갱신된 행(xmax <> 0)의 이전 값은 반대 반응뿐이다.
 * - delete의 RETURNING은 동시 변경 뒤의 최신 행이다.
 * 재집계를 한 문장에 넣으면 동시 요청의 변경을 보지 못해 카운터가 틀어진다.
 */
function buildReactionWrite(
  placeSlug: string,
  reaction: PlaceReactionType | null,
  actor: WorkerPublicWriteActor,
) {
  const userId = actor.user?.id ?? null;
  const change = reaction
    ? sql`
        insert into place_reactions (user_id, visitor_id, place_id, reaction_type)
        select ${userId}::uuid, ${actor.visitorId}::varchar, id, ${reaction}::place_reaction_type
        from place
        on conflict (${userId ? sql`user_id` : sql`visitor_id`}, place_id) do update
          set reaction_type = excluded.reaction_type, updated_at = now()
          where place_reactions.reaction_type <> excluded.reaction_type
        returning
          case when reaction_type = 'like' then 1 when xmax <> 0 then -1 else 0 end as like_delta,
          case when reaction_type = 'dislike' then 1 when xmax <> 0 then -1 else 0 end as dislike_delta`
    : sql`
        delete from place_reactions r
        using place
        where r.place_id = place.id
          and ${userId ? sql`r.user_id = ${userId}::uuid` : sql`r.visitor_id = ${actor.visitorId}::varchar`}
        returning
          case when r.reaction_type = 'like' then -1 else 0 end as like_delta,
          case when r.reaction_type = 'dislike' then -1 else 0 end as dislike_delta`;

  // delta의 집계가 change를 끝낸 뒤에야 장소 행을 잠근다. 바뀐 것이 없어도 갱신해 최신 수를 돌려받는다.
  return sql`
    with place as (
      select id from places where slug = ${placeSlug} and status = 'active'
    ),
    change as (${change}),
    delta as (
      select place.id,
        coalesce(sum(change.like_delta), 0)::int as like_delta,
        coalesce(sum(change.dislike_delta), 0)::int as dislike_delta
      from place left join change on true
      group by place.id
    )
    update places p
    set like_count = greatest(p.like_count + delta.like_delta, 0),
      dislike_count = greatest(p.dislike_count + delta.dislike_delta, 0),
      updated_at = now()
    from delta
    where p.id = delta.id
    returning p.like_count, p.dislike_count`;
}

export async function setDatabasePlaceReaction(
  env: WorkerDatabaseBindings,
  placeSlug: string,
  reaction: PlaceReactionType | null,
  actor: WorkerPublicWriteActor,
) {
  if (!getReactionActorKey(actor)) {
    throw new DomainError("BAD_REQUEST", "반응 대상을 확인하지 못했습니다.");
  }

  const db = getWorkerDb(env);
  const [row] = await db.execute<{ like_count: number; dislike_count: number }>(
    buildReactionWrite(placeSlug, reaction, actor),
  );

  if (!row) {
    throw new DomainError("NOT_FOUND", "장소를 찾지 못했습니다.");
  }

  return {
    ok: true,
    source: "database" as DataSource,
    reaction,
    likeCount: row.like_count,
    dislikeCount: row.dislike_count,
    message: getPlaceReactionMessage(reaction),
    placeId: placeSlug,
  };
}

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import postgres from "postgres";

import type { PlaceReactionType } from "../../src/features/places/types";
import type { WorkerPublicWriteActor } from "../../src/worker/abuse/public-write-actor";
import {
  resetWorkerDatabaseBreaker,
  withWorkerDatabaseConnection,
} from "../../src/worker/db";
import { setDatabasePlaceReaction } from "../../src/worker/places/places-write-reactions-repository";
import { assertTestDatabaseReady, getTestDatabaseUrl } from "./test-database";

const env = { DATABASE_URL: getTestDatabaseUrl(), USE_MOCK_DATA: "false" };
const slug = `reaction-race-${randomUUID()}`;
const userIds = [randomUUID(), randomUUID(), randomUUID()];
let admin: postgres.Sql;

before(async () => {
  admin = postgres(await assertTestDatabaseReady(), { max: 2, onnotice: () => {} });
  // 좌표를 비워 지도·검색 결과에 나오지 않게 한다. 병렬로 도는 지도 비교 테스트가 바뀌는 반응 수를 보지 않는다.
  await admin`
    insert into places (slug, name, road_address, district, status, primary_category_slug)
    select ${slug}, name, road_address, district, 'active', primary_category_slug
    from places limit 1`;
  for (const id of userIds) {
    await admin`insert into users (id, email) values (${id}, ${`${id}@test.local`})`;
  }
});

after(async () => {
  await admin`delete from places where slug = ${slug}`;
  await admin`delete from users where id in ${admin(userIds)}`;
  await admin.end({ timeout: 1 });
  resetWorkerDatabaseBreaker();
});

// getWorkerPublicWriteActor와 같이 로그인 사용자는 visitorId가 없다.
const actors = [
  ...userIds.map((id) => ({ user: { id }, visitorId: null, key: id })),
  ...[1, 2, 3].map((n) => ({ user: null, visitorId: `v-${n}-${slug.slice(-20)}`, key: `${n}` })),
] as unknown as WorkerPublicWriteActor[];

const react = (actor: WorkerPublicWriteActor, reaction: PlaceReactionType | null, target = slug) =>
  withWorkerDatabaseConnection(env, () => setDatabasePlaceReaction(env, target, reaction, actor));

async function readCounts() {
  const [row] = await admin`
    select p.like_count, p.dislike_count,
      count(r.*) filter (where r.reaction_type = 'like')::int as likes,
      count(r.*) filter (where r.reaction_type = 'dislike')::int as dislikes
    from places p left join place_reactions r on r.place_id = p.id
    where p.slug = ${slug} group by p.id`;
  return row;
}

async function assertCountersMatch() {
  const row = await readCounts();
  assert.deepEqual([row.like_count, row.dislike_count], [row.likes, row.dislikes]);
  return row;
}

test("같은 사람들의 좋아요·싫어요·취소가 동시에 섞여도 카운터가 재집계와 같다", { timeout: 60_000 }, async () => {
  const choices = ["like", "dislike", null] as const;

  for (let round = 0; round < 25; round += 1) {
    // 라운드마다 다시 비워 첫 반응끼리의 경합도 반복한다.
    if (round % 3 === 0) {
      await Promise.all(actors.map((actor) => react(actor, null)));
    }

    await Promise.all(
      Array.from({ length: 16 }, () =>
        react(
          actors[Math.floor(Math.random() * actors.length)],
          choices[Math.floor(Math.random() * choices.length)],
        ),
      ),
    );
    await assertCountersMatch();
  }
});

test("같은 반응을 동시에 여러 번 보내면 한 번만 세고 모두 최신 수를 받는다", async () => {
  await Promise.all(actors.map((actor) => react(actor, null)));

  for (const actor of [actors[0], actors[3]]) {
    const results = await Promise.all(Array.from({ length: 6 }, () => react(actor, "like")));

    assert.equal(new Set(results.map((result) => result.likeCount)).size, 1);
  }

  assert.equal((await assertCountersMatch()).likes, 2);
});

test("쓰기 중 연결이 끊기면 반응 행과 카운터가 모두 그대로다", async () => {
  await Promise.all(actors.map((actor) => react(actor, null)));
  const lock = await admin.reserve();

  try {
    await lock`begin`;
    await lock`select 1 from places where slug = ${slug} for no key update`;
    // 반응 행을 넣은 뒤 장소 행 잠금을 기다리는 backend를 끊는다.
    const failed = assert.rejects(react(actors[3], "like"));
    let killed = 0;
    for (let i = 0; i < 100 && !killed; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      killed = (await admin`
        select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database() and application_name = 'altteulmap-worker'
          and wait_event_type = 'Lock' and query like '%place_reactions%'`).count;
    }
    assert.equal(killed, 1);
    await failed;
  } finally {
    await lock`rollback`;
    lock.release();
  }

  assert.equal((await assertCountersMatch()).likes, 0);
});

test("없는 장소와 비활성 장소는 NOT_FOUND이고 아무것도 쓰지 않는다", async () => {
  await assert.rejects(react(actors[3], "like", `${slug}-missing`), { code: "NOT_FOUND" });
  await admin`update places set status = 'hidden' where slug = ${slug}`;
  await assert.rejects(react(actors[3], "like"), { code: "NOT_FOUND" });
  await assertCountersMatch();
});

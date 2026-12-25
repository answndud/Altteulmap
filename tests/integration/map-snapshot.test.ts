import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import postgres from "postgres";

import app from "../../src/worker/index";
import {
  invalidatePlacesSnapshot,
  resetPlacesSnapshot,
} from "../../src/worker/places/places-snapshot";
import { assertTestDatabaseReady } from "./test-database";

const assets = { fetch: () => new Response("ok") };
const PREFIX = "snapshot-test-";
// map-clusters 테스트가 세는 범위(경도 126.999 이하) 밖에 fixture를 둔다. 대량 fixture는 한국 밖에 둔다.
const HANDLE = "x-altteulmap-map-cache";

class FakeEdgeCache {
  entries = new Map<string, { headers: [string, string][]; body: string }>();

  async match(request: Request) {
    const entry = this.entries.get(request.url);

    return entry ? new Response(entry.body, { headers: entry.headers }) : undefined;
  }

  async put(request: Request, response: Response) {
    this.entries.set(request.url, { headers: [...response.headers], body: await response.text() });
  }

  /** 지도 응답의 엣지 캐시는 비우고 스냅샷 사본만 남긴다. */
  dropResponses() {
    for (const key of this.entries.keys()) {
      if (!key.includes("/__cache/")) {
        this.entries.delete(key);
      }
    }
  }
}

const globals = globalThis as unknown as { caches?: unknown };
const originalCaches = globals.caches;
const realNow = Date.now;
let clockOffset = 0;
let databaseUrl: string;
let sql: ReturnType<typeof postgres>;
let cache: FakeEdgeCache;
const pending: Promise<unknown>[] = [];

const env = () => ({
  ASSETS: assets,
  AUTH_SECRET: "integration-test-secret",
  DATABASE_URL: databaseUrl,
  USE_MOCK_DATA: "false",
});
const context = {
  waitUntil(promise: Promise<unknown>) {
    pending.push(promise);
  },
  passThroughOnException() {},
  props: {},
};

async function get(query: string, withContext = true) {
  const request = new Request(`http://127.0.0.1/api/places/map?${query}`);
  const response = await app.fetch(request, env(), withContext ? context : undefined);

  assert.equal(response.status, 200, query);

  return {
    source: response.headers.get(HANDLE),
    body: (await response.json()) as Record<string, unknown> & { count: number },
  };
}

const settle = () => Promise.all(pending.splice(0));
const advance = (seconds: number) => {
  clockOffset += seconds * 1000;
};

/** 메모리를 비우고 스냅샷을 새로 채운다. */
async function warm() {
  advance(1);
  invalidatePlacesSnapshot();
  advance(1);
  cache.entries.clear();
  await get("query=warm-up");
  await settle();
}

// 격자 평균은 합산 순서가 달라 마지막 자리가 다를 수 있다. 그 밖의 값은 그대로 비교한다.
const round = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === "number" ? Number(item.toFixed(9)) : item,
    ),
  );

/**
 * 같은 요청을 SQL(refresh=1)과 스냅샷으로 만들어 비교한다.
 * 병렬로 도는 다른 통합 테스트가 그 사이에 장소를 바꿀 수 있어, 다르면 스냅샷을 새로 채워 다시 본다.
 * 진짜 차이는 다시 해도 같으므로 실패한다.
 */
async function assertSameAsSql(query: string, attempts = 3): Promise<string | null> {
  const expected = await get(`${query}&refresh=1`, false);
  cache.dropResponses();
  const actual = await get(query, false);

  try {
    assert.deepEqual(round(actual.body), round(expected.body), query);
  } catch (error) {
    if (attempts <= 1) {
      throw error;
    }

    await warm();
    return assertSameAsSql(query, attempts - 1);
  }

  return actual.source;
}

before(async () => {
  Date.now = () => realNow() + clockOffset;
  databaseUrl = await assertTestDatabaseReady();
  sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  await sql`delete from places where slug like ${`${PREFIX}%`}`;
  // 가격 동률, 가격 없음, 0원, 대소문자, LIKE 특수문자를 일부러 넣는다.
  const rows: Array<[string, string, number | null, string | null]> = [
    ["a", "Cafe SNAP Mixed", 3000, null],
    ["b", "cafe snap lower", 3000, "100% 국산"],
    ["c", "스냅_밑줄", null, "back\\slash"],
    ["d", "스냅 무료", 0, null],
    ["e", "ÉCOLE Snap", 3000, "ΣΟΦΟΣ"],
    ["f", "스냅 가격없음", null, null],
  ];

  for (const [index, [slug, name, price, note]] of rows.entries()) {
    await sql`
      insert into places (slug, name, note, road_address, district, latitude, longitude,
        primary_category_slug, representative_price_amount, updated_at)
      values (${PREFIX + slug}, ${name}, ${note}, '서울 시험로', '시험구',
        ${37.55 + index * 0.0001}, ${127.001 + index * 0.0001}, 'korean', ${price}, '2026-01-01')`;
  }
});

beforeEach(() => {
  cache = new FakeEdgeCache();
  globals.caches = { default: cache };
});

after(async () => {
  globals.caches = originalCaches;
  Date.now = realNow;
  await sql`delete from places where slug like ${`${PREFIX}%`}`;
  await sql.end({ timeout: 1 });
});

test("무작위 뷰포트, 확대 단계, 분류에서 SQL과 같은 결과를 낸다", async () => {
  await warm();
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const categories = ["", "", "", "korean", "beauty", "laundry", "none"];
  const sorts = ["", "&sort=value", "&sort=price"];
  const sources = new Set<string | null>();
  const modes = new Set<unknown>();
  let withTrending = 0;

  for (let index = 0; index < 150; index += 1) {
    const zoom = 9 + Math.floor(random() * 9);
    const width = (1300 * 360) / 256 / 2 ** zoom;
    const lat = 37.45 + random() * 0.2;
    const lng = 126.85 + random() * 0.3;
    const category = categories[Math.floor(random() * categories.length)];
    const query =
      `minLat=${lat - width * 0.3}&maxLat=${lat + width * 0.3}` +
      `&minLng=${lng - width / 2}&maxLng=${lng + width / 2}&zoom=${zoom}&category=${category}` +
      (sorts[index % sorts.length] ?? "");

    sources.add(await assertSameAsSql(query));
    const { body } = await get(query, false);
    modes.add(body.markerMode);
    withTrending += Array.isArray(body.trendingPlaces) && body.trendingPlaces.length > 0 ? 1 : 0;
  }

  assert.deepEqual([...sources], ["snapshot"]);
  assert.deepEqual(modes, new Set(["place", "cluster"]));
  assert.ok(withTrending > 0, "추천 후보가 있는 응답도 비교해야 한다");
});

test("검색 결과가 SQL과 같고, 같다고 할 수 없는 검색어는 SQL을 쓴다", async () => {
  await warm();
  const fromSnapshot = ["서울", "김밥", "미용", "snap", "SNAP", "cafe Snap", "스냅", "없는검색어", "a", "1"];
  const fromSql = ["100%", "스냅_", "back\\slash", "%", "école", "σοφος"];

  for (const [terms, source] of [
    [fromSnapshot, "snapshot"],
    [fromSql, "bypass"],
  ] as const) {
    for (const term of terms) {
      const search = `query=${encodeURIComponent(term)}`;

      assert.equal(await assertSameAsSql(`scope=global&${search}`), source, term);
      assert.equal(
        await assertSameAsSql(`${search}&category=korean&minLat=37.5&maxLat=37.6&minLng=126.9&maxLng=127.1&zoom=13`),
        source,
        term,
      );
    }
  }
});

test("2,000건을 넘는 검색도 SQL과 같다", async () => {
  await sql`
    insert into places (slug, name, road_address, district, latitude, longitude, representative_price_amount, updated_at)
    select ${PREFIX} || 'bulk-' || i, '대량 ' || i, '시험로', '시험구', -40 + (i % 500) * 0.0005,
      10 + (i / 500) * 0.01, case when i % 9 = 0 then null else (i % 7) * 500 end, '2026-01-01'
    from generate_series(1, 2100) i`;

  try {
    await warm();
    assert.equal(await assertSameAsSql(`scope=global&query=${encodeURIComponent("대량")}`), "snapshot");
  } finally {
    await sql`delete from places where slug like ${`${PREFIX}bulk-%`}`;
  }
});

test("상한을 넘으면 SQL을 쓰고, 요청마다 다시 읽지 않는다", async () => {
  await sql`
    insert into places (slug, name, road_address, district, latitude, longitude)
    select ${PREFIX} || 'cap-' || i, '상한 ' || i, '시험로', '시험구', -40, 10
    from generate_series(1, 5001) i`;

  try {
    await warm();
    assert.equal((await get("query=snap")).source, "bypass");
    assert.equal(pending.length, 0);
    invalidatePlacesSnapshot();
    assert.equal((await get("query=snap")).source, "bypass");
    assert.equal(pending.length, 0);
  } finally {
    await sql`delete from places where slug like ${`${PREFIX}cap-%`}`;
    advance(601);
  }
});

test("검색은 60초, 뷰포트는 240초까지만 스냅샷을 쓰고 refresh=1은 SQL이다", async () => {
  const viewport = "minLat=37.5&maxLat=37.6&minLng=126.9&maxLng=127.1&zoom=13";

  await warm();
  advance(50);
  assert.equal((await get("query=snap", false)).source, "snapshot");
  advance(20);
  assert.equal((await get("query=snap", false)).source, "bypass");
  assert.equal((await get(viewport, false)).source, "snapshot");
  assert.equal((await get(`${viewport}&zoom=14&refresh=1`, false)).source, "miss");
  advance(200);
  cache.entries.clear();
  assert.equal((await get(`${viewport}&category=korean`, false)).source, "miss");
});

test("실행 컨텍스트가 없으면 채우지 않는다", async () => {
  advance(1);
  invalidatePlacesSnapshot();
  advance(1);
  await get("query=snap", false);

  assert.equal(cache.entries.size, 0);
  assert.equal((await get("query=snap", false)).source, "bypass");
});

test("다른 isolate는 콜로 사본을 쓰고, 쓰기 뒤에는 이전 사본을 다시 쓰지 않는다", async () => {
  await warm();
  const copy = new Map(cache.entries);
  resetPlacesSnapshot();
  assert.equal((await get("query=snap", false)).source, "snapshot-colo");

  invalidatePlacesSnapshot();
  // 쓰기 전에 만든 사본은 되살아나지 않는다.
  assert.equal((await get("query=snap", false)).source, "bypass");

  // 새 사본(다른 isolate가 채운 것)은 받아들인다.
  advance(1);

  for (const [key, entry] of copy) {
    cache.entries.set(key, {
      body: entry.body,
      headers: entry.headers.map(([name, value]) =>
        name === "x-altteulmap-loaded-at" ? [name, String(Date.now())] : [name, value],
      ),
    });
  }

  advance(1);
  assert.equal((await get("query=snap", false)).source, "snapshot-colo");
});

test("스냅샷으로 만든 응답은 엣지 캐시에 데이터 시각으로 담는다", async () => {
  const viewport = "minLat=37.5&maxLat=37.6&minLng=126.9&maxLng=127.1&zoom=12";

  await warm();
  advance(100);
  const before = Date.now();
  assert.equal((await get(viewport, false)).source, "snapshot");
  const stored = cache.entries.get(`http://127.0.0.1/api/places/map?${viewport}`);
  const cachedAt = Number(new Headers(stored?.headers).get("x-altteulmap-cached-at"));

  assert.ok(before - cachedAt >= 99_000);
});

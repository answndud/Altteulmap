/**
 * 활성 장소의 공개 컬럼 전체를 isolate 메모리에 두고, caches.default로 같은 콜로의 isolate끼리 나눠 쓴다.
 * 쓸 수 있는 스냅샷이 없으면 null을 돌려주고, 호출자는 기존 SQL을 실행한다.
 * 요청은 다른 요청이 만든 promise를 기다리지 않는다(Workers I/O 규칙). 공유하는 것은 완성된 값뿐이다.
 */
import { withWorkerDatabaseConnection, type WorkerDatabaseBindings } from "@/worker/db";
import type { DatabasePlaceRow } from "@/worker/places/places-read-types";

export const SNAPSHOT_MAX_PLACES = 5_000;
/** 뷰포트 응답의 기존 최대 지연(엣지 신선 60초 + stale 180초)을 넘지 않는다. */
export const SNAPSHOT_VIEWPORT_MAX_AGE_MS = 240_000;
/** 검색은 원래 지연이 없었다. 스냅샷으로 답하면 최대 이만큼 늦게 반영된다. */
export const SNAPSHOT_SEARCH_MAX_AGE_MS = 60_000;
const REFILL_AFTER_MS = 45_000;
const TOO_LARGE_RETRY_MS = 600_000;
// 채우던 요청이 취소돼 finally가 실행되지 않아도 다음 채우기가 막히지 않게 한다.
const FILL_FLAG_TTL_MS = 15_000;
// 채우기가 실패하면(시간 초과 등) 요청마다 같은 큰 읽기를 다시 시도하지 않는다.
const FILL_RETRY_AFTER_MS = 60_000;
const LOADED_AT_HEADER = "X-Altteulmap-Loaded-At";

export type SnapshotRequest = {
  origin: string;
  /** 실행 컨텍스트가 없으면 채우지 않는다. */
  context: { waitUntil(promise: Promise<unknown>): void } | null;
};

// rows가 null이면 상한을 넘어 스냅샷을 쓰지 않는다는 표시다.
type Snapshot = { loadedAt: number; rows: DatabasePlaceRow[] | null };

let memory: Snapshot | null = null;
let invalidatedAt = 0;
let fillStartedAt = 0;
let fillFailedAt = 0;

export function invalidatePlacesSnapshot() {
  // 상한 초과 표시는 남긴다. 쓰기마다 상한 + 1행을 다시 읽지 않기 위해서다.
  if (memory?.rows) {
    memory = null;
  }

  invalidatedAt = Date.now();
}

/** 새 isolate와 같은 상태로 되돌린다. 테스트와 측정에서 쓴다. */
export function resetPlacesSnapshot() {
  memory = null;
  invalidatedAt = 0;
  fillStartedAt = 0;
  fillFailedAt = 0;
}

function isUsable(snapshot: Snapshot | null, maxAgeMs: number): snapshot is Snapshot {
  if (!snapshot) {
    return false;
  }

  const age = Date.now() - snapshot.loadedAt;

  return snapshot.rows
    ? snapshot.loadedAt > invalidatedAt && age <= maxAgeMs
    : age <= TOO_LARGE_RETRY_MS;
}

function adopt(snapshot: Snapshot) {
  if (snapshot.loadedAt > invalidatedAt && snapshot.loadedAt > (memory?.loadedAt ?? 0)) {
    memory = snapshot;
    return true;
  }

  return false;
}

function getColoCache() {
  return typeof caches === "undefined"
    ? undefined
    : (caches as CacheStorage & { default?: Cache }).default;
}

// 행 모양이 바뀌면 버전을 올린다. 배포 직후 이전 형식의 사본을 읽지 않기 위해서다.
const coloKey = (origin: string) => new Request(`${origin}/__cache/places-snapshot-v1`);

async function adoptColoCopy(origin: string) {
  try {
    const cached = await getColoCache()?.match(coloKey(origin));
    const loadedAt = Number(cached?.headers.get(LOADED_AT_HEADER));

    // 더 새 것이 아니면 본문을 파싱하지 않는다.
    if (!cached || !(loadedAt > Math.max(invalidatedAt, memory?.loadedAt ?? 0))) {
      return false;
    }

    return adopt({ loadedAt, rows: (await cached.json()) as DatabasePlaceRow[] | null });
  } catch (error) {
    console.warn("Failed to read the places snapshot from the colo cache.", error);
    return false;
  }
}

async function putColoCopy(origin: string, { loadedAt, rows }: Snapshot) {
  const maxAge = (rows ? SNAPSHOT_VIEWPORT_MAX_AGE_MS : TOO_LARGE_RETRY_MS) / 1000;

  await getColoCache()?.put(
    coloKey(origin),
    new Response(JSON.stringify(rows), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${maxAge}`,
        [LOADED_AT_HEADER]: String(loadedAt),
      },
    }),
  );
}

function scheduleFill(
  env: WorkerDatabaseBindings,
  { origin, context }: SnapshotRequest,
  load: () => Promise<DatabasePlaceRow[]>,
) {
  const startedAt = Date.now();

  if (
    !context ||
    startedAt - fillStartedAt < FILL_FLAG_TTL_MS ||
    startedAt - fillFailedAt < FILL_RETRY_AFTER_MS
  ) {
    return;
  }

  fillStartedAt = startedAt;
  context.waitUntil(
    (async () => {
      try {
        // 다른 isolate가 이미 새로 채웠으면 DB에 가지 않는다.
        if ((await adoptColoCopy(origin)) && isUsable(memory, REFILL_AFTER_MS)) {
          return;
        }

        // 나이는 쿼리를 보내기 전 시각부터 센다.
        const loadedAt = Date.now();
        // 응답 뒤에도 도는 작업이라 요청의 연결이 아닌 자기 연결 범위를 쓴다.
        const rows = await withWorkerDatabaseConnection(env, load);
        const snapshot = {
          loadedAt,
          rows: rows.length > SNAPSHOT_MAX_PLACES ? null : rows,
        };

        if (adopt(snapshot)) {
          await putColoCopy(origin, snapshot);
        }
      } catch (error) {
        fillFailedAt = Date.now();
        console.warn("Failed to fill the places snapshot.", error);
      } finally {
        if (fillStartedAt === startedAt) {
          fillStartedAt = 0;
        }
      }
    })(),
  );
}

/** `load`는 상한 + 1행까지만 읽어야 한다. */
export async function getPlacesSnapshot(
  env: WorkerDatabaseBindings,
  request: SnapshotRequest,
  maxAgeMs: number,
  load: () => Promise<DatabasePlaceRow[]>,
) {
  let from: "snapshot" | "snapshot-colo" = "snapshot";

  if (!isUsable(memory, maxAgeMs) && (await adoptColoCopy(request.origin))) {
    from = "snapshot-colo";
  }

  const current = memory;

  if (!isUsable(current, REFILL_AFTER_MS)) {
    scheduleFill(env, request, load);
  }

  return isUsable(current, maxAgeMs) && current.rows
    ? { rows: current.rows, loadedAt: current.loadedAt, from }
    : null;
}

import type { CommentCursor } from "@/features/places/comment-page-schema";
import { listDatabasePlaceComments } from "@/worker/places/place-comments-read-repository";
import {
  assertWorkerDatabaseReadEnabled,
  isWorkerDatabaseEnabled,
  isWorkerMockDataEnabled,
  WorkerDatabaseUnavailableError,
  type WorkerDatabaseBindings,
  withWorkerDatabaseReadTimeout,
} from "@/worker/db";
import { describeErrorForLog } from "@/worker/http/errors";
import { getDatabasePlaceDetail } from "@/worker/places/places-read-detail-repository";
import { listDatabaseMapPlaces } from "@/worker/places/places-read-map-repository";
import {
  getMockPlaceDetail,
  listMockMapPlaces,
} from "@/worker/places/places-read-mock";
import type {
  PlaceQuery,
  WorkerPlaceViewer,
} from "@/worker/places/places-read-types";

/** DB가 있으면 읽기 시간 제한 안에서 load를, mock 모드면 mock을 쓴다. 실패는 화면용 문구의 DB 불가 오류다. */
async function readFromDatabase<T>(
  env: WorkerDatabaseBindings,
  { label, subject, failure }: { label: string; subject: string; failure: string },
  mock: () => T | Promise<T>,
  load: () => Promise<T>,
) {
  if (!isWorkerDatabaseEnabled(env)) {
    if (isWorkerMockDataEnabled(env)) {
      return mock();
    }

    assertWorkerDatabaseReadEnabled(env, label);
  }

  try {
    return await withWorkerDatabaseReadTimeout(env, label, load);
  } catch (error) {
    console.error(`Failed to load worker ${subject} from database.`, describeErrorForLog(error));
    throw new WorkerDatabaseUnavailableError(failure);
  }
}

export function listWorkerMapPlaces(env: WorkerDatabaseBindings, query: PlaceQuery = {}) {
  return readFromDatabase(
    env,
    { label: "listWorkerMapPlaces", subject: "map places", failure: "지도 장소 목록을 운영 DB에서 불러오지 못했습니다." },
    () => listMockMapPlaces(query),
    () => listDatabaseMapPlaces(env, query),
  );
}

export function getWorkerPlaceDetail(
  env: WorkerDatabaseBindings,
  slug: string,
  viewer: WorkerPlaceViewer,
) {
  return readFromDatabase(
    env,
    { label: "getWorkerPlaceDetail", subject: "place detail", failure: "장소 상세 정보를 운영 DB에서 불러오지 못했습니다." },
    () => getMockPlaceDetail(slug, viewer),
    () => getDatabasePlaceDetail(env, slug, viewer),
  );
}

export function listWorkerPlaceComments(
  env: WorkerDatabaseBindings,
  slug: string,
  cursor: CommentCursor | undefined,
  viewer: WorkerPlaceViewer,
) {
  return readFromDatabase<{
    page: Awaited<ReturnType<typeof listDatabasePlaceComments>> | { items: never[]; nextCursor: null };
    source: "database" | "mock";
  }>(
    env,
    { label: "listWorkerPlaceComments", subject: "place comments", failure: "코멘트를 운영 DB에서 불러오지 못했습니다." },
    // mock 상세는 코멘트를 전부 담으므로 다음 페이지가 없다.
    () => ({ page: { items: [], nextCursor: null }, source: "mock" }),
    async () => ({ page: await listDatabasePlaceComments(env, slug, cursor, viewer), source: "database" }),
  );
}

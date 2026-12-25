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
export type { WorkerPlaceViewer } from "@/worker/places/places-read-types";

export async function listWorkerMapPlaces(
  env: WorkerDatabaseBindings,
  query: PlaceQuery = {},
) {
  if (!isWorkerDatabaseEnabled(env)) {
    if (isWorkerMockDataEnabled(env)) {
      return listMockMapPlaces(query);
    }

    assertWorkerDatabaseReadEnabled(env, "listWorkerMapPlaces");
  }

  try {
    return await withWorkerDatabaseReadTimeout(env, "listWorkerMapPlaces", () =>
      listDatabaseMapPlaces(env, query),
    );
  } catch (error) {
    console.error(
      "Failed to load worker map places from database.",
      describeErrorForLog(error),
    );
    throw new WorkerDatabaseUnavailableError(
      "지도 장소 목록을 운영 DB에서 불러오지 못했습니다.",
    );
  }
}

export async function getWorkerPlaceDetail(
  env: WorkerDatabaseBindings,
  slug: string,
  viewer: WorkerPlaceViewer,
) {
  if (!isWorkerDatabaseEnabled(env)) {
    if (isWorkerMockDataEnabled(env)) {
      return getMockPlaceDetail(slug, viewer);
    }

    assertWorkerDatabaseReadEnabled(env, "getWorkerPlaceDetail");
  }

  try {
    return await withWorkerDatabaseReadTimeout(env, "getWorkerPlaceDetail", () =>
      getDatabasePlaceDetail(env, slug, viewer),
    );
  } catch (error) {
    console.error(
      "Failed to load worker place detail from database.",
      describeErrorForLog(error),
    );
    throw new WorkerDatabaseUnavailableError(
      "장소 상세 정보를 운영 DB에서 불러오지 못했습니다.",
    );
  }
}

export async function listWorkerPlaceComments(
  env: WorkerDatabaseBindings,
  slug: string,
  cursor: CommentCursor | undefined,
  viewer: WorkerPlaceViewer,
) {
  if (!isWorkerDatabaseEnabled(env)) {
    if (isWorkerMockDataEnabled(env)) {
      // mock 상세는 코멘트를 전부 담으므로 다음 페이지가 없다.
      return { page: { items: [], nextCursor: null }, source: "mock" as const };
    }

    assertWorkerDatabaseReadEnabled(env, "listWorkerPlaceComments");
  }

  try {
    const page = await withWorkerDatabaseReadTimeout(env, "listWorkerPlaceComments", () =>
      listDatabasePlaceComments(env, slug, cursor, viewer),
    );

    return { page, source: "database" as const };
  } catch (error) {
    console.error(
      "Failed to load worker place comments from database.",
      describeErrorForLog(error),
    );
    throw new WorkerDatabaseUnavailableError(
      "코멘트를 운영 DB에서 불러오지 못했습니다.",
    );
  }
}

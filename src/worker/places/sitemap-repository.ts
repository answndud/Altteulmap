import { desc, eq } from "drizzle-orm";

import { places } from "@/db/schema";
import {
  assertWorkerDatabaseReadEnabled,
  getWorkerDb,
  isWorkerDatabaseConnectivityError,
  withExistingOrNewWorkerDatabaseConnection,
  type WorkerDatabaseBindings,
  WorkerDatabaseUnavailableError,
} from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";

// sitemap 규격의 파일당 상한(50,000)에서 정적 경로 몫을 남긴다.
const SITEMAP_PLACE_LIMIT = 49_000;

export async function listSitemapPlaces(env: WorkerDatabaseBindings) {
  try {
    return await withExistingOrNewWorkerDatabaseConnection(env, async () => {
      assertWorkerDatabaseReadEnabled(env, "listSitemapPlaces");

      return getWorkerDb(env)
        .select({ slug: places.slug, updatedAt: places.updatedAt })
        .from(places)
        .where(eq(places.status, "active"))
        .orderBy(desc(places.updatedAt))
        .limit(SITEMAP_PLACE_LIMIT);
    });
  } catch (error) {
    if (
      error instanceof WorkerDatabaseUnavailableError ||
      isWorkerDatabaseConnectivityError(error)
    ) {
      throw new DomainError("DATABASE_UNAVAILABLE", "사이트맵을 지금 만들 수 없습니다.");
    }

    throw error;
  }
}

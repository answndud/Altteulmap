import {
  isWorkerDatabaseEnabled,
  isWorkerMockDataEnabled,
  type WorkerDatabaseBindings,
  withExistingOrNewWorkerDatabaseConnection,
} from "@/worker/db";
import { DomainError } from "@/worker/http/api-error";
import { describeErrorForLog } from "@/worker/http/errors";

/**
 * 저장소 구현 선택(DB / mock / 미설정)을 서비스 조립 지점 한 곳으로 모은다.
 * 라우트는 이 분기를 모르고, 설정이 없으면 DATABASE_UNAVAILABLE DomainError가 던져진다.
 */
export function selectBackend<T>(
  env: WorkerDatabaseBindings,
  backends: { database: () => T; mock: () => T },
  unavailableMessage: string,
): T {
  if (isWorkerDatabaseEnabled(env)) {
    return backends.database();
  }

  if (isWorkerMockDataEnabled(env)) {
    return backends.mock();
  }

  throw new DomainError("DATABASE_UNAVAILABLE", unavailableMessage);
}

/** DB 장애는 503 DomainError로, 의도된 도메인 실패(404·409)는 그대로 전달한다. */
export async function inDatabase<T>(
  env: WorkerDatabaseBindings,
  label: string,
  load: () => Promise<T>,
  failureSuffix = "에 실패했습니다.",
) {
  try {
    return await withExistingOrNewWorkerDatabaseConnection(env, load);
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }

    console.error(`Failed to ${label}.`, describeErrorForLog(error));
    throw new DomainError("DATABASE_UNAVAILABLE", `${label}${failureSuffix}`);
  }
}

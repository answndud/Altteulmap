import { drizzle } from "drizzle-orm/postgres-js";
import { AsyncLocalStorage } from "node:async_hooks";
import postgres from "postgres";

import * as schema from "@/db/schema";
import { describeErrorForLog } from "@/worker/http/errors";

export type WorkerDatabaseBindings = {
  DATABASE_URL?: string;
  HYPERDRIVE?: {
    connectionString?: string;
  };
  USE_MOCK_DATA?: string;
};

// 차단기: 연결 장애가 연속 3회면 잠깐 열고, 이후 요청 하나만 탐침으로 보낸다.
const BREAKER_FAILURE_THRESHOLD = 3;
const BREAKER_OPEN_MS = 1_500;
// 탐침 요청이 결과 없이 멈춰도 다음 탐침이 나갈 수 있게 한다.
const BREAKER_PROBE_TTL_MS = 10_000;
const DATABASE_READ_TIMEOUT_MS = 5_000;
const DATABASE_STATEMENT_TIMEOUT_MS = 4_500;
const DATABASE_LOCK_TIMEOUT_MS = 2_000;
const DATABASE_IDLE_TRANSACTION_TIMEOUT_MS = 5_000;
const DATABASE_CONNECT_TIMEOUT_SECONDS = 5;
const DATABASE_MAX_LIFETIME_SECONDS = 60;

function createPostgresClient(databaseUrl: string) {
  return postgres(databaseUrl, {
    max: 1,
    prepare: false,
    // 새 연결마다 타입 조회 쿼리를 보내지 않는다(원격 DB에서는 그 왕복이 곧 지연이다). 이 앱은 DB 배열 타입을 쓰지 않는다.
    fetch_types: false,
    idle_timeout: 5,
    connect_timeout: DATABASE_CONNECT_TIMEOUT_SECONDS,
    max_lifetime: DATABASE_MAX_LIFETIME_SECONDS,
    connection: {
      application_name: "altteulmap-worker",
      statement_timeout: DATABASE_STATEMENT_TIMEOUT_MS,
      lock_timeout: DATABASE_LOCK_TIMEOUT_MS,
      idle_in_transaction_session_timeout: DATABASE_IDLE_TRANSACTION_TIMEOUT_MS,
    },
  });
}

function createDb(client: ReturnType<typeof createPostgresClient>) {
  return drizzle(client, { schema });
}

type DatabaseState = {
  client: ReturnType<typeof createPostgresClient>;
  connectionString: string;
  db: ReturnType<typeof createDb>;
};
type DatabaseContext = {
  env: WorkerDatabaseBindings;
  state?: DatabaseState;
  // 요청 하나는 실패를 한 번만 센다.
  failed?: boolean;
};

// isolate 안의 모든 요청이 함께 쓴다.
const breaker = {
  failures: 0,
  openUntil: 0,
  probe: null as DatabaseContext | null,
  probeStartedAt: 0,
};
const workerDatabaseStorage = new AsyncLocalStorage<DatabaseContext>();

export class WorkerDatabaseUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerDatabaseUnavailableError";
  }
}

// postgres.js·Node 소켓·PostgreSQL(SQLSTATE) 코드. 오류 메시지에는 요청 파라미터가 섞이므로 메시지로 판정하지 않는다.
const CONNECTIVITY_ERROR_CODES = new Set([
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECTION_ENDED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "READ_TIMEOUT",
  "53300",
  "57P01",
  "57P02",
  "57P03",
]);
// 예외: Cloudflare 소켓의 연결 실패에는 코드가 없다. 런타임이 만든 고정 문구 전체가 일치할 때만 인정한다.
const CODELESS_SOCKET_ERROR_MESSAGES = new Set([
  "proxy request failed, cannot connect to the specified address",
  "Network connection lost.",
]);

export function isWorkerDatabaseConnectivityError(error: unknown) {
  let current = error;

  // drizzle은 원래 오류를 cause에 담아 감싼다.
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };

    if (typeof code === "string") {
      if (code.startsWith("08") || CONNECTIVITY_ERROR_CODES.has(code)) {
        return true;
      }
    } else if (typeof message === "string" && CODELESS_SOCKET_ERROR_MESSAGES.has(message)) {
      return true;
    }

    current = cause;
  }

  return false;
}

export function resetWorkerDatabaseBreaker() {
  breaker.failures = 0;
  breaker.openUntil = 0;
  breaker.probe = null;
}

function recordDatabaseFailure(context: DatabaseContext | undefined) {
  if (context?.failed) {
    return;
  }

  if (context) {
    context.failed = true;
  }

  breaker.failures += 1;
  breaker.probe = null;

  if (breaker.failures >= BREAKER_FAILURE_THRESHOLD) {
    breaker.openUntil = Date.now() + BREAKER_OPEN_MS;
  }
}

function recordDatabaseQueryError(context: DatabaseContext | undefined, error: unknown) {
  if (isWorkerDatabaseConnectivityError(error)) {
    recordDatabaseFailure(context);
    return;
  }

  // SQL·입력 오류는 DB가 응답했다는 뜻이다. 문장 시간 초과(57014)는 성공으로도 실패로도 세지 않는다.
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };

  if (name === "PostgresError" && code !== "57014") {
    resetWorkerDatabaseBreaker();
  }
}

type SettleableQuery = {
  resolve(value: unknown): void;
  reject(error: unknown): void;
};

/** 읽기·쓰기·인증이 모두 지나는 drizzle의 `client.unsafe` 결과를 한곳에서 관찰한다. */
function observeQueryOutcomes(
  client: ReturnType<typeof createPostgresClient>,
  context: DatabaseContext,
) {
  const unsafe = client.unsafe.bind(client);

  client.unsafe = ((...args: Parameters<typeof unsafe>) => {
    const query = unsafe(...args);
    // then()을 붙이면 쿼리가 바로 실행되므로, postgres.js Query의 resolve/reject를 감싼다.
    const settleable = query as unknown as SettleableQuery;
    const { resolve, reject } = settleable;

    settleable.resolve = (value) => {
      resetWorkerDatabaseBreaker();
      resolve(value);
    };
    settleable.reject = (error) => {
      recordDatabaseQueryError(context, error);
      reject(error);
    };

    return query;
  }) as typeof client.unsafe;
}

function getWorkerDatabaseConnection(env: WorkerDatabaseBindings) {
  const hyperdriveConnectionString = env.HYPERDRIVE?.connectionString?.trim();

  if (hyperdriveConnectionString) {
    return {
      connectionString: hyperdriveConnectionString,
      source: "hyperdrive" as const,
    };
  }

  const databaseUrl = env.DATABASE_URL?.trim();

  if (databaseUrl) {
    return {
      connectionString: databaseUrl,
      source: "database-url" as const,
    };
  }

  return null;
}

export function getWorkerDatabaseConnectionSource(env: WorkerDatabaseBindings) {
  return getWorkerDatabaseConnection(env)?.source ?? "missing";
}

function createDbState(connectionString: string, context: DatabaseContext): DatabaseState {
  const client = createPostgresClient(connectionString);
  observeQueryOutcomes(client, context);

  return {
    client,
    connectionString,
    db: createDb(client),
  };
}

function isDatabaseTemporarilyUnavailable() {
  if (breaker.failures < BREAKER_FAILURE_THRESHOLD) {
    return false;
  }

  if (breaker.probe && Date.now() - breaker.probeStartedAt < BREAKER_PROBE_TTL_MS) {
    return breaker.probe !== workerDatabaseStorage.getStore();
  }

  return Date.now() < breaker.openUntil;
}

export function isWorkerDatabaseEnabled(env: WorkerDatabaseBindings) {
  return (
    env.USE_MOCK_DATA !== "true" &&
    Boolean(getWorkerDatabaseConnection(env)) &&
    !isDatabaseTemporarilyUnavailable()
  );
}

export function isWorkerMockDataEnabled(env: WorkerDatabaseBindings) {
  return env.USE_MOCK_DATA === "true";
}

export function assertWorkerDatabaseReadEnabled(
  env: WorkerDatabaseBindings,
  label: string,
) {
  if (isWorkerMockDataEnabled(env)) {
    return;
  }

  if (!getWorkerDatabaseConnection(env)) {
    throw new WorkerDatabaseUnavailableError(
      `${label} requires HYPERDRIVE or DATABASE_URL when USE_MOCK_DATA is not true.`,
    );
  }

  if (isDatabaseTemporarilyUnavailable()) {
    throw new WorkerDatabaseUnavailableError(
      `${label} database is temporarily unavailable after a recent failure.`,
    );
  }
}

async function closeDatabaseState(state: DatabaseState | undefined) {
  if (!state) {
    return;
  }

  await state.client.end({ timeout: 1 }).catch((error: unknown) => {
    console.warn("Failed to close stale worker database connection.", describeErrorForLog(error));
  });
}

export async function closeWorkerDatabaseConnection() {
  const context = workerDatabaseStorage.getStore();

  if (!context?.state) {
    return;
  }

  const state = context.state;
  context.state = undefined;
  await closeDatabaseState(state);
}

/** 연결 장애 1회를 기록하고 이 요청의 연결을 버린다. */
export function markWorkerDatabaseUnavailable() {
  recordDatabaseFailure(workerDatabaseStorage.getStore());
  void closeWorkerDatabaseConnection();
}

export function getWorkerDb(env: WorkerDatabaseBindings) {
  const connection = getWorkerDatabaseConnection(env);

  if (!isWorkerDatabaseEnabled(env) || !connection) {
    throw new Error(
      "Database access is disabled. Set USE_MOCK_DATA=false and configure HYPERDRIVE or DATABASE_URL to enable it.",
    );
  }

  const context = workerDatabaseStorage.getStore();

  if (!context) {
    throw new Error(
      "Worker database access must run inside withWorkerDatabaseConnection.",
    );
  }

  // 열림 시간이 지난 뒤 DB를 처음 쓰는 요청이 탐침이 된다.
  if (breaker.failures >= BREAKER_FAILURE_THRESHOLD && breaker.probe !== context) {
    breaker.probe = context;
    breaker.probeStartedAt = Date.now();
  }

  const existing = context.state;

  if (existing?.connectionString === connection.connectionString) {
    return existing.db;
  }

  if (existing) {
    context.state = undefined;
    void closeDatabaseState(existing);
  }

  const state = createDbState(connection.connectionString, context);
  context.state = state;

  return state.db;
}

export async function withWorkerDatabaseConnection<T>(
  env: WorkerDatabaseBindings,
  load: () => Promise<T>,
) {
  const context: DatabaseContext = { env };

  return workerDatabaseStorage.run(context, async () => {
    try {
      return await load();
    } finally {
      const state = context.state;
      context.state = undefined;

      if (breaker.probe === context) {
        breaker.probe = null;
      }

      await closeDatabaseState(state);
    }
  });
}

/** 이미 연결 context 안이면 그 연결을 재사용하고, 아니면 새로 열고 닫는다. */
export async function withExistingOrNewWorkerDatabaseConnection<T>(
  env: WorkerDatabaseBindings,
  load: () => Promise<T>,
) {
  return workerDatabaseStorage.getStore()
    ? load()
    : withWorkerDatabaseConnection(env, load);
}

export async function withWorkerDatabaseReadTimeout<T>(
  env: WorkerDatabaseBindings,
  label: string,
  load: () => Promise<T>,
) {
  return withExistingOrNewWorkerDatabaseConnection(env, async () => {
    let timedOut = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const operation = load();

    void operation.catch((error) => {
      if (timedOut) {
        console.error(`${label} rejected after the read timeout elapsed.`, describeErrorForLog(error));
      }
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        // 응답 없는 DB는 쿼리 오류를 내지 않으므로 여기서 실패로 센다.
        markWorkerDatabaseUnavailable();
        reject(
          Object.assign(
            new Error(
              `${label} exceeded the ${DATABASE_READ_TIMEOUT_MS}ms database read timeout.`,
            ),
            { code: "READ_TIMEOUT" },
          ),
        );
      }, DATABASE_READ_TIMEOUT_MS);
    });

    try {
      return await Promise.race([operation, timeoutPromise]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  });
}

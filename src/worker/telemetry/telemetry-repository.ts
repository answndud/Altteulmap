import { sql } from "drizzle-orm";

import { visitActivities } from "@/db/schema";
import {
  closeWorkerDatabaseConnection,
  getWorkerDb,
  isWorkerDatabaseConnectivityError,
  isWorkerDatabaseEnabled,
  type WorkerDatabaseBindings,
} from "@/worker/db";

const VISIT_BUCKET_MS = 30 * 60 * 1000;
const VISIT_RETENTION_DAYS = 120;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

type WorkerVisitActivityScope = "public" | "admin";
type WorkerVisitEntryRef = "share";
type WorkerPlaceShareSource =
  | "detail"
  | "detail_sheet"
  | "list"
  | "trending";

type RecordWorkerVisitActivityInput = {
  actorKey: string;
  entryRef?: WorkerVisitEntryRef | null;
  entrySource?: WorkerPlaceShareSource | null;
  path: string;
  scope: WorkerVisitActivityScope;
  userId?: string | null;
  visitorId?: string | null;
};

function toKstDateString(date: Date) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function getKstDateDaysAgo(baseDate: Date, daysAgo: number) {
  const shifted = new Date(baseDate.getTime() + KST_OFFSET_MS);
  const utcMidnight = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - daysAgo,
  );

  return new Date(utcMidnight).toISOString().slice(0, 10);
}

function getVisitBucketStartedAt(date: Date) {
  return new Date(Math.floor(date.getTime() / VISIT_BUCKET_MS) * VISIT_BUCKET_MS);
}

function normalizeVisitPath(path: string) {
  const trimmed = path.trim();

  if (!trimmed.startsWith("/")) {
    return null;
  }

  const normalized = trimmed.split("?")[0]?.split("#")[0] ?? trimmed;

  if (!normalized || normalized.startsWith("/api") || normalized.startsWith("/_next")) {
    return null;
  }

  return normalized.slice(0, 160);
}

function getRouteGroup(path: string, scope: WorkerVisitActivityScope) {
  if (scope === "admin" || path === "/admin" || path.startsWith("/admin/")) {
    return "admin";
  }

  return "public";
}

/** 보관 기간(120일)이 지난 방문 행을 지운다. 요청 경로가 아니라 cron(scheduled)에서만 호출한다. */
export async function deleteExpiredVisitActivity(env: WorkerDatabaseBindings) {
  if (!isWorkerDatabaseEnabled(env)) {
    return 0;
  }

  const retentionCutoff = getKstDateDaysAgo(new Date(), VISIT_RETENTION_DAYS);
  const deleted = await getWorkerDb(env)
    .delete(visitActivities)
    .where(sql`${visitActivities.visitDate} < ${retentionCutoff}`)
    .returning({ actorKey: visitActivities.actorKey });

  return deleted.length;
}

export async function recordWorkerVisitActivity(
  env: WorkerDatabaseBindings,
  input: RecordWorkerVisitActivityInput,
) {
  if (!isWorkerDatabaseEnabled(env)) {
    return { ok: true, tracked: false, source: "mock" as const };
  }

  const normalizedPath = normalizeVisitPath(input.path);

  if (!normalizedPath) {
    return { ok: true, tracked: false, source: "database" as const };
  }

  try {
    const now = new Date();
    const db = getWorkerDb(env);
    const routeGroup = getRouteGroup(normalizedPath, input.scope);

    await db
      .insert(visitActivities)
      .values({
        actorKey: input.actorKey,
        userId: input.userId ?? null,
        visitorId: input.visitorId ?? null,
        routeGroup,
        routePath: normalizedPath,
        entryRef: input.entryRef ?? null,
        entrySource: input.entrySource ?? null,
        visitDate: toKstDateString(now),
        bucketStartedAt: getVisitBucketStartedAt(now),
        hitCount: 1,
        firstVisitedAt: now,
        lastVisitedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          visitActivities.actorKey,
          visitActivities.routeGroup,
          visitActivities.bucketStartedAt,
        ],
        set: {
          routePath: normalizedPath,
          entryRef:
            sql`coalesce(${visitActivities.entryRef}, excluded.entry_ref)`,
          entrySource:
            sql`coalesce(${visitActivities.entrySource}, excluded.entry_source)`,
          userId: input.userId ?? null,
          visitorId: input.visitorId ?? null,
          hitCount: sql`${visitActivities.hitCount} + 1`,
          lastVisitedAt: now,
        },
      });
  } catch (error) {
    // 방문 기록은 연결 장애 때문에 사용자 요청을 실패시키지 않는다.
    if (isWorkerDatabaseConnectivityError(error)) {
      return { ok: true, tracked: false, source: "database" as const };
    }

    throw error;
  } finally {
    await closeWorkerDatabaseConnection();
  }

  return {
    ok: true,
    tracked: true,
    source: "database" as const,
  };
}

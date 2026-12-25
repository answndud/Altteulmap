import { sql } from "drizzle-orm";

import type { ReportSubmissionInput } from "@/features/reports/schema";
import { DomainError } from "@/worker/http/api-error";
import { getWorkerDb, type WorkerDatabaseBindings } from "@/worker/db";
import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";

export async function createDatabaseReportSubmission(
  env: WorkerDatabaseBindings,
  input: ReportSubmissionInput,
  actor: WorkerPublicWriteActor,
) {
  // 장소가 있을 때만 저장한다. 먼 DB에서는 왕복이 곧 지연이라 조회와 저장을 한 문장으로 끝낸다.
  const [createdReport] = await getWorkerDb(env).execute<{ id: string }>(sql`
    insert into content_reports (reporter_user_id, target_type, target_id, reason_type, detail, status)
    select ${actor.user?.id ?? null}::uuid, 'place', id, ${input.reasonType}, ${input.detail}, 'open'
    from places
    where slug = ${input.placeId}
    returning id`);

  if (!createdReport) {
    throw new DomainError("NOT_FOUND", "신고할 장소를 찾지 못했습니다.");
  }

  return {
    ok: true,
    message: "신고가 접수되었습니다. 운영 검토 큐에서 바로 확인할 수 있습니다.",
    mock: false,
    source: "database" as const,
    preview: {
      id: createdReport.id,
      reasonType: input.reasonType,
      detail: input.detail,
    },
  };
}

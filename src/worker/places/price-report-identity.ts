import { createHash } from "node:crypto";

import { sql, type SQL } from "drizzle-orm";

import type { WorkerPublicWriteActor } from "@/worker/abuse/public-write-actor";

function getPriceReportActorIdentity(actor: WorkerPublicWriteActor) {
  if (actor.user?.id) {
    return `user:${actor.user.id}`;
  }

  if (actor.visitorId) {
    return `visitor:${actor.visitorId}`;
  }

  return `anonymous:${actor.key}`;
}

type ReportIdentity = {
  actor: WorkerPublicWriteActor;
  normalizedLabel: string;
  amount: number;
  unitLabel: string | null;
};

/** 키로 해시하는 JSON 배열에서 맨 앞 장소 id를 뺀 나머지. */
export function getPriceReportKeySuffix({
  actor,
  normalizedLabel,
  amount,
  unitLabel,
}: ReportIdentity) {
  return JSON.stringify([
    getPriceReportActorIdentity(actor),
    normalizedLabel,
    amount,
    unitLabel ?? "",
  ]).slice(1);
}

export function getPriceReportSubmissionKey(placeId: string, identity: ReportIdentity) {
  return createHash("sha256")
    .update(`["${placeId}",${getPriceReportKeySuffix(identity)}`)
    .digest("hex");
}

/** getPriceReportSubmissionKey와 같은 값을 SQL에서 만든다. 장소를 먼저 조회하는 왕복이 필요 없다. */
export function priceReportSubmissionKeySql(placeId: SQL, keySuffix: SQL) {
  return sql`encode(sha256(convert_to('["' || ${placeId} || '",' || ${keySuffix}, 'UTF8')), 'hex')`;
}

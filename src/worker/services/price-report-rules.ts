/**
 * 가격 제보의 순수 도메인 규칙. DB·HTTP에 의존하지 않아 단위 테스트로 경계값을 고정한다.
 */
type PriceReportStatus = "pending_review" | "accepted" | "rejected";
type VerificationStatus = "verified" | "unverified";

/** 서로 다른 제보자 N명이 같은 가격을 승인받으면 verified로 본다. */
export const VERIFICATION_REPORTER_THRESHOLD = 2;

const ALLOWED_TRANSITIONS: Record<PriceReportStatus, PriceReportStatus[]> = {
  pending_review: ["accepted", "rejected"],
  accepted: [],
  rejected: [],
};

export function canTransitionPriceReport(
  from: PriceReportStatus,
  to: PriceReportStatus,
) {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function decideVerificationStatus(
  distinctAcceptedReporters: number,
): VerificationStatus {
  return distinctAcceptedReporters >= VERIFICATION_REPORTER_THRESHOLD
    ? "verified"
    : "unverified";
}

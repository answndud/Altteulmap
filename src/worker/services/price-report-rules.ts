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

type ItemPrice = {
  amount: number;
  unitLabel: string | null;
  isActive: boolean;
  verificationStatus: VerificationStatus;
  verifiedReportCount: number;
  latestReportedAt: Date | null;
};

/** 제보를 승인한 뒤의 항목 가격. 가격의 기준일은 승인 시각이 아니라 제보 시각이다. */
export function applyApprovedReport(
  current: ItemPrice | null,
  report: { amount: number; unitLabel: string | null; createdAt: Date },
  distinctAcceptedReporters: number,
): ItemPrice {
  const verification = {
    verificationStatus: decideVerificationStatus(distinctAcceptedReporters),
    verifiedReportCount: distinctAcceptedReporters,
  };

  // 항목보다 오래된 제보는 이력으로만 남기고 현재 가격을 되돌리지 않는다.
  if (current?.latestReportedAt && current.latestReportedAt > report.createdAt) {
    // 오래된 제보라도 현재 가격과 금액이 같으면 검증 근거가 된다.
    return current.amount === report.amount ? { ...current, ...verification } : current;
  }

  return {
    amount: report.amount,
    unitLabel: report.unitLabel,
    isActive: true,
    latestReportedAt: report.createdAt,
    ...verification,
  };
}

import type { AdminReport, ModerationSuggestion } from "@/shared/admin-contracts";

export const reportStatusMap: Record<AdminReport["status"], string> = {
  open: "열림",
  reviewing: "검토 중",
  resolved: "처리 완료",
  dismissed: "기각",
};

export const moderationActionMap: Record<
  ModerationSuggestion["suggestedAction"],
  string
> = {
  approve: "승인 권장",
  review: "수동 검토",
  reject: "반려 권장",
};

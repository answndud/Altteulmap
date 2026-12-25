import type { PlacePreviewRecord } from "@/features/places/types";

export function getVerificationBadgeClassName(
  status: PlacePreviewRecord["verificationStatus"],
) {
  return status === "verified"
    ? "altteulmap-badge altteulmap-badge-success"
    : "altteulmap-badge altteulmap-badge-warning";
}

export function getVerificationLabel(
  status: PlacePreviewRecord["verificationStatus"],
) {
  return status === "verified" ? "확인됨" : "확인 전";
}

export type MapListState =
  | { status: "loading"; error: null }
  | { status: "success"; error: null }
  | { status: "error"; error: string };

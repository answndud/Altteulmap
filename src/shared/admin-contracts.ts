export type AdminSessionUser = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
};

export type AdminSession = {
  user?: AdminSessionUser;
  expires?: string;
};

export type AdminListResponse<T> = {
  items: T[];
  count: number;
  source: "database" | "mock";
  mock: boolean;
};

export type AdminReportStatusCounts = Record<AdminReport["status"], number>;

export type AdminReportListResponse = AdminListResponse<AdminReport> & {
  returnedCount: number;
  truncated: boolean;
  page: number;
  limit: number;
  /** 필터와 무관한 상태별 전체 건수. */
  statusCounts: AdminReportStatusCounts;
};

export type AdminActionResult<T> = {
  ok: boolean;
  message: string;
  source: "database" | "mock";
  item: T | null;
};

export type ModerationSuggestion = {
  suggestedAction: "approve" | "review" | "reject";
  confidence: number;
  summary: string;
  checks: string[];
  flags: string[];
};

export type PendingPlace = {
  id: string;
  name: string;
  businessName?: string;
  categorySlug: string;
  address: string;
  district: string;
  note: string;
  representativePriceAmount: number | null;
  representativePriceLabel: string;
  createdAt: string;
  latitude?: number;
  longitude?: number;
  priceItems: Array<{
    id: string;
    label: string;
    amount: number;
    unitLabel?: string;
  }>;
};

export type PendingPriceReport = {
  id: string;
  placeId: string;
  placeName: string;
  district: string;
  label: string;
  amount: number;
  unitLabel?: string;
  comment?: string;
  createdAt: string;
  existingPriceLabel?: string;
  existingPriceAmount?: number;
  existingPriceUnitLabel?: string;
  moderationSuggestion?: ModerationSuggestion;
};

export type AdminReport = {
  id: string;
  placeId: string;
  placeName: string;
  reasonType:
    | "price_error"
    | "duplicate_place"
    | "closed_or_wrong_info"
    | "promotional_content"
    | "other";
  detail: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt: string;
  moderationSuggestion?: ModerationSuggestion;
};

export type AdminPriceItem = {
  id: string;
  label: string;
  amount: number;
  unitLabel?: string;
  verificationStatus: "verified" | "unverified";
  verifiedReportCount: number;
  reportedAt: string;
  isRepresentative: boolean;
  isActive: boolean;
};

export type AdminPlacePriceDetail = {
  item: {
    id: string;
    name: string;
    district: string;
    representativePriceAmount: number | null;
    representativePriceLabel: string;
    verificationStatus: "verified" | "unverified";
    priceItems: AdminPriceItem[];
  } | null;
  source: "database" | "mock";
};

export type AdminStats = {
  source: "database" | "mock";
  generatedAt: string;
  users: {
    total: number;
    newLast7Days: number;
    recent: Array<{ id: string; nickname: string; role: string; createdAt: string }>;
  };
  sessions: { active: number };
  visits: {
    hitsToday: number;
    hitsLast7Days: number;
    visitorsToday: number;
    visitorsLast7Days: number;
    /** 최근 7일 방문자 중 서로 다른 2일 이상 방문한 비율(0~1). 방문자가 없으면 null. */
    returningRate: number | null;
  };
  shares: {
    hitsToday: number;
    bySource: Array<{ source: string; hits: number }>;
  };
  priceReports: {
    submittedLast7Days: number;
    /** 최근 7일에 처리된 제보 중 승인 비율(0~1). 처리된 제보가 없으면 null. */
    approvalRate: number | null;
  };
};

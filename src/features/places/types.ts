export type PlacePriceItem = {
  id: string;
  label: string;
  amount: number;
  unitLabel?: string;
  verificationStatus: "verified" | "unverified";
  reportedAt: string;
  sourceProvider?: string;
};

export type PlaceComment = {
  id: string;
  authorLabel: string;
  body: string;
  createdAt: string;
  canDelete?: boolean;
};

export type PlaceReactionType = "like" | "dislike";

export type PlaceHistoryEntry = {
  id: string;
  label: string;
  amount: number;
  verificationStatus: "verified" | "unverified";
  recordedAt: string;
  sourceProvider?: string;
};

export type PlaceBounds = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

export type PlaceQueryBounds = PlaceBounds;

export type PlaceSearchScope = "viewport" | "global";
export type PlaceSort = "price" | "recent";

export type PlacePreviewRecord = {
  id: string;
  name: string;
  businessName?: string;
  categorySlug: string;
  address: string;
  district: string;
  latitude: number;
  longitude: number;
  representativePriceAmount: number | null;
  representativePriceLabel: string;
  verificationStatus: "verified" | "unverified";
  lastPriceUpdatedAt: string;
  description: string;
  note: string;
  likeCount: number;
  dislikeCount: number;
  viewerReaction: PlaceReactionType | null;
  priceItems?: PlacePriceItem[];
  history?: PlaceHistoryEntry[];
  comments?: PlaceComment[];
};

export type PlaceMapPlaceMarkerRecord = PlacePreviewRecord & {
  kind: "place";
};

export type PlaceMapClusterMarkerRecord = {
  kind: "cluster";
  id: string;
  latitude: number;
  longitude: number;
  bounds: PlaceBounds;
  placeCount: number;
  /** 묶음 안 장소의 최저 대표 가격(원). 가격 정보가 있는 장소가 없으면 생략한다. */
  minPriceAmount?: number;
  previewPlaces?: PlacePreviewRecord[];
};

export type PlaceMapMarkerRecord =
  | PlaceMapPlaceMarkerRecord
  | PlaceMapClusterMarkerRecord;

export type PlaceMapMarkerMode = "place" | "cluster";

export type PlaceRecord = PlacePreviewRecord & {
  priceItems: PlacePriceItem[];
  history: PlaceHistoryEntry[];
  comments: PlaceComment[];
  /** 상세 응답의 `comments`는 최신 일부다. 전체 개수와 다음 페이지 커서. */
  commentCount?: number;
  commentsNextCursor?: string | null;
};

import type {
  PlaceBounds,
  PlaceMapClusterMarkerRecord,
  PlaceMapPlaceMarkerRecord,
  PlacePreviewRecord,
  PlaceQueryBounds,
  PlaceRecord,
  PlaceSort,
} from "@/features/places/types";

import type { SnapshotRequest } from "@/worker/places/places-snapshot";

export type DataSource = "database" | "mock";

export type WorkerPlaceViewer = {
  role: "user" | "admin" | "guest";
  userId?: string | null;
  visitorId?: string | null;
} | null;

export type PlaceQuery = {
  category?: string | null;
  /** 품목 slug(`price-catalog.ts`). 고르면 대표 가격 대신 그 품목의 가장 싼 가격이 실린다. */
  item?: string | null;
  sort?: PlaceSort;
  bounds?: PlaceQueryBounds | null;
  query?: string | null;
  skipCache?: boolean;
  zoom?: number | null;
  /** 있으면 장소 스냅샷으로 답할 수 있다. 없으면 항상 SQL이다. */
  snapshot?: SnapshotRequest;
};

export type DatabasePlaceRow = {
  internalId: string;
  slug: string;
  name: string;
  businessName: string | null;
  description: string | null;
  note: string | null;
  roadAddress: string;
  district: string;
  latitude: number | null;
  longitude: number | null;
  primaryCategorySlug: string | null;
  representativePriceAmount: number | null;
  representativePriceLabel: string | null;
  likeCount: number;
  dislikeCount: number;
  verifiedPriceItemCount: number;
  lastPriceUpdatedAt: Date | null;
};

export type WorkerMapPlacesResult = {
  /** 목록이 잘렸을 때 전체에서 고른 추천 후보. 없으면 items에서 고른다. */
  trendingPlaces?: PlacePreviewRecord[];
  items: PlacePreviewRecord[];
  mapMarkers: Array<PlaceMapPlaceMarkerRecord | PlaceMapClusterMarkerRecord>;
  markerMode: "place" | "cluster";
  bounds: PlaceBounds | null;
  count: number;
  source: DataSource;
  cacheStatus: "bypass" | "hit" | "miss" | "snapshot" | "snapshot-colo";
  /** 스냅샷으로 만든 응답의 데이터 시각. 엣지 캐시가 나이를 이어서 센다. */
  dataAsOf?: number;
};

export type WorkerPlaceDetailResult = {
  item: PlaceRecord | null;
  source: DataSource;
};

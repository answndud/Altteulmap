import type {
  PlaceBounds,
  PlaceMapClusterMarkerRecord,
  PlaceMapPlaceMarkerRecord,
  PlacePreviewRecord,
  PlaceQueryBounds,
  PlaceRecord,
  PlaceSort,
} from "@/features/places/types";

export type DataSource = "database" | "mock";

export type WorkerPlaceViewer = {
  role: "user" | "admin" | "guest";
  userId?: string | null;
  visitorId?: string | null;
} | null;

export type PlaceQuery = {
  category?: string | null;
  sort?: PlaceSort;
  bounds?: PlaceQueryBounds | null;
  query?: string | null;
  skipCache?: boolean;
  zoom?: number | null;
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
  cacheStatus: "bypass" | "hit" | "miss";
};

export type WorkerPlaceDetailResult = {
  item: PlaceRecord | null;
  source: DataSource;
};

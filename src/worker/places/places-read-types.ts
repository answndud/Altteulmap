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
  /** 품목 slug(`price-catalog.ts`). 고르면 대표 가격 대신 그 품목의 가장 싼 가격이 실린다. */
  item?: string | null;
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

import {
  and,
  eq,
  gte,
  ilike,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { places } from "@/db/schema";
import {
  buildMapPreviewCacheKey,
  getCachedMapPreviewResult,
  setCachedMapPreviewResult,
} from "@/features/places/map-preview-cache";
import {
  comparePriceDifference,
  getPriceDifference,
  getPriceGroup,
  PRICE_GROUPS,
  PRICE_LABEL_EXCLUDE_PATTERN,
} from "@/features/places/price-catalog";
import { deriveTrendingPlaces } from "@/features/places/trending";
import type {
  PlaceMapClusterMarkerRecord,
  PlaceQueryBounds,
  PlaceSort,
} from "@/features/places/types";
import {
  getWorkerDb,
  type WorkerDatabaseBindings,
  withWorkerDatabaseReadTimeout,
} from "@/worker/db";
import {
  sortPlacePreviewRecords,
  toPlacePreviewRecords,
} from "@/worker/places/places-read-mappers";
import {
  getBoundsFromPlaces,
  getCappedMapListItems,
  getClusterOnlyMapMarkers,
  getMapMarkerLimit,
  getMapMarkerMode,
  getPlaceOnlyMapMarkers,
  getStableClusterCellSize,
  MAP_CLUSTER_PREVIEW_PLACE_LIMIT,
  MAP_LIST_ITEM_LIMIT,
} from "@/worker/places/places-read-markers";
import type {
  DatabasePlaceRow,
  PlaceQuery,
  WorkerMapPlacesResult,
} from "@/worker/places/places-read-types";
import {
  getPlacesSnapshot,
  SNAPSHOT_MAX_PLACES,
  SNAPSHOT_SEARCH_MAX_AGE_MS,
  SNAPSHOT_VIEWPORT_MAX_AGE_MS,
  type SnapshotRequest,
} from "@/worker/places/places-snapshot";
import {
  canSearchSnapshot,
  filterSnapshotRows,
  groupSnapshotRows,
  type ViewportClusterCell,
} from "@/worker/places/places-snapshot-query";

const MAP_QUERY_ROW_LIMIT = 2_000;
// '빠른 비교' 추천 후보 수. 순서는 화면의 deriveTrendingPlaces와 같다(좋아요, 최근 갱신).
const MAP_TRENDING_LIMIT = 6;

type MapPriceSource = {
  /** FROM 절에 들어갈 테이블 식. 품목을 고르면 가게마다 그 품목의 가장 싼 가격 한 행을 붙인다. */
  from: SQL;
  amount: SQL;
  label: SQL;
};

function getMapPriceSource(item: string | null | undefined): MapPriceSource {
  const group = getPriceGroup(item);

  if (!group) {
    return {
      from: sql`places`,
      amount: sql`places.representative_price_amount`,
      label: sql`places.representative_price_label`,
    };
  }

  const pattern = group.items.map((groupItem) => groupItem.pattern).join("|");

  return {
    from: sql`places join lateral (
      select i.amount, i.label
        from price_items i
       where i.place_id = places.id and i.is_active and i.amount > 0
         and i.label ~ ${pattern} and i.label !~ ${PRICE_LABEL_EXCLUDE_PATTERN}
       order by i.amount, i.label
       limit 1
    ) matched_price on true`,
    amount: sql`matched_price.amount`,
    label: sql`matched_price.label`,
  };
}

function getMapPlaceColumns(source: MapPriceSource) {
  return sql`
    places.id as "internalId", places.slug, places.name, places.business_name as "businessName",
    places.description, places.note, places.road_address as "roadAddress", places.district,
    places.latitude, places.longitude, places.primary_category_slug as "primaryCategorySlug",
    ${source.amount} as "representativePriceAmount",
    ${source.label} as "representativePriceLabel",
    places.like_count as "likeCount", places.dislike_count as "dislikeCount",
    places.verified_price_item_count as "verifiedPriceItemCount",
    places.last_price_updated_at as "lastPriceUpdatedAt"`;
}

function getDatabaseMapPlaceWhereClause({
  category,
  bounds,
  normalizedQuery,
}: {
  category?: string | null;
  bounds?: PlaceQueryBounds | null;
  normalizedQuery?: string | null;
}) {
  const conditions: SQL[] = [
    eq(places.status, "active"),
    isNotNull(places.latitude),
    isNotNull(places.longitude),
  ];

  if (category) {
    conditions.push(eq(places.primaryCategorySlug, category));
  }

  if (normalizedQuery) {
    const queryPattern = `%${normalizedQuery}%`;
    const queryClause = or(
      ilike(places.name, queryPattern),
      ilike(places.businessName, queryPattern),
      ilike(places.roadAddress, queryPattern),
      ilike(places.district, queryPattern),
      ilike(places.representativePriceLabel, queryPattern),
      ilike(places.description, queryPattern),
      ilike(places.note, queryPattern),
    );

    if (queryClause) {
      conditions.push(queryClause);
    }
  }

  if (bounds) {
    conditions.push(gte(places.latitude, bounds.minLat));
    conditions.push(lte(places.latitude, bounds.maxLat));
    conditions.push(gte(places.longitude, bounds.minLng));
    conditions.push(lte(places.longitude, bounds.maxLng));
  }

  return and(...conditions);
}

/**
 * `price-catalog.ts`의 comparePlacesByValue와 같은 기준으로 DB에서 정렬한다.
 * id까지 정해야 동률의 순서가 고정되고, 스냅샷과 SQL의 결과가 같아진다.
 */
function getDatabaseMapPlaceOrder(sort: PlaceSort, source: MapPriceSource) {
  if (sort === "recent") {
    return sql`places.last_price_updated_at desc, places.updated_at desc`;
  }

  const amount = sql`nullif(${source.amount}, 0)`;

  if (sort === "price") {
    return sql`${amount} asc nulls last, places.updated_at desc, places.id`;
  }

  const normalAmountCases = sql.join(
    PRICE_GROUPS.flatMap((group) => group.items).map(
      (item) =>
        sql`when ${source.label} ~ ${item.pattern} then ${item.normalAmount}::int`,
    ),
    sql` `,
  );

  return sql`
    ${amount} - case
      when ${source.label} ~ ${PRICE_LABEL_EXCLUDE_PATTERN} then null
      ${normalAmountCases}
    end asc nulls last, ${amount} asc nulls last, places.updated_at desc, places.id`;
}

type ViewportRows =
  | { kind: "place"; rows: DatabasePlaceRow[]; total: number }
  | {
      kind: "cluster";
      rows: DatabasePlaceRow[];
      cells: ViewportClusterCell[];
      trendingRows: DatabasePlaceRow[];
      previewRows: Array<DatabasePlaceRow & { cellKey: string }>;
      total: number;
    };

function comparePreviewRows(left: DatabasePlaceRow, right: DatabasePlaceRow) {
  return (
    Number(left.latitude) - Number(right.latitude) ||
    Number(left.longitude) - Number(right.longitude) ||
    left.internalId.localeCompare(right.internalId)
  );
}

const toTime = (value: Date | string | null) => (value ? new Date(value).getTime() : -Infinity);

/** SQL의 trending 갈래와 같은 순서. */
function compareTrendingRows(left: DatabasePlaceRow, right: DatabasePlaceRow) {
  const leftTime = toTime(left.lastPriceUpdatedAt);
  const rightTime = toTime(right.lastPriceUpdatedAt);

  return (
    right.likeCount - left.likeCount ||
    (leftTime === rightTime ? 0 : rightTime - leftTime) ||
    (left.internalId < right.internalId ? -1 : 1)
  );
}

/** 전체를 정렬하지 않고 한 번만 훑는다. 4,500곳 정렬은 요청마다 CPU를 약 17ms 쓴다. */
function pickTrendingRows(rows: DatabasePlaceRow[]) {
  const picked: DatabasePlaceRow[] = [];

  for (const row of rows) {
    let index = picked.length;

    while (index > 0 && compareTrendingRows(row, picked[index - 1]) < 0) {
      index -= 1;
    }

    if (index < MAP_TRENDING_LIMIT) {
      picked.splice(index, 0, row);
      picked.length = Math.min(picked.length, MAP_TRENDING_LIMIT);
    }
  }

  return picked;
}

/** 스냅샷에 담을 행. 지도 응답이 쓰는 공개 컬럼만 읽고, 상한을 넘었는지 알 수 있게 1행을 더 읽는다. */
function loadSnapshotRows(env: WorkerDatabaseBindings) {
  // async여야 한다. drizzle 쿼리를 그대로 돌려주면 then/catch를 부를 때마다 다시 실행된다.
  return withWorkerDatabaseReadTimeout(env, "placesSnapshot", async () => {
    const source = getMapPriceSource(null);
    const result = await getWorkerDb(env).execute<DatabasePlaceRow>(sql`
      select ${getMapPlaceColumns(source)}
        from ${source.from}
       where ${getDatabaseMapPlaceWhereClause({})}
       order by ${getDatabaseMapPlaceOrder("price", source)}
       limit ${SNAPSHOT_MAX_PLACES + 1}
    `);

    return [...result];
  });
}

// 정렬은 스냅샷(행 배열)마다 한 번만 한다. 요청마다 하면 CPU를 크게 쓴다.
const rowsByValue = new WeakMap<DatabasePlaceRow[], DatabasePlaceRow[]>();

/** 스냅샷은 가격 순이므로, 보통 가격과의 차이로만 안정 정렬하면 SQL의 value 순서와 같다. */
function getRowsByValue(rows: DatabasePlaceRow[]) {
  let sorted = rowsByValue.get(rows);

  if (!sorted) {
    sorted = rows
      .map((row) => ({
        row,
        difference: getPriceDifference(
          row.representativePriceLabel ?? "",
          row.representativePriceAmount,
        ),
      }))
      .sort((left, right) => comparePriceDifference(left.difference, right.difference))
      .map(({ row }) => row);
    rowsByValue.set(rows, sorted);
  }

  return sorted;
}

async function findSnapshot(
  env: WorkerDatabaseBindings,
  request: SnapshotRequest | undefined,
  sort: PlaceSort,
  maxAgeMs: number,
) {
  if (!request || sort === "recent") {
    return null;
  }

  const snapshot = await getPlacesSnapshot(env, request, maxAgeMs, () => loadSnapshotRows(env));

  return snapshot && sort === "value"
    ? { ...snapshot, rows: getRowsByValue(snapshot.rows) }
    : snapshot;
}

/**
 * viewport 지도 조회를 쿼리 한 번으로 끝낸다. 먼 DB에서는 왕복과 전송량이 지연의 대부분이라,
 * 결과 모드에 따라 필요한 것만 DB에서 만들어 돌려준다.
 * - 전체 건수 <= markerLimit: 개별 장소 마커이므로 전체 행(작다).
 * - 그보다 많으면 클러스터 모드: 전체 행 수백 건 대신 목록용 상위 N건과 격자(cell) 집계만 보낸다.
 * 격자 키는 JS 클러스터링(getClusterOnlyMapMarkers)과 같은 floor(좌표 / 간격)이다.
 */
async function loadDatabaseViewportRows(
  env: WorkerDatabaseBindings,
  params: {
    whereClause: SQL | undefined;
    source: MapPriceSource;
    markerLimit: number;
    sort: PlaceSort;
    latSpan: number;
    lngSpan: number;
  },
): Promise<ViewportRows> {
  const db = getWorkerDb(env);
  const where = params.whereClause ?? sql`true`;
  const order = getDatabaseMapPlaceOrder(params.sort, params.source);
  const columns = getMapPlaceColumns(params.source);
  const from = params.source.from;
  const result = await db.execute<{
    kind: "top" | "cell" | "preview" | "trending";
    total: number;
    payload: Record<string, unknown>;
  }>(sql`
    with f as (select ${columns} from ${from} where ${where}),
    n as (select count(*)::int as c from f)
    -- 개별 마커 모드의 전체 행도 이 갈래라 markerLimit까지 읽는다. 동률 순서를 정렬로 고정한다.
    select 'top' as kind, n.c as total, to_jsonb(t.*) as payload
      from (
        select ${columns} from ${from} where ${where} order by ${order}
        limit ${Math.max(MAP_LIST_ITEM_LIMIT, params.markerLimit)}
      ) t, n
    union all
    select 'trending', n.c, to_jsonb(r.*)
      from (
        select * from f
        order by "likeCount" desc, "lastPriceUpdatedAt" desc nulls last, "internalId"
        limit ${MAP_TRENDING_LIMIT}
      ) r, n
      where n.c > ${params.markerLimit}
    union all
    select 'preview', n.c, to_jsonb(p.*)
      from (
        select f.*,
               floor(f.latitude / ${params.latSpan})::bigint || ':' || floor(f.longitude / ${params.lngSpan})::bigint as "cellKey",
               count(*) over (partition by floor(f.latitude / ${params.latSpan}), floor(f.longitude / ${params.lngSpan})) as "cellCount"
        from f
      ) p, n
      where n.c > ${params.markerLimit} and p."cellCount" <= ${MAP_CLUSTER_PREVIEW_PLACE_LIMIT}
    union all
    select 'cell', n.c, jsonb_build_object(
        'cellKey', c.row_idx || ':' || c.col_idx,
        'placeCount', c.cnt, 'latitude', c.avg_lat, 'longitude', c.avg_lng,
        'minLat', c.min_lat, 'maxLat', c.max_lat, 'minLng', c.min_lng, 'maxLng', c.max_lng,
        'minPriceAmount', c.min_price)
      from (
        select floor(f.latitude / ${params.latSpan})::bigint as row_idx,
               floor(f.longitude / ${params.lngSpan})::bigint as col_idx,
               count(*)::int as cnt, avg(f.latitude) as avg_lat, avg(f.longitude) as avg_lng,
               min(f.latitude) as min_lat, max(f.latitude) as max_lat,
               min(f.longitude) as min_lng, max(f.longitude) as max_lng,
               min(nullif(f."representativePriceAmount", 0)) as min_price
        from f group by 1, 2
      ) c, n
      where n.c > ${params.markerLimit}
  `);
  const rows = [...result];
  const total = Number(rows[0]?.total ?? 0);

  if (rows.some((row) => row.kind === "cell") || (total > params.markerLimit)) {
    return {
      kind: "cluster",
      total,
      rows: rows
        .filter((row) => row.kind === "top")
        .slice(0, MAP_LIST_ITEM_LIMIT)
        .map((row) => row.payload as unknown as DatabasePlaceRow),
      trendingRows: rows
        .filter((row) => row.kind === "trending")
        .map((row) => row.payload as unknown as DatabasePlaceRow),
      cells: rows
        .filter((row) => row.kind === "cell")
        .map((row) => row.payload as unknown as ViewportClusterCell),
      previewRows: rows
        .filter((row) => row.kind === "preview")
        .map((row) => row.payload as unknown as DatabasePlaceRow & { cellKey: string })
        .sort(comparePreviewRows),
    };
  }

  return {
    kind: "place",
    total,
    rows: rows
      .filter((row) => row.kind === "top")
      .map((row) => row.payload as unknown as DatabasePlaceRow),
  };
}

/** loadDatabaseViewportRows와 같은 모양을 메모리에서 만든다. */
function toViewportRows(
  matched: DatabasePlaceRow[],
  params: { markerLimit: number; latSpan: number; lngSpan: number },
): ViewportRows {
  const total = matched.length;

  if (total <= params.markerLimit) {
    return { kind: "place", total, rows: matched };
  }

  const { cells, previewRows } = groupSnapshotRows(matched, params);

  return {
    kind: "cluster",
    total,
    rows: matched.slice(0, MAP_LIST_ITEM_LIMIT),
    trendingRows: pickTrendingRows(matched),
    cells,
    previewRows: previewRows.sort(comparePreviewRows),
  };
}

function toClusterMarkers(
  cells: ViewportClusterCell[],
  previewRows: Array<DatabasePlaceRow & { cellKey: string }>,
): PlaceMapClusterMarkerRecord[] {
  // 작은 클러스터(<= MAP_CLUSTER_PREVIEW_PLACE_LIMIT)는 클릭 즉시 보여 줄 장소를 함께 싣는다.
  const previewByCell = new Map<string, DatabasePlaceRow[]>();

  for (const row of previewRows) {
    previewByCell.set(row.cellKey, [...(previewByCell.get(row.cellKey) ?? []), row]);
  }

  return [...cells]
    .sort((left, right) => left.cellKey.localeCompare(right.cellKey))
    .map((cell) => ({
      kind: "cluster" as const,
      id: `cluster:${cell.cellKey}`,
      latitude: Number(cell.latitude),
      longitude: Number(cell.longitude),
      bounds: {
        minLat: Number(cell.minLat),
        maxLat: Number(cell.maxLat),
        minLng: Number(cell.minLng),
        maxLng: Number(cell.maxLng),
      },
      placeCount: Number(cell.placeCount),
      ...(cell.minPriceAmount ? { minPriceAmount: Number(cell.minPriceAmount) } : {}),
      ...(previewByCell.has(cell.cellKey)
        ? { previewPlaces: toPlacePreviewRecords(previewByCell.get(cell.cellKey) ?? []) }
        : {}),
    }));
}

/**
 * 조건에 맞는 전체 건수를 LIMIT과 무관하게 각 행에 실어 보낸다(window count).
 * 건수 쿼리를 따로 보내면 DB 왕복이 한 번 더 늘고, 먼 DB에서는 그 한 번이 약 0.4초다.
 */
async function loadDatabaseMapPlaceRows(
  env: WorkerDatabaseBindings,
  params: {
    whereClause: SQL | undefined;
    source: MapPriceSource;
    sort: PlaceSort;
    limit: number;
  },
) {
  const result = await getWorkerDb(env).execute<
    DatabasePlaceRow & { totalCount: number }
  >(sql`
    select ${getMapPlaceColumns(params.source)}, (count(*) over ())::int as "totalCount"
      from ${params.source.from}
     where ${params.whereClause ?? sql`true`}
     order by ${getDatabaseMapPlaceOrder(params.sort, params.source)}
     limit ${params.limit}
  `);

  return [...result];
}

export async function listDatabaseMapPlaces(
  env: WorkerDatabaseBindings,
  {
    category,
    item,
    sort = "price",
    bounds,
    query,
    skipCache = false,
    zoom = null,
    snapshot: snapshotRequest,
  }: PlaceQuery = {},
): Promise<WorkerMapPlacesResult> {
  const normalizedQuery = query?.trim() || null;
  const whereClause = getDatabaseMapPlaceWhereClause({
    category,
    bounds,
    normalizedQuery,
  });
  const source = getMapPriceSource(item);

  if (bounds && !normalizedQuery) {
    const markerLimit = getMapMarkerLimit(zoom, null);
    const cacheKey = buildMapPreviewCacheKey({
      bounds,
      category,
      item,
      markerLimit,
      normalizedQuery,
      sort,
      zoom,
    });
    const cached = cacheKey && !skipCache
      ? getCachedMapPreviewResult<WorkerMapPlacesResult>(cacheKey)
      : null;

    if (cached) {
      return {
        ...cached,
        cacheStatus: "hit",
      };
    }

    const { latSpan, lngSpan } = getStableClusterCellSize(zoom, null);
    const snapshot = await findSnapshot(
      env,
      item ? undefined : snapshotRequest,
      sort,
      SNAPSHOT_VIEWPORT_MAX_AGE_MS,
    );
    const loaded = snapshot
      ? toViewportRows(filterSnapshotRows(snapshot.rows, { category, bounds }), {
          markerLimit,
          latSpan,
          lngSpan,
        })
      : await loadDatabaseViewportRows(env, {
          whereClause,
          source,
          markerLimit,
          sort,
          latSpan,
          lngSpan,
        });
    const count = loaded.total;
    let items: ReturnType<typeof toPlacePreviewRecords>;
    let mapMarkers: WorkerMapPlacesResult["mapMarkers"];
    let trendingPlaces: WorkerMapPlacesResult["trendingPlaces"];
    const markerMode = loaded.kind === "cluster" ? "cluster" : "place";

    if (loaded.kind === "cluster") {
      // 목록은 정렬 기준 앞쪽 상위 N건(DB가 이미 정렬해 보냄), 마커는 격자 집계다.
      items = toPlacePreviewRecords(loaded.rows);
      mapMarkers = toClusterMarkers(loaded.cells, loaded.previewRows);
      trendingPlaces = toPlacePreviewRecords(loaded.trendingRows);
    } else {
      const sorted = sortPlacePreviewRecords(
        toPlacePreviewRecords(loaded.rows.slice(0, MAP_QUERY_ROW_LIMIT)),
        sort,
      );

      items = getCappedMapListItems(sorted);
      mapMarkers = getPlaceOnlyMapMarkers(sorted, zoom, null);
    }

    const result = {
      items,
      trendingPlaces,
      mapMarkers,
      markerMode,
      bounds,
      count,
      source: "database",
      cacheStatus: snapshot?.from ?? "miss",
      dataAsOf: snapshot?.loadedAt,
    } satisfies WorkerMapPlacesResult;

    // 스냅샷 결과는 다시 만들기 싸고, 여기에 담으면 나이가 더해지므로 담지 않는다.
    if (!snapshot && cacheKey && !skipCache) {
      setCachedMapPreviewResult(cacheKey, result);
    }

    return result;
  }

  const found = normalizedQuery
    ? await findSnapshot(
        env,
        item ? undefined : snapshotRequest,
        sort,
        SNAPSHOT_SEARCH_MAX_AGE_MS,
      )
    : null;
  const snapshot =
    found && normalizedQuery && canSearchSnapshot(found.rows, normalizedQuery) ? found : null;
  let rows: DatabasePlaceRow[];
  let count: number;

  if (snapshot) {
    rows = filterSnapshotRows(snapshot.rows, { category, bounds, query: normalizedQuery });
    count = rows.length;
  } else {
    const loaded = await loadDatabaseMapPlaceRows(env, {
      whereClause,
      source,
      sort,
      limit: MAP_QUERY_ROW_LIMIT + 1,
    });
    rows = loaded;
    count = Number(loaded[0]?.totalCount ?? 0);
  }

  const mapped = sortPlacePreviewRecords(
    toPlacePreviewRecords(rows.slice(0, MAP_QUERY_ROW_LIMIT)),
    sort,
  );
  const resultBounds =
    mapped.length > 0 ? getBoundsFromPlaces(mapped) : bounds ?? null;
  const markerMode = getMapMarkerMode(count, zoom, normalizedQuery);
  const mapMarkers =
    markerMode === "place"
      ? getPlaceOnlyMapMarkers(mapped, zoom, normalizedQuery)
      : resultBounds
        ? getClusterOnlyMapMarkers(mapped, normalizedQuery, zoom)
        : [];

  return {
    items: getCappedMapListItems(mapped),
    // 검색 결과에는 추천을 보이지 않는다.
    trendingPlaces:
      !normalizedQuery && mapped.length > MAP_LIST_ITEM_LIMIT
        ? deriveTrendingPlaces(mapped, "")
        : undefined,
    mapMarkers,
    markerMode,
    bounds: resultBounds,
    count,
    source: "database",
    cacheStatus: snapshot?.from ?? "bypass",
    dataAsOf: snapshot?.loadedAt,
  };
}

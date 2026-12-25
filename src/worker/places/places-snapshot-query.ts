/** 스냅샷 행을 SQL과 같은 조건으로 거르고 묶는다. 행 순서는 스냅샷을 읽은 SQL의 정렬을 그대로 유지한다. */
import type { PlaceQueryBounds } from "@/features/places/types";
import { MAP_CLUSTER_PREVIEW_PLACE_LIMIT } from "@/worker/places/places-read-markers";
import type { DatabasePlaceRow } from "@/worker/places/places-read-types";

export type ViewportClusterCell = {
  cellKey: string;
  placeCount: number;
  latitude: number;
  longitude: number;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  minPriceAmount: number | null;
};

// ILIKE의 대소문자 접기는 DB 로캘을 따른다. ASCII 접기는 어느 로캘에서나 같다.
const foldAscii = (value: string) => value.replace(/[A-Z]+/g, (match) => match.toLowerCase());
// 로캘에 따라 ASCII 글자로 접히는 두 글자(İ, 켈빈 기호)
const FOLDS_TO_ASCII = /[\u0130\u212a]/;

const searchedValues = (row: DatabasePlaceRow) => [
  row.name,
  row.businessName,
  row.roadAddress,
  row.district,
  row.representativePriceLabel,
  row.description,
  row.note,
];

// 스냅샷(행 배열)마다 한 번만 훑는다.
const foldSafeRows = new WeakMap<DatabasePlaceRow[], boolean>();

function isFoldSafe(rows: DatabasePlaceRow[]) {
  let safe = foldSafeRows.get(rows);

  if (safe === undefined) {
    safe = !rows.some((row) =>
      searchedValues(row).some((value) => value && FOLDS_TO_ASCII.test(value)),
    );
    foldSafeRows.set(rows, safe);
  }

  return safe;
}

/**
 * ILIKE `%검색어%`와 결과가 같다고 말할 수 있는 검색어인지 본다. 아니면 SQL을 쓴다.
 * - `%`, `_`, `\`는 LIKE에서 특별한 뜻이 있다.
 * - ASCII가 아닌 대소문자 글자와 짝 없는 서로게이트는 DB와 다르게 다뤄질 수 있다.
 */
export function canSearchSnapshot(rows: DatabasePlaceRow[], query: string) {
  if (/[%_\\\0]|\p{Surrogate}/u.test(query)) {
    return false;
  }

  for (const char of query) {
    if (char > "\x7f" && (char.toLowerCase() !== char || char.toUpperCase() !== char)) {
      return false;
    }
  }

  return isFoldSafe(rows);
}

export function filterSnapshotRows(
  rows: DatabasePlaceRow[],
  {
    category,
    bounds,
    query,
  }: { category?: string | null; bounds?: PlaceQueryBounds | null; query?: string | null },
) {
  const needle = query ? foldAscii(query) : null;

  return rows.filter((row) => {
    const latitude = Number(row.latitude);
    const longitude = Number(row.longitude);

    return (
      (!category || row.primaryCategorySlug === category) &&
      (!bounds ||
        (latitude >= bounds.minLat &&
          latitude <= bounds.maxLat &&
          longitude >= bounds.minLng &&
          longitude <= bounds.maxLng)) &&
      (!needle || searchedValues(row).some((value) => value && foldAscii(value).includes(needle)))
    );
  });
}

/** 클러스터 모드의 격자 집계와 작은 격자의 미리보기 행. SQL의 cell, preview 갈래와 같다. */
export function groupSnapshotRows(
  rows: DatabasePlaceRow[],
  { latSpan, lngSpan }: { latSpan: number; lngSpan: number },
) {
  const buckets = new Map<string, DatabasePlaceRow[]>();

  for (const row of rows) {
    const cellKey = `${Math.floor(Number(row.latitude) / latSpan)}:${Math.floor(Number(row.longitude) / lngSpan)}`;
    const bucket = buckets.get(cellKey);

    if (bucket) {
      bucket.push(row);
    } else {
      buckets.set(cellKey, [row]);
    }
  }

  const cells: ViewportClusterCell[] = [];
  const previewRows: Array<DatabasePlaceRow & { cellKey: string }> = [];

  for (const [cellKey, bucket] of buckets) {
    const cell: ViewportClusterCell = {
      cellKey,
      placeCount: bucket.length,
      latitude: 0,
      longitude: 0,
      minLat: Infinity,
      maxLat: -Infinity,
      minLng: Infinity,
      maxLng: -Infinity,
      minPriceAmount: null,
    };

    for (const row of bucket) {
      const latitude = Number(row.latitude);
      const longitude = Number(row.longitude);
      const price = row.representativePriceAmount;

      cell.latitude += latitude / bucket.length;
      cell.longitude += longitude / bucket.length;
      cell.minLat = Math.min(cell.minLat, latitude);
      cell.maxLat = Math.max(cell.maxLat, latitude);
      cell.minLng = Math.min(cell.minLng, longitude);
      cell.maxLng = Math.max(cell.maxLng, longitude);

      if (price && (cell.minPriceAmount === null || price < cell.minPriceAmount)) {
        cell.minPriceAmount = price;
      }
    }

    cells.push(cell);

    if (bucket.length <= MAP_CLUSTER_PREVIEW_PLACE_LIMIT) {
      previewRows.push(...bucket.map((row) => ({ ...row, cellKey })));
    }
  }

  return { cells, previewRows };
}

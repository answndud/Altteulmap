import { createHash } from "node:crypto";

import { categoryOptions } from "../../src/features/categories/catalog";

const FOOD_CATEGORY_NAMES = new Set([
  "한식",
  "일식",
  "양식",
  "중식",
  "베이커리",
  "기타요식업",
]);

function stripTags(value: string) {
  return value.replace(/<[^>]*>/g, " ");
}

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');
}

export function cleanText(value: string | undefined) {
  if (!value) {
    return "";
  }

  return decodeEntities(stripTags(value))
    .replace(/\s+/g, " ")
    .trim();
}

export function parsePrice(value: string) {
  const digits = value.replace(/[^\d]/g, "");
  return digits.length > 0 ? Number(digits) : Number.NaN;
}

export function createSlug(bsshSn: string) {
  return `goodprice-${bsshSn}`;
}

export function createStableId(...parts: string[]) {
  return createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 20);
}

export function getDistrict(address: string) {
  const tokens = address.split(/\s+/).filter(Boolean);
  return tokens.slice(0, 2).join(" ");
}

export function isFoodCategory(categoryName: string) {
  return FOOD_CATEGORY_NAMES.has(categoryName);
}

export function mapCategorySlug(categoryName: string) {
  return (
    categoryOptions.find((category) => category.name === categoryName)?.slug ??
    "other-service"
  );
}

// 원본 목록은 전화번호가 없으면 "-"를 준다.
export function pickPhone(...candidates: string[]) {
  return candidates.find((value) => value && value !== "-") ?? "";
}

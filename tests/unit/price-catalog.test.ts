import assert from "node:assert/strict";
import { test } from "node:test";

import { mockPlaces } from "../../src/features/places/catalog-data";
import {
  classifyPriceLabel,
  comparePlacesByValue,
  formatPriceDifference,
  getPriceDifference,
  PRICE_GROUPS,
  PRICE_LABEL_EXCLUDE_PATTERN,
} from "../../src/features/places/price-catalog";

function getMedian(values: number[]) {
  const middle = Math.floor(values.length / 2);

  return values.length % 2 === 1
    ? values[middle]
    : ((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2;
}

test("보통 가격과 분포는 원본 자료로 다시 계산한 값과 같다", () => {
  const exclude = new RegExp(PRICE_LABEL_EXCLUDE_PATTERN, "u");

  for (const item of PRICE_GROUPS.flatMap((group) => group.items)) {
    const pattern = new RegExp(item.pattern, "u");
    const cheapestByPlace = mockPlaces
      .map((place) =>
        Math.min(
          ...place.priceItems
            .filter(
              (priceItem) =>
                priceItem.amount > 0 &&
                pattern.test(priceItem.label) &&
                !exclude.test(priceItem.label),
            )
            .map((priceItem) => priceItem.amount),
        ),
      )
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const counts = new Map<number, number>();

    for (const amount of cheapestByPlace) {
      counts.set(amount, (counts.get(amount) ?? 0) + 1);
    }

    assert.equal(item.normalAmount, getMedian(cheapestByPlace), item.name);
    assert.deepEqual(item.distribution, [...counts], item.name);
  }
});

test("같은 품목으로 견줄 수 없는 이름은 분류하지 않는다", () => {
  assert.equal(classifyPriceLabel("된장찌개")?.group.slug, "stew");
  assert.equal(classifyPriceLabel("자장면")?.item.name, "짜장면");

  for (const label of ["짜장면 곱빼기", "학생 커트", "간짜장", "김밥+라면", "목욕"]) {
    assert.equal(classifyPriceLabel(label), null, label);
  }
});

test("0원은 싼 가격이 아니라 모르는 가격으로 본다", () => {
  assert.equal(getPriceDifference("커트", 0), null);
  assert.equal(getPriceDifference("커트", 5000), -1000);
  assert.equal(formatPriceDifference(-1000), "보통보다 1,000원 쌈");
  assert.equal(formatPriceDifference(0), "보통 가격");
});

test("보통보다 싼 순은 품목이 달라도 차이로 견주고, 견줄 수 없는 곳은 뒤에 가격 순으로 둔다", () => {
  const places = [
    ["목욕", 8000],
    ["우동", 4000],
    ["커트", 0],
    ["아메리카노", 1500],
    ["된장찌개", 4000],
  ].map(([label, amount]) => ({
    representativePriceLabel: String(label),
    representativePriceAmount: Number(amount),
  }));

  assert.deepEqual(
    places.sort(comparePlacesByValue).map((place) => place.representativePriceLabel),
    ["된장찌개", "아메리카노", "우동", "목욕", "커트"],
  );
});

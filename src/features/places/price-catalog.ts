/**
 * 지도에서 고르는 품목과 그 보통 가격이다. 서버(SQL 필터·정렬)와 화면(문구·분포)이 이 정의 하나를 같이 쓴다.
 *
 * 보통 가격은 2026년 4월 행정안전부 착한가격업소 자료(`imported-goodprice.json`)에서 같은 품목을 파는
 * 가게들의 중앙값이다. 가게마다 그 품목의 가장 싼 가격 하나만 센다.
 * 값은 `tests/unit/price-catalog.test.ts`가 원본 자료로 다시 계산해 맞는지 확인한다.
 *
 * 패턴은 JS `RegExp`와 PostgreSQL `~`에서 뜻이 같은 문법만 쓴다. `\\` 이스케이프 대신 `[+]`처럼 적는다.
 */
export type PriceCatalogItem = {
  name: string;
  pattern: string;
  normalAmount: number;
  /** [가격, 가게 수]를 가격 순으로 담는다. */
  distribution: Array<[number, number]>;
};

type PriceGroup = {
  slug: string;
  name: string;
  items: PriceCatalogItem[];
};

/** 양이나 대상이 달라 같은 품목으로 견줄 수 없는 이름(곱빼기, 세트, 학생 커트 등). */
export const PRICE_LABEL_EXCLUDE_PATTERN = "곱|간|세트|[+]|학생|어린이|여";

export const PRICE_GROUPS: PriceGroup[] = [
  {
    slug: "gimbap",
    name: "김밥",
    items: [
      {
        name: "김밥",
        pattern: "김밥$|^김밥 [(]야채[)]$",
        normalAmount: 3000,
        distribution: [[1500, 1], [2000, 5], [2500, 12], [2900, 1], [3000, 26], [3500, 11], [4000, 3], [6500, 1]],
      },
    ],
  },
  {
    slug: "noodles",
    name: "국수",
    items: [
      {
        name: "잔치국수",
        pattern: "잔치국수|멸치국수",
        normalAmount: 5000,
        distribution: [[2000, 1], [3000, 2], [3500, 2], [4000, 4], [4500, 3], [5000, 22], [5500, 5], [5900, 1], [6000, 15], [6500, 3], [7000, 6]],
      },
      {
        name: "칼국수",
        pattern: "칼국수",
        normalAmount: 6000,
        distribution: [[2000, 1], [3000, 1], [3500, 1], [4000, 5], [4500, 2], [4900, 1], [5000, 13], [5500, 7], [5900, 1], [6000, 26], [6500, 3], [7000, 30], [7500, 5]],
      },
    ],
  },
  {
    slug: "stew",
    name: "찌개",
    items: [
      {
        name: "김치찌개",
        pattern: "김치찌개",
        normalAmount: 7000,
        distribution: [[3000, 9], [3500, 1], [4000, 1], [5000, 4], [5500, 3], [6000, 15], [6500, 3], [7000, 38], [7500, 3], [7900, 1]],
      },
      {
        name: "된장찌개",
        pattern: "된장찌개",
        normalAmount: 6500,
        distribution: [[4000, 1], [5000, 6], [5500, 3], [6000, 19], [6500, 3], [7000, 29], [7500, 2]],
      },
    ],
  },
  {
    slug: "jajang",
    name: "짜장면",
    items: [
      {
        name: "짜장면",
        pattern: "^(옛날)?[짜자]장면$",
        normalAmount: 5000,
        distribution: [[2000, 1], [3000, 4], [3500, 2], [4000, 13], [4500, 4], [5000, 23], [5500, 3], [6000, 20], [6500, 6], [7000, 6]],
      },
    ],
  },
  {
    slug: "coffee",
    name: "커피",
    items: [
      {
        name: "아메리카노",
        pattern: "아메리카노",
        normalAmount: 2500,
        distribution: [[1500, 6], [1800, 3], [1900, 2], [2000, 15], [2300, 2], [2500, 16], [2800, 2], [2900, 2], [3000, 11], [3300, 2], [3400, 1], [3500, 5], [4000, 2], [4500, 2]],
      },
    ],
  },
  {
    slug: "haircut",
    name: "커트",
    items: [
      {
        name: "커트",
        pattern: "커트|컷",
        normalAmount: 6000,
        distribution: [[3000, 3], [4000, 2], [5000, 55], [6000, 34], [7000, 72], [7700, 1]],
      },
    ],
  },
];

const excludeRegExp = new RegExp(PRICE_LABEL_EXCLUDE_PATTERN, "u");
const classifiers = PRICE_GROUPS.flatMap((group) =>
  group.items.map((item) => ({
    group,
    item,
    regExp: new RegExp(item.pattern, "u"),
  })),
);

export function getPriceGroup(slug: string | null | undefined) {
  return PRICE_GROUPS.find((group) => group.slug === slug) ?? null;
}

export function classifyPriceLabel(label: string) {
  if (excludeRegExp.test(label)) {
    return null;
  }

  const matched = classifiers.find(({ regExp }) => regExp.test(label));

  return matched ? { group: matched.group, item: matched.item } : null;
}

/** 보통 가격과의 차이(원). 음수면 보통보다 싸다. 견줄 품목이 아니거나 가격이 없으면 null이다. */
export function getPriceDifference(label: string, amount: number | null) {
  const matched = classifyPriceLabel(label);

  return matched && amount && amount > 0 ? amount - matched.item.normalAmount : null;
}

export function formatPriceDifference(difference: number) {
  if (difference === 0) {
    return "보통 가격";
  }

  const amount = Math.abs(difference).toLocaleString("ko-KR");

  return difference < 0 ? `보통보다 ${amount}원 쌈` : `보통보다 ${amount}원 비쌈`;
}

type PricedPlace = {
  representativePriceAmount: number | null;
  representativePriceLabel: string;
};

function getSortableAmount(amount: number | null) {
  return amount && amount > 0 ? amount : Number.POSITIVE_INFINITY;
}

export function comparePlacesByPrice(left: PricedPlace, right: PricedPlace) {
  const leftAmount = getSortableAmount(left.representativePriceAmount);
  const rightAmount = getSortableAmount(right.representativePriceAmount);

  return leftAmount === rightAmount ? 0 : leftAmount - rightAmount;
}

/** 보통 가격과의 차이 순. 견줄 품목이 아닌 곳(null)은 뒤로 보낸다. */
export function comparePriceDifference(left: number | null, right: number | null) {
  if (left === right) {
    return 0;
  }

  if (left === null) {
    return 1;
  }

  return right === null ? -1 : left - right;
}

/** 보통보다 싼 순. 견줄 품목이 아닌 곳은 뒤로 보내고 그 안에서는 가격 순이다. */
export function comparePlacesByValue(left: PricedPlace, right: PricedPlace) {
  return (
    comparePriceDifference(
      getPriceDifference(left.representativePriceLabel, left.representativePriceAmount),
      getPriceDifference(right.representativePriceLabel, right.representativePriceAmount),
    ) || comparePlacesByPrice(left, right)
  );
}

/** 장소의 가격 항목 가운데 고른 품목에 맞는 가장 싼 것. */
export function findCheapestGroupItem<
  TItem extends { label: string; amount: number },
>(items: TItem[], groupSlug: string) {
  return items
    .filter(
      (item) =>
        item.amount > 0 &&
        classifyPriceLabel(item.label)?.group.slug === groupSlug,
    )
    .reduce<TItem | null>(
      (cheapest, item) =>
        !cheapest || item.amount < cheapest.amount ? item : cheapest,
      null,
    );
}

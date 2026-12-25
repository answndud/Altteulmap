export const MISSING_PRICE_TEXT = "가격 정보 준비 중";

export function formatKrw(amount: number) {
  return new Intl.NumberFormat("ko-KR").format(amount);
}

export function formatPriceText(amount: number | null) {
  return amount === null
    ? MISSING_PRICE_TEXT
    : `${formatKrw(amount)}원`;
}

/** 가격순 정렬. 가격이 없는 장소는 마지막에 둔다. */
export function comparePriceAmount(left: number | null, right: number | null) {
  if (left === null || right === null) {
    return Number(left === null) - Number(right === null);
  }

  return left - right;
}

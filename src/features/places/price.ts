export const MISSING_PRICE_TEXT = "가격 모름";

export function formatKrw(amount: number) {
  return new Intl.NumberFormat("ko-KR").format(amount);
}

/** 단위(원)를 따로 붙이는 가격표용. 가격을 모르는 곳은 숫자 대신 말로 알린다. */
export function formatPriceOrUnknown(amount: number | null) {
  return amount ? formatKrw(amount) : MISSING_PRICE_TEXT;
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

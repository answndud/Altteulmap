import type { ReactNode } from "react";

/** 메뉴판처럼 이름과 가격을 점선으로 잇는 한 줄. */
export function PriceLeaderRow({
  name,
  price,
}: {
  name: ReactNode;
  price: ReactNode;
}) {
  return (
    <span className="flex items-baseline gap-2">
      {name}
      <span
        aria-hidden="true"
        className="min-w-4 flex-1 -translate-y-1 border-b-2 border-dotted border-[var(--altteul-surface-border-strong)]"
      />
      {price}
    </span>
  );
}

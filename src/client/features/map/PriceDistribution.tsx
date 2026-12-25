import {
  classifyPriceLabel,
  type PriceCatalogItem,
} from "@/features/places/price-catalog";

import { formatKrw } from "@/features/places/price";

import { withObjectParticle } from "./map-format";

const BIN_SIZE = 500;
const CHART_WIDTH = 380;
const CHART_HEIGHT = 84;

function createBins(item: PriceCatalogItem) {
  const amounts = item.distribution.map(([amount]) => amount);
  const lowest = Math.min(...amounts);
  const highest = Math.max(...amounts);
  const binCount = Math.floor((highest - lowest) / BIN_SIZE) + 1;
  // 자료를 모은 뒤 가격이 범위를 벗어난 가게는 양 끝 막대에 표시한다.
  const getIndex = (amount: number) =>
    Math.max(
      0,
      Math.min(binCount - 1, Math.floor((amount - lowest) / BIN_SIZE)),
    );
  const counts = Array.from({ length: binCount }, () => 0);

  for (const [amount, placeCount] of item.distribution) {
    const index = getIndex(amount);

    counts[index] = (counts[index] ?? 0) + placeCount;
  }

  return { counts, getIndex, highest, lowest };
}

/** 이 가게의 가격이 같은 품목을 파는 착한가격업소들 가운데 어디쯤인지 보여 준다. */
export function PriceDistribution({
  amount,
  label,
}: {
  amount: number | null;
  label: string;
}) {
  const item = classifyPriceLabel(label)?.item;

  if (!item || !amount) {
    return null;
  }

  const { counts, getIndex, highest, lowest } = createBins(item);
  const maxCount = Math.max(...counts);
  const ownIndex = getIndex(amount);
  const placeCount = item.distribution.reduce((sum, [, count]) => sum + count, 0);
  const cheaperCount = item.distribution.reduce(
    (sum, [price, count]) => (price < amount ? sum + count : sum),
    0,
  );
  const barWidth = CHART_WIDTH / counts.length;
  const normalCenter = (getIndex(item.normalAmount) + 0.5) * barWidth;

  return (
    <figure data-testid="price-distribution">
      <svg
        role="img"
        aria-label={`${item.name} 가격 분포. 이 가게는 ${formatKrw(amount)}원, 보통 가격은 ${formatKrw(item.normalAmount)}원`}
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT + 22}`}
        className="block h-auto w-full"
      >
        {counts.map((count, index) => {
          const height =
            count > 0 ? Math.max(4, (count / maxCount) * CHART_HEIGHT) : 0;
          const tone =
            index !== ownIndex
              ? "fill-[var(--altteul-chart-muted)]"
              : amount < item.normalAmount
                ? "fill-[var(--altteul-accent)]"
                : "fill-[var(--altteul-primary)]";

          return (
            <rect
              key={lowest + index * BIN_SIZE}
              className={tone}
              x={index * barWidth}
              y={CHART_HEIGHT - height}
              width={Math.max(1, barWidth - 3)}
              height={height}
            />
          );
        })}
        <line
          x1="0"
          x2={CHART_WIDTH}
          y1={CHART_HEIGHT}
          y2={CHART_HEIGHT}
          className="stroke-[var(--altteul-surface-border-strong)]"
        />
        <g className="fill-[var(--altteul-text-secondary)] text-xs">
          {normalCenter > 100 ? (
            <text x="0" y={CHART_HEIGHT + 17}>
              {formatKrw(lowest)}
            </text>
          ) : null}
          {normalCenter < CHART_WIDTH - 100 ? (
            <text x={CHART_WIDTH} y={CHART_HEIGHT + 17} textAnchor="end">
              {formatKrw(highest)}
            </text>
          ) : null}
          <text
            x={Math.max(38, Math.min(CHART_WIDTH - 38, normalCenter))}
            y={CHART_HEIGHT + 17}
            textAnchor="middle"
            className="fill-[var(--altteul-text-strong)] font-semibold"
          >
            보통 {formatKrw(item.normalAmount)}
          </text>
        </g>
      </svg>
      <figcaption className="mt-1.5 text-sm leading-6 text-[var(--altteul-text-secondary)]">
        {withObjectParticle(item.name)} 파는 착한가격업소 {placeCount}곳 가운데{" "}
        {cheaperCount === 0
          ? "가장 싼 편입니다."
          : `이곳보다 싼 곳은 ${cheaperCount}곳입니다.`}
      </figcaption>
    </figure>
  );
}

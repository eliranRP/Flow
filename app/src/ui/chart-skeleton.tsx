import { cx } from "./cx";

/**
 * FLOW-1139: a month chart's place while its months load, in the chart's own shape. The full chart (MonthChart's
 * card, .ui-fc-chart) is a title bar over six months, each a pair of bars on the chart's 108px scale and a label
 * under it. The blocks are
 * decorative: the page or card around it says what is loading. The caller decides when to show it.
 */
const PAIRS = [[56, 38], [70, 50], [46, 62], [82, 58], [64, 44], [90, 70]] as const;

function Block({ height, className }: { height: number; className: string }) {
  return <span aria-hidden="true" className={cx("ui-skeleton-bar", className)} style={{ blockSize: `${String(height)}%` }} />;
}

export function ChartSkeleton() {
  return (
    <div className="ui-fc-chart ui-chart-skel" aria-hidden="true">
      <span aria-hidden="true" className="ui-skeleton-bar ui-chart-skel-title" />
      <div className="ui-chart-skel-months">
        {PAIRS.map(([income, expense], index) => (
          <span key={index} className="ui-chart-skel-month">
            <span className="ui-fc-pair">
              <Block height={income} className="ui-chart-skel-bar" />
              <Block height={expense} className="ui-chart-skel-bar" />
            </span>
            <span aria-hidden="true" className="ui-skeleton-bar ui-chart-skel-label" />
          </span>
        ))}
      </div>
    </div>
  );
}

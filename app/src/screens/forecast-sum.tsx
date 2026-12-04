import { Amount } from "../ui/amount";
import { Skeleton } from "../ui/skeleton";

/**
 * FLOW-1406: the sum under the month-end figure, a plain list of three rows: today's cash, what is still expected in
 * (with "2 באיחור" only when something is late) and what is still expected out. The month's end is the figure above
 * it, so the list never writes it again.
 */
export function ForecastSum({ start, incomeMinor, expenseMinor, currency, late }: {
  start: bigint;
  incomeMinor: bigint;
  expenseMinor: bigint;
  currency: string;
  /** "2 באיחור", or null when nothing is late. */
  late: string | null;
}) {
  return (
    <ul className="ui-forecast-sum">
      <li>
        <span className="ui-forecast-sum-label">תזרים היום</span>
        <Amount agorot={start} size="list" currency={currency} />
      </li>
      <li>
        <span className="ui-forecast-sum-label">
          צפוי להיכנס
          {late == null ? null : <span className="ui-forecast-sum-late">{late}</span>}
        </span>
        <Amount agorot={incomeMinor} size="list" currency={currency} direction="income" income />
      </li>
      <li>
        <span className="ui-forecast-sum-label">צפוי לצאת</span>
        <Amount agorot={expenseMinor} size="list" currency={currency} />
      </li>
    </ul>
  );
}

/** The sum's place while it loads: the same three rows. */
export function ForecastSumSkeleton() {
  return (
    <ul className="ui-forecast-sum" aria-hidden="true">
      {[0, 1, 2].map((row) => (
        <li key={row}>
          <Skeleton width="sm" />
          <Skeleton width="sm" />
        </li>
      ))}
    </ul>
  );
}

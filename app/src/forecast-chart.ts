import { formatAmountText, type ForecastBuild } from "@flow/shared";
import type { MonthFigures } from "./month-figures";
import { chartHistory } from "./next-month-chart";
import { shortMonth } from "./party-charges";
import { monthWord } from "./project-next-edit";
import { itemLate } from "./screens/forecast-parts";
import type { ChartMonth } from "./ui/month-chart-scale";

/**
 * What תזרים צפוי's sum and chart say (canvas note spec-cash2, the MonthForecast board's `cf`), pure: the late
 * note under צפוי להיכנס, and the chart's months, May to September as they ended and October in progress (so
 * far, plus what is still expected, its axis label "אוק׳ (צפי)"), with its sub and spoken label.
 */

/** Under צפוי להיכנס: only the state, "2 באיחור" (late as the rows say it); nothing when none is late (the count and the rest live in the rows). */
export function lateNote(build: Pick<ForecastBuild, "income">, today: string): string | null {
  const late = build.income.filter((item) => itemLate(item, today)).length;
  if (late === 0) return null;
  return late === 1 ? "אחד באיחור" : `${String(late)} באיחור`;
}

export type MonthEndChart = { months: ChartMonth[]; sub: string; label: string };

/**
 * The chart: the cash months to `month` (yyyy-mm) as they ended, the empty ones at the window's start left
 * out, and `month` itself in progress: its figures so far (`figures` holds them, to date) with `ahead`, the
 * forecast's remaining income and expenses, as the dashed cap.
 */
export function monthEndChart(month: string, figures: ReadonlyMap<string, MonthFigures>, ahead: MonthFigures, currency: string): MonthEndChart {
  const history = chartHistory(month, figures, null).months;
  const months = history.map((row) => (row.key === month ? { ...row, label: `${shortMonth(month)} (צפי)`, ahead } : row));
  const now = months.at(-1);
  const first = months[0]?.key ?? month;
  const sub = first === month ? `עד סוף ${monthWord(month)}` : `${monthWord(first)} עד סוף ${monthWord(month)}`;
  const money = (minor: bigint) => formatAmountText(minor, currency);
  const label = `נכנס ויצא לפי חודש, ${sub}. ${monthWord(month)} עד היום: נכנס ${money(now?.incomeMinor ?? 0n)}, יצא ${money(now?.expenseMinor ?? 0n)}; צפוי עוד: נכנס ${money(ahead.incomeMinor)}, יצא ${money(ahead.expenseMinor)}`;
  return { months, sub, label };
}

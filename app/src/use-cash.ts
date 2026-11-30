import type { CashLinesPage, CashMonths, CashYears } from "@flow/shared";
import { infiniteQueryOptions, useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { CASH_MONTHS, cashMonthKey, type CashListSide } from "./cash";
import { loadReadSchemas } from "./load-read-schemas";
import { israelToday } from "./ui/date-math";
import { useHomePreview, type HomePreview } from "./preview";
import { readyClient, type Ctx } from "./ready-client";

/**
 * FLOW-413. The cash reads (decision 0168). Their keys start with "dashboard" and
 * "breakdown-lines", so every write and focus refresh that refetches Home's figures and the
 * breakdown lines refetches the cash view too.
 */

/** The company's last `months` cash months: Home's four, or a month chart's six (תזרים צפוי). */
export function useCashMonthsQuery(active = true, months = CASH_MONTHS) {
  const preview = useHomePreview();
  return useQuery({ ...cashMonthsQueryOptions(preview, months), enabled: active && preview === "off" });
}

/** FLOW-1115: main.tsx starts Home's four months before the first render (home-early-reads.ts). */
export function cashMonthsQueryOptions(preview: HomePreview, months: number) {
  return {
    queryKey: ["dashboard", "cash-months", preview, months],
    queryFn: async (): Promise<CashMonths> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("cash_months", { p_months: months });
      if (error) throw error;
      return (await loadReadSchemas()).cashMonthsSchema.parse(data);
    },
  };
}

/** FLOW-417: the net since the first cash month and per year, for the history page. */
export function cashYearsQueryOptions(preview: HomePreview) {
  return {
    queryKey: ["dashboard", "cash-years", preview],
    queryFn: async (q: Ctx): Promise<CashYears> => {
      const supabase = await readyClient(q);
      const { data, error } = await supabase.rpc("cash_years", {});
      if (error) throw error;
      return (await loadReadSchemas()).cashYearsSchema.parse(data);
    },
  };
}

export function useCashYearsQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...cashYearsQueryOptions(preview), enabled: active && preview === "off" });
}

/** FLOW-417: one year's months, in the shape Home's months read (the current year to this month). */
export function cashYearMonthsQueryOptions(preview: HomePreview, year: number) {
  return {
    queryKey: ["dashboard", "cash-year-months", preview, year],
    queryFn: async (q: Ctx): Promise<CashMonths> => {
      const supabase = await readyClient(q);
      const { data, error } = await supabase.rpc("cash_year_months", { p_year: year });
      if (error) throw error;
      return (await loadReadSchemas()).cashMonthsSchema.parse(data);
    },
  };
}

export function useCashYearMonthsQuery(year: number, active = true) {
  const preview = useHomePreview();
  return useQuery({ ...cashYearMonthsQueryOptions(preview, year), enabled: active && preview === "off" });
}

/**
 * The months a month page reads: Home's recent months, or, for an older month (opened from the
 * history), its year's months.
 */
export function useCashMonthData(monthKey: string, active = true) {
  const recent = useCashMonthsQuery(active);
  // Only a month from 1900 to this one has a year to read; a later one falls through to Back.
  const inBooks = monthKey >= "1900-01" && monthKey <= israelToday().slice(0, 7);
  const older = inBooks && recent.data != null && !recent.data.months.some((month) => cashMonthKey(month.month) === monthKey);
  const year = useCashYearMonthsQuery(Number(monthKey.slice(0, 4)), active && older);
  return { query: older ? year : recent, recent: !older };
}

/** The server's cap per call (FLOW-366: the lines page loads every page). */
const CASH_LINES_PAGE = 200;
/** FLOW-1189: the lines per call on Home's two lists. */
export const HOME_LINES_PAGE = 20;

function cashLinesKey(preview: HomePreview, month: string, side: CashListSide, currency: string | null, projectId: string | null, pageSize: number) {
  return ["breakdown-lines", "cash", preview, month, side, currency, projectId, pageSize] as const;
}

/**
 * One month's נכנס, יצא or לא נספר ברווח lines in one currency, newest first. FLOW-1111: with a project, that
 * project's lines (project_cash_month_lines, the same rows; a shared line at the project's share). `pageSize` is the
 * lines per call (FLOW-1189: Home reads 20 a side; the month's lines screen keeps the server's cap of 200).
 *
 * FLOW-1362: `currency` null is the company's books currency, the server's default (`p_currency` left out), as in the
 * project page's lines (FLOW-1270). Home reads its two lists that way, so they start at boot without the currency.
 */
export function useCashLinesQuery(month: string, side: CashListSide, currency: string | null, active = true, projectId: string | null = null, pageSize = CASH_LINES_PAGE) {
  const preview = useHomePreview();
  const client = useQueryClient();
  return useInfiniteQuery({
    ...cashLinesQueryOptions(preview, month, side, currency, projectId, pageSize),
    enabled: active && preview === "off",
    // FLOW-1191: the 200-line read (own key, own pages) paints Home's cached first 20 at once while it runs. It is
    // placeholder data: isPlaceholderData is set, hasNextPage follows the 20-line page's has_more, and no request is added.
    placeholderData: pageSize === CASH_LINES_PAGE ? (): InfiniteData<CashLinesPage, number> | undefined => {
      const cached = (key: string | null) => client.getQueryData<InfiniteData<CashLinesPage, number>>(cashLinesKey(preview, month, side, key, projectId, HOME_LINES_PAGE))?.pages[0];
      // FLOW-1362: Home's pages are under the null (books) currency; the screen's own currency is the books' when the months say so.
      const base = client.getQueryData<CashMonths>(cashMonthsQueryOptions(preview, CASH_MONTHS).queryKey)?.base_currency;
      const first = cached(currency) ?? (currency != null && currency === base ? cached(null) : undefined);
      return first ? { pages: [first], pageParams: [0] } : undefined;
    } : undefined,
  });
}

/**
 * FLOW-1353: the lines read's key and pages. main.tsx starts Home's two lists (20 a side) before the first render
 * (home-early-reads.ts); `useCashLinesQuery` shares this key and read.
 */
export function cashLinesQueryOptions(preview: HomePreview, month: string, side: CashListSide, currency: string | null, projectId: string | null, pageSize: number) {
  return infiniteQueryOptions({
    queryKey: cashLinesKey(preview, month, side, currency, projectId, pageSize),
    initialPageParam: 0,
    queryFn: async (q): Promise<CashLinesPage> => {
      // FLOW-1346: Home's two lists (20 a side) are first-view; they go ahead of the queued reads in the cap.
      const supabase = await readyClient(q, pageSize === HOME_LINES_PAGE);
      const range = {
        p_month: `${month}-01`,
        p_side: side === "kept" ? "not_in_profit" : side,
        ...(currency == null ? {} : { p_currency: currency }),
        p_limit: pageSize,
        p_offset: q.pageParam,
      };
      const { data, error } = projectId == null
        ? await supabase.rpc("cash_month_lines", range)
        : await supabase.rpc("project_cash_month_lines", { ...range, p_project: projectId });
      if (error) throw error;
      return (await loadReadSchemas()).cashLinesSchema.parse(data);
    },
    getNextPageParam: (page, pages) => (page?.has_more === true ? pages.length * pageSize : undefined),
  });
}


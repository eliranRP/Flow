import type { CashCurrencyRow, CashLine, CashMonths, ProjectsCashMonth } from "@flow/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAfterFirstPaint } from "./after-paint";
import { cashLinesPath, cashSummaryRows } from "./cash";
import { loadReadSchemas } from "./load-read-schemas";
import { CHART_MONTHS } from "./month-figures";
import { monthPeriod } from "./period";
import { useHomePreview } from "./preview";
import { israelToday } from "./ui/date-math";
import { withPeriodSearch } from "./project-period";
import type { CashRow } from "./ui/cash-rows";
import { readyClient } from "./ready-client";

/**
 * FLOW-419 (owner's option A "Like Home", decision 0176). A project opens on its cash: this
 * month's תזרים, נכנס and יצא, רווח החודש (the profit page), and the month chart. A shared bill
 * counts the project's share. The words and rows are Home's (cash.ts); only the paths and the
 * reads are the project's.
 */

/** The project page reads this many months: the current one and the five before it, for its month chart. */
export const PROJECT_CASH_MONTHS = CHART_MONTHS;

/** A month's profit page (FLOW-140): the project's profit page for one month, named in the path. */
export function projectProfitMonthPath(projectId: string, key: string, search: string): string {
  return `/projects/${projectId}/profit/${key}${search}`;
}

/** Search for one project in the month the search carries (the lines profit leaves out are found there). */
function projectKeptSearchPath(projectId: string, monthSearch: string): string {
  const params = new URLSearchParams(monthSearch);
  params.set("project", projectId);
  return `/search?${params.toString()}`;
}

/** A project's name from any projects-cash read already in the cache (no read of its own); null when none has it. */
function useCachedProjectName(projectId: string | null): string | null {
  const client = useQueryClient();
  if (projectId == null) return null;
  for (const [, data] of client.getQueriesData<ProjectsCashMonth>({ queryKey: ["projects-cash"] })) {
    const name = data?.projects.find((row) => row.id === projectId)?.name;
    if (name != null) return name;
  }
  return null;
}

/**
 * FLOW-1157: a project's name for a page opened from a link or a reload, when no read in the cache has it: its row
 * of the month (projects_cash_month, as the project page reads it). `loading` while that read is out.
 */
export function useProjectName(projectId: string | null, month: string, active = true): { name: string | null; loading: boolean } {
  const cached = useCachedProjectName(projectId);
  const read = useProjectsCashMonth(month, projectId ?? undefined, { active: active && projectId != null && cached == null });
  if (cached != null || projectId == null) return { name: cached, loading: false };
  const name = read.data?.projects.find((row) => row.id === projectId)?.name ?? null;
  return { name, loading: name == null && read.isPending && read.fetchStatus === "fetching" };
}

/** The search with the project, so the month's נכנס and יצא pages list the project's lines (FLOW-1111). */
export function withProjectSearch(search: string, projectId: string): string {
  const params = new URLSearchParams(search);
  params.set("project", projectId);
  return `?${params.toString()}`;
}

/**
 * Home's rows under a month's figure: נכנס and יצא open the project's lines of that side (FLOW-1111), as Home's
 * open the company's; the profit row opens the project's month page; the kept row opens search.
 */
export function projectCashSummaryRows(
  projectId: string,
  key: string,
  rows: CashCurrencyRow[],
  search: string,
  now = new Date(),
): CashRow[] {
  // The month page reads its period from the link, so the month travels in the search, not Home's period.
  const monthSearch = withPeriodSearch(search, monthPeriod(key));
  return cashSummaryRows(key, rows, search, now).map((row) => {
    // The month page lists counted lines only: what profit leaves out is found in search, for this project and month.
    if (row.id === "kept") return { ...row, href: projectKeptSearchPath(projectId, monthSearch) };
    if (row.id === "in" || row.id === "out") return { ...row, href: cashLinesPath(key, row.id, rows[0]?.currency ?? "ILS", withProjectSearch(search, projectId)) };
    return { ...row, href: projectProfitMonthPath(projectId, key, monthSearch) };
  });
}

/** Keys start with "dashboard" and "breakdown-lines", so every write that refreshes Home's cash refreshes the project's. */
export function projectCashMonthsOptions(preview: string, projectId: string) {
  return {
    queryKey: ["dashboard", "project-cash-months", preview, projectId, PROJECT_CASH_MONTHS] as const,
    // FLOW-1363: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<CashMonths> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("project_cash_months", { p_project: projectId, p_months: PROJECT_CASH_MONTHS });
      if (error) throw error;
      return (await loadReadSchemas()).cashMonthsSchema.parse(data);
    },
  };
}

export function useProjectCashMonthsQuery(projectId: string, active = true) {
  const preview = useHomePreview();
  return useQuery({
    ...projectCashMonthsOptions(preview, projectId),
    enabled: active && preview === "off" && projectId !== "",
    // A read from the last seconds (the prefetch on the row's touch) is not read again (FLOW-804).
    staleTime: 10_000,
  });
}

/** FLOW-438: a month's lines on its page, the counted and the kept-out, up to the read's 200 each. */
export type ProjectCashMonthLines = { counted: CashLine[]; kept: CashLine[]; more: boolean };

/**
 * FLOW-438: the project's lines for one month, as its cash month page lists them under the figures.
 * FLOW-1270: `currency` null is the company's books currency, which the server fills in (p_currency absent), so the
 * project page starts this read at mount and need not wait for project_cash_months' `base_currency`. An empty string is
 * no currency yet: the read stays off (the server would not fill it in).
 */
export function useProjectCashMonthLinesQuery(projectId: string, month: string, currency: string | null, active = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["breakdown-lines", "project-cash-month", preview, projectId, month, currency ?? ""],
    enabled: active && preview === "off" && projectId !== "" && currency !== "",
    // FLOW-1363: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<ProjectCashMonthLines> => {
      const supabase = await readyClient();
      const schemas = await loadReadSchemas();
      const read = async (side: "in_profit" | "not_in_profit") => {
        const { data, error } = await supabase.rpc("project_cash_month_lines", {
          p_project: projectId,
          p_month: `${month}-01`,
          p_side: side,
          ...(currency == null ? {} : { p_currency: currency }),
          p_limit: 200,
          p_offset: 0,
        });
        if (error) throw error;
        return schemas.cashLinesSchema.parse(data);
      };
      const [counted, kept] = await Promise.all([read("in_profit"), read("not_in_profit")]);
      return { counted: counted?.rows ?? [], kept: kept?.rows ?? [], more: counted?.has_more === true || kept?.has_more === true };
    },
  });
}

/**
 * FLOW-445: one month's cash for every project and the unassigned bucket (projects_cash_month). The
 * list reads it with no project; the project page reads its own row. `month` is `YYYY-MM`, or the
 * current month when omitted.
 *
 * FLOW-1212: a project's row with a list seed (the Projects list's read of the same month) is read after the first
 * paint, not at mount: only the ⋯ menu's figures need the answer, and the menu asks for it at once when it opens
 * (`urgent`). A deep link has no seed, so its read goes out at mount.
 */
export function useProjectsCashMonth(month?: string, projectId?: string, options: { active?: boolean; urgent?: boolean } = {}) {
  const { active = true, urgent = false } = options;
  const preview = useHomePreview();
  const client = useQueryClient();
  const listKey = ["projects-cash", month, undefined] as const;
  // useAfterFirstPaint starts true when it mounts already true, so a project page starts false and turns true after its first commit.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (projectId) setMounted(true);
  }, [projectId]);
  const seed = projectRowFromList(client.getQueryData<ProjectsCashMonth>(listKey), projectId);
  const afterPaint = useAfterFirstPaint(mounted && seed != null);
  const deferred = seed != null && !urgent && !afterPaint;
  return useQuery({
    ...projectsCashMonthOptions(month, projectId),
    enabled: active && preview === "off" && !deferred,
    // A project's row starts from the list's read of the same month, so the page paints it at once. FLOW-1204: the
    // list's rows carry no pending_count or deletable (the menu's figures, in the answer for one project only), so the
    // seed is never fresh: the project's own read, which has them, goes out after the first paint (FLOW-1212).
    initialData: () => seed,
    initialDataUpdatedAt: () => 0,
  });
}

/**
 * The read behind useProjectsCashMonth, for the hook and for the prefetch (FLOW-1204): the key the project page and
 * its ⋯ menu use, so a read started on a row's touch is the one they find.
 */
export function projectsCashMonthOptions(month?: string, projectId?: string) {
  return {
    queryKey: ["projects-cash", month, projectId] as const,
    // FLOW-1352: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async () => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("projects_cash_month", {
        p_month: month == null ? undefined : `${month}-01`,
        p_today: israelToday(),
        p_project: projectId,
      });
      if (error) throw error;
      return (await loadReadSchemas()).projectsCashMonthSchema.parse(data);
    },
  };
}

/** The list's answer cut to one project's row, or nothing when the list has no read or no such row. */
function projectRowFromList(list: ProjectsCashMonth | undefined, projectId: string | undefined): ProjectsCashMonth | undefined {
  if (list == null || projectId == null || projectId === "") return undefined;
  const row = list.projects.find((project) => project.id === projectId);
  return row == null ? undefined : { ...list, projects: [row] };
}

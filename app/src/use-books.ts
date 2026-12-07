import type {
  CategoryRow,
  Dashboard,
  FiledTodayRow,
  ProjectCategoryPage,
  ProjectDetail,
  ProjectWaitingRow,
  ProfitMonths,
  TransactionDetail,
  UnpaidRow,
} from "@flow/shared";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient, type QueryClient, type QueryFunctionContext } from "@tanstack/react-query";
import { createContext, createElement, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { loadReadSchemas } from "./load-read-schemas";
import { invalidateKeys } from "./ledger-refetch";
import { readyClient, type Ctx } from "./ready-client";
import { defaultPeriod, type PeriodChoice } from "./period";
import { useHomePreview, type HomePreview } from "./preview";
import { type TxnMeta } from "./txn-meta";
import { mercuryState, type MercuryState } from "./mercury-state";

interface BooksContextValue {
  period: PeriodChoice;
  setPeriod: (period: PeriodChoice) => void;
  overheadOn: boolean;
  setOverheadOn: (on: boolean) => void;
}

const BooksContext = createContext<BooksContextValue | null>(null);

export function BooksProvider({ children }: { children: ReactNode }) {
  const [period, setPeriodState] = useState<PeriodChoice>(() => defaultPeriod());
  const setPeriod = useCallback((next: PeriodChoice) => {
    setPeriodState(next);
  }, []);
  const [overheadOn, setOverheadOn] = useState(false);
  const value = useMemo(
    () => ({ period, setPeriod, overheadOn, setOverheadOn }),
    [period, overheadOn, setPeriod],
  );
  return createElement(BooksContext.Provider, { value }, children);
}

export function useBooks(): BooksContextValue {
  const value = useContext(BooksContext);
  if (!value) throw new Error("BooksProvider is missing");
  return value;
}

/** Review queue tests render without a provider. A missing one is no company scope. */
export function useOptionalBooks(): BooksContextValue | null {
  return useContext(BooksContext);
}

/**
 * The P&L reads send no basis of their own: the server counts on the company's choice,
 * `companies.cash_basis`, and echoes it as `basis` (FLOW-103, decision 0170). Home, the
 * breakdowns and the project page still count the same way, now the company's way.
 */
const COMPANY_BASIS = null;

/** Both dates or neither: the project reads refuse one alone. */
function rangeOf(period: PeriodChoice): { p_from: string; p_to: string } | null {
  return period.from && period.to ? { p_from: period.from, p_to: period.to } : null;
}

function rpcArgs(period: PeriodChoice): { p_from?: string; p_to?: string } {
  return {
    ...(period.from && period.to ? { p_from: period.from, p_to: period.to } : {}),
  };
}

/** Home's P&L read. FLOW-1115: main.tsx starts it before the first render (home-early-reads.ts). */
export function dashboardQueryOptions(preview: HomePreview, period: PeriodChoice) {
  return {
    queryKey: ["dashboard", preview, period],
    queryFn: async (): Promise<Dashboard> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("get_dashboard", rpcArgs(period));
      if (error) throw error;
      return (await loadReadSchemas()).dashboardSchema.parse(data);
    },
  };
}

export function useDashboardQuery(active = true) {
  const preview = useHomePreview();
  const { period } = useBooks();
  return useQuery({
    ...dashboardQueryOptions(preview, period),
    enabled: active && preview === "off",
    // A new period keeps Home and its period bar (and the focus on its arrow); the figures follow the new read.
    placeholderData: keepPreviousData,
  });
}

/** The open invoices and bills. FLOW-1019: Home's unpaid row (and its early read) and the unpaid screen share this one query. */
export function unpaidQueryOptions(preview: string, priority = false) {
  return {
    queryKey: ["unpaid", preview],
    // FLOW-1363: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<UnpaidRow[]> => {
      // FLOW-1401: the boot's read (on a kept dashboard flag, or once get_dashboard has answered) goes ahead of the reads still queued (`priority`, read-cap.ts).
      const supabase = await readyClient(undefined, priority);
      const { data, error } = await supabase.rpc("list_unpaid");
      if (error) throw error;
      return (await loadReadSchemas()).unpaidRowSchema.array().parse(data);
    },
  };
}

export function useUnpaidQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...unpaidQueryOptions(preview), enabled: active && preview === "off" });
}

export function useFiledTodayQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["filed-today", preview],
    enabled: active && preview === "off",
    queryFn: async (q): Promise<FiledTodayRow[]> => {
      const supabase = await readyClient(q);
      const { data, error } = await supabase.rpc("list_auto_assigned_today");
      if (error) throw error;
      return (await loadReadSchemas()).filedTodaySchema.array().parse(data);
    },
  });
}

export function categoriesQueryOptions(preview: string) {
  return {
    queryKey: ["categories", preview] as const,
    // FLOW-1352: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<CategoryRow[]> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("list_categories");
      if (error) throw error;
      return (await loadReadSchemas()).categoryRowSchema.array().parse(data);
    },
  };
}

export function useCategoriesQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...categoriesQueryOptions(preview), enabled: active && preview === "off" });
}

// syncing is the server claim of a running refresh: poll every 3s until it clears. A failing
// read keeps the last data (still syncing), so back off instead of polling a failing endpoint
// every 3s. fetchFailureCount cannot drive this: React Query resets it at the start of every
// fetch, so with retry: 1 it never passes 2 (a flat 12s). The time since the last good read
// grows by each interval, so using it as the next interval doubles the gap, up to a minute.
export function syncPollInterval(
  q: {
    state: { data?: { syncing?: boolean } | undefined; dataUpdatedAt: number; errorUpdatedAt: number };
  },
  now: number = Date.now(),
): number | false {
  if (q.state.data?.syncing !== true) return false;
  if (q.state.errorUpdatedAt <= q.state.dataUpdatedAt) return 3000;
  return Math.min(Math.max(now - q.state.dataUpdatedAt, 3000), 60_000);
}

/**
 * Every Mercury connection of the company (FLOW-938): one status row per connection, by slot, read as
 * a MercuryState (mercury-connections.ts) the screens share.
 */
export function useMercuryStatusQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["mercury", preview],
    enabled: active && preview === "off",
    queryFn: async (): Promise<MercuryState> => {
      const supabase = await readyClient();
      const { data, error } = await supabase
        .from("connector_connection_status")
        // FLOW-1400: only what mercuryConnection reads. skip_count is a count over connector_skips per row.
        .select("last_sync_at, last_error, import_from, account_labels, syncing, slot, org_label, accounts_chosen, sync_account_ids, skip_account_ids")
        .eq("provider", "mercury")
        .order("slot", { ascending: true });
      if (error) throw error;
      const schema = (await loadReadSchemas()).mercuryStatusSchema;
      return mercuryState(data.map((row) => schema.parse({
        ...row,
        syncing: row.syncing === true,
      })));
    },
    refetchInterval: syncPollInterval,
    // Another tab may have started a run: re-read the claim every time this tab is shown again,
    // fresh or not (the 30-minute freshness does not apply to it).
    refetchOnWindowFocus: "always",
  });
}

/**
 * The read behind the project page. Shared by the page and the prefetch (FLOW-804). A project read before is put
 * back from the device, stale, so the page paints at once and the fresh read replaces it in the background (kept-reads.ts).
 */
export function projectQueryOptions(preview: HomePreview, projectId: string, period: PeriodChoice | null) {
  const range = period ? rangeOf(period) : null;
  // The company's basis (0170) is not in the key: a change of it drops every kept read (company-basis-sheet.tsx).
  return {
    queryKey: ["project", preview, projectId, range?.p_from ?? null, range?.p_to ?? null] as const,
    // FLOW-1352: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<ProjectDetail> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("get_project", {
        p_id: projectId,
        // get_project's period overload needs p_basis present; null is the company's basis (0170).
        p_basis: COMPANY_BASIS as unknown as string,
        // FLOW-1171: no screen reads the 40 newest lines, the roll-ups or the waiting sums (flow-mcp does).
        p_lines: false,
        ...(range ?? {}),
      });
      if (error) throw error;
      return (await loadReadSchemas()).projectDetailSchema.parse(data);
    },
  };
}

/** The project's own period (decision 0129): every P&L field, the categories and the lines follow it. */
export function useProjectQuery(projectId: string, period: PeriodChoice | null = null) {
  const preview = useHomePreview();
  return useQuery({
    ...projectQueryOptions(preview, projectId, period),
    enabled: preview === "off" && projectId !== "",
    // A read from the last seconds (the prefetch on the row's touch) is not read again (FLOW-804).
    staleTime: 10_000,
    // A new period keeps the screen and its period bar; the figures follow the new read.
    placeholderData: keepPreviousData,
  });
}

const CATEGORY_PAGE = 40;

/**
 * `currency` is the bucket the project page row was in; empty lets the server pick (ILS first).
 * `period` is the project's period, so the lines match the row that opened them (FLOW-411).
 */
export function useProjectCategoryQuery(
  projectId: string,
  categoryId: string,
  currency = "",
  period: PeriodChoice | null = null,
) {
  const preview = useHomePreview();
  const range = period ? rangeOf(period) : null;
  return useInfiniteQuery({
    queryKey: ["project-category", preview, projectId, categoryId, currency, range?.p_from ?? null, range?.p_to ?? null],
    enabled: preview === "off" && projectId !== "" && categoryId !== "",
    initialPageParam: 0,
    queryFn: async (q): Promise<ProjectCategoryPage> => {
      const supabase = await readyClient(q);
      const { data, error } = await supabase.rpc("list_project_category", {
        p_project: projectId,
        p_category: categoryId,
        p_offset: q.pageParam,
        p_limit: CATEGORY_PAGE,
        ...(currency === "" ? {} : { p_currency: currency }),
        ...(range ?? {}),
      });
      if (error) throw error;
      return (await loadReadSchemas()).projectCategorySchema.parse(data);
    },
    getNextPageParam: (page) => page?.next_offset ?? undefined,
  });
}

/** Profit by month for a project's period, newest month first (decision 0129). */
export function useProfitMonthsQuery(projectId: string, period: PeriodChoice) {
  const preview = useHomePreview();
  const range = rangeOf(period);
  return useQuery({
    queryKey: ["profit-months", preview, projectId, range?.p_from ?? null, range?.p_to ?? null],
    enabled: preview === "off" && projectId !== "",
    // FLOW-1363: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<ProfitMonths> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("get_profit_months", {
        p_project_id: projectId,
        ...(range ?? {}),
      });
      if (error) throw error;
      return (await loadReadSchemas()).profitMonthsSchema.parse(data);
    },
  });
}

export function useProjectWaitingQuery(projectId: string) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["project-waiting", preview, projectId],
    enabled: preview === "off" && projectId !== "",
    queryFn: async (q): Promise<ProjectWaitingRow[]> => {
      const supabase = await readyClient(q);
      const { data, error } = await supabase.rpc("project_waiting", { p_project: projectId });
      if (error) throw error;
      return (await loadReadSchemas()).projectWaitingSchema.parse(data);
    },
  });
}

/**
 * Each get_transaction request's number, by line, so only a line's latest request may seed its split
 * (FLOW-1400). A counter, not the clock: two requests can start in the same millisecond.
 */
const latestTxnRequest = new Map<string, number>();
let txnRequests = 0;

/**
 * The card's read. Prev and next prefetch the neighbours with the same key.
 *
 * FLOW-1400: the function does not read `signal`. In TanStack v5 a queryFn that reads it makes the query cancel
 * and revert when its last observer leaves, so a quick step away dropped a finished answer and the next visit
 * sent the request again (the FLOW-1363 note on `unpaidQueryOptions`). The checks below stand in for it.
 */
export function transactionQueryOptions(preview: HomePreview, transactionId: string) {
  const queryKey = ["txn", preview, transactionId];
  return {
    queryKey,
    queryFn: async ({ client }: QueryFunctionContext): Promise<TransactionDetail> => {
      const supabase = await readyClient();
      // The seed is stamped with when the request was sent: it reflects the books as of then, so a read of
      // the split that started later must win over it (seedLineSplit). A request that a newer one replaced, or
      // that the query cancelled (it is no longer fetching), seeds nothing (FLOW-1377).
      const sentAt = Date.now();
      const request = ++txnRequests;
      latestTxnRequest.set(transactionId, request);
      try {
        const { data, error } = await supabase.rpc("get_transaction", { p_id: transactionId });
        if (error) throw error;
        const detail = (await loadReadSchemas()).transactionDetailSchema.parse(data);
        const current = latestTxnRequest.get(transactionId) === request && client.getQueryState(queryKey)?.fetchStatus === "fetching";
        if (detail != null && current) await seedLineSplit(client, detail, sentAt);
        return detail;
      } finally {
        if (latestTxnRequest.get(transactionId) === request) latestTxnRequest.delete(transactionId);
      }
    },
  };
}

/**
 * FLOW-1377: the answer carries a split line's parts, so the split editor finds `["line-split", id]`
 * filled and sends no `get_line_split`. Loaded on demand (it reads the parts with zod, which Home's
 * first load does not carry). A seed that fails leaves the editor to read the parts itself.
 */
async function seedLineSplit(client: QueryClient, detail: NonNullable<TransactionDetail>, sentAt: number): Promise<void> {
  try {
    (await import("./txn-line-split")).seedLineSplit(client, detail, sentAt);
  } catch {
    // Not a failed read: the card is fine without it.
  }
}

export function useTransactionQuery(transactionId: string) {
  const preview = useHomePreview();
  return useQuery({
    ...transactionQueryOptions(preview, transactionId),
    enabled: preview === "off" && transactionId !== "",
  });
}

export function lineMetaQueryKey(preview: string, transactionId: string) {
  return ["line-meta", preview, transactionId] as const;
}

/**
 * FLOW-304. Bank details for one line. Supplementary: a failed read leaves `data`
 * undefined and the card and detail render as before. No read in preview or sample.
 */
export function useLineMetaQuery(transactionId: string | null | undefined, enabled = true) {
  const preview = useHomePreview();
  const id = transactionId ?? "";
  return useQuery({
    queryKey: lineMetaQueryKey(preview, id),
    enabled: enabled && preview === "off" && id !== "",
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<TxnMeta | null> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("get_line_meta", { p_ids: [id] });
      if (error) throw error;
      return (await loadReadSchemas()).parseTxnMetaList(data).find((row) => row.transaction_id === id) ?? null;
    },
  });
}

/**
 * FLOW-305. Bank details for a page of review rows, in one `get_line_meta` read. Ids already in
 * the per-line cache are not read again, and each result fills that cache so the card reuses it.
 * Supplementary: a failed read leaves `data` undefined and the rows keep their fallback.
 */
export function useLineMetaPageQuery(transactionIds: readonly string[], enabled = true) {
  const preview = useHomePreview();
  const client = useQueryClient();
  const ids = useMemo(() => [...new Set(transactionIds.filter((id) => id !== ""))].sort(), [transactionIds]);
  return useQuery({
    queryKey: lineMetaPageQueryKey(preview, ids),
    enabled: enabled && preview === "off" && ids.length > 0,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: (q) => readLineMetaPage(client, preview, ids, q),
  });
}

/** The server's cap on ids per `get_line_meta` call (`(p_ids)[1:200]`). */
export const LINE_META_MAX = 200;

export function lineMetaPageQueryKey(preview: string, ids: readonly string[]) {
  return ["line-meta", preview, "page", ids.join(",")] as const;
}

export async function readLineMetaPage(client: QueryClient, preview: string, ids: readonly string[], q?: Ctx): Promise<Map<string, TxnMeta>> {
  const out = new Map<string, TxnMeta>();
  const missing: string[] = [];
  for (const id of ids) {
    const state = client.getQueryState<TxnMeta | null>(lineMetaQueryKey(preview, id));
    if (state?.data !== undefined && !state.isInvalidated) {
      if (state.data) out.set(id, state.data);
    } else {
      missing.push(id);
    }
  }
  if (missing.length === 0) return out;
  const supabase = await readyClient(q);
  // FLOW-315: `get_line_meta` reads at most LINE_META_MAX ids a call and drops the rest, so a longer
  // list goes in chunks; an id is cached as "no details" only when its own chunk was read.
  const chunks: string[][] = [];
  for (let start = 0; start < missing.length; start += LINE_META_MAX) chunks.push(missing.slice(start, start + LINE_META_MAX));
  const results = await Promise.all(chunks.map((chunk) => supabase.rpc("get_line_meta", { p_ids: chunk })));
  for (const { error } of results) if (error) throw error;
  const asked = new Set(missing);
  for (const { data } of results) {
    for (const row of (await loadReadSchemas()).parseTxnMetaList(data)) if (asked.has(row.transaction_id)) out.set(row.transaction_id, row);
  }
  for (const id of missing) client.setQueryData(lineMetaQueryKey(preview, id), out.get(id) ?? null);
  return out;
}

/**
 * Every write path calls this after it saves: it refetches `keys` on screen and marks every
 * other cached read stale (no read now), so the next screen opened reads again despite the
 * 30-minute freshness (query-client.ts). A write that bypasses useWrite is covered too.
 */
export function useInvalidateBooks() {
  const client = useQueryClient();
  return async (keys: readonly string[] = ["dashboard", "review", "unpaid", "categories", "project", "project-category", "project-waiting", "filed-today", "txn", "home", "breakdown", "breakdown-lines", "line-meta", "profit-months", "missing-bills"]) => {
    await client.invalidateQueries({ refetchType: "none" });
    await invalidateKeys(client, keys);
  };
}

import "../ui/lazy.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type TransactionDetail } from "@flow/shared";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useParams } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { draftFromRead, lineSplitQueryKey, parseLineSplit, parsePreview, readLineDraft, splitHeldByReview, type LineSplitRead, type PartDraft, type RestDraft } from "../line-split";
import { lineSplitPartsLabel, type LineSplitRefusal } from "../line-split-copy";
import { usePreviewSearch, useHomePreview } from "../preview";
import { screenPhase, type ScreenPhase } from "../query-phase";
import { type KindedCategory } from "../reversal";
import { useCategoriesQuery, useDashboardQuery, useTransactionQuery } from "../use-books";
import { useWriteGate } from "../use-is-viewer";
import { assertNoError } from "../use-write";
import { waitForAccessToken } from "../wait-for-session";
import { type ChangeChoice } from "../ui/change-sheet";
import { FormSkeleton } from "../ui/loading-shapes";
import { ScreenState } from "../ui/screen-state";
import { type LineInfo, type LineSplitApi } from "./line-split-parts";
import { LineSplitEditor } from "./line-split-editor";
import { projectChoices } from "../project-groups";

// Moved to their own files (FLOW-807). Import from those files in new code.
export { LINE_SPLIT_KEYS, LINE_SPLIT_MAX_PARTS, type LineInfo, type LineSplitApi } from "./line-split-parts";

/** `get_line_split` for one line. A viewer reads it too. No read in preview or sample. */
export function useLineSplitQuery(transactionId: string, enabled = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: lineSplitQueryKey(transactionId),
    enabled: enabled && preview === "off" && transactionId !== "",
    retry: 1,
    queryFn: async (): Promise<LineSplitRead | null> => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      await waitForAccessToken(supabase);
      const { data, error } = await supabase.rpc("get_line_split", { p_transaction_id: transactionId });
      if (error) throw error;
      return parseLineSplit(data);
    },
  });
}

export function lineInfo(txn: NonNullable<TransactionDetail>, loanSplit = false): LineInfo {
  return {
    id: txn.id,
    amountNet: txn.amount_net,
    direction: txn.direction === "income" ? "income" : "expense",
    currency: txn.currency ?? "ILS",
    categoryId: txn.category_id ?? null,
    categoryName: txn.category_name,
    projectId: txn.project_id ?? null,
    projectName: txn.project_name,
    supplier: txn.supplier_name ?? txn.customer_name ?? txn.description,
    docDate: txn.doc_date,
    reviewBlocked: splitHeldByReview(txn.review_status, txn.review_reason),
    reviewId: txn.review_status === "open" ? txn.review_id ?? null : null,
    sharedReview: txn.review_status === "open" && txn.review_reason === "unallocated_shared",
    loanSplit,
    inPnl: txn.in_pnl_override === true,
  };
}

export function liveLineSplitApi(transactionId: string): LineSplitApi {
  return {
    preview: async (parts) => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      const result = await supabase.rpc("save_line_split", { p_transaction_id: transactionId, p_parts: parts, p_preview: true });
      assertNoError(result);
      return parsePreview(result.data);
    },
    save: async (parts) => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      // A real save returns parts without percent or rest; the screen re-reads the transaction, whose answer seeds the split.
      assertNoError(await supabase.rpc("save_line_split", { p_transaction_id: transactionId, p_parts: parts }));
    },
    // The whole line on one project: it becomes that project's own cost and its shared review closes.
    approveWhole: async (projectId) => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      assertNoError(await supabase.rpc("approve_shared_whole", { p_transaction_id: transactionId, p_project_id: projectId }));
    },
  };
}

export { lineSplitPartsLabel };

/** "מפוצל · N חלקים · לא נספר כאן" on the detail's category and project rows (plan Q9). */
export function lineSplitRowHint(read: LineSplitRead | null | undefined): string | undefined {
  if (!read || read.parts.length === 0 || !read.partsMatch) return undefined;
  return `${lineSplitPartsLabel(read.parts.length)} · לא נספר כאן`;
}

/** Reads the loan split cache the detail already fills, so the entry row can say why it is off. */
export function useLoanSplitFlag(transactionId: string): boolean {
  // Watches the loan panel's cached read without adding an observer that could fetch it.
  const client = useQueryClient();
  const count = useSyncExternalStore(
    (onChange) => client.getQueryCache().subscribe(onChange),
    () => client.getQueryData<{ splits?: unknown[] }>(["loan-split", transactionId])?.splits?.length ?? 0,
  );
  return count > 0;
}

export type LineSplitSample = {
  line: LineInfo;
  categories: KindedCategory[];
  projects: ChangeChoice[];
  split?: LineSplitRead | null;
  /** Rows to open on, in place of the saved split. Stories set the state here, not in a play. */
  parts?: PartDraft[];
  rest?: RestDraft;
  /** The part picker open on load: part `partKey`, starting on its project or its category. */
  target?: { partKey: string; kind: "project" | "category" };
  /** The saving story: fields, links and ✕ stay disabled. */
  saving?: boolean;
  /** A reason the server already gave, as after a refused save. */
  serverError?: LineSplitRefusal;
  /** The hold line is already showing, as after a first ✕. */
  warned?: boolean;
  api?: LineSplitApi;
};

/** `/transactions/:id/split-category`: the full-screen parts editor (plan option A). */
export function LineSplitScreen({ sample, backTo }: { sample?: LineSplitSample; backTo?: string } = {}) {
  const { transactionId = "" } = useParams();
  const search = usePreviewSearch();
  const preview = useHomePreview();
  const live = sample == null;
  const writeGate = useWriteGate(`/transactions/${transactionId}`);
  const txn = useTransactionQuery(live ? transactionId : "");
  const categories = useCategoriesQuery(live);
  const dashboard = useDashboardQuery(live);
  // FLOW-1393: the split read waits for the transaction answer, which seeds it (txn-line-split.ts). A seeded read is
  // fresh, so the query sends nothing; it reads only when the answer left no seed (an unreadable split).
  // FLOW-1400: "answered" means answered for this open. A transaction cached before (a focus return, a write that
  // marked it stale) is already a success at mount while its refetch is under way, so `isSuccess` alone sent both
  // reads. A cache that is fresh at mount (no refetch coming) or an answer that arrived since the open lets the split read go.
  // The open belongs to a line: a step to another line's editor while this screen stays mounted starts a new one.
  const [opened, setOpened] = useState(() => ({ id: transactionId, at: Date.now(), fresh: !txn.isStale }));
  let open = opened;
  if (opened.id !== transactionId) {
    open = { id: transactionId, at: Date.now(), fresh: !txn.isStale };
    setOpened(open);
  }
  const txnAnswered = txn.isSuccess && (open.fresh || txn.dataUpdatedAt >= open.at);
  const split = useLineSplitQuery(transactionId, live && txnAnswered);
  // FLOW-1400: get_transaction carries `loan_split` (null: no loan leg on the line), which is exactly "the line has a loan leg"
  // (get_loan_split reads private.loan_parts, the loan legs, as the count below does), so the count is read only
  // when the answer left it out (an older payload or an unreadable one).
  const carriedLoan = txn.data?.loan_split;
  const loanCarried = carriedLoan !== undefined;
  const loan = useQuery({
    queryKey: ["line-split-loan", transactionId],
    enabled: live && preview === "off" && transactionId !== "" && txn.isSuccess && !loanCarried,
    retry: 1,
    queryFn: async (): Promise<boolean> => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      const { count, error } = await supabase.from("legs").select("id", { count: "exact", head: true }).eq("transaction_id", transactionId).not("loan_id", "is", null);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
  const api = useMemo(() => sample?.api ?? liveLineSplitApi(transactionId), [sample?.api, transactionId]);
  const fallback = backTo ?? `/transactions/${transactionId}${search}`;
  if (live && writeGate !== "show" && writeGate !== "wait") return writeGate;
  if (sample) {
    return (
      <LineSplitEditor
        line={sample.line}
        categories={sample.categories}
        projects={sample.projects}
        split={sample.split ?? null}
        initial={sample.parts != null || sample.rest != null
          ? { parts: sample.parts ?? [], rest: sample.rest ?? { categoryId: null, projectId: null } }
          : draftFromRead(sample.split, sample.line.categoryId)}
        initialTarget={sample.target}
        api={api}
        draftId=""
        fallback={fallback}
        sampleSaving={sample.saving === true}
        initialError={sample.serverError}
        initialWarned={sample.warned === true}
      />
    );
  }
  const queries = [txn, categories, dashboard, split];
  const phases = [...queries.map((query) => screenPhase(preview, query)), !loanCarried && loan.isPending ? ({ kind: "loading" } as const) : ({ kind: "ready" } as const)];
  // FLOW-1137: while the role loads, the form's skeleton shows (a write route waits for the role).
  const phase: ScreenPhase = writeGate === "wait"
    ? { kind: "loading" }
    : phases.find((item) => item.kind === "error")
      ?? phases.find((item) => item.kind !== "ready")
      ?? (txn.data ? { kind: "ready" } : { kind: "empty" });
  if (phase.kind !== "ready" || !txn.data) {
    return (
      <ScreenState
        title="פיצול"
        backTo={fallback}
        phase={phase.kind === "ready" ? { kind: "empty" } : phase}
        onRetry={() => { for (const query of queries) void query.refetch(); }}
        empty={<p className="ui-page-pad t-caption t-muted">אין תנועה להצגה.</p>}
        loading={<FormSkeleton figure fields={3} />}
      />
    );
  }
  const line = lineInfo(txn.data, loanCarried ? carriedLoan !== null : loan.data === true);
  const projects: ChangeChoice[] = projectChoices(dashboard.data);
  const initial = readLineDraft(transactionId) ?? draftFromRead(split.data, line.categoryId);
  return (
    <LineSplitEditor
      key={transactionId}
      line={line}
      categories={categories.data ?? []}
      projects={projects}
      split={split.data ?? null}
      initial={initial}
      api={api}
      draftId={transactionId}
      fallback={fallback}
    />
  );
}

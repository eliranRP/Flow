import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { Database, LoanKind, LoanSplitPart, LoanStatus } from "@flow/shared";
import { getSupabase } from "../lib/supabase";
import { assertNoError } from "../use-write";
import {
  LOAN_DETAIL_COLUMNS,
  readLoanPayments,
  readLoanRow,
  type LoanCategory,
  type LoanDetail,
  type LoanDetailDbRow,
  type LoanPayment,
  type LoanEscrowRow,
  type LoanRateRow,
} from "./loan-detail-data";
import { nextPaymentOf, type LoanListRow } from "./loan-list";
import { israelToday } from "../ui/date-math";
import type { LoanProjectChoice } from "./loan-project-picker";
import { usePropertyReturnsQuery } from "./project-returns-data";

/** FLOW-1046: a sample loan's next payment for its list row, as the live read gives it. */
function nextOf(loan: Parameters<typeof nextPaymentOf>[0]): Pick<LoanListRow, "next"> {
  const next = nextPaymentOf(loan, israelToday());
  return next == null ? {} : { next };
}

/**
 * FLOW-106 B / FLOW-110: where the loan page reads and writes. Live reads go through react-query;
 * writes go through RPCs (update_loan, save_loan_rate, delete_loan_rate, delete_loan, restore_loan;
 * FLOW-854; confirm_loan_split_review and its dry run loan_split_review_clearable, FLOW-1423). Stories, the dev fixture and tests use `memoryLoanStore`, with the same write shape, so
 * every sheet and undo runs with no network.
 */

export type LoanBundle = {
  loan: LoanDetail;
  payments: LoanPayment[];
  categories: LoanCategory[];
  /**
   * FLOW-473 (decision 0253): the loan was paid out at closing (a Sub2 mortgage taken over, a lender
   * who paid the title company): its project's returns name it in taken_over_loans (decision 0246).
   * Only such a loan shows סכום ששולם בסגירה. Absent is false.
   */
  paidAtClosing?: boolean;
};

/** What the page edits on the loan row, in the app's words. */
export type LoanPatch = {
  status?: LoanStatus;
  closedOn?: string | null;
  refinancedIntoId?: string | null;
  projectId?: string | null;
  categoryIds?: Partial<Record<LoanSplitPart, string | null>>;
  kind?: LoanKind;
  interestOnlyMonths?: number | null;
  amortizationMonths?: number | null;
  termMonths?: number | null;
  paymentMinor?: bigint | null;
  escrowMinor?: bigint;
};

export type LoanRateWrite = { id?: string; effectiveDate: string; annualRatePpm: number };

/** FLOW-1435: the escrow from a day on. */
export type LoanEscrowWrite = { id?: string; effectiveDate: string; escrowMinor: bigint; note?: string | null };

export type LoanWrites = {
  update: (loanId: string, patch: LoanPatch) => Promise<void>;
  /** Adds a rate row, or changes one by id. Returns the row's id. */
  saveRate: (loan: Pick<LoanDetail, "id">, rate: LoanRateWrite) => Promise<string>;
  deleteRate: (rateId: string) => Promise<void>;
  /** FLOW-1435 save_loan_payment_change: adds an escrow change, or changes one by id. Returns its id. */
  saveEscrow: (loan: Pick<LoanDetail, "id">, change: LoanEscrowWrite) => Promise<string>;
  deleteEscrow: (changeId: string) => Promise<void>;
  /** delete_loan: the loan, its rates and its split parts. Returns how many payments count whole again. */
  deleteLoan: (loanId: string) => Promise<{ payments: number }>;
  /** restore_loan: the app's undo of a delete. */
  restoreLoan: (loanId: string) => Promise<void>;
  /** FLOW-466 set_loan_closing_paid: what the loan paid at closing (null: the whole principal). Returns the amount before. */
  setClosingPaid: (loanId: string, minor: bigint | null) => Promise<{ prior: bigint | null }>;
  /**
   * FLOW-1423 confirm_loan_split_review: the loan's flagged payments are correct. Returns how many were confirmed and how
   * many the loan rules kept flagged (their parts no longer match the line). No undo: only the server flags a payment.
   */
  confirmReview: (loanId: string) => Promise<LoanReviewConfirmed>;
  /**
   * FLOW-1423 loan_split_review_clearable: confirmReview's dry run (it writes nothing). How many of the flagged payments
   * a confirm would clear; the page offers הפרטים נכונים only when it is above 0 (the owner's pick, 2026-12-04).
   */
  reviewClearable: (loanId: string) => Promise<LoanReviewClearable>;
};

export type LoanReviewConfirmed = { confirmed: number; left: number };
export type LoanReviewClearable = { clearable: number };

/** The RPC's answer, read defensively. */
export function readReviewConfirmed(data: unknown): LoanReviewConfirmed {
  const row = data as { confirmed?: unknown; left?: unknown } | null;
  return {
    confirmed: typeof row?.confirmed === "number" ? row.confirmed : 0,
    left: typeof row?.left === "number" ? row.left : 0,
  };
}

/** The dry run's answer, read defensively: anything unreadable is 0, so the page offers nothing. */
export function readReviewClearable(data: unknown): LoanReviewClearable {
  const row = data as { clearable?: unknown } | null;
  return { clearable: typeof row?.clearable === "number" ? row.clearable : 0 };
}

const PART_COLUMN: Record<LoanSplitPart, "interest_category_id" | "escrow_category_id" | "principal_category_id" | "fees_category_id"> = {
  interest: "interest_category_id",
  escrow: "escrow_category_id",
  principal: "principal_category_id",
  fees: "fees_category_id",
};

/** The loans columns a patch writes. */
type LoanUpdate = Database["public"]["Tables"]["loans"]["Update"];

export function patchColumns(patch: LoanPatch): LoanUpdate {
  const columns: LoanUpdate = {};
  if (patch.status !== undefined) columns.status = patch.status;
  if (patch.closedOn !== undefined) columns.closed_on = patch.closedOn;
  if (patch.refinancedIntoId !== undefined) columns.refinanced_into_id = patch.refinancedIntoId;
  if (patch.projectId !== undefined) columns.project_id = patch.projectId;
  for (const [part, id] of Object.entries(patch.categoryIds ?? {}) as Array<[LoanSplitPart, string | null]>) {
    columns[PART_COLUMN[part]] = id;
  }
  if (patch.kind !== undefined) columns.kind = patch.kind;
  if (patch.interestOnlyMonths !== undefined) columns.interest_only_months = patch.interestOnlyMonths;
  if (patch.amortizationMonths !== undefined) columns.amortization_months = patch.amortizationMonths;
  if (patch.termMonths !== undefined) columns.term_months = patch.termMonths;
  if (patch.paymentMinor !== undefined) columns.payment_minor = patch.paymentMinor == null ? null : Number(patch.paymentMinor);
  if (patch.escrowMinor !== undefined) columns.escrow_minor = Number(patch.escrowMinor);
  return columns;
}

/** The patch that puts back what `patch` changed. */
export function inversePatch(loan: LoanDetail, patch: LoanPatch): LoanPatch {
  const back: LoanPatch = {};
  if (patch.status !== undefined) back.status = loan.status;
  if (patch.closedOn !== undefined) back.closedOn = loan.closedOn;
  if (patch.refinancedIntoId !== undefined) back.refinancedIntoId = loan.refinancedIntoId;
  if (patch.projectId !== undefined) back.projectId = loan.projectId;
  if (patch.categoryIds) {
    back.categoryIds = {};
    for (const part of Object.keys(patch.categoryIds) as LoanSplitPart[]) back.categoryIds[part] = loan.categoryIds[part];
  }
  if (patch.kind !== undefined) back.kind = loan.kind;
  if (patch.interestOnlyMonths !== undefined) back.interestOnlyMonths = loan.interestOnlyMonths;
  if (patch.amortizationMonths !== undefined) back.amortizationMonths = loan.amortizationMonths;
  if (patch.termMonths !== undefined) back.termMonths = loan.termMonths;
  if (patch.paymentMinor !== undefined) back.paymentMinor = loan.paymentMinor;
  if (patch.escrowMinor !== undefined) back.escrowMinor = loan.escrowMinor;
  return back;
}

export function applyPatch(loan: LoanDetail, patch: LoanPatch): LoanDetail {
  return {
    ...loan,
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.closedOn !== undefined ? { closedOn: patch.closedOn } : {}),
    ...(patch.refinancedIntoId !== undefined ? { refinancedIntoId: patch.refinancedIntoId } : {}),
    ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
    ...(patch.categoryIds ? { categoryIds: { ...loan.categoryIds, ...patch.categoryIds } } : {}),
    ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
    ...(patch.interestOnlyMonths !== undefined ? { interestOnlyMonths: patch.interestOnlyMonths } : {}),
    ...(patch.amortizationMonths !== undefined ? { amortizationMonths: patch.amortizationMonths } : {}),
    ...(patch.termMonths !== undefined ? { termMonths: patch.termMonths } : {}),
    ...(patch.paymentMinor !== undefined ? { paymentMinor: patch.paymentMinor } : {}),
    ...(patch.escrowMinor !== undefined ? { escrowMinor: patch.escrowMinor } : {}),
  };
}

function refused(): Error {
  return Object.assign(new Error("forbidden"), { code: "42501" });
}

/**
 * The live writes. Each RPC refuses another company's row, or a viewer, with 42501 "forbidden";
 * a missing id back is read the same way.
 */
export const liveLoanWrites: LoanWrites = {
  update: async (loanId, patch) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("update_loan", { p_loan_id: loanId, p_patch: patchColumns(patch) });
    assertNoError(result);
    if (typeof result.data !== "string") throw refused();
  },
  saveRate: async (loan, rate) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    // With an id it changes that row; without, one row per day: a second rate on the same day replaces it.
    const result = await supabase.rpc("save_loan_rate", {
      p_loan_id: loan.id,
      p_effective_date: rate.effectiveDate,
      p_annual_rate_ppm: rate.annualRatePpm,
      ...(rate.id != null ? { p_loan_rate_id: rate.id } : {}),
    });
    assertNoError(result);
    if (typeof result.data !== "string") throw refused();
    return result.data;
  },
  deleteRate: async (rateId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("delete_loan_rate", { p_loan_rate_id: rateId });
    assertNoError(result);
    if (typeof result.data !== "string") throw refused();
  },
  saveEscrow: async (loan, change) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    // With an id it changes that change; without, one per day: a second on the same day replaces it.
    const result = await supabase.rpc("save_loan_payment_change", {
      p_loan_id: loan.id,
      p_effective_date: change.effectiveDate,
      // The generated Args type the bigint as number.
      p_escrow_minor: Number(change.escrowMinor),
      ...(change.note != null ? { p_note: change.note } : {}),
      ...(change.id != null ? { p_change_id: change.id } : {}),
    });
    assertNoError(result);
    if (typeof result.data !== "string") throw refused();
    return result.data;
  },
  deleteEscrow: async (changeId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("delete_loan_payment_change", { p_change_id: changeId });
    assertNoError(result);
    if (typeof result.data !== "string") throw refused();
  },
  deleteLoan: async (loanId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("delete_loan", { p_loan_id: loanId });
    assertNoError(result);
    const data = result.data as { payments?: unknown } | null;
    return { payments: typeof data?.payments === "number" ? data.payments : 0 };
  },
  restoreLoan: async (loanId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    assertNoError(await supabase.rpc("restore_loan", { p_loan_id: loanId }));
  },
  setClosingPaid: async (loanId, minor) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    // The generated Args type the bigint as number; null clears it to the whole principal.
    const result = await supabase.rpc("set_loan_closing_paid", { p_loan_id: loanId, p_closing_paid_minor: (minor == null ? null : Number(minor)) as number });
    assertNoError(result);
    const prior = (result.data as { prior?: unknown } | null)?.prior;
    return { prior: typeof prior === "number" ? BigInt(prior) : null };
  },
  confirmReview: async (loanId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("confirm_loan_split_review", { p_loan_id: loanId });
    assertNoError(result);
    return readReviewConfirmed(result.data);
  },
  reviewClearable: async (loanId) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("supabase");
    const result = await supabase.rpc("loan_split_review_clearable", { p_loan_id: loanId });
    assertNoError(result);
    return readReviewClearable(result.data);
  },
};

export type LoanRead =
  | { phase: "loading" }
  | { phase: "error"; retry: () => void; retrying: boolean }
  | { phase: "missing" }
  | { phase: "ready"; bundle: LoanBundle; /** When the live read landed (the offline line, FLOW-962). */ readAt?: number };

/** The live read of one loan's page: the loan with its rates and balance, its payments, and the categories. */
export function useLiveLoan(loanId: string, active: boolean): LoanRead {
  const client = useQueryClient();
  const loan = useQuery({
    queryKey: ["loans", "detail", loanId],
    enabled: active && loanId !== "",
    retry: false,
    queryFn: async (): Promise<LoanDetail | null> => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      const row = await supabase.from("loans").select(LOAN_DETAIL_COLUMNS).eq("id", loanId).maybeSingle();
      assertNoError(row);
      if (row.data == null) return null;
      const balance = await supabase.from("loan_balances").select("balance_minor, flagged_parts").eq("loan_id", loanId).maybeSingle();
      assertNoError(balance);
      const data = row.data as unknown as LoanDetailDbRow;
      return readLoanRow(data, balance.data == null ? null : {
        balanceMinor: BigInt(balance.data.balance_minor ?? 0),
        flaggedParts: balance.data.flagged_parts ?? 0,
      });
    },
  });
  const payments = useQuery({
    queryKey: ["loans", "payments", loanId],
    enabled: active && loanId !== "" && loan.data != null,
    retry: false,
    queryFn: async (): Promise<LoanPayment[]> => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      const result = await supabase.rpc("mcp_loan_payments", { p_loan_id: loanId });
      assertNoError(result);
      return readLoanPayments(result.data);
    },
  });
  const categories = useQuery({
    queryKey: ["categories", "loan-parts"],
    enabled: active && loan.data != null,
    retry: false,
    queryFn: async (): Promise<LoanCategory[]> => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("supabase");
      const result = await supabase
        .from("categories")
        .select("id, name, kind, loan_part, excluded_from_pnl, hidden")
        .order("sort_order");
      assertNoError(result);
      return (result.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind,
        loanPart: row.loan_part,
        excludedFromPnl: row.excluded_from_pnl,
        hidden: row.hidden,
      }));
    },
  });
  // FLOW-473: the project's returns say whether the loan was paid out at closing. The page does not
  // wait for them, nor fail with them: until they land the closing row stays hidden.
  const projectId = loan.data?.projectId ?? "";
  const returns = usePropertyReturnsQuery(projectId, active && projectId !== "");
  if (loan.isLoading || (loan.data != null && (payments.isLoading || categories.isLoading))) return { phase: "loading" };
  if (loan.isError || payments.isError || categories.isError) {
    return {
      phase: "error",
      retrying: loan.isFetching || payments.isFetching || categories.isFetching,
      retry: () => { void client.refetchQueries({ queryKey: ["loans", "detail", loanId] }); void payments.refetch(); void categories.refetch(); },
    };
  }
  if (loan.data == null) return { phase: "missing" };
  const paidAtClosing = projectId !== "" && (returns.data?.inputs.takenOverLoans.some((row) => row.id === loanId) ?? false);
  return { phase: "ready", bundle: { loan: loan.data, payments: payments.data ?? [], categories: categories.data ?? [], paidAtClosing }, readAt: loan.dataUpdatedAt };
}

/** A sample loan page: what a memory store holds for one loan. */
export type LoanSample = LoanBundle & { projectName?: string | null };

export type MemoryLoanStore = LoanWrites & {
  read: (loanId: string) => LoanRead;
  rows: () => LoanListRow[];
  projects: LoanProjectChoice[];
  subscribe: (listener: () => void) => () => void;
  version: () => number;
};

/**
 * An in-memory loan store for stories, the dev fixture and tests. `refuse` answers a write
 * kind with that server reason; `phase` pins the page to loading or error.
 */
export function memoryLoanStore(
  samples: readonly LoanSample[],
  options: {
    projects?: LoanProjectChoice[];
    phase?: "loading" | "error";
    refuse?: Partial<Record<"update" | "saveRate" | "deleteRate" | "saveEscrow" | "deleteEscrow" | "deleteLoan" | "restoreLoan" | "setClosingPaid" | "confirmReview", string>>;
    /** FLOW-1423: payments (transaction ids) whose parts the loan rules refuse, so a confirm leaves them flagged. */
    keepFlagged?: readonly string[];
    /** Milliseconds each write waits, so a busy state can be seen. */
    delayMs?: number;
  } = {},
): MemoryLoanStore {
  const live = new Map(samples.map((sample) => [sample.loan.id, { ...sample, loan: { ...sample.loan } }]));
  const deleted = new Map<string, LoanSample>();
  const listeners = new Set<() => void>();
  let version = 0;
  let rateSeq = 0;
  const projects = options.projects ?? [];
  const emit = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const wait = () => new Promise<void>((resolve) => { setTimeout(resolve, options.delayMs ?? 0); });
  const guard = (kind: keyof NonNullable<typeof options.refuse>) => {
    const reason = options.refuse?.[kind];
    if (reason != null) throw Object.assign(new Error(reason), reason === "forbidden" ? { code: "42501" } : reason === "validation" ? { code: "22023" } : {});
  };
  const find = (loanId: string) => {
    const sample = live.get(loanId);
    if (!sample) throw new Error("loan not found");
    return sample;
  };
  const sortRates = (rates: LoanRateRow[]) => [...rates].sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : -1));
  const sortEscrow = (rows: LoanEscrowRow[]) => [...rows].sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : -1));
  return {
    projects,
    read: (loanId) => {
      if (options.phase === "loading") return { phase: "loading" };
      if (options.phase === "error") return { phase: "error", retry: () => undefined, retrying: false };
      const sample = live.get(loanId);
      return sample ? { phase: "ready", bundle: sample } : { phase: "missing" };
    },
    rows: () => [...live.values()].map((sample) => ({
      id: sample.loan.id,
      name: sample.loan.name,
      currency: sample.loan.currency,
      balanceMinor: sample.loan.balanceMinor,
      flaggedParts: sample.loan.flaggedParts,
      projectId: sample.loan.projectId,
      projectName: projects.find((project) => project.id === sample.loan.projectId)?.name ?? sample.projectName ?? null,
      kind: sample.loan.kind,
      status: sample.loan.status,
      closedOn: sample.loan.closedOn,
      ...nextOf(sample.loan),
    })),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    version: () => version,
    update: async (loanId, patch) => {
      await wait();
      guard("update");
      const sample = find(loanId);
      if (patch.status != null && patch.status !== "open" && patch.closedOn != null) {
        const last = sample.payments.reduce<string | null>((max, payment) => (max == null || payment.docDate > max ? payment.docDate : max), null);
        if (last != null && patch.closedOn < last) throw new Error("loan_payments_after_close");
      }
      live.set(loanId, { ...sample, loan: applyPatch(sample.loan, patch) });
      emit();
    },
    saveRate: async (loan, rate) => {
      await wait();
      guard("saveRate");
      const sample = find(loan.id);
      if (rate.effectiveDate < sample.loan.startDate) throw new Error("rate before the loan start");
      const others = sample.loan.rates.filter((row) => row.id !== rate.id && row.effectiveDate !== rate.effectiveDate);
      const sameDay = sample.loan.rates.find((row) => row.effectiveDate === rate.effectiveDate && row.id !== rate.id);
      rateSeq += 1;
      const id = rate.id ?? sameDay?.id ?? `rate-${String(rateSeq)}`;
      live.set(loan.id, { ...sample, loan: { ...sample.loan, rates: sortRates([...others, { id, effectiveDate: rate.effectiveDate, annualRatePpm: rate.annualRatePpm }]) } });
      emit();
      return id;
    },
    deleteRate: async (rateId) => {
      await wait();
      guard("deleteRate");
      for (const [id, sample] of live) {
        if (sample.loan.rates.some((row) => row.id === rateId)) {
          live.set(id, { ...sample, loan: { ...sample.loan, rates: sample.loan.rates.filter((row) => row.id !== rateId) } });
          emit();
          return;
        }
      }
      throw new Error("rate not found");
    },
    saveEscrow: async (loan, change) => {
      await wait();
      guard("saveEscrow");
      const sample = find(loan.id);
      if (sample.loan.kind === "demand") throw new Error("a demand loan has no escrow");
      if (change.effectiveDate < sample.loan.startDate) throw new Error("payment change before the loan start");
      const others = sample.loan.escrowChanges.filter((row) => row.id !== change.id && row.effectiveDate !== change.effectiveDate);
      const sameDay = sample.loan.escrowChanges.find((row) => row.effectiveDate === change.effectiveDate && row.id !== change.id);
      rateSeq += 1;
      const id = change.id ?? sameDay?.id ?? `escrow-${String(rateSeq)}`;
      const row: LoanEscrowRow = { id, effectiveDate: change.effectiveDate, escrowMinor: change.escrowMinor, note: change.note ?? null };
      live.set(loan.id, { ...sample, loan: { ...sample.loan, escrowChanges: sortEscrow([...others, row]) } });
      emit();
      return id;
    },
    deleteEscrow: async (changeId) => {
      await wait();
      guard("deleteEscrow");
      for (const [id, sample] of live) {
        if (sample.loan.escrowChanges.some((row) => row.id === changeId)) {
          live.set(id, { ...sample, loan: { ...sample.loan, escrowChanges: sample.loan.escrowChanges.filter((row) => row.id !== changeId) } });
          emit();
          return;
        }
      }
      throw new Error("payment change not found");
    },
    deleteLoan: async (loanId) => {
      await wait();
      guard("deleteLoan");
      const sample = find(loanId);
      live.delete(loanId);
      deleted.set(loanId, sample);
      emit();
      return { payments: sample.payments.length };
    },
    setClosingPaid: async (loanId, minor) => {
      await wait();
      guard("setClosingPaid");
      const sample = find(loanId);
      if (minor != null && (minor < 0n || minor > sample.loan.principalMinor)) throw Object.assign(new Error("validation"), { code: "22023" });
      live.set(loanId, { ...sample, loan: { ...sample.loan, closingPaidMinor: minor } });
      emit();
      return { prior: sample.loan.closingPaidMinor };
    },
    confirmReview: async (loanId) => {
      await wait();
      guard("confirmReview");
      const sample = find(loanId);
      const keep = new Set(options.keepFlagged ?? []);
      let confirmed = 0;
      const payments = sample.payments.map((payment) => {
        if (!payment.needsReview || keep.has(payment.transactionId)) return payment;
        confirmed += 1;
        return { ...payment, needsReview: false };
      });
      const flaggedParts = payments.reduce((sum, payment) => sum + (payment.needsReview ? payment.parts : 0), 0);
      live.set(loanId, { ...sample, payments, loan: { ...sample.loan, flaggedParts } });
      emit();
      return { confirmed, left: payments.filter((payment) => payment.needsReview).length };
    },
    reviewClearable: async (loanId) => {
      await wait();
      const keep = new Set(options.keepFlagged ?? []);
      const clearable = find(loanId).payments.filter((payment) => payment.needsReview && !keep.has(payment.transactionId)).length;
      return { clearable };
    },
    restoreLoan: async (loanId) => {
      await wait();
      guard("restoreLoan");
      const sample = deleted.get(loanId);
      if (!sample) throw new Error("loan not found");
      deleted.delete(loanId);
      live.set(loanId, sample);
      emit();
    },
  };
}

/** Re-renders when a memory store changes. */
export function useMemoryLoanStore(store: MemoryLoanStore | null): number {
  return useSyncExternalStore(
    (listener) => (store ? store.subscribe(listener) : () => undefined),
    () => (store ? store.version() : 0),
    () => (store ? store.version() : 0),
  );
}

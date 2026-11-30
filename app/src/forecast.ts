import { formatAmountText, type MissingBill, type PaymentRecurring, type RecurringChange } from "@flow/shared";
import { useQuery } from "@tanstack/react-query";
import { loadReadSchemas } from "./load-read-schemas";
import { useHomePreview, type HomePreview } from "./preview";
import { readyClient } from "./ready-client";

/**
 * Jev missing bills and expected months (FLOW-403, plan option A, decision 0131). Every figure
 * and date is the server's; the app never sums a total of its own.
 */

/** The project page shows this many months, the open one first (plan default 1). */

export function abs(minor: bigint): bigint {
  return minor < 0n ? -minor : minor;
}

/** The party's name, or "" when the row has none: a customer's on income (decision 0175), else the supplier's. */
function knownPartyName(row: { party_name?: string | null; supplier_name: string }): string {
  return row.party_name != null && row.party_name !== "" ? row.party_name : row.supplier_name;
}

/** The party's name for display: ללא שם when the row has none. */
export function partyName(row: { party_name?: string | null; supplier_name: string }): string {
  const name = knownPartyName(row);
  return name === "" ? "ללא שם" : name;
}

/** The Home pending card's late rows: a count, never a total (plan default 3). Income reads תנועות. */
export function missingBillsTitle(count: number, income = false): string {
  if (income) return count === 1 ? "תנועה קבועה אחת לא הגיעה" : `${String(count)} תנועות קבועות לא הגיעו`;
  return count === 1 ? "חשבון אחד לא הגיע" : `${String(count)} חשבונות לא הגיעו`;
}

/**
 * FLOW-1246: the party's name when a list holds exactly one late item of that direction and it has a
 * name. Two or more, or none, return undefined: the row keeps its count.
 */
export function lateItemName(rows: readonly MissingBill[], income: boolean): string | undefined {
  const only = onlyLate(rows, income);
  if (only == null) return undefined;
  const name = knownPartyName(only);
  return name === "" ? undefined : name;
}

/** FLOW-1247: the one late item's party and project, the charge page its row opens (chargeHref). */
export type LateTarget = { partyId: string; projectId: string | null };

/** FLOW-1247: the target of the one late item of that direction; undefined with two or more, none, or no party. */
export function lateTarget(rows: readonly MissingBill[], income: boolean): LateTarget | undefined {
  const only = onlyLate(rows, income);
  if (only?.party_id == null) return undefined;
  return { partyId: only.party_id, projectId: only.project_id ?? null };
}

/** The late item of that direction when there is exactly one. */
function onlyLate(rows: readonly MissingBill[], income: boolean): MissingBill | undefined {
  const items = rows.filter((row) => (row.direction === "income") === income);
  const [only] = items;
  return items.length === 1 ? only : undefined;
}

/** FLOW-415 (b-2): Home counts late bills and late income on their own rows. */
export function lateCounts(rows: readonly Pick<MissingBill, "direction">[]): { expense: number; income: number } {
  const income = rows.filter((row) => row.direction === "income").length;
  return { expense: rows.length - income, income };
}

export type ChargeChangeView = {
  id: string;
  /** "חשמל עלה" or "חשמל ירד" (the board words no percent; the row's hint carries the amounts). */
  title: string;
  /** A drop draws the down arrow. */
  down: boolean;
  /** "₪2,550" and "₪1,850", unsigned. */
  now: string;
  usual: string;
  /** The payment's page. */
  href: string;
};

/**
 * FLOW-415 (layout A): Home's rows for the recurring charges this month that are 20% or more off
 * their usual amount (`recurring_changes`). The server picks them and computes the percent; the app
 * only words it. No category falls back to the party's name.
 */
export function chargeChangeViews(rows: readonly RecurringChange[], search: string): ChargeChangeView[] {
  return rows.map((row) => {
    const name = row.category_name != null && row.category_name !== "" ? row.category_name : partyName(row);
    const percent = row.change_percent;
    return {
      id: row.transaction_id,
      title: `${name} ${percent < 0 ? "ירד" : "עלה"}`,
      down: percent < 0,
      now: formatAmountText(abs(row.amount_minor), row.currency),
      usual: formatAmountText(abs(row.typical_amount_minor), row.currency),
      href: `/transactions/${row.transaction_id}${search}`,
    };
  });
}

/** FLOW-1364: Home's late bills; home-early-reads.ts starts this same read at boot. */
export function missingBillsQueryOptions(preview: HomePreview) {
  return {
    queryKey: ["missing-bills", preview],
    queryFn: async (): Promise<MissingBill[]> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("missing_bills", {});
      if (error) throw error;
      return (await loadReadSchemas()).missingBillsSchema.parse(data);
    },
  };
}

export function useMissingBillsQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...missingBillsQueryOptions(preview), enabled: active && preview === "off" });
}

/** FLOW-415: Home's big changes. A failed read just hides the rows. */
export function recurringChangesQueryOptions(preview: HomePreview) {
  return {
    queryKey: ["recurring-changes", preview],
    // FLOW-1352: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<RecurringChange[]> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("recurring_changes", {});
      if (error) throw error;
      return (await loadReadSchemas()).recurringChangesSchema.parse(data);
    },
  };
}

export function useRecurringChangesQuery(active = true) {
  const preview = useHomePreview();
  return useQuery({ ...recurringChangesQueryOptions(preview), enabled: active && preview === "off" });
}

/**
 * FLOW-441: one project's big changes, each measured on the project's own share of the payer's
 * lines (split parts counted), opening a line that is the project's. Under Home's key, so a hide
 * refreshes both. A failed read just hides the rows.
 */
export function useProjectRecurringChangesQuery(projectId: string, active = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["recurring-changes", preview, "project", projectId],
    enabled: active && preview === "off" && projectId !== "",
    // FLOW-1363: no signal (shared by several screens): a query that used its signal is cancelled when its last observer leaves, so a tab change sent it again.
    queryFn: async (): Promise<RecurringChange[]> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("project_recurring_changes", { p_project: projectId });
      if (error) throw error;
      // Null: the project is not this company's.
      return data == null ? [] : (await loadReadSchemas()).recurringChangesSchema.parse(data);
    },
  });
}

/** FLOW-415: one payment's recurring switch. */
export function usePaymentRecurringQuery(transactionId: string, active = true) {
  const preview = useHomePreview();
  return useQuery({
    queryKey: ["payment-recurring", preview, transactionId],
    enabled: active && preview === "off" && transactionId !== "",
    queryFn: async (): Promise<PaymentRecurring> => {
      const supabase = await readyClient();
      const { data, error } = await supabase.rpc("payment_recurring", { p_id: transactionId });
      if (error) throw error;
      return (await loadReadSchemas()).paymentRecurringSchema.parse(data);
    },
  });
}


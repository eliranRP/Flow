import type { LoanCategory, LoanDetail, LoanPayment } from "../screens/loan-detail-data";
import { memoryLoanStore, type LoanSample, type MemoryLoanStore } from "../screens/loan-detail-store";
import type { LoanProjectChoice } from "../screens/loan-project-picker";

/**
 * FLOW-106 B / FLOW-110. Invented loans for the loan page's stories, the dev e2e route, unit
 * tests and `?preview=1`: no real lenders, amounts or ids.
 */

export const SAMPLE_LOAN_CATEGORIES: LoanCategory[] = [
  { id: "cat-interest", name: "ריבית", kind: "expense", loanPart: "interest", excludedFromPnl: false, hidden: false },
  { id: "cat-escrow", name: "מסים וביטוח", kind: "expense", loanPart: "escrow", excludedFromPnl: false, hidden: false },
  { id: "cat-principal", name: "תשלומי הלוואה", kind: "expense", loanPart: "principal", excludedFromPnl: true, hidden: false },
  { id: "cat-bridge", name: "ריבית הלוואות גישור", kind: "expense", loanPart: null, excludedFromPnl: false, hidden: false },
  { id: "cat-bank", name: "עמלות בנק", kind: "expense", loanPart: null, excludedFromPnl: false, hidden: false },
  { id: "cat-closing", name: "עלויות סגירה", kind: "expense", loanPart: null, excludedFromPnl: true, hidden: false },
  { id: "cat-office", name: "הוצאות משרד", kind: "expense", loanPart: null, excludedFromPnl: false, hidden: false },
  { id: "cat-partner", name: "קרן הלוואות שותפים", kind: "expense", loanPart: null, excludedFromPnl: true, hidden: false },
  { id: "cat-old", name: "ישנה", kind: "expense", loanPart: null, excludedFromPnl: false, hidden: true },
  { id: "cat-rent", name: "שכירות", kind: "income", loanPart: null, excludedFromPnl: false, hidden: false },
];

export const SAMPLE_LOAN_PROJECTS: LoanProjectChoice[] = [
  { id: "proj-a", name: "שיפוץ דוגמה 12", status: "active", code: "P-12" },
  { id: "proj-b", name: "בית דוגמה 9", status: "active", code: "P-9" },
  { id: "proj-c", name: "דירה דוגמה 8", status: "finished", code: "P-3" },
];

const NO_CATEGORIES = { interest: null, escrow: null, principal: null, fees: null };

function payment(id: string, docDate: string, parts: { interest: bigint; escrow?: bigint; principal: bigint; fees?: bigint }, needsReview = false): LoanPayment {
  const escrow = parts.escrow ?? 0n;
  const fees = parts.fees ?? 0n;
  return {
    transactionId: id,
    docDate,
    needsReview,
    interestMinor: parts.interest,
    escrowMinor: escrow,
    principalMinor: parts.principal,
    feesMinor: fees,
    totalMinor: parts.interest + escrow + parts.principal + fees,
    // FLOW-427 (C20-3): as the server data counts them, only the parts with an amount.
    parts: [parts.interest, escrow, parts.principal, fees].filter((minor) => minor !== 0n).length,
  };
}

export const SAMPLE_INTEREST_ONLY: LoanDetail = {
  id: "loan-bridge",
  companyId: "company-sample",
  name: "הלוואת גישור",
  currency: "USD",
  principalMinor: 21_000_000n,
  annualRatePpm: 105_000,
  termMonths: 7,
  startDate: "2026-07-01",
  paymentMinor: 183_750n,
  escrowMinor: 0n,
  kind: "interest_only",
  interestOnlyMonths: 7,
  amortizationMonths: null,
  status: "open",
  closedOn: null,
  refinancedIntoId: null,
  projectId: "proj-b",
  closingPaidMinor: null,
  categoryIds: { interest: "cat-bridge", escrow: null, principal: null, fees: null },
  rates: [],
  escrowChanges: [],
  balanceMinor: 21_000_000n,
  flaggedParts: 0,
};

/**
 * The mortgage's history (FLOW-139c), worked backward from its balance today: the payments of 01/2025 to
 * 10/2026 (`count` of them, the last one in `lastYear`/`lastMonth`), paid on the 7th. Each payment's
 * interest is the balance before it at the rate per month, the rest of the principal-and-interest is
 * principal, and the escrow is the same every month. Walking back from `balance` keeps the schedule and
 * the balance in agreement.
 */
function mortgageHistory(balance: bigint, ratePpm: number, piMinor: bigint, escrow: bigint, lastYear: number, lastMonth: number, count: number): LoanPayment[] {
  const rate = BigInt(ratePpm);
  const list: LoanPayment[] = [];
  let after = balance;
  for (let back = 0; back < count; back += 1) {
    const monthIndex = lastYear * 12 + (lastMonth - 1) - back;
    const year = Math.floor(monthIndex / 12);
    const mm = String((monthIndex % 12) + 1).padStart(2, "0");
    const before = ((after + piMinor) * 12_000_000n + (12_000_000n + rate) / 2n) / (12_000_000n + rate);
    const interest = (before * rate + 6_000_000n) / 12_000_000n;
    list.unshift(payment(`txn-${String(year)}-${mm}`, `${String(year)}-${mm}-07`, { interest, escrow, principal: piMinor - interest }));
    after = before;
  }
  return list;
}

/** The mortgage's 22 payments, 01/2025 to 10/2026: the page's pinned day is 17/10/2026 (see the dev route's ?today=). */
const MORTGAGE_PAYMENTS = mortgageHistory(17_650_000n, 62_500, 487_700n, 36_300n, 2026, 10, 22);

export const SAMPLE_AMORTIZING: LoanDetail = {
  id: "loan-mortgage",
  companyId: "company-sample",
  name: "משכנתא דוגמה",
  currency: "USD",
  principalMinor: 24_000_000n,
  annualRatePpm: 62_500,
  termMonths: 360,
  startDate: "2025-01-01",
  paymentMinor: 524_000n,
  escrowMinor: 36_300n,
  kind: "amortizing",
  interestOnlyMonths: null,
  amortizationMonths: null,
  status: "open",
  closedOn: null,
  refinancedIntoId: null,
  projectId: "proj-a",
  closingPaidMinor: null,
  categoryIds: NO_CATEGORIES,
  rates: [],
  escrowChanges: [],
  balanceMinor: 17_650_000n,
  flaggedParts: 0,
};

export const SAMPLE_BALLOON: LoanDetail = {
  id: "loan-note",
  companyId: "company-sample",
  name: "שטר דוגמה",
  currency: "USD",
  principalMinor: 10_000_000n,
  annualRatePpm: 65_000,
  termMonths: 60,
  startDate: "2026-07-01",
  paymentMinor: 63_207n,
  escrowMinor: 0n,
  kind: "balloon",
  interestOnlyMonths: null,
  amortizationMonths: 360,
  status: "open",
  closedOn: null,
  refinancedIntoId: null,
  projectId: null,
  closingPaidMinor: null,
  categoryIds: NO_CATEGORIES,
  rates: [],
  escrowChanges: [],
  balanceMinor: 9_612_040n,
  flaggedParts: 3,
};

export const SAMPLE_DEMAND: LoanDetail = {
  id: "loan-partner",
  companyId: "company-sample",
  name: "הלוואת שותף",
  currency: "USD",
  principalMinor: 4_000_000n,
  annualRatePpm: 60_000,
  termMonths: null,
  startDate: "2025-11-01",
  paymentMinor: null,
  escrowMinor: 0n,
  kind: "demand",
  interestOnlyMonths: null,
  amortizationMonths: null,
  status: "open",
  closedOn: null,
  refinancedIntoId: null,
  projectId: null,
  closingPaidMinor: null,
  categoryIds: { interest: null, escrow: null, principal: "cat-partner", fees: null },
  rates: [],
  escrowChanges: [],
  balanceMinor: 3_878_904n,
  flaggedParts: 0,
};

export const SAMPLE_PAID_OFF: LoanDetail = {
  id: "loan-old",
  companyId: "company-sample",
  name: "שטר ישן",
  currency: "USD",
  principalMinor: 5_000_000n,
  annualRatePpm: 70_000,
  termMonths: 36,
  startDate: "2023-07-01",
  paymentMinor: 154_385n,
  escrowMinor: 0n,
  kind: "amortizing",
  interestOnlyMonths: null,
  amortizationMonths: null,
  status: "paid_off",
  closedOn: "2026-06-15",
  refinancedIntoId: null,
  projectId: null,
  closingPaidMinor: null,
  categoryIds: NO_CATEGORIES,
  rates: [],
  escrowChanges: [],
  balanceMinor: 124_000n,
  flaggedParts: 0,
};

export const SAMPLE_CLOSED: LoanDetail = {
  id: "loan-closed",
  companyId: "company-sample",
  name: "הלוואת ציוד ישנה",
  currency: "USD",
  principalMinor: 2_000_000n,
  annualRatePpm: 80_000,
  termMonths: 24,
  startDate: "2024-01-01",
  paymentMinor: 90_455n,
  escrowMinor: 0n,
  kind: "amortizing",
  interestOnlyMonths: null,
  amortizationMonths: null,
  status: "closed",
  closedOn: "2025-11-30",
  refinancedIntoId: null,
  projectId: null,
  closingPaidMinor: null,
  categoryIds: NO_CATEGORIES,
  rates: [],
  escrowChanges: [],
  balanceMinor: 0n,
  flaggedParts: 0,
};

export function sampleLoans(): LoanSample[] {
  return [
    {
      loan: SAMPLE_INTEREST_ONLY,
      // FLOW-473: the bridge loan paid the title company at closing; the mortgage (also a project's) did not.
      paidAtClosing: true,
      categories: SAMPLE_LOAN_CATEGORIES,
      payments: [
        payment("txn-b3", "2026-10-01", { interest: 183_750n, principal: 0n }),
        payment("txn-b2", "2026-09-01", { interest: 183_750n, principal: 0n }),
        payment("txn-b1", "2026-08-01", { interest: 183_750n, principal: 0n }),
      ],
    },
    {
      loan: SAMPLE_AMORTIZING,
      categories: SAMPLE_LOAN_CATEGORIES,
      payments: MORTGAGE_PAYMENTS,
    },
    {
      loan: SAMPLE_BALLOON,
      categories: SAMPLE_LOAN_CATEGORIES,
      payments: [
        payment("txn-n2", "2026-10-03", { interest: 52_066n, escrow: 0n, principal: 11_141n }, true),
        payment("txn-n1", "2026-08-11", { interest: 52_066n, escrow: 115_000n, principal: 132_000n, fees: 148_000n }),
      ],
    },
    {
      loan: SAMPLE_DEMAND,
      categories: SAMPLE_LOAN_CATEGORIES,
      payments: [
        payment("txn-d1", "2026-05-01", { interest: 78_904n, principal: 121_096n }),
      ],
    },
    {
      loan: SAMPLE_PAID_OFF,
      categories: SAMPLE_LOAN_CATEGORIES,
      payments: [
        payment("txn-o2", "2026-06-11", { interest: 9_000n, principal: 145_385n }),
        payment("txn-o1", "2026-05-11", { interest: 9_800n, principal: 144_585n }),
      ],
    },
    { loan: SAMPLE_CLOSED, categories: SAMPLE_LOAN_CATEGORIES, payments: [] },
  ];
}

export function sampleLoanStore(options: Parameters<typeof memoryLoanStore>[1] = {}): MemoryLoanStore {
  return memoryLoanStore(sampleLoans(), { projects: SAMPLE_LOAN_PROJECTS, ...options });
}

/** One sample loan in a store of its own, for a story. */
export function oneLoanStore(loanId: string, options: Parameters<typeof memoryLoanStore>[1] = {}): MemoryLoanStore {
  return memoryLoanStore(sampleLoans().filter((sample) => sample.loan.id === loanId), { projects: SAMPLE_LOAN_PROJECTS, ...options });
}

/** FLOW-466: the bridge loan with $180,000 of its $210,000 paid at closing (the rest a renovation holdback). */
export function closingPaidLoanStore(options: Parameters<typeof memoryLoanStore>[1] = {}): MemoryLoanStore {
  const samples = sampleLoans()
    .filter((sample) => sample.loan.id === "loan-bridge")
    .map((sample) => ({ ...sample, loan: { ...sample.loan, closingPaidMinor: 18_000_000n } }));
  return memoryLoanStore(samples, { projects: SAMPLE_LOAN_PROJECTS, ...options });
}

/**
 * FLOW-1435: the mortgage after an escrow analysis letter: 363.00 a month to 2026-08-31, 410.00 from 2026-09-01 (past
 * payments keep their parts), and 395.00 from 2027-01-01.
 */
export function escrowChangeLoanStore(options: Parameters<typeof memoryLoanStore>[1] = {}): MemoryLoanStore {
  const samples = sampleLoans()
    .filter((sample) => sample.loan.id === "loan-mortgage")
    .map((sample) => ({
      ...sample,
      loan: {
        ...sample.loan,
        escrowChanges: [
          { id: "esc-2", effectiveDate: "2027-01-01", escrowMinor: 39_500n, note: null },
          { id: "esc-1", effectiveDate: "2026-09-01", escrowMinor: 41_000n, note: "Escrow analysis" },
        ],
      },
    }));
  return memoryLoanStore(samples, { projects: SAMPLE_LOAN_PROJECTS, ...options });
}

/**
 * FLOW-1423: the note with both payments waiting for a check, and txn-n1's parts no longer matching its bank line, so
 * הפרטים נכונים can clear txn-n2 only.
 */
export function twoFlaggedNoteStore(options: Parameters<typeof memoryLoanStore>[1] = {}): MemoryLoanStore {
  const samples = sampleLoans()
    .filter((sample) => sample.loan.id === "loan-note")
    .map((sample) => ({
      ...sample,
      payments: sample.payments.map((item) => ({ ...item, needsReview: true })),
      loan: { ...sample.loan, flaggedParts: sample.payments.reduce((sum, item) => sum + item.parts, 0) },
    }));
  return memoryLoanStore(samples, { projects: SAMPLE_LOAN_PROJECTS, keepFlagged: ["txn-n1"], ...options });
}

let devStore: MemoryLoanStore | null = null;

/** The dev e2e route's store: the list and the loan page share it, so a delete shows on both. */
export function devLoanStore(): MemoryLoanStore {
  devStore ??= sampleLoanStore({ delayMs: 150 });
  return devStore;
}

/** A fresh dev store, for `?reset=1`. */
export function resetDevLoanStore(): MemoryLoanStore {
  devStore = sampleLoanStore({ delayMs: 150 });
  return devStore;
}

let previewStore: MemoryLoanStore | null = null;

/** `?preview=1`: the Settings preview loans (ids preview-loan-1 and -2) with sample pages. Writes stay in memory. */
export function previewLoanStore(): MemoryLoanStore {
  const [bridge, mortgage] = sampleLoans();
  previewStore ??= memoryLoanStore([
    ...(mortgage ? [{ ...mortgage, loan: { ...SAMPLE_AMORTIZING, id: "preview-loan-1", name: "משכנתא אלון" } }] : []),
    ...(bridge ? [{ ...bridge, loan: { ...SAMPLE_INTEREST_ONLY, id: "preview-loan-2", name: "הלוואת ציוד", currency: "ILS" as const } }] : []),
  ], { projects: SAMPLE_LOAN_PROJECTS });
  return previewStore;
}

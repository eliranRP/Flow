import type { MercurySkipReason } from "./capabilities.ts";
import { dollarsToCents } from "./money.ts";
import { jerusalemDate } from "./dates.ts";
import { redactMercury } from "./redact.ts";
import {
  MERCURY_CASHBACK_CATEGORY,
  MERCURY_TREASURY_CANCEL_OF,
  MERCURY_TREASURY_FEE_TYPES,
  MERCURY_TREASURY_OTHER_INCOME_TYPES,
  MERCURY_TREASURY_YIELD_TYPES,
  isCardAccountKind,
  isExpenseCreditKind,
  isVoidMercuryStatus,
  mercuryCategoryHint,
} from "./rules.ts";
import {
  TEXT_LIMITS,
  canonicalLineSchema,
  type CanonicalLine,
  type NormalizeContext,
  type NormalizeResult,
  type PaymentMethod,
  type ProviderMeta,
  type TransferLeg,
} from "../types.ts";

const KNOWN_STATUSES = new Set(["sent", "pending", "cancelled", "failed", "reversed", "blocked"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringField(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function skip(reason: MercurySkipReason): NormalizeResult {
  return { ok: false, skip: reason };
}

/**
 * The posted leg of a skipped own-account transfer (FLOW-1440), or null when it has no account, is
 * not USD, or has no usable amount or posted day. The ledger never sees it: only the bank
 * reconciliation reads it.
 */
function transferLeg(raw: Record<string, unknown>, accountId: string | null): TransferLeg | null {
  if (!accountId) return null;
  const currency = settledCurrency(raw);
  if (currency !== "USD" || typeof raw.amount !== "number") return null;
  const signed = dollarsToCents(raw.amount);
  const postedAt = stringField(raw.postedAt);
  if (signed == null || signed === 0 || !postedAt) return null;
  try {
    return { account_id: accountId, amount_minor: signed, cash_date: jerusalemDate(postedAt), currency };
  } catch {
    return null;
  }
}

/** Card spend whose account is missing from a non-empty own-account list. The sync must stop. */
export class MercuryCardAccountError extends Error {
  readonly code = "mercury_card_account_missing";

  constructor() {
    super("mercury_card_account_missing");
    this.name = "MercuryCardAccountError";
  }
}

/**
 * The posted currency. Mercury's transaction has no currency field, and the
 * account currency is USD. An explicit currency, or a conversion whose
 * settled currency is not USD, is refused. merchant.currency is the
 * merchant's currency and is not the line.
 */
function settledCurrency(raw: Record<string, unknown>): string {
  const explicit = stringField(raw.currency);
  if (explicit) return explicit.toUpperCase();
  if (isRecord(raw.currencyExchangeInfo)) {
    const settled = stringField(raw.currencyExchangeInfo.convertedToCurrency);
    if (settled) return settled.toUpperCase();
  }
  return "USD";
}

function bounded(value: string | null): string | null {
  if (!value) return null;
  if (value.length > TEXT_LIMITS.externalId) return null;
  return value;
}

const CARD_INFO_KEYS = ["creditCardInfo", "debitCardInfo"] as const;
const WIRE_INFO_KEYS = ["domesticWireRoutingInfo", "internationalWireRoutingInfo"] as const;

/**
 * How the money moved, from the kind and which routing block `details` carries.
 * Only the block's presence is read: its routing and account fields never leave here.
 */
export function mercuryPaymentMethod(kind: string, raw: Record<string, unknown>): PaymentMethod {
  const details = isRecord(raw.details) ? raw.details : {};
  if (/card/i.test(kind) || CARD_INFO_KEYS.some((key) => isRecord(details[key]))) return "card";
  if (/wire/i.test(kind) || WIRE_INFO_KEYS.some((key) => isRecord(details[key]))) return "wire";
  if (/check/i.test(kind) || stringField(raw.checkNumber) != null) return "check";
  if (kind === "internalTransfer" || kind === "treasuryTransfer") return "transfer";
  if (/ach/i.test(kind) || kind === "externalTransfer" || kind === "outgoingPayment" || isRecord(details.electronicRoutingInfo)) {
    return "ach";
  }
  return "other";
}

/** The card's last 4, read from the "Credit Card ••1234" label. Nothing else of the card is kept. */
export function mercuryCardLast4(raw: Record<string, unknown>): string | null {
  const details = isRecord(raw.details) ? raw.details : {};
  for (const key of CARD_INFO_KEYS) {
    const info = details[key];
    if (!isRecord(info)) continue;
    const label = stringField(info.paymentMethod);
    const match = label ? /(?:••|\*\*|\.\.)\s?([0-9]{4})\s*$/.exec(label) : null;
    if (match) return match[1] ?? null;
  }
  return null;
}

/** The memo the sender wrote, else the team's note. Redacted and capped. */
export function mercuryMemo(raw: Record<string, unknown>): string | null {
  const source = stringField(raw.externalMemo) ?? stringField(raw.note);
  if (!source) return null;
  const memo = String(redactMercury(source)).trim().slice(0, TEXT_LIMITS.hint);
  return memo.length > 0 ? memo : null;
}

function paymentMeta(kind: string, raw: Record<string, unknown>, accountId: string | null): ProviderMeta {
  const method = mercuryPaymentMethod(kind, raw);
  const meta: ProviderMeta = { method };
  const last4 = method === "card" ? mercuryCardLast4(raw) : null;
  if (last4) meta.card_last4 = last4;
  const memo = mercuryMemo(raw);
  if (memo) meta.memo = memo;
  if (accountId) meta.account_id = accountId;
  return meta;
}

/**
 * Pure Mercury line. No clock, no network, no database.
 *
 * Skip order:
 * 1. A line on an account the owner chose not to sync (unsyncedAccountIds, FLOW-938) is
 *    unsynced_account, a card account's too. It comes first, so a stored leg from an account the
 *    owner unchecked is kept, not voided as a transfer (decision 0203).
 * 2. A treasuryTransfer or internalTransfer is skipped only when its
 *    counterparty id is one of the connected Mercury account ids, the same
 *    gate as card autopay. That set includes treasury account ids from
 *    GET /treasury. The kind alone does not skip the line.
 * 3. Any other counterparty id in ownAccountIds is an own-account transfer.
 *    These three reasons are MERCURY_TRANSFER_SKIPS: when an earlier run imported the same line as
 *    money out (its other account was not synced then), the sync voids that stored copy (FLOW-938).
 * 4. Card spend whose accountId is outside a non-empty ownAccountIds throws
 *    mercury_card_account_missing. It is not a silent not_own_account skip.
 * 5. Any other accountId outside ownAccountIds is not one of the connected accounts.
 * 6. A settled currency other than USD is non_usd. A refused amount is
 *    refused_amount. Zero is not_a_line.
 * A transfer whose counterparty is only in ownCounterpartyIds is imported
 * with category_hint העברות. It is not skipped.
 *
 * Treasury interest, dividends, Mercury credits, and fee refunds are income
 * in הכנסה אחרת. A treasury fee is an expense. A cancel voids the original
 * line instead of importing a second one. A reinvested dividend is skipped
 * when the dividend itself is imported. Sweeps, deposits, and withdrawals
 * stay on the ledger as internal transfers, so they are not a second copy
 * of the checking leg.
 */
export function normalizeMercury(raw: unknown, ctx: NormalizeContext): NormalizeResult {
  if (!isRecord(raw)) return skip("not_a_line");
  if (isTreasuryLedgerRow(raw)) return normalizeTreasuryLedger(raw, ctx);
  const id = stringField(raw.id);
  if (!id || id.length > TEXT_LIMITS.externalId) return skip("not_a_line");

  const status = stringField(raw.status);
  if (!status) return skip("not_a_line");
  if (!KNOWN_STATUSES.has(status)) return skip("unknown_status");
  if (isVoidMercuryStatus(status)) return skip("void_status");

  const kind = stringField(raw.kind);
  if (!kind || kind.length > TEXT_LIMITS.kind) return skip("not_a_line");

  const counterpartyId = bounded(stringField(raw.counterpartyId));
  const accountId = bounded(stringField(raw.accountId));
  if (stringField(raw.counterpartyId) && !counterpartyId) return skip("not_a_line");
  if (stringField(raw.accountId) && !accountId) return skip("not_a_line");
  // An unsynced account's line first: a transfer skip would void its stored leg, and lines already
  // imported from an account the owner unchecked stay (decision 0203).
  if (accountId && ctx.unsyncedAccountIds?.includes(accountId)) return skip("unsynced_account");
  if (counterpartyId && ctx.ownAccountIds.includes(counterpartyId)) {
    const reason = kind === "treasuryTransfer"
      ? "treasury_transfer"
      : kind === "internalTransfer"
      ? "internal_transfer"
      : "own_account_transfer";
    const leg = status === "pending" ? null : transferLeg(raw, accountId);
    return leg ? { ok: false, skip: reason, leg } : skip(reason);
  }
  if (
    isCardAccountKind(kind) &&
    ctx.ownAccountIds.length > 0 &&
    (!accountId || !ctx.ownAccountIds.includes(accountId))
  ) {
    throw new MercuryCardAccountError();
  }
  if (ctx.ownAccountIds.length > 0 && (!accountId || !ctx.ownAccountIds.includes(accountId))) {
    return skip("not_own_account");
  }
  const currency = settledCurrency(raw);
  if (currency !== "USD") return skip("non_usd");

  const createdAt = stringField(raw.createdAt);
  if (!createdAt) return skip("not_a_line");
  let docDate: string;
  try {
    docDate = jerusalemDate(createdAt);
  } catch {
    return skip("not_a_line");
  }

  if (typeof raw.amount !== "number") return skip("refused_amount");
  const signed = dollarsToCents(raw.amount);
  if (signed == null) return skip("refused_amount");
  if (signed === 0) return skip("not_a_line");

  const pending = status === "pending";
  let cashDate: string | null = null;
  if (!pending) {
    const postedAt = stringField(raw.postedAt);
    if (!postedAt) return skip("not_a_line");
    try {
      cashDate = jerusalemDate(postedAt);
    } catch {
      return skip("not_a_line");
    }
  }

  const expenseCredit = isExpenseCreditKind(kind);
  const direction = expenseCredit || signed < 0 ? "expense" : "income";
  const docKind = expenseCredit ? "credit" : signed < 0 ? "expense" : "invoice_receipt";
  const name = stringField(raw.counterpartyName);
  if (name && name.length > TEXT_LIMITS.name) return skip("not_a_line");

  const descriptionSource = stringField(raw.bankDescription) ?? name ?? "";
  const description = String(redactMercury(descriptionSource)).slice(0, TEXT_LIMITS.description);
  const wireCategory = stringField(raw.mercuryCategory);
  const providerCategory = wireCategory && wireCategory.length <= TEXT_LIMITS.hint ? wireCategory : null;
  const category = mercuryCategoryHint({
    counterpartyName: name,
    direction,
    counterpartyId,
    ownCounterpartyIds: ctx.ownCounterpartyIds,
  });

  const line: CanonicalLine = {
    source: "mercury",
    external_id: id,
    direction,
    line_status: pending ? "pending" : "posted",
    doc_kind: docKind,
    pnl_role: null,
    currency,
    amount_original: Math.abs(signed),
    amount_negated: signed < 0,
    doc_date: docDate,
    cash_date: cashDate,
    source_account_id: accountId,
    counterparty: name
      ? {
        name,
        external_id: counterpartyId,
        kind: direction === "income" ? "customer" : "supplier",
      }
      : { name: null, external_id: counterpartyId, kind: null },
    description,
    vat: { amount: 0, status: "source" },
    project_hint: null,
    category_hint: category,
    linked_external_id: null,
    provider_meta: { kind, providerCategory, ...paymentMeta(kind, raw, accountId) },
  };

  const parsed = canonicalLineSchema.safeParse(line);
  if (!parsed.success) return skip("not_a_line");
  return { ok: true, line: parsed.data };
}

/** A treasury-ledger row has a type and a canonical day, and no bank status. */
function isTreasuryLedgerRow(raw: Record<string, unknown>): boolean {
  return typeof raw.type === "string" && typeof raw.canonicalDay === "string" && raw.status == null;
}

const TREASURY_INCOME = new Set<string>([
  ...MERCURY_TREASURY_YIELD_TYPES,
  ...MERCURY_TREASURY_OTHER_INCOME_TYPES,
]);
const TREASURY_FEE = new Set<string>(MERCURY_TREASURY_FEE_TYPES);

export interface TreasuryStoredLine {
  externalId: string;
  kind: string;
  amountCents: number;
  accountId: string | null;
  docDate: string;
}

function explicitCancelId(raw: Record<string, unknown>): string | null {
  const direct = bounded(stringField(raw.cancelsTransactionId)) ?? bounded(stringField(raw.originalTransactionId));
  if (direct) return direct;
  if (!isRecord(raw.details)) return null;
  return bounded(stringField(raw.details.cancelsTransactionId)) ?? bounded(stringField(raw.details.originalTransactionId));
}

/**
 * Ids a treasury cancel voids. An explicit id wins. Otherwise the match is
 * the original type and the same absolute cents, on the cancel's account:
 * lines on that exact account first. A line or cancel with no account counts
 * only when the company has exactly one treasury account (FLOW-509), so with
 * two accounts an unlabeled line is never voided by the other account's
 * cancel. `treasuryAccounts` is that count, or null when it is not known.
 * The same canonical day wins over any other day. A refetched original and
 * the stored copy are one candidate. Several remaining ids void nothing.
 */
export function treasuryVoidIds(
  rawLines: readonly unknown[],
  stored: readonly TreasuryStoredLine[],
  treasuryAccounts: number | null = null,
): string[] {
  const batch: TreasuryStoredLine[] = [];
  for (const raw of rawLines) {
    if (!isRecord(raw) || !isTreasuryLedgerRow(raw)) continue;
    const type = stringField(raw.type);
    const id = bounded(stringField(raw.id));
    const day = stringField(raw.canonicalDay);
    if (!type || !id || !day || MERCURY_TREASURY_CANCEL_OF[type]) continue;
    if (typeof raw.amount !== "number") continue;
    const signed = dollarsToCents(raw.amount);
    if (signed == null || signed === 0) continue;
    batch.push({
      externalId: id,
      kind: type,
      amountCents: Math.abs(signed),
      accountId: bounded(stringField(raw.accountId)),
      docDate: day,
    });
  }

  const voids = new Set<string>();
  for (const raw of rawLines) {
    if (!isRecord(raw) || !isTreasuryLedgerRow(raw)) continue;
    const type = stringField(raw.type);
    const originalKind = type ? MERCURY_TREASURY_CANCEL_OF[type] : undefined;
    if (!type || !originalKind) continue;
    const explicit = explicitCancelId(raw);
    if (explicit) {
      voids.add(explicit);
      continue;
    }
    if (typeof raw.amount !== "number") continue;
    const signed = dollarsToCents(raw.amount);
    const day = stringField(raw.canonicalDay);
    if (signed == null || signed === 0 || !day) continue;
    const amount = Math.abs(signed);
    const accountId = bounded(stringField(raw.accountId));
    const byId = new Map<string, TreasuryStoredLine>();
    for (const row of batch) byId.set(row.externalId, row);
    for (const row of stored) {
      if (!byId.has(row.externalId)) byId.set(row.externalId, row);
    }
    const same = [...byId.values()].filter((row) =>
      row.kind === originalKind &&
      row.amountCents === amount &&
      !voids.has(row.externalId)
    );
    const exact = accountId == null ? [] : same.filter((row) => row.accountId === accountId);
    const onlyOne = treasuryAccounts === 1;
    const pool = exact.length > 0
      ? exact
      : !onlyOne
      ? []
      : accountId == null
      ? same
      : same.filter((row) => row.accountId == null);
    const sameDay = pool.filter((row) => row.docDate === day);
    const chosen = sameDay.length > 0 ? sameDay : pool;
    if (chosen.length !== 1) continue;
    const match = chosen[0];
    if (match) voids.add(match.externalId);
  }
  return [...voids].sort();
}

function normalizeTreasuryLedger(raw: Record<string, unknown>, ctx: NormalizeContext): NormalizeResult {
  const id = stringField(raw.id);
  if (!id || id.length > TEXT_LIMITS.externalId) return skip("not_a_line");
  const type = stringField(raw.type);
  if (!type || type.length > TEXT_LIMITS.kind) return skip("not_a_line");
  const accountId = bounded(stringField(raw.accountId));
  if (stringField(raw.accountId) && !accountId) return skip("not_a_line");
  if (accountId && ctx.unsyncedAccountIds?.includes(accountId)) return skip("unsynced_account");
  if (ctx.ownAccountIds.length > 0 && (!accountId || !ctx.ownAccountIds.includes(accountId))) {
    return skip("not_own_account");
  }
  if (type === "dividendReinvestmentPosted") return skip("dividend_reinvestment");
  if (type === "revertTxn") return skip("treasury_activity");
  if (MERCURY_TREASURY_CANCEL_OF[type]) return skip("treasury_cancel");
  const amendment = type === "manualAmendmentPosted";
  const income = TREASURY_INCOME.has(type) || (amendment && typeof raw.amount === "number" && raw.amount > 0);
  const fee = TREASURY_FEE.has(type) || (amendment && typeof raw.amount === "number" && raw.amount < 0);
  if (!income && !fee) return skip("treasury_activity");

  const day = stringField(raw.canonicalDay);
  if (!day) return skip("not_a_line");
  if (typeof raw.amount !== "number") return skip("refused_amount");
  const signed = dollarsToCents(raw.amount);
  if (signed == null) return skip("refused_amount");
  if (signed === 0) return skip("not_a_line");

  const description = String(redactMercury(stringField(raw.description) ?? "Treasury")).slice(0, TEXT_LIMITS.description);
  const line: CanonicalLine = {
    source: "mercury",
    external_id: id,
    direction: income ? "income" : "expense",
    line_status: "posted",
    doc_kind: income ? "invoice_receipt" : "expense",
    pnl_role: null,
    currency: "USD",
    amount_original: Math.abs(signed),
    amount_negated: signed < 0,
    doc_date: day,
    cash_date: day,
    source_account_id: accountId,
    counterparty: {
      name: "Mercury Treasury",
      external_id: accountId,
      kind: income ? "customer" : "supplier",
    },
    description,
    vat: { amount: 0, status: "source" },
    project_hint: null,
    category_hint: income ? MERCURY_CASHBACK_CATEGORY : null,
    linked_external_id: null,
    provider_meta: { kind: type, providerCategory: null, method: "other", ...(accountId ? { account_id: accountId } : {}) },
  };
  const parsed = canonicalLineSchema.safeParse(line);
  if (!parsed.success) return skip("not_a_line");
  return { ok: true, line: parsed.data };
}

/**
 * Pending and posted are assumed to share a Mercury id.
 * The synthetic fixture is the evidence. A different id is the fallback:
 * void the stored row and insert the new one.
 */
export function settlementPlan(
  storedExternalId: string,
  incomingExternalId: string,
): { action: "update" } | { action: "void_and_reinsert"; voidId: string } {
  if (storedExternalId === incomingExternalId) return { action: "update" };
  return { action: "void_and_reinsert", voidId: storedExternalId };
}

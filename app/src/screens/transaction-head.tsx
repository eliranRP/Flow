import { formatMoney, type TransactionDetail } from "@flow/shared";
import { absAgorot } from "../agorot";
import { splitAccountLast4, type TxnMeta } from "../txn-meta";
import { Amount } from "../ui/amount";
import { StatusDot } from "../ui/status-dot";
import { formatDisplay } from "../ui/date-math";

/**
 * FLOW-366 (Lines.dc 101–106 and 147–153): the transaction page's header and footer. The header is
 * the status (only when it matters), supplier, amount and one meta line (FLOW-1417: before VAT, VAT, date); the footer is Jev's note, the bank line and the raw
 * bank description. Method, counterparty and memo are not drawn here (MCP get_transaction keeps them).
 */

/**
 * FLOW-1417: the status line's words, only where the status changes what the number means: a line still waiting
 * for its review, or an invoice with an open balance (not yet paid or received). `paid` alone is not enough: the
 * server reads it from the cash date, so every approved line without one is "not paid". The open balance is
 * signed like amount_gross (a supplier bill's is negative), so any non-zero balance counts. Anything else says
 * nothing (the page's rows show it).
 */
export function txnStatus(txn: NonNullable<TransactionDetail>): { text: string; open: boolean } | null {
  if (txn.review_status === "open") return { text: "ממתין לאישור", open: true };
  const open = txn.open_gross_agorot;
  if (open != null && open !== 0n) return { text: txn.direction === "income" ? "לא התקבל" : "לא שולם", open: false };
  return null;
}

/** Jev's note under the footer: how the line was classified (decision 0041 and the review rules). */
export function jevNote(reviewStatus: string | null | undefined): string {
  if (reviewStatus === "open") return "הצעה, עוד לא אושרה";
  if (reviewStatus === "approved" || reviewStatus === "changed") return "אושר ידנית";
  return "שויך אוטומטית לפי חוק לספק הזה";
}

/** The header block: the status when it matters, the supplier, the amount and one meta line. Income is the green "+" figure, so no word says it. */
export function TxnHead({
  headRef,
  txn,
  party,
  moneyIn,
  unsigned = false,
}: {
  /** The page's top bar takes its line once this head is under it (the 56px detail CompactBar, FLOW-1048). */
  headRef?: (node: HTMLElement | null) => void;
  txn: NonNullable<TransactionDetail>;
  party: string;
  moneyIn: boolean;
  /** The board's frames draw the header figure without its minus (a story or proof opt-in). */
  unsigned?: boolean;
}) {
  const status = txnStatus(txn);
  const vatShown = (txn.currency ?? "ILS") === "ILS";
  return (
    <div ref={headRef} className="ui-txn-head">
      {status == null ? null : (
        <div className="ui-txn-status">
          <StatusDot tone={status.open ? "accent" : undefined}>{status.text}</StatusDot>
        </div>
      )}
      <p className="t-name ui-txn-supplier ui-party">{party}</p>
      <p className="t-detail ui-txn-amount">
        <Amount agorot={absAgorot(txn.amount_net)} presentation="detail" currency={txn.currency} direction={unsigned ? undefined : moneyIn ? "income" : "expense"} income={moneyIn} size="display" />
      </p>
      <p className="t-meta ui-txn-meta">
        {vatShown ? (
          <>
            <span className="ui-nowrap">לפני מע״מ</span>
            {txn.vat_amount !== 0n ? (
              <span className="ui-nowrap">
                {" · "}
                {txn.vat_status === "assumed" ? "מע״מ (משוער) " : "מע״מ "}
                <bdi dir="ltr">{formatMoney(absAgorot(txn.vat_amount), txn.currency, { agorot: true })}</bdi>
              </span>
            ) : null}
            {" · "}
          </>
        ) : null}
        <span className="ui-nowrap"><bdi dir="ltr">{formatDisplay(txn.doc_date)}</bdi></span>
      </p>
    </div>
  );
}

/** The footer: Jev's note, the bank line (account and date), and the raw bank description. */
export function TxnFooter({ txn, meta }: { txn: NonNullable<TransactionDetail>; meta: TxnMeta | undefined }) {
  const account = meta?.account ?? null;
  const last4 = account == null ? null : splitAccountLast4(account).last4;
  const raw = meta?.bank_description ?? null;
  return (
    <footer className="ui-txn-footer t-caption">
      <p>
        <span className="ui-txn-jev">✦ Jev</span> · {jevNote(txn.review_status)}
      </p>
      {account == null ? null : (
        <p>
          <bdi dir="ltr">{splitAccountLast4(account).name}{last4 == null ? "" : ` ••${last4}`}</bdi> · <bdi dir="ltr">{formatDisplay(txn.doc_date)}</bdi>
        </p>
      )}
      {raw == null || raw === "" ? null : <p className="ui-txn-raw"><bdi dir="ltr">{raw}</bdi></p>}
    </footer>
  );
}

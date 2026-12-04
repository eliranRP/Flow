import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type TransactionDetail } from "@flow/shared";
import { type TxnMeta } from "../txn-meta";
import { jevNote, TxnFooter, TxnHead, txnStatus } from "./transaction-head";

// --- transaction-head.test.tsx

afterEach(() => {
  vi.unstubAllGlobals();
});

const base = {
  id: "t1",
  description: "EXAMPLE OFFICE SUITE",
  direction: "expense",
  doc_date: "2026-09-10",
  amount_net: -125_000n,
  vat_amount: 0n,
  currency: "USD",
  review_status: "approved",
  paid: true,
  open_gross_agorot: null,
} as unknown as NonNullable<TransactionDetail>;

const meta = (partial: Partial<TxnMeta>) => partial as TxnMeta;

describe("txnStatus (FLOW-366, FLOW-1417)", () => {
  it("reads an open review as waiting, and an invoice with an open balance as not paid or not received", () => {
    expect(txnStatus({ ...base, review_status: "open" })).toEqual({ text: "ממתין לאישור", open: true });
    expect(txnStatus({ ...base, review_status: "open", paid: false, open_gross_agorot: -50_000n })).toEqual({ text: "ממתין לאישור", open: true });
    expect(txnStatus({ ...base, paid: false, open_gross_agorot: -50_000n })).toEqual({ text: "לא שולם", open: false });
    expect(txnStatus({ ...base, direction: "income", paid: false, open_gross_agorot: 50_000n })).toEqual({ text: "לא התקבל", open: false });
  });

  it("says nothing for an approved or paid line, or when neither the review nor the payment is known", () => {
    expect(txnStatus(base)).toBeNull();
    expect(txnStatus({ ...base, review_status: null, paid: null })).toBeNull();
  });

  it("says nothing for a line without a cash date that has no open balance", () => {
    expect(txnStatus({ ...base, paid: false })).toBeNull();
    expect(txnStatus({ ...base, paid: false, open_gross_agorot: 0n })).toBeNull();
  });
});

describe("Jev copy", () => {
  it("says how the line was classified, with no full stop (FLOW-1417)", () => {
    expect(jevNote("open")).toBe("הצעה, עוד לא אושרה");
    expect(jevNote("approved")).toBe("אושר ידנית");
    expect(jevNote(null)).toBe("שויך אוטומטית לפי חוק לספק הזה");
  });
});

describe("TxnHead (FLOW-1417)", () => {
  it("has one meta line: before VAT, the VAT, the date; no direction or source word, no status eyebrow", () => {
    const line = { ...base, currency: "ILS", vat_amount: -153_000n, vat_status: "reported" } as unknown as NonNullable<TransactionDetail>;
    const { container } = render(<TxnHead txn={line} party="ספק" moneyIn={false} />);
    const metas = container.querySelectorAll(".ui-txn-meta");
    expect(metas).toHaveLength(1);
    expect(metas[0]?.textContent.replace(/[\u2066\u2069]/g, "")).toBe("לפני מע״מ · מע״מ ₪1,530 · 10/09/2026");
    expect(container.querySelector(".ui-txn-status")).toBeNull();
    expect(container.textContent).not.toMatch(/הוצאה|הכנסה|שורת בנק|חשבונית/);
  });

  it("is the date alone for a foreign-currency line, which shows no VAT", () => {
    const { container } = render(<TxnHead txn={base} party="ספק" moneyIn={false} />);
    expect(container.querySelector(".ui-txn-meta")?.textContent.replace(/[\u2066\u2069]/g, "")).toBe("10/09/2026");
  });
});

describe("TxnFooter", () => {
  it("shows the bank account's last 4 after its name, in the footer's bank line (FLOW-707)", () => {
    render(<TxnFooter txn={base} meta={meta({ account: "EXAMPLE OFFICE SUITE ••6789", bank_description: "EXAMPLE OFFICE SUITE 123456789" })} />);
    expect(screen.getByText("EXAMPLE OFFICE SUITE ••6789")).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("EXAMPLE OFFICE SUITE 123456789")).toBeInTheDocument();
  });
});

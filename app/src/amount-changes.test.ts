import { describe, expect, it, vi } from "vitest";
import { amountChangeView, amountUpdate, beyondBigChanges, runAmountUpdate, undoAmountUpdate } from "./amount-changes";
import { SAMPLE_AMOUNT_CHANGES } from "./amount-changes-sample";
import type { RpcClient } from "./recurring-actions";

const [mortgage, water] = SAMPLE_AMOUNT_CHANGES;
if (mortgage == null || water == null) throw new Error("sample");

function fakeClient(answers: Record<string, unknown>) {
  const rpc = vi.fn((name: string) => Promise.resolve({ data: answers[name] ?? null, error: null }));
  return { client: { rpc } as unknown as RpcClient, rpc };
}

describe("amount changes (FLOW-1437)", () => {
  it("words a loan payment's change with its amounts, the difference and the part that explains it", () => {
    expect(amountChangeView(mortgage)).toMatchObject({
      id: "t-harbor-12",
      title: "Harbor Servicing · Elm House",
      now: "₪2,236",
      usual: "₪1,988",
      difference: "+₪248",
      up: true,
      explained: "ההפרש נראה כמו מסים וביטוח",
    });
    expect(amountChangeView(water)).toMatchObject({ title: "Bayside Water", difference: "+₪9", explained: null });
  });

  it("updates a loan's escrow from the month's 1st, and any other charge's usual amount", () => {
    expect(amountUpdate(mortgage)).toEqual({ kind: "escrow", loanId: "l-elm", effectiveDate: "2026-12-01", escrowMinor: 81_226n });
    expect(amountUpdate(water)).toEqual({ kind: "usual", lineId: "t-bayside-12", projectId: null, minor: 15_900 });
    // A loan payment that no single part explains takes the usual amount instead.
    expect(amountUpdate({ ...mortgage, changed_part: null })).toMatchObject({ kind: "usual", lineId: "t-harbor-12", projectId: "p-elm", minor: 223_577 });
  });

  it("writes the escrow change and undoes it by its id", async () => {
    const { client, rpc } = fakeClient({ save_loan_payment_change: "chg-1", delete_loan_payment_change: "chg-1" });
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(rpc).toHaveBeenCalledWith("save_loan_payment_change", expect.objectContaining({ p_loan_id: "l-elm", p_effective_date: "2026-12-01", p_escrow_minor: 81_226 }));
    expect(undo).toEqual({ kind: "escrow", changeId: "chg-1" });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("delete_loan_payment_change", { p_change_id: "chg-1" });
  });

  it("writes the usual amount and writes back the owner's amount before", async () => {
    const { client, rpc } = fakeClient({ set_payment_amount: { prior_amount: 14_000 } });
    const undo = await runAmountUpdate(client, amountUpdate(water));
    expect(rpc).toHaveBeenCalledWith("set_payment_amount", { p_id: "t-bayside-12", p_amount_minor: 15_900 });
    expect(undo).toEqual({ kind: "usual", lineId: "t-bayside-12", projectId: null, before: 14_000 });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("set_payment_amount", { p_id: "t-bayside-12", p_amount_minor: 14_000 });
  });

  it("leaves out the payments Home's 20% rows already show", () => {
    expect(beyondBigChanges(SAMPLE_AMOUNT_CHANGES, [{ transaction_id: "t-harbor-12" }]).map((row) => row.transaction_id)).toEqual(["t-bayside-12"]);
  });
});

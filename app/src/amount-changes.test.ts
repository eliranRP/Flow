import { describe, expect, it, vi } from "vitest";
import { amountChangeView, amountUpdate, beyondBigChanges, runAmountUpdate, undoAmountUpdate } from "./amount-changes";
import { SAMPLE_AMOUNT_CHANGES } from "./amount-changes-sample";
import type { RpcClient } from "./recurring-actions";

const [mortgage, water] = SAMPLE_AMOUNT_CHANGES;
if (mortgage == null || water == null) throw new Error("sample");

/** An RPC client whose calls answer from `answers`, by the RPC's name. */
function fakeClient(answers: Record<string, unknown>) {
  const rpc = vi.fn((name: string, _args?: unknown) => Promise.resolve({ data: answers[name] ?? null, error: null }));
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

  it("adds the escrow change and ביטול deletes it", async () => {
    const { client, rpc } = fakeClient({ answer_loan_escrow_change: { change_id: "chg-1", before: null }, delete_loan_payment_change: "chg-1" });
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(rpc).toHaveBeenCalledWith("answer_loan_escrow_change", expect.objectContaining({ p_loan_id: "l-elm", p_effective_date: "2026-12-01", p_escrow_minor: 81_226 }));
    expect(rpc.mock.calls[0]?.[1]).not.toHaveProperty("p_change_id");
    expect(undo).toEqual({ kind: "escrow", loanId: "l-elm", changeId: "chg-1", before: null });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("delete_loan_payment_change", { p_change_id: "chg-1" });
  });

  it("changes the owner's escrow change already on the month's 1st, and ביטול writes it back", async () => {
    const owner = { change_id: "chg-own", before: { effective_date: "2026-12-01", escrow_minor: 70_000, note: "Servicer letter" } };
    const { client, rpc } = fakeClient({ answer_loan_escrow_change: owner, save_loan_payment_change: "chg-own" });
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("answer_loan_escrow_change", expect.objectContaining({ p_loan_id: "l-elm", p_escrow_minor: 81_226 }));
    expect(undo).toEqual({ kind: "escrow", loanId: "l-elm", changeId: "chg-own", before: { effectiveDate: "2026-12-01", escrowMinor: 70_000, note: "Servicer letter" } });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("save_loan_payment_change", {
      p_loan_id: "l-elm", p_effective_date: "2026-12-01", p_escrow_minor: 70_000, p_note: "Servicer letter", p_change_id: "chg-own",
    });
    expect(rpc).not.toHaveBeenCalledWith("delete_loan_payment_change", expect.anything());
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

describe("amount changes: the escrow answer's requests (FLOW-1447)", () => {
  it("answers an escrow change in one request, with the same result as the read and the write it replaces", async () => {
    // FLOW-1444 read the change first (loan_payment_changes), then wrote it: two requests. The RPC finds the change
    // under the loan's lock and returns it with the write, so the answer is this one call and no read.
    const rpc = vi.fn((name: string) =>
      Promise.resolve({ data: name === "answer_loan_escrow_change" ? { change_id: "chg-1", before: null } : null, error: null }));
    const from = vi.fn();
    const client = { rpc, from } as unknown as RpcClient;
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("answer_loan_escrow_change", {
      p_loan_id: "l-elm",
      p_effective_date: "2026-12-01",
      p_escrow_minor: 81_226,
      p_note: "עדכון מהחודש (שינוי בסכום הקבוע)",
    });
    expect(undo).toEqual({ kind: "escrow", loanId: "l-elm", changeId: "chg-1", before: null });
  });

  it("returns the change it replaced, as the read did, for ביטול", async () => {
    const replaced = { change_id: "chg-own", before: { effective_date: "2026-12-01", escrow_minor: 70_000, note: null } };
    const { client } = fakeClient({ answer_loan_escrow_change: replaced });
    expect(await runAmountUpdate(client, amountUpdate(mortgage))).toEqual({
      kind: "escrow",
      loanId: "l-elm",
      changeId: "chg-own",
      before: { effectiveDate: "2026-12-01", escrowMinor: 70_000, note: null },
    });
  });

  it("refuses an answer with no change id, as before", async () => {
    const { client } = fakeClient({ answer_loan_escrow_change: null });
    await expect(runAmountUpdate(client, amountUpdate(mortgage))).rejects.toThrow("refused");
  });

  it("refuses an answer whose change id is not a string", async () => {
    const { client } = fakeClient({ answer_loan_escrow_change: { change_id: 12, before: null } });
    await expect(runAmountUpdate(client, amountUpdate(mortgage))).rejects.toThrow("refused");
  });

  it("refuses an answer the write itself refused", async () => {
    const rpc = vi.fn(() => Promise.resolve({ data: null, error: new Error("forbidden") }));
    await expect(runAmountUpdate({ rpc } as unknown as RpcClient, amountUpdate(mortgage))).rejects.toThrow("forbidden");
  });
});

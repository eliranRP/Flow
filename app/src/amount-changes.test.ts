import { describe, expect, it, vi } from "vitest";
import { amountChangeView, amountUpdate, beyondBigChanges, runAmountUpdate, undoAmountUpdate } from "./amount-changes";
import { SAMPLE_AMOUNT_CHANGES } from "./amount-changes-sample";
import type { RpcClient } from "./recurring-actions";

const [mortgage, water] = SAMPLE_AMOUNT_CHANGES;
if (mortgage == null || water == null) throw new Error("sample");

/** An RPC client whose reads answer `existing` (the escrow change already on the date, if any). */
function fakeClient(answers: Record<string, unknown>, existing: unknown = null) {
  const rpc = vi.fn((name: string, _args?: unknown) => Promise.resolve({ data: answers[name] ?? null, error: null }));
  const query = {
    select: () => query,
    eq: vi.fn(() => query),
    maybeSingle: () => Promise.resolve({ data: existing, error: null }),
  };
  return { client: { rpc, from: () => query } as unknown as RpcClient, rpc };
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
    const { client, rpc } = fakeClient({ save_loan_payment_change: "chg-1", delete_loan_payment_change: "chg-1" });
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(rpc).toHaveBeenCalledWith("save_loan_payment_change", expect.objectContaining({ p_loan_id: "l-elm", p_effective_date: "2026-12-01", p_escrow_minor: 81_226 }));
    expect(rpc.mock.calls[0]?.[1]).not.toHaveProperty("p_change_id");
    expect(undo).toEqual({ kind: "escrow", loanId: "l-elm", changeId: "chg-1", before: null });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("delete_loan_payment_change", { p_change_id: "chg-1" });
  });

  it("changes the owner's escrow change already on the month's 1st, and ביטול writes it back", async () => {
    const owner = { id: "chg-own", effective_date: "2026-12-01", escrow_minor: 70_000, note: "Servicer letter" };
    const { client, rpc } = fakeClient({ save_loan_payment_change: "chg-own" }, owner);
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(rpc).toHaveBeenCalledWith("save_loan_payment_change", expect.objectContaining({ p_change_id: "chg-own", p_escrow_minor: 81_226 }));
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

  it("dates the escrow only when that part explains the difference, and writes it unsigned", () => {
    const interest = { ...mortgage, changed_part: "interest" };
    expect(amountChangeView(interest).explained).toBe("ההפרש נראה כמו ריבית");
    expect(amountUpdate(interest)).toMatchObject({ kind: "usual", lineId: "t-harbor-12", projectId: "p-elm", minor: 223_577 });
    const noEscrowPart = { ...mortgage, components: mortgage.components.filter((part) => part.part !== "escrow") };
    expect(amountUpdate(noEscrowPart)).toMatchObject({ kind: "usual", minor: 223_577 });
    const negativeEscrow = {
      ...mortgage,
      components: mortgage.components.map((part) => (part.part === "escrow" ? { ...part, amount_minor: -81_226n } : part)),
    };
    expect(amountUpdate(negativeEscrow)).toEqual({ kind: "escrow", loanId: "l-elm", effectiveDate: "2026-12-01", escrowMinor: 81_226n });
  });

  it("words a drop with a minus, and does not name a part it does not know", () => {
    const drop = { ...water, difference_minor: -900n };
    expect(amountChangeView(drop)).toMatchObject({ up: false, difference: "−₪9", explained: null });
    const unknown = { ...mortgage, changed_part: "late_fee" };
    expect(amountChangeView(unknown).explained).toBeNull();
    expect(amountUpdate(unknown).kind).toBe("usual");
  });

  it("writes an owner's escrow change back without a note when it had none, and refuses a save that returns no id", async () => {
    const owner = { id: "chg-own", effective_date: "2026-12-01", escrow_minor: 70_000, note: null };
    const { client, rpc } = fakeClient({ save_loan_payment_change: "chg-own" }, owner);
    const undo = await runAmountUpdate(client, amountUpdate(mortgage));
    expect(undo).toEqual({ kind: "escrow", loanId: "l-elm", changeId: "chg-own", before: { effectiveDate: "2026-12-01", escrowMinor: 70_000, note: null } });
    await undoAmountUpdate(client, undo);
    expect(rpc).toHaveBeenLastCalledWith("save_loan_payment_change", {
      p_loan_id: "l-elm", p_effective_date: "2026-12-01", p_escrow_minor: 70_000, p_change_id: "chg-own",
    });
    expect(rpc).not.toHaveBeenCalledWith("delete_loan_payment_change", expect.anything());

    const refused = fakeClient({ save_loan_payment_change: { id: "chg-1" } });
    await expect(runAmountUpdate(refused.client, amountUpdate(mortgage))).rejects.toThrow("refused");
  });
});

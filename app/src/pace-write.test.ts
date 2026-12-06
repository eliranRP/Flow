import { describe, expect, it, vi } from "vitest";
import { runPaceChange } from "./pace-write";
import type { RpcClient } from "./recurring-actions";

const AT = "2026-10-20T08:00:00.000+00:00";

/** A client whose set_payment_recurring answers `cleared` as prior_ends_on (the end date the write cleared) and AT as written_at. */
function fakeClient(cleared: string | null = null) {
  const rpc = vi.fn((name: string) => Promise.resolve({
    data: name === "set_payment_recurring" ? { prior_ends_on: cleared, written_at: AT } : null,
    error: null,
  }));
  return { client: { rpc } as unknown as RpcClient, rpc };
}

// FLOW-415, FLOW-865, FLOW-872: the RPCs of one pace pick, and the end date its ביטול puts back (one server call,
// which keeps an end date the owner wrote or cleared since the write).
describe("runPaceChange", () => {
  it("marks a charge recurring, sets its pace and returns the end date the switch cleared, with the time it wrote", async () => {
    const { client, rpc } = fakeClient("2026-09-30");
    const cleared = await runPaceChange(client, { id: "tx-1", next: "month", before: { recurring: false, pace: "month" }, projectId: "p-elm" });
    expect(cleared).toEqual({ endsOn: "2026-09-30", at: AT });
    expect(rpc.mock.calls).toEqual([
      ["set_payment_recurring", { p_id: "tx-1", p_recurring: true, p_project_id: "p-elm" }],
      ["set_payment_pace", { p_id: "tx-1", p_pace: "month", p_project_id: "p-elm" }],
    ]);
  });

  it("returns null when the switch cleared no end date, and when it was not written", async () => {
    expect(await runPaceChange(fakeClient().client, { id: "tx-1", next: "month", before: { recurring: false, pace: "month" } })).toBeNull();
    const { client, rpc } = fakeClient("2026-09-30");
    expect(await runPaceChange(client, { id: "tx-1", next: "quarter", before: { recurring: true, pace: "month" } })).toBeNull();
    expect(rpc.mock.calls).toEqual([["set_payment_pace", { p_id: "tx-1", p_pace: "quarter" }]]);
  });

  it("an end date with no usable written_at is not one the undo can send", async () => {
    // undo_payment_recurring rejects an end date without the time of the write. A missing or non-string
    // written_at (an older answer, or a value that is not a timestamp) must not become a ClearedEnd.
    for (const writtenAt of [undefined, null, 1_700_000_000_000, true]) {
      const rpc = vi.fn((name: string) => Promise.resolve({
        data: name === "set_payment_recurring"
          ? { prior_ends_on: "2026-09-30", ...(writtenAt === undefined ? {} : { written_at: writtenAt }) }
          : null,
        error: null,
      }));
      const client = { rpc } as unknown as RpcClient;
      expect(await runPaceChange(client, { id: "tx-1", next: "month", before: { recurring: false, pace: "month" } })).toBeNull();
      expect(rpc.mock.calls.map((call) => call[0])).toEqual(["set_payment_recurring", "set_payment_pace"]);
    }
  });

  it("the ביטול of a mark-recurring is one call: the switch back, and the end date it cleared with the time it wrote", async () => {
    const { client, rpc } = fakeClient();
    await runPaceChange(client, {
      id: "tx-1",
      next: "never",
      before: { recurring: true, pace: "month" },
      projectId: "p-elm",
      undo: true,
      clearedEnd: { endsOn: "2026-09-30", at: AT },
    });
    expect(rpc.mock.calls).toEqual([
      ["undo_payment_recurring", { p_id: "tx-1", p_recurring: false, p_ends_on: "2026-09-30", p_written_at: AT, p_project_id: "p-elm" }],
    ]);
  });

  it("a ביטול with no cleared end date sends none", async () => {
    const { client, rpc } = fakeClient();
    await runPaceChange(client, { id: "tx-1", next: "never", before: { recurring: true, pace: "month" }, undo: true, clearedEnd: null });
    expect(rpc.mock.calls).toEqual([["undo_payment_recurring", { p_id: "tx-1", p_recurring: false }]]);
  });

  it("a ביטול that marks the charge recurring again asks the server to keep the end date, then sets the pace", async () => {
    const { client, rpc } = fakeClient("2026-09-30");
    expect(await runPaceChange(client, { id: "tx-1", next: "month", before: { recurring: false, pace: "month" }, undo: true })).toBeNull();
    expect(rpc.mock.calls).toEqual([
      ["undo_payment_recurring", { p_id: "tx-1", p_recurring: true }],
      ["set_payment_pace", { p_id: "tx-1", p_pace: "month" }],
    ]);
  });

  it("a refused write throws", async () => {
    const client = { rpc: () => Promise.resolve({ data: null, error: { message: "forbidden" } }) } as unknown as RpcClient;
    await expect(runPaceChange(client, { id: "tx-1", next: "never", before: { recurring: true, pace: "month" } })).rejects.toThrow();
  });
});

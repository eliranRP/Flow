import type { TransactionDetail } from "@flow/shared";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { lineSplitQueryKey } from "./line-split";
import { lineSplitOf, seedLineSplit } from "./txn-line-split";

type Detail = NonNullable<TransactionDetail>;

function detail(extra: Partial<Detail> = {}): Detail {
  return {
    id: "t1",
    description: "מלט",
    direction: "expense",
    doc_date: "2026-09-12",
    amount_gross: -1_180_000n,
    amount_net: -1_000_000n,
    vat_amount: -180_000n,
    vat_status: "assumed",
    source: "manual",
    project_name: null,
    category_name: null,
    supplier_name: null,
    customer_name: null,
    ...extra,
  };
}

const twoParts = {
  parts: [
    { category_id: "c1", category_name: "חומרים", project_id: "p1", project_name: "חולון", amount_minor: 400_000, memo: "Rent" },
    { category_id: "c2", category_name: "הובלה", amount_minor: 600_000, rest: true },
  ],
  parts_match: true,
};

describe("a split line's parts in get_transaction (FLOW-1377)", () => {
  it("reads the answer's parts as get_line_split's read, with the line's own currency and size", () => {
    const read = lineSplitOf(detail({ currency: "USD", line_split: twoParts }));
    expect(read).toMatchObject({ currency: "USD", lineMinor: 1_000_000n, partsMatch: true });
    expect(read?.parts).toHaveLength(2);
    expect(read?.parts[0]).toMatchObject({ category_id: "c1", project_id: "p1", amount_minor: 400_000n, percent: null, rest: false, memo: "Rent" });
    expect(read?.parts[1]).toMatchObject({ category_id: "c2", project_id: null, amount_minor: 600_000n, rest: true });
  });

  it("reads an income line's size as a positive amount, and no currency as shekels", () => {
    const read = lineSplitOf(detail({ direction: "income", amount_net: 250_000n, line_split: twoParts }));
    expect(read).toMatchObject({ currency: "ILS", lineMinor: 250_000n });
  });

  it("keeps a split that no longer adds up", () => {
    expect(lineSplitOf(detail({ line_split: { ...twoParts, parts_match: false } }))?.partsMatch).toBe(false);
  });

  it("reads a line with no line_split as the empty split get_line_split gives it", () => {
    expect(lineSplitOf(detail())).toEqual({ currency: "ILS", lineMinor: 1_000_000n, parts: [], partsMatch: true });
  });

  it("reads an unreadable line_split as unknown, not as no split", () => {
    expect(lineSplitOf(detail({ line_split: null }))).toBeNull();
    expect(lineSplitOf(detail({ line_split: { parts: [{ category_id: 7 }] } }))).toBeNull();
  });
});

describe("seeding the editor's read (FLOW-1377)", () => {
  it("fills [line-split, id] with the answer's split, stamped with the answer's time", () => {
    const client = new QueryClient();
    seedLineSplit(client, detail({ line_split: twoParts }), 5_000);
    const state = client.getQueryState(lineSplitQueryKey("t1"));
    expect(state?.dataUpdatedAt).toBe(5_000);
    expect(client.getQueryData<{ parts: unknown[] }>(lineSplitQueryKey("t1"))?.parts).toHaveLength(2);
  });

  it("seeds an empty read for an unsplit line, so the editor has nothing to ask", () => {
    const client = new QueryClient();
    seedLineSplit(client, detail(), 5_000);
    expect(client.getQueryData<{ parts: unknown[] }>(lineSplitQueryKey("t1"))?.parts).toEqual([]);
  });

  it("seeds nothing when the parts are unknown", () => {
    const client = new QueryClient();
    seedLineSplit(client, detail({ line_split: null }), 5_000);
    expect(client.getQueryData(lineSplitQueryKey("t1"))).toBeUndefined();
  });

  it("leaves a real read that arrived at that time or later alone, and replaces an older one", () => {
    const client = new QueryClient();
    const real = { currency: "ILS", lineMinor: 1n, parts: [], partsMatch: true };
    client.setQueryData(lineSplitQueryKey("t1"), real, { updatedAt: 9_000 });
    seedLineSplit(client, detail({ line_split: twoParts }), 9_000);
    expect(client.getQueryData(lineSplitQueryKey("t1"))).toBe(real);
    seedLineSplit(client, detail({ line_split: twoParts }), 9_001);
    expect(client.getQueryData<{ parts: unknown[] }>(lineSplitQueryKey("t1"))?.parts).toHaveLength(2);
  });
});

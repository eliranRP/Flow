import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshLedger } from "../books-focus";
import { loadReadSchemas } from "../load-read-schemas";
import { createQueryClient } from "../query-client";
import { ToastProvider } from "../ui/toast";
import { BooksProvider, transactionQueryOptions } from "../use-books";
import { TransactionScreen } from "./flow-screens";
import { lineSplitQueryKey } from "../line-split";
import { LineSplitScreen } from "./line-split";

/**
 * FLOW-1377 (the owner's pick, 2026-12-02): a split line's parts come in get_transaction's answer. The live
 * transaction page sends one read for the line (no get_line_split), draws the parts with the card on open and
 * on a step, the split editor opens with no get_line_split of its own, and after a save the page it lands on
 * shows the saved split. The tests run on the app's own query client (30 minutes fresh), as production does.
 *
 * FLOW-1400 counts the same requests for the reads the split editor still sent twice: a reopen after a save, an open
 * over a stale cached transaction, a banner refusal and a focus refresh, the loan count, and a step away from the page.
 */

type Part = { category_id: string; category_name: string; project_id?: string; project_name?: string; amount_minor: number; rest?: true; memo?: string };

const server = vi.hoisted(() => ({
  calls: [] as string[],
  /** Each line's saved parts; a line with none is not split. */
  parts: new Map<string, unknown[]>(),
  /** The memo the next save keeps on the first part, as the saved parts changed it. */
  saves: [] as unknown[],
  /** Holds get_transaction's answer while set, to answer it after another read. */
  gate: null as Promise<void> | null,
  /** When set, get_transaction's line_split is unreadable (null), so the editor reads the split itself. */
  unreadable: false,
  /** get_transaction's `loan_split` for every line: null is no loan leg (the server always sends the key). */
  loanSplit: null as Record<string, unknown> | null,
  /** Leaves `loan_split` out of the answer, as an older or unreadable payload does. */
  loanUnknown: false,
  /** How many loan legs the `legs` count sees. */
  loanLegs: 0,
  /** When set, get_line_split fails. */
  splitFails: false,
  /** When set, a save is refused with this server message. */
  refuse: null as string | null,
  /** Held answers for the next get_transaction requests, one each, before the shared gate. */
  queue: [] as Promise<void>[],
}));

function lineAnswer(id: string) {
  const parts = server.parts.get(id) ?? [];
  return {
    id,
    description: `ספק ${id}`,
    direction: "expense",
    doc_date: "2026-07-01",
    amount_gross: -480000,
    amount_net: -480000,
    vat_amount: 0,
    vat_status: "source",
    source: "manual",
    pnl_role: "project",
    review_status: "approved",
    project_id: "p-herz",
    project_name: "פרויקט הרצליה",
    category_id: "c-build",
    category_name: "חומרי בניין",
    supplier_name: `ספק ${id}`,
    customer_name: null,
    paid: false,
    open_gross_agorot: null,
    allocations: [],
    in_pnl_override: null,
    category_excluded_from_pnl: false,
    in_pnl: true,
    in_cash_override: null,
    cash_state: "in",
    pnl_fixed: false,
    ...(server.loanUnknown ? {} : { loan_split: server.loanSplit }),
    ...(parts.length > 0 ? { line_split: { parts, parts_match: true } } : {}),
    ...(server.unreadable ? { line_split: null } : {}),
  };
}

const dashboard = {
  company_id: "c",
  name: "אלפא",
  vat_registered: true,
  basis: "invoiced",
  from: "2026-09-01",
  to: "2026-09-28",
  income_agorot: 100,
  direct_agorot: 0,
  shared_agorot: 0,
  overhead_agorot: 0,
  expense_agorot: 0,
  net_profit_agorot: 100,
  prev_income_agorot: null,
  prev_expense_agorot: null,
  prev_net_agorot: null,
  active_projects: 1,
  review_count: 0,
  projects: [{ id: "p-herz", name: "פרויקט הרצליה", status: "active", income_agorot: 0, direct_agorot: 0, shared_agorot: 0, profit_before_shared_agorot: 0, profit_agorot: 0 }],
};

function answer(name: string, args: Record<string, unknown> | undefined) {
  server.calls.push(name);
  if (name === "get_transaction") return { data: lineAnswer(String(args?.p_id)), error: null };
  if (name === "get_line_split") {
    if (server.splitFails) return { data: null, error: { message: "boom" } };
    const id = String(args?.p_transaction_id);
    return { data: { transaction_id: id, currency: "ILS", line_minor: 480000, parts: server.parts.get(id) ?? [], parts_match: true }, error: null };
  }
  if (name === "get_dashboard") return { data: dashboard, error: null };
  if (name === "list_categories") {
    return {
      data: [
        { id: "c-elec", name: "חשמל", kind: "expense", hidden: false, is_default: false },
        { id: "c-build", name: "חומרי בניין", kind: "expense", hidden: false, is_default: true },
      ],
      error: null,
    };
  }
  if (name === "save_line_split") {
    const parts = args?.p_parts as Array<{ category_id?: string; project_id?: string; amount_minor?: number; rest?: boolean; memo?: string }>;
    if (args?.p_preview === true) {
      const given = parts.reduce((sum, part) => sum + (typeof part.amount_minor === "number" ? part.amount_minor : 0), 0);
      return {
        data: parts.map((part) => (part.rest === true ? { amount_minor: 480000 - given, rest: true } : { amount_minor: part.amount_minor })),
        error: null,
      };
    }
    if (server.refuse != null) return { data: null, error: { message: server.refuse } };
    server.saves.push(parts);
    // The save stores the editor's parts, with the first part's memo.
    server.parts.set("t1", parts.map((part, index) => ({
      category_id: part.rest === true ? "c-build" : part.category_id ?? "c-build",
      category_name: part.rest === true || part.category_id === "c-build" ? "חומרי בניין" : "חשמל",
      ...(part.project_id != null ? { project_id: part.project_id, project_name: "פרויקט הרצליה" } : {}),
      amount_minor: part.rest === true ? 480000 - 144000 : (part.amount_minor ?? 0),
      ...(index === 0 && typeof part.memo === "string" ? { memo: part.memo } : {}),
      ...(part.rest === true ? { rest: true } : {}),
    })));
    return { data: null, error: null };
  }
  return { data: null, error: null };
}

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: () => Promise.resolve({ data: { session: { access_token: "t" } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      const result = answer(name, args);
      if (name === "get_transaction") {
        const held = server.queue.shift();
        if (held != null) await held;
        if (server.gate != null) await server.gate;
      }
      return result;
    },
    from: (table: string) => {
      server.calls.push(`from:${table}`);
      return { select: () => ({ eq: () => ({ not: () => Promise.resolve({ count: server.loanLegs, error: null }) }) }) };
    },
  }),
}));

const herzPart: Part = { category_id: "c-elec", category_name: "חשמל", project_id: "p-herz", project_name: "פרויקט הרצליה", amount_minor: 144000, memo: "Wiring" };
const restPart: Part = { category_id: "c-build", category_name: "חומרי בניין", amount_minor: 336000, rest: true };

function showPage(route: string, state?: unknown, client = createQueryClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BooksProvider>
          <MemoryRouter initialEntries={[{ pathname: route, state }]}>
            <Routes>
              <Route path="/transactions/:transactionId" element={<TransactionScreen />} />
              <Route path="/transactions/:transactionId/split-category" element={<LineSplitScreen />} />
            </Routes>
          </MemoryRouter>
        </BooksProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** The card is drawn once its supplier shows (the name is on the card twice). */
const cardOf = (id: string) => screen.findAllByText(`ספק ${id}`);
const partsList = () => screen.queryByRole("list", { name: "חלקי הפיצול" });
const countOf = (name: string) => server.calls.filter((call) => call === name).length;

// The first mount is a cold start in jsdom: pay it here, then clear the DOM.
beforeAll(async () => {
  await loadReadSchemas();
  showPage("/transactions/t1");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  cleanup();
});

beforeEach(() => {
  server.calls.length = 0;
  server.saves.length = 0;
  server.parts.clear();
  server.gate = null;
  server.unreadable = false;
  server.loanSplit = null;
  server.loanUnknown = false;
  server.loanLegs = 0;
  server.splitFails = false;
  server.refuse = null;
  server.queue.length = 0;
});

afterEach(() => {
  cleanup();
});

describe("a split line's parts come with the transaction (FLOW-1377)", () => {
  it("sends one get_transaction and no get_line_split for a split line, and draws the parts with the card", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    showPage("/transactions/t1");
    // The card and its parts are drawn together: the moment the card shows, the parts are there.
    await cardOf("t1");
    const list = partsList();
    expect(list).not.toBeNull();
    expect(within(list as HTMLElement).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list as HTMLElement).getByText("חשמל · פרויקט הרצליה")).toBeInTheDocument();
    expect(within(list as HTMLElement).getByText("Wiring")).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(countOf("get_transaction")).toBe(1);
    expect(countOf("get_line_split")).toBe(0);
  });

  it("sends no get_line_split for an unsplit line, and draws no list", async () => {
    showPage("/transactions/t1");
    await cardOf("t1");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(partsList()).toBeNull();
    expect(countOf("get_transaction")).toBe(1);
    expect(countOf("get_line_split")).toBe(0);
  });

  it("stepping to the next line draws its parts with the card, from the prefetch, with no read", async () => {
    server.parts.set("t2", [herzPart, restPart]);
    showPage("/transactions/t1", { txnList: { ids: ["t1", "t2"], from: "/projects/p1" } });
    await cardOf("t1");
    // The neighbour is warmed once the card is ready.
    await waitFor(() => { expect(countOf("get_transaction")).toBe(2); });
    expect(partsList()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "התנועה הבאה" }));
    await cardOf("t2");
    expect(partsList()).not.toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(countOf("get_transaction")).toBe(2);
    expect(countOf("get_line_split")).toBe(0);
  });

  it("seeds the editor's read from the answer, with the answer's own time, so the editor sends no get_line_split", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    const { client } = showPage("/transactions/t1");
    await cardOf("t1");
    const seeded = client.getQueryState(lineSplitQueryKey("t1"));
    const card = client.getQueryState(["txn", "off", "t1"]);
    expect(seeded?.data).toMatchObject({ currency: "ILS", lineMinor: 480000n, partsMatch: true });
    expect(seeded?.dataUpdatedAt).toBeLessThanOrEqual(card?.dataUpdatedAt ?? 0);
    fireEvent.click(screen.getByRole("button", { name: /^פיצול/ }));
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "הערה לחלק 1" })).toHaveValue("Wiring");
    expect(countOf("get_line_split")).toBe(0);
  });

  it("leaves a real read that arrived later alone", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    const client = createQueryClient();
    client.setQueryData(lineSplitQueryKey("t1"), { currency: "ILS", lineMinor: 480000n, partsMatch: true, parts: [] }, { updatedAt: Date.now() + 60_000 });
    showPage("/transactions/t1", undefined, client);
    await cardOf("t1");
    expect(client.getQueryData<{ parts: unknown[] }>(lineSplitQueryKey("t1"))?.parts).toHaveLength(0);
  });

  it("after a save in the editor, the page it lands on shows the saved split", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    showPage("/transactions/t1");
    await cardOf("t1");
    expect(screen.queryByText("Fixed wiring")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^פיצול/ }));
    const memo = await screen.findByRole("textbox", { name: "הערה לחלק 1" });
    fireEvent.change(memo, { target: { value: "Fixed wiring" } });
    await waitFor(() => { expect(screen.getByRole("button", { name: /^השאר,/ })).toHaveTextContent("₪3,360"); });
    const transactionsBeforeSave = countOf("get_transaction");
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר")).toBeInTheDocument();
    expect(server.saves).toHaveLength(1);
    // FLOW-1393: the save's one read is the transaction, which carries the split; no get_line_split goes out.
    expect(countOf("get_transaction") - transactionsBeforeSave).toBe(1);
    expect(countOf("get_line_split")).toBe(0);
    // The landing page draws the saved parts, from the card read the save waited for.
    const list = await screen.findByRole("list", { name: "חלקי הפיצול" });
    expect(within(list).getByText("Fixed wiring")).toBeInTheDocument();
    expect(within(list).queryByText("Wiring")).toBeNull();
  });
});

describe("a cold open of the split editor (FLOW-1393)", () => {
  it("sends no get_line_split when get_transaction carries the parts", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    showPage("/transactions/t1/split-category");
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "הערה לחלק 1" })).toHaveValue("Wiring");
    expect(countOf("get_transaction")).toBe(1);
    expect(countOf("get_line_split")).toBe(0);
  });

  it("sends no get_line_split for an unsplit line", async () => {
    showPage("/transactions/t1/split-category");
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    expect(countOf("get_line_split")).toBe(0);
  });

  it("reads the split itself when the answer's parts are unreadable", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    server.unreadable = true;
    showPage("/transactions/t1/split-category");
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    expect(countOf("get_line_split")).toBe(1);
  });
});

describe("a seed never outranks a newer read of the split (FLOW-1377 review)", () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  const fresh = { currency: "ILS", lineMinor: 480000n, partsMatch: true, parts: [] };

  it("a get_transaction sent before a line-split refetch and answered after it does not overwrite it", async () => {
    // The answer carries the pre-save parts; the split was saved and re-read while the request was out.
    server.parts.set("t1", [herzPart, restPart]);
    let release: () => void = () => undefined;
    server.gate = new Promise<void>((resolve) => { release = resolve; });
    const client = createQueryClient();
    const sent = client.query(transactionQueryOptions("off", "t1"));
    await tick();
    client.setQueryData(lineSplitQueryKey("t1"), fresh);
    await tick();
    release();
    await sent;
    expect(client.getQueryData(lineSplitQueryKey("t1"))).toBe(fresh);
  });

  it("a cancelled get_transaction seeds nothing", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    let release: () => void = () => undefined;
    server.gate = new Promise<void>((resolve) => { release = resolve; });
    const client = createQueryClient();
    const sent = client.query(transactionQueryOptions("off", "t1")).catch(() => undefined);
    await tick();
    await client.cancelQueries({ queryKey: ["txn", "off", "t1"] });
    release();
    await sent;
    await tick();
    expect(client.getQueryData(lineSplitQueryKey("t1"))).toBeUndefined();
  });
});

/** The editor open on t1 over the app's own client; the memo edit is what makes ✕ save. */
async function openEditorOnEdit(client = createQueryClient()) {
  server.parts.set("t1", [herzPart, restPart]);
  showPage("/transactions/t1/split-category", undefined, client);
  const memo = await screen.findByRole("textbox", { name: "הערה לחלק 1" });
  fireEvent.change(memo, { target: { value: "Fixed wiring" } });
  await waitFor(() => { expect(screen.getByRole("button", { name: /^השאר,/ })).toHaveTextContent("₪3,360"); });
  return client;
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });

describe("what the split editor sends after a save and on a stale open (FLOW-1400)", () => {
  it("reopening the editor after a save sends no get_line_split and no get_transaction: the seed the save read stays fresh", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    showPage("/transactions/t1");
    await cardOf("t1");
    fireEvent.click(screen.getByRole("button", { name: /^פיצול/ }));
    const memo = await screen.findByRole("textbox", { name: "הערה לחלק 1" });
    fireEvent.change(memo, { target: { value: "Fixed wiring" } });
    await waitFor(() => { expect(screen.getByRole("button", { name: /^השאר,/ })).toHaveTextContent("₪3,360"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    const list = await screen.findByRole("list", { name: "חלקי הפיצול" });
    expect(within(list).getByText("Fixed wiring")).toBeInTheDocument();
    const before = { txn: countOf("get_transaction"), split: countOf("get_line_split") };
    fireEvent.click(screen.getByRole("button", { name: /^פיצול/ }));
    expect(await screen.findByRole("textbox", { name: "הערה לחלק 1" })).toHaveValue("Fixed wiring");
    await settle();
    expect(countOf("get_transaction") - before.txn).toBe(0);
    expect(countOf("get_line_split") - before.split).toBe(0);
  });

  it("a save whose split read fails after a transaction answer with no parts says the figures update on the next load (FLOW-1404, #1370 review)", async () => {
    await openEditorOnEdit();
    // The save's refetch answers without parts (nothing to seed from), so the split is read, and that read fails:
    // the toast carries the FLOW-1375 note, as the #1370 review suggested (FLOW-1404).
    server.unreadable = true;
    server.splitFails = true;
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר · הנתונים יתעדכנו בטעינה הבאה", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(countOf("get_line_split")).toBeGreaterThan(0);
  }, 15_000);

  it("an editor opened over a stale cached transaction waits for its refetch: get_line_split is held, then never sent", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    const client = createQueryClient();
    const detail = (await loadReadSchemas()).transactionDetailSchema.parse(lineAnswer("t1"));
    // Cached 31 minutes ago: a success at mount, and stale.
    client.setQueryData(["txn", "off", "t1"], detail, { updatedAt: Date.now() - 31 * 60_000 });
    let release: () => void = () => undefined;
    server.gate = new Promise<void>((resolve) => { release = resolve; });
    showPage("/transactions/t1/split-category", undefined, client);
    await waitFor(() => { expect(countOf("get_transaction")).toBe(1); });
    await settle();
    expect(countOf("get_line_split")).toBe(0);
    release();
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    await settle();
    expect(countOf("get_transaction")).toBe(1);
    expect(countOf("get_line_split")).toBe(0);
  });

  it("an editor opened over a fresh cached transaction reads the split at once: no refetch is coming to wait for", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    const client = createQueryClient();
    const detail = (await loadReadSchemas()).transactionDetailSchema.parse(lineAnswer("t1"));
    client.setQueryData(["txn", "off", "t1"], detail);
    showPage("/transactions/t1/split-category", undefined, client);
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    await settle();
    expect(countOf("get_transaction")).toBe(0);
    expect(countOf("get_line_split")).toBe(1);
  });

  it("a refusal's banner refetches the transaction alone, which carries the split", async () => {
    await openEditorOnEdit();
    await settle();
    const before = { txn: countOf("get_transaction"), split: countOf("get_line_split") };
    server.refuse = "line has a loan split";
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("לשורה יש פיצול הלוואה. אפשר רק אחד מהשניים.")).toBeInTheDocument();
    await settle();
    expect(countOf("get_transaction") - before.txn).toBe(1);
    expect(countOf("get_line_split") - before.split).toBe(0);
  });

  it("a focus refresh over the open editor sends one get_transaction and no get_line_split", async () => {
    const client = await openEditorOnEdit();
    await settle();
    const before = { txn: countOf("get_transaction"), split: countOf("get_line_split") };
    act(() => { refreshLedger(client); });
    await settle();
    expect(countOf("get_transaction") - before.txn).toBe(1);
    expect(countOf("get_line_split") - before.split).toBe(0);
  });

  it("a focus refresh reads the split itself when the transaction answer left no parts to seed from", async () => {
    const client = await openEditorOnEdit();
    await settle();
    const before = { txn: countOf("get_transaction"), split: countOf("get_line_split") };
    server.unreadable = true;
    act(() => { refreshLedger(client); });
    await settle();
    expect(countOf("get_transaction") - before.txn).toBe(1);
    expect(countOf("get_line_split") - before.split).toBe(1);
  });
});

describe("the editor's open belongs to its line (FLOW-1400 r1)", () => {
  it("stepping to another line's editor while the screen stays mounted waits for that line's stale transaction too", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    server.parts.set("t2", [herzPart, restPart]);
    const client = createQueryClient();
    const schemas = await loadReadSchemas();
    // t1 is fresh at its open; t2 was cached 31 minutes ago (a success at mount, and stale).
    client.setQueryData(["txn", "off", "t1"], schemas.transactionDetailSchema.parse(lineAnswer("t1")));
    client.setQueryData(["txn", "off", "t2"], schemas.transactionDetailSchema.parse(lineAnswer("t2")), { updatedAt: Date.now() - 31 * 60_000 });
    const steer = { go: null as ReturnType<typeof useNavigate> | null };
    function Steer() {
      steer.go = useNavigate();
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <BooksProvider>
            <MemoryRouter initialEntries={["/transactions/t1/split-category"]}>
              <Steer />
              <Routes>
                <Route path="/transactions/:transactionId/split-category" element={<LineSplitScreen />} />
              </Routes>
            </MemoryRouter>
          </BooksProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    await settle();
    expect(countOf("get_line_split")).toBe(1);
    let release: () => void = () => undefined;
    server.gate = new Promise<void>((resolve) => { release = resolve; });
    act(() => { void steer.go?.("/transactions/t2/split-category"); });
    await waitFor(() => { expect(countOf("get_transaction")).toBe(1); });
    await settle();
    // t2's transaction refetch is out: its split read waits for the answer, which seeds it.
    expect(countOf("get_line_split")).toBe(1);
    release();
    await settle();
    expect(countOf("get_transaction")).toBe(1);
    expect(countOf("get_line_split")).toBe(1);
  });
});

describe("the editor's loan count (FLOW-1400)", () => {
  it("is not read when get_transaction carries loan_split, for a line with no loan leg", async () => {
    showPage("/transactions/t1/split-category");
    expect(await screen.findByRole("button", { name: /^השאר,/ })).toBeInTheDocument();
    expect(screen.queryByText("לשורה יש פיצול הלוואה. אפשר רק אחד מהשניים.")).toBeNull();
    expect(countOf("from:legs")).toBe(0);
  });

  it("is not read for a line with a loan split, and the editor says so as it did with the count", async () => {
    server.loanSplit = { loan_id: "l1", loan_name: "הלוואה", needs_review: false, by_parts: true, parts: [{ part: "interest", amount_minor: 1000, in_pnl: true }] };
    showPage("/transactions/t1/split-category");
    expect(await screen.findByText("לשורה יש פיצול הלוואה. אפשר רק אחד מהשניים.")).toBeInTheDocument();
    expect(countOf("from:legs")).toBe(0);
  });

  it("is read when the answer leaves loan_split out, and then says the same", async () => {
    server.loanUnknown = true;
    server.loanLegs = 2;
    showPage("/transactions/t1/split-category");
    expect(await screen.findByText("לשורה יש פיצול הלוואה. אפשר רק אחד מהשניים.")).toBeInTheDocument();
    expect(countOf("from:legs")).toBe(1);
  });
});

describe("get_transaction does not read the request's signal (FLOW-1400)", () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("a step away and back while the answer is out sends one request, and the card is not shown the skeleton again", async () => {
    server.parts.set("t1", [herzPart, restPart]);
    let release: () => void = () => undefined;
    server.gate = new Promise<void>((resolve) => { release = resolve; });
    const client = createQueryClient();
    const first = showPage("/transactions/t1", undefined, client);
    await waitFor(() => { expect(countOf("get_transaction")).toBe(1); });
    first.unmount();
    showPage("/transactions/t1", undefined, client);
    await tick();
    release();
    await cardOf("t1");
    expect(countOf("get_transaction")).toBe(1);
  });

  it("a request that a newer one replaced seeds nothing", async () => {
    const client = createQueryClient();
    const key = ["txn", "off", "t1"];
    // A first answer, so the query has data and a refetch replaces a request in flight; its seed is cleared.
    await client.query(transactionQueryOptions("off", "t1"));
    client.removeQueries({ queryKey: lineSplitQueryKey("t1") });
    let releaseOld: () => void = () => undefined;
    let releaseNew: () => void = () => undefined;
    server.queue.push(new Promise<void>((resolve) => { releaseOld = resolve; }), new Promise<void>((resolve) => { releaseNew = resolve; }));
    // The old request carries two parts; the books changed and the newer request carries none.
    server.parts.set("t1", [herzPart, restPart]);
    const old = client.refetchQueries({ queryKey: key });
    await tick();
    server.parts.set("t1", []);
    const replacement = client.refetchQueries({ queryKey: key });
    await tick();
    releaseOld();
    await tick();
    expect(client.getQueryData(lineSplitQueryKey("t1"))).toBeUndefined();
    releaseNew();
    await Promise.all([old, replacement]);
    expect(client.getQueryData<{ parts: unknown[] }>(lineSplitQueryKey("t1"))?.parts).toHaveLength(0);
  });
});

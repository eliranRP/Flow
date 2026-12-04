import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SAMPLE_EXPENSE_LINE,
  SAMPLE_REFUND_LINE,
  SAMPLE_SPLIT_CATEGORIES,
  SAMPLE_SPLIT_PROJECTS,
  sampleSplitApi,
} from "../dev/line-split-sample";
import type { LineSplitRead, PartDraft, PayloadPart } from "../line-split";
import { renderWithProviders } from "../test-render";
import { LineSplitScreen, type LineInfo, type LineSplitApi, type LineSplitSample } from "./line-split";

/**
 * FLOW-1164: `gate` holds the books' refresh after a save resolved; `waiting` counts the calls held.
 * Null by default, so the other tests see the real refresh.
 */
const books = vi.hoisted(() => ({ gate: null as Promise<void> | null, waiting: 0 }));
vi.mock("../use-books", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../use-books")>();
  return {
    ...actual,
    useInvalidateBooks: () => {
      const invalidate = actual.useInvalidateBooks();
      return async (keys?: readonly string[]) => {
        // FLOW-1393: the save waits for the transaction read alone (it seeds the split); the company figures refetch behind the leave.
        if (books.gate != null && keys?.includes("txn")) {
          books.waiting += 1;
          await books.gate;
        }
        return invalidate(keys);
      };
    },
  };
});

afterEach(() => {
  books.gate = null;
  books.waiting = 0;
});

function showEditor(sample: Partial<LineSplitSample> & { line?: LineInfo } = {}) {
  const line = sample.line ?? SAMPLE_EXPENSE_LINE;
  const full: LineSplitSample = {
    line,
    categories: SAMPLE_SPLIT_CATEGORIES,
    projects: SAMPLE_SPLIT_PROJECTS,
    api: sampleSplitApi(line),
    ...sample,
  };
  return renderWithProviders(
    <Routes>
      <Route path="/transactions/:transactionId/split-category" element={<LineSplitScreen sample={full} />} />
      <Route path="/transactions/:transactionId" element={<p>פרטי התנועה</p>} />
    </Routes>,
    { route: `/transactions/${line.id}/split-category` },
  );
}

/** An api whose save records each request and can be told to fail. */
function recordingApi(line: LineInfo, fail?: Error) {
  const saved: PayloadPart[][] = [];
  const base = sampleSplitApi(line);
  const api: LineSplitApi = {
    preview: base.preview,
    save: async (parts) => {
      saved.push(parts);
      if (fail) throw fail;
      await base.save(parts);
    },
  };
  return { api, saved };
}

/** An active split read behind the editor, as the screen it leaves for keeps one. */
function SplitRead({ id, load }: { id: string; load: () => Promise<{ lines: number }> }) {
  // The app's 30-minute freshness (query-client.ts): an invalidation still refetches it. A static read (Infinity) would not.
  useQuery({ queryKey: ["line-split", id], queryFn: load, staleTime: 30 * 60_000 });
  return null;
}

/**
 * FLOW-1365: the editor over an active split read; `refetches` counts the refetches a save sends it.
 * FLOW-1375: `txnRefetchFails` makes the active transaction read's refetch reject, the read a save awaits.
 * FLOW-1404: `splitRefetchFails` makes the split read's refetch reject (the answer carries no seed, so it is the fallback read).
 */
function renderWithSplitRead(fail?: Error, txnRefetchFails = false, splitRefetchFails = false) {
  const line = SAMPLE_EXPENSE_LINE;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["line-split", line.id], { lines: 0 });
  client.setQueryData(["txn", "off", line.id], { id: "old" });
  const { api } = recordingApi(line, fail);
  const refetches = { count: 0 };
  const load = () => {
    refetches.count += 1;
    return splitRefetchFails ? Promise.reject(new Error("Failed to fetch")) : Promise.resolve({ lines: 0 });
  };
  const loadTxn = () => (txnRefetchFails ? Promise.reject(new Error("Failed to fetch")) : Promise.resolve({ id: "new" }));
  renderWithProviders(
    <>
      <SplitRead id={line.id} load={load} />
      <TxnRead id={line.id} load={loadTxn} />
      <Routes>
        <Route
          path="/transactions/:transactionId/split-category"
          element={<LineSplitScreen sample={{ line, categories: SAMPLE_SPLIT_CATEGORIES, projects: SAMPLE_SPLIT_PROJECTS, api, parts: expenseParts }} />}
        />
        <Route path="/transactions/:transactionId" element={<p>פרטי התנועה</p>} />
      </Routes>
    </>,
    { route: `/transactions/${line.id}/split-category`, client },
  );
  // The screen's own observer (disabled in a sample) holds the same key with the real read, which answers
  // "supabase" here, and a refetch runs the query's latest options. Pin the harness's read on the query:
  // it stands in for production, where the screen's read and the editor's state check share one queryFn
  // (production retries once first; that only delays when the refetch settles).
  client.getQueryCache().find({ queryKey: ["line-split", line.id] })?.setOptions({ queryKey: ["line-split", line.id], queryFn: load, retry: false });
  return { refetches };
}

/** FLOW-1380: an active company-figures read (get_dashboard) whose refetch the test holds open. */
function DashboardRead({ load }: { load: () => Promise<{ figures: string }> }) {
  useQuery({ queryKey: ["dashboard"], queryFn: load, staleTime: 30 * 60_000 });
  return null;
}

/** FLOW-1380: an active get_transaction read (the "txn" family, as the transaction screen keeps it). */
function TxnRead({ id, load }: { id: string; load: () => Promise<{ id: string }> }) {
  useQuery({ queryKey: ["txn", "off", id], queryFn: load, staleTime: 30 * 60_000 });
  return null;
}

/**
 * FLOW-1380: the editor over an active split read, an active dashboard read and an active transaction read.
 * The dashboard's refetch always answers only on `releaseDashboard`. The transaction's refetch answers only
 * on `releaseTxn` when `holdTxn` is set, so a save that waits for it stays open until then.
 */
function renderWithHeldReads({ line = SAMPLE_EXPENSE_LINE, parts = expenseParts, api, holdTxn = false }: {
  line?: LineInfo;
  parts?: PartDraft[];
  api?: LineSplitApi;
  holdTxn?: boolean;
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["line-split", line.id], { lines: 0 });
  client.setQueryData(["dashboard"], { figures: "old" });
  client.setQueryData(["txn", "off", line.id], { id: "old" });
  const splitApi = api ?? recordingApi(line).api;
  const reads = { split: 0, dashboard: 0, txn: 0 };
  let releaseDashboard: () => void = () => undefined;
  let releaseTxn: () => void = () => undefined;
  const dashboardHeld = new Promise<{ figures: string }>((resolve) => {
    releaseDashboard = () => { resolve({ figures: "new" }); };
  });
  const txnHeld = new Promise<{ id: string }>((resolve) => {
    releaseTxn = () => { resolve({ id: "new" }); };
  });
  const loadSplit = () => {
    reads.split += 1;
    return Promise.resolve({ lines: 2 });
  };
  const loadDashboard = () => {
    reads.dashboard += 1;
    return dashboardHeld;
  };
  const loadTxn = () => {
    reads.txn += 1;
    return holdTxn ? txnHeld : Promise.resolve({ id: "new" });
  };
  renderWithProviders(
    <>
      <SplitRead id={line.id} load={loadSplit} />
      <DashboardRead load={loadDashboard} />
      <TxnRead id={line.id} load={loadTxn} />
      <Routes>
        <Route
          path="/transactions/:transactionId/split-category"
          element={<LineSplitScreen sample={{ line, categories: SAMPLE_SPLIT_CATEGORIES, projects: SAMPLE_SPLIT_PROJECTS, api: splitApi, parts }} />}
        />
        <Route path="/transactions/:transactionId" element={<p>פרטי התנועה</p>} />
      </Routes>
    </>,
    { route: `/transactions/${line.id}/split-category`, client },
  );
  // As in renderWithSplitRead: the refetch must run this read, not the screen's disabled sample observer's.
  client.getQueryCache().find({ queryKey: ["line-split", line.id] })?.setOptions({ queryKey: ["line-split", line.id], queryFn: loadSplit, retry: false });
  return {
    client,
    reads,
    lineId: line.id,
    releaseDashboard: () => { releaseDashboard(); },
    releaseTxn: () => { releaseTxn(); },
  };
}

const expenseParts: PartDraft[] = [
  { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "percent", value: "30" },
  { key: "b", categoryId: "c-ins", projectId: "p-raan", unit: "amount", value: "500" },
];

function restRow() {
  return screen.getByRole("button", { name: /^השאר,/ });
}

/** "+ חלק נוסף" adds a part at once, on the line's category; its category button is the newest. */
function addPart() {
  fireEvent.click(screen.getByRole("button", { name: "חלק נוסף" }));
  const buttons = screen.getAllByRole("button", { name: /, קטגוריה, שינוי$/ });
  return buttons[buttons.length - 1] as HTMLElement;
}

describe("split by category editor (FLOW-325)", () => {
  it("adds a part through the picker, flips its unit, and the rest follows the server preview", async () => {
    showEditor();
    expect(screen.getByRole("heading", { name: "פיצול" })).toBeInTheDocument();
    fireEvent.click(addPart());
    const categorySheet = await screen.findByRole("dialog", { name: /^(בחירת קטגוריה|קטגוריה לחלק \d+)$/ });
    // A part's list is compact (FLOW-922): a tap picks, so the category tap moves straight on to the project list.
    fireEvent.click(within(categorySheet).getByRole("radio", { name: "חשמל" }));
    const projectSheet = await screen.findByRole("dialog", { name: /^(בחירת פרויקט|פרויקט לחלק \d+)$/ });
    expect(within(projectSheet).getByRole("radio", { name: "פרויקט גבעתיים" })).toBeInTheDocument();
    fireEvent.click(within(projectSheet).getByRole("radio", { name: "פרויקט הרצליה" }));
    // Two sheets close one after the other (each waits out --motion-sheet-out); under a loaded
    // full run that took longer than waitFor's 1s default (FLOW-363 2b gate), so allow 3s.
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); }, { timeout: 3000 });
    fireEvent.change(screen.getByLabelText("סכום, חשמל"), { target: { value: "500" } });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪4,300"); });
    expect(screen.getByText("10%", { selector: "bdi" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "%" }));
    expect(screen.getByLabelText("אחוז, חשמל")).toHaveValue("10.42");
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪4,299.84"); });
  }, 15_000);

  it("saves on ✕ with each part's percent, amount and the rest, then toasts with ביטול", async () => {
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({ parts: expenseParts, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר")).toBeInTheDocument();
    expect(saved).toEqual([[
      { category_id: "c-elec", project_id: "p-herz", percent: 30 },
      { category_id: "c-ins", project_id: "p-raan", amount_minor: 50_000 },
      { rest: true },
    ]]);
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    // ביטול puts back what was there before: nothing, so the split is cleared.
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    expect(await screen.findByText("הפיצול הקודם חזר")).toBeInTheDocument();
    expect(saved[1]).toEqual([]);
  });

  it("sends one save for a second ✕ while the books are still refreshing after the save resolved (FLOW-1164, FLOW-1373)", async () => {
    books.gate = new Promise<void>(() => undefined);
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({ parts: expenseParts, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => { expect(books.waiting).toBe(1); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(screen.queryByText("פרטי התנועה")).toBeNull();
    expect(saved).toHaveLength(1);
  });

  it("waits for the books' refresh before it leaves, so the screen it lands on reads the saved split (FLOW-1373)", async () => {
    let refreshed: () => void = () => undefined;
    books.gate = new Promise<void>((resolve) => { refreshed = resolve; });
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({ parts: expenseParts, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    // The write answered; while the refresh is out the editor stays and "saved" is not said yet.
    await waitFor(() => { expect(books.waiting).toBe(1); });
    expect(saved).toHaveLength(1);
    expect(screen.queryByText("פרטי התנועה")).toBeNull();
    expect(screen.queryByText("הפיצול נשמר")).toBeNull();
    refreshed();
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(screen.getByText("הפיצול נשמר")).toBeInTheDocument();
  });

  it("a good write whose transaction read fails to refetch says the figures update on the next load (FLOW-1375)", async () => {
    const probe = renderWithSplitRead(undefined, true);
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    // The write is saved, and the toast says the figures update on the next load, not a failure.
    expect(screen.getByText("הפיצול נשמר · הנתונים יתעדכנו בטעינה הבאה")).toBeInTheDocument();
    expect(screen.queryByText("הפיצול לא נשמר")).toBeNull();
    // A failed transaction read has no seed to trust, and nothing more is read here: the split read is only marked stale.
    expect(probe.refetches.count).toBe(0);
  });

  it("a save sends no split read when the transaction read carries the split (FLOW-1393)", async () => {
    const line = SAMPLE_EXPENSE_LINE;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["line-split", line.id], { lines: 0 });
    client.setQueryData(["txn", "off", line.id], { id: "old" });
    const { api } = recordingApi(line);
    const reads = { split: 0, txn: 0 };
    // The answer seeds the split as the app's transaction query does, stamped when it answers.
    const loadTxn = () => {
      reads.txn += 1;
      client.setQueryData(["line-split", line.id], { lines: 1 }, { updatedAt: Date.now() });
      return Promise.resolve({ id: "new" });
    };
    renderWithProviders(
      <>
        <SplitRead id={line.id} load={() => Promise.resolve({ lines: 0 })} />
        <TxnRead id={line.id} load={loadTxn} />
        <Routes>
          <Route
            path="/transactions/:transactionId/split-category"
            element={<LineSplitScreen sample={{ line, categories: SAMPLE_SPLIT_CATEGORIES, projects: SAMPLE_SPLIT_PROJECTS, api, parts: expenseParts }} />}
          />
          <Route path="/transactions/:transactionId" element={<p>פרטי התנועה</p>} />
        </Routes>
      </>,
      { route: `/transactions/${line.id}/split-category`, client },
    );
    // As in renderWithSplitRead: a refetch of the split must run this read, not the screen's disabled observer's.
    client.getQueryCache().find({ queryKey: ["line-split", line.id] })?.setOptions({ queryKey: ["line-split", line.id], queryFn: () => { reads.split += 1; return Promise.resolve({ lines: 0 }); }, retry: false });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(screen.getByText("הפיצול נשמר")).toBeInTheDocument();
    expect(reads.txn).toBe(1);
    expect(reads.split).toBe(0);
    // FLOW-1400: the seed is fresh and stays so. Marking it stale again sent a reader mounted later a get_line_split it already held.
    expect(client.getQueryState(["line-split", line.id])?.isInvalidated).toBe(false);
  });

  it("a good write whose split read refetches keeps the plain saved toast (FLOW-1375)", async () => {
    const probe = renderWithSplitRead();
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר")).toBeInTheDocument();
    expect(probe.refetches.count).toBe(1);
  });

  it("a good write whose transaction answer has no parts and whose fallback split read fails says the figures update on the next load (FLOW-1404)", async () => {
    const probe = renderWithSplitRead(undefined, false, true);
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    // Count only what the save sends, not the harness's own first read.
    probe.refetches.count = 0;
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(screen.getByText("הפיצול נשמר · הנתונים יתעדכנו בטעינה הבאה")).toBeInTheDocument();
    expect(probe.refetches.count).toBe(1);
  });

  it("leaves once the split answers while a held get_dashboard refetch is still open (FLOW-1380)", async () => {
    const probe = renderWithHeldReads({});
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    // The save does not wait for the company figures: the editor leaves and "saved" is said.
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(screen.getByText("הפיצול נשמר")).toBeInTheDocument();
    // get_dashboard is still invalidated: its refetch started behind the leave and has not answered.
    await waitFor(() => { expect(probe.reads.dashboard).toBe(1); });
    expect(probe.client.getQueryState(["dashboard"])?.fetchStatus).toBe("fetching");
    expect(probe.client.getQueryData(["dashboard"])).toEqual({ figures: "old" });
    probe.releaseDashboard();
    await waitFor(() => { expect(probe.client.getQueryData(["dashboard"])).toEqual({ figures: "new" }); });
  });

  it("the landing page reads the saved split, not the one the editor opened on (FLOW-1380)", async () => {
    const probe = renderWithHeldReads({});
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(probe.reads.split).toBe(1);
    expect(probe.client.getQueryData(["line-split", probe.lineId])).toEqual({ lines: 2 });
    expect(screen.getByText("הפיצול נשמר")).toBeInTheDocument();
    probe.releaseDashboard();
  });

  it("the save waits for the held get_transaction refetch before it leaves, and leaves when it answers (FLOW-1380)", async () => {
    const probe = renderWithHeldReads({ holdTxn: true });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    // The transaction's refetch is out: the editor stays open and "saved" is not said yet.
    await waitFor(() => { expect(probe.reads.txn).toBe(1); });
    expect(screen.queryByText("פרטי התנועה")).toBeNull();
    expect(screen.queryByText("הפיצול נשמר")).toBeNull();
    probe.releaseTxn();
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(screen.getByText("הפיצול נשמר")).toBeInTheDocument();
    probe.releaseDashboard();
  });

  it("a failed write keeps the editor open and refetches no split read (FLOW-1365, FLOW-1373)", async () => {
    const probe = renderWithSplitRead(new Error("Failed to fetch"));
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול לא נשמר")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "סגירה" })).toBeInTheDocument();
    expect(screen.queryByText("פרטי התנועה")).toBeNull();
    expect(probe.refetches.count).toBe(0);
  });

  it("a reversal part with no project holds the first ✕, and the second discards", async () => {
    const { api, saved } = recordingApi(SAMPLE_REFUND_LINE);
    showEditor({
      line: SAMPLE_REFUND_LINE,
      api,
      parts: [{ key: "a", categoryId: "c-build", projectId: null, unit: "percent", value: "40" }],
    });
    const pick = screen.getByRole("button", { name: /^פרויקט · חובה בהחזר, פרויקט, שינוי/ });
    expect(pick).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    // FLOW-343: said once, on the part's red line. The hold line keeps it for screen readers only.
    const hold = await screen.findByText("בחרו פרויקט לחלק ההחזר.");
    expect(hold).toHaveClass("sr-only");
    expect(screen.queryByText("חלק החזר צריך פרויקט.")).toBeNull();
    expect(pick.querySelector(".ui-lsplit-project-error")?.textContent).toBe("פרויקט · חובה בהחזר");
    expect(screen.getByRole("button", { name: "ביטול השינוי" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(saved).toEqual([]);
  });

  it("the refund's category picker offers expense categories as reversals, and a reversal asks for a project", async () => {
    showEditor({ line: SAMPLE_REFUND_LINE });
    fireEvent.click(addPart());
    const sheet = await screen.findByRole("dialog", { name: /^(בחירת קטגוריה|קטגוריה לחלק \d+)$/ });
    // FLOW-333 C3c: on a refund line the reversal section starts open.
    expect(within(sheet).getByRole("button", { name: "החזר מספק" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(within(sheet).getByRole("radio", { name: "קבלני משנה" }));
    const projects = await screen.findByRole("dialog", { name: /^(בחירת פרויקט|פרויקט לחלק \d+)$/ });
    expect(within(projects).getByText("חלק החזר צריך פרויקט.")).toBeInTheDocument();
    expect(within(projects).queryByRole("radio", { name: /פרויקט השורה/ })).toBeNull();
  });

  it("a reversal part in a kept-out category shows its own category checked, and the list has no שמירה (FLOW-325, 0138, FLOW-922)", async () => {
    showEditor({
      line: SAMPLE_REFUND_LINE,
      categories: [...SAMPLE_SPLIT_CATEGORIES, { id: "c-owner", name: "משיכות בעלים", kind: "expense", hidden: false, excluded_from_pnl: true }],
      parts: [{ key: "a", categoryId: "c-owner", projectId: null, unit: "percent", value: "40" }],
    });
    expect(screen.getByRole("button", { name: /^משרד · פרויקט השורה, פרויקט, שינוי/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^משיכות בעלים, החזר, קטגוריה, שינוי/ }));
    // The part's own kept-out category is the only kept-out reversal listed (0138), and it is the saved value.
    // Keeping the line's project without a project pick is covered by the reversalNeedsProject tests in src/line-split.test.ts.
    const categorySheet = await screen.findByRole("dialog", { name: /^(בחירת קטגוריה|קטגוריה לחלק \d+)$/ });
    expect(within(categorySheet).getByRole("radio", { name: "משיכות בעלים" })).toBeChecked();
    expect(within(categorySheet).queryByRole("button", { name: "שמירה" })).toBeNull();
  });

  it("shows the over amount in the footer and on the part edited last, once (FLOW-333 C5)", async () => {
    showEditor({
      parts: [
        { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "percent", value: "70" },
        { key: "b", categoryId: "c-ins", projectId: "p-raan", unit: "amount", value: "2000" },
      ],
    });
    expect(screen.getByText(/חולק יותר מהסכום/, { selector: "p" })).toBeInTheDocument();
    // Before any ✕ the part edited last says its problem in its note (FLOW-922), with no hold line.
    const sentence = "החלקים עוברים את השורה ב־₪560. הקטינו חלק.";
    expect(document.querySelector(".ui-lsplit-note-flagged")?.textContent).toBe("יותר מהסכום ב־₪560");
    expect(screen.queryAllByText(sentence)).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "ביטול השינוי" })).toBeNull();
    expect(screen.queryByText(/גבוהים מהשורה/)).toBeNull();
    expect(restRow()).toHaveTextContent("₪0");
    // The 70% part keeps its ₪ figure while the split can't be previewed.
    expect(screen.getByText("₪3,360")).toBeInTheDocument();
    // After the first ✕ it moves to the hold line, still once.
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByRole("button", { name: "ביטול השינוי" })).toBeInTheDocument();
    expect(screen.getAllByText(sentence)).toHaveLength(1);
    expect(document.querySelector(".ui-lsplit-note-flagged")).toBeNull();
  });

  it("reads an over amount past 1,000 with separators (FLOW-333 C1, FLOW-922 problem note)", () => {
    // The over problem replaces the share line, so the figure is the amount over the line.
    showEditor({ parts: [{ key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "1234567.89" }] });
    expect(document.querySelector(".ui-lsplit-note-flagged")?.textContent).toContain("1,229,767.89");
  });

  it("a picked part hands focus to its value field, and lists the line's project once (FLOW-333 C3a, C9)", async () => {
    showEditor({ parts: [{ key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "percent", value: "" }] });
    fireEvent.change(screen.getByLabelText("אחוז, חשמל"), { target: { value: "20" } });
    fireEvent.click(addPart());
    const categorySheet = await screen.findByRole("dialog", { name: /^(בחירת קטגוריה|קטגוריה לחלק \d+)$/ });
    fireEvent.click(within(categorySheet).getByRole("radio", { name: "ביטוח" }));
    // The project sheet is asked for again before each step: the category sheet's close swaps the
    // page under it, so a sheet element held from the first find can be detached when clicked.
    const projectSheet = () => screen.getByRole("dialog", { name: /^(בחירת פרויקט|פרויקט לחלק \d+)$/ });
    await waitFor(() => { expect(within(projectSheet()).getByRole("radio", { name: "פרויקט גבעתיים" })).toBeInTheDocument(); });
    // The line's project is one row in project order, not a second top row (FLOW-922).
    expect(within(projectSheet()).getAllByRole("radio", { name: "פרויקט גבעתיים" })).toHaveLength(1);
    fireEvent.click(within(projectSheet()).getByRole("radio", { name: "פרויקט הרצליה" }));
    // Two sheets close one after the other (each waits out --motion-sheet-out), so allow 3s.
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); }, { timeout: 3000 });
    // A new part is in ₪ (the amount), so the focus lands on its amount field.
    await waitFor(() => { expect(screen.getByLabelText("סכום, ביטוח")).toHaveFocus(); });
  });

  it("maps a server refusal to a banner and keeps the screen open", async () => {
    const { api } = recordingApi(SAMPLE_EXPENSE_LINE, new Error("line has an open review"));
    showEditor({ parts: expenseParts, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("אשרו את התנועה בתור לאישור, ואז פצלו.")).toBeInTheDocument();
    expect(screen.queryByText("פרטי התנועה")).toBeNull();
  });

  it("an open review's לתור opens that card when its id is known, else the queue (FLOW-327 r1)", () => {
    const first = showEditor({ parts: expenseParts, line: { ...SAMPLE_EXPENSE_LINE, reviewBlocked: true, reviewId: "rv-9" } });
    expect(screen.getByRole("link", { name: "לתור" }).getAttribute("href")).toMatch(/^\/review\?item=rv-9&from=all/);
    first.unmount();
    showEditor({ parts: expenseParts, line: { ...SAMPLE_EXPENSE_LINE, reviewBlocked: true } });
    expect(screen.getByRole("link", { name: "לתור" }).getAttribute("href")).toMatch(/^\/review(\?|$)/);
  });

  it("a dropped connection toasts ניסיון חוזר and keeps the values", async () => {
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE, new Error("Failed to fetch"));
    showEditor({ parts: expenseParts, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪2,860"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול לא נשמר")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ניסיון חוזר" })).toBeInTheDocument();
    expect(screen.getByLabelText("אחוז, חשמל")).toHaveValue("30");
    fireEvent.click(screen.getByRole("button", { name: "ניסיון חוזר" }));
    await waitFor(() => { expect(saved).toHaveLength(2); });
  });

  it("a server reason from the preview shows before the save", async () => {
    showEditor({
      parts: [{ key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "4800" }],
      warned: true,
    });
    expect(await screen.findAllByText("לא נשאר סכום לשאר. הוסיפו חלק או הקטינו את החלק.")).not.toHaveLength(0);
  });

  it("a memo-only edit on a saved split is saved on close (FLOW-1360)", async () => {
    const split: LineSplitRead = {
      currency: "ILS",
      lineMinor: 480_000n,
      partsMatch: true,
      parts: [
        { category_id: "c-elec", category_name: "חשמל", project_id: "p-herz", project_name: "פרויקט הרצליה", amount_minor: 144_000n, percent: null, rest: false },
        { category_id: "c-build", category_name: "חומרי בניין", project_id: null, project_name: null, amount_minor: 336_000n, percent: null, rest: true },
      ],
    };
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({ split, api });
    fireEvent.change(screen.getByRole("textbox", { name: "הערה לחלק 1" }), { target: { value: "Rent" } });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪3,360"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => { expect(saved).toHaveLength(1); }, { timeout: 5000 });
    expect(saved[0]?.[0]).toEqual({ category_id: "c-elec", project_id: "p-herz", amount_minor: 144_000, memo: "Rent" });
  });

  it("clearing asks first, then ביטול re-sends the saved parts as amounts", async () => {
    const split: LineSplitRead = {
      currency: "ILS",
      lineMinor: 480_000n,
      partsMatch: true,
      parts: [
        { category_id: "c-elec", category_name: "חשמל", project_id: "p-herz", project_name: "פרויקט הרצליה", amount_minor: 144_000n, percent: 30, rest: false },
        { category_id: "c-build", category_name: "חומרי בניין", project_id: null, project_name: null, amount_minor: 336_000n, percent: null, rest: true },
      ],
    };
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({ split, api });
    expect(screen.getByLabelText("אחוז, חשמל")).toHaveValue("30");
    fireEvent.click(screen.getByRole("button", { name: "הסרת הפיצול" }));
    // Full runs load the machine, so each wait gets more than the 1s default (FLOW-325 flake).
    const confirm = await screen.findByRole("dialog", { name: "להסיר את הפיצול?" }, { timeout: 5000 });
    expect(within(confirm).getByText("השורה תיספר שוב כולה תחת חומרי בניין · פרויקט גבעתיים.")).toBeInTheDocument();
    expect(saved).toEqual([]);
    fireEvent.click(within(confirm).getByRole("button", { name: "הסרה" }));
    expect(await screen.findByText("הפיצול הוסר", undefined, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => { expect(saved[0]).toEqual([]); }, { timeout: 5000 });
    // The confirm sheet has its own ביטול, so press the toast's action, not whichever button is found first.
    const undo = await waitFor(() => {
      const action = document.querySelector(".ui-toast-host .ui-toast-action");
      if (!(action instanceof HTMLButtonElement) || action.getAttribute("aria-label") !== "ביטול") throw new Error("no ביטול on the toast yet");
      return action;
    }, { timeout: 5000 });
    fireEvent.click(undo);
    await waitFor(() => {
      expect(saved[1]).toEqual([
        { category_id: "c-elec", project_id: "p-herz", amount_minor: 144_000 },
        { category_id: "c-build", project_id: null, amount_minor: 336_000 },
      ]);
    }, { timeout: 5000 });
  }, 20_000);

  it("a split_mismatch line saves its parts again on ✕ with no edit, and offers no ביטול", async () => {
    const mismatch: LineSplitRead = {
      currency: "ILS",
      lineMinor: 500_000n,
      partsMatch: false,
      parts: [
        { category_id: "c-elec", category_name: "חשמל", project_id: "p-herz", project_name: "פרויקט הרצליה", amount_minor: 144_000n, percent: 30, rest: false },
        { category_id: "c-build", category_name: "חומרי בניין", project_id: null, project_name: null, amount_minor: 336_000n, percent: null, rest: true },
      ],
    };
    const line = { ...SAMPLE_EXPENSE_LINE, amountNet: -500_000n };
    const { api, saved } = recordingApi(line);
    showEditor({ line, split: mismatch, api });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪3,500"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר")).toBeInTheDocument();
    expect(saved).toEqual([[{ category_id: "c-elec", project_id: "p-herz", percent: 30 }, { rest: true }]]);
    // The parts before did not sum to the line, so they cannot be put back.
    expect(screen.queryByRole("button", { name: "ביטול" })).toBeNull();
  });

  it("+ חלק נוסף adds a part at once, on the line's category, with what is left (FLOW-922)", () => {
    showEditor({ parts: expenseParts });
    fireEvent.click(screen.getByRole("button", { name: "חלק נוסף" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const amounts = screen.getAllByLabelText(/^(סכום|אחוז), /);
    expect(amounts).toHaveLength(3);
    // ₪4,800 less 30% (₪1,440) and ₪500 is ₪2,860 left for the new part.
    expect(amounts[2]).toHaveValue("2,860");
    expect(screen.getAllByRole("button", { name: /^חומרי בניין, קטגוריה, שינוי/ }).length).toBeGreaterThan(0);
  });

  it("חלוקה שווה on an empty split makes two parts that sum to the line, the last takes the cents (FLOW-922)", () => {
    showEditor({ line: { ...SAMPLE_EXPENSE_LINE, amountNet: -894_017n }, parts: [] });
    fireEvent.click(screen.getByRole("button", { name: "חלוקה שווה" }));
    const amounts = screen.getAllByLabelText(/^סכום, /);
    expect(amounts).toHaveLength(2);
    expect(amounts[0]).toHaveValue("4,470.08");
    expect(amounts[1]).toHaveValue("4,470.09");
  });

  it("a part's project picker is headed for its part, and a project another part pairs with its category stays open (FLOW-922, FLOW-1360)", async () => {
    showEditor({
      parts: [
        { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "100" },
        { key: "b", categoryId: "c-elec", projectId: "p-raan", unit: "amount", value: "200" },
      ],
      target: { partKey: "b", kind: "project" },
    });
    const sheet = await screen.findByRole("dialog", { name: "פרויקט לחלק 2" });
    expect(within(sheet).getByRole("radio", { name: "פרויקט הרצליה" })).toBeEnabled();
    expect(within(sheet).getByRole("radio", { name: "פרויקט רעננה" })).toBeEnabled();
  });

  it("a part's picker lists the line's project as a normal row in project order, and picking it makes the part follow the line (FLOW-922)", async () => {
    showEditor({
      parts: [
        { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "100" },
        { key: "b", categoryId: "c-ins", projectId: "p-raan", unit: "amount", value: "200" },
      ],
      target: { partKey: "a", kind: "project" },
    });
    const sheet = await screen.findByRole("dialog", { name: "פרויקט לחלק 1" });
    const rows = within(sheet).getAllByRole("radio");
    // The sample's project order: Herzliya, Raanana, Givatayim (the line's), Office.
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("פרויקט הרצליה"),
      expect.stringContaining("פרויקט רעננה"),
      expect.stringContaining("פרויקט גבעתיים"),
      expect.stringContaining("משרד"),
    ]);
    expect(rows[2]).toHaveTextContent("הפרויקט של השורה · מקבל את השאר");
    expect(within(sheet).queryByRole("button", { name: "שמירה" })).toBeNull();
    fireEvent.click(rows[2] as HTMLElement);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    // A part that follows the line shows the line's project with the line's mark.
    expect(screen.getByRole("button", { name: /^פרויקט גבעתיים · פרויקט השורה, פרויקט, שינוי/ })).toBeInTheDocument();
  });

  it("switching % to ₪ before any preview keeps the money: the line × percent", () => {
    showEditor({ parts: [{ key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "percent", value: "30" }] });
    // No preview has come back yet (it waits 250ms).
    fireEvent.click(screen.getByRole("radio", { name: "₪" }));
    expect(screen.getByLabelText("סכום, חשמל")).toHaveValue("1,440");
  });

  it("a part's message describes its field and its pick button", () => {
    showEditor({
      parts: [
        { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "100" },
        { key: "b", categoryId: "c-elec", projectId: null, unit: "amount", value: "" },
      ],
    });
    // FLOW-1360: a repeated category and project is fine; only the empty amount is flagged.
    expect(screen.getAllByLabelText("סכום, חשמל")[0]).not.toHaveAttribute("aria-describedby");
    const field = screen.getAllByLabelText("סכום, חשמל")[1];
    const id = field?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(id)).toHaveTextContent("השלימו סכום");
    expect(screen.getAllByRole("button", { name: /^חשמל, קטגוריה, שינוי/ })[1]).toHaveAttribute("aria-describedby", id);
  });

  it("each part has its own memo field, saved with the part (FLOW-1360)", async () => {
    const { api, saved } = recordingApi(SAMPLE_EXPENSE_LINE);
    showEditor({
      parts: [
        { key: "a", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "100", memo: "Rent" },
        { key: "b", categoryId: "c-elec", projectId: "p-herz", unit: "amount", value: "200" },
      ],
      api,
    });
    expect(screen.getByRole("textbox", { name: "הערה לחלק 1" })).toHaveValue("Rent");
    // FLOW-1371: the memo keeps a visible label once filled, and its text sets its own direction.
    expect(screen.getAllByText("הערה", { selector: "label" })).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: "הערה לחלק 1" })).toHaveAttribute("dir", "auto");
    fireEvent.change(screen.getByRole("textbox", { name: "הערה לחלק 2" }), { target: { value: " Late fee " } });
    await waitFor(() => { expect(restRow()).toHaveTextContent("₪4,500"); });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("הפיצול נשמר")).toBeInTheDocument();
    expect(saved[0]).toEqual([
      { category_id: "c-elec", project_id: "p-herz", amount_minor: 10_000, memo: "Rent" },
      { category_id: "c-elec", project_id: "p-herz", amount_minor: 20_000, memo: "Late fee" },
      { rest: true },
    ]);
  });

  it("the rest row's message sits outside its button and describes it", () => {
    showEditor({ line: { ...SAMPLE_EXPENSE_LINE, categoryId: null, categoryName: null }, parts: expenseParts });
    const row = restRow();
    const id = row.getAttribute("aria-describedby") ?? "";
    const message = document.getElementById(id);
    expect(message).toHaveAttribute("role", "status");
    expect(row).not.toContainElement(message);
    expect(message).toHaveTextContent("לשורה אין קטגוריה. בחרו קטגוריה לשאר.");
  });

  it("the picker hands focus to the part's value field when it closes", async () => {
    showEditor({ parts: expenseParts });
    const pick = screen.getByRole("button", { name: /^ביטוח, קטגוריה, שינוי/ });
    pick.focus();
    fireEvent.click(pick);
    const sheet = await screen.findByRole("dialog", { name: /^(בחירת קטגוריה|קטגוריה לחלק \d+)$/ });
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    // A part's picker hands focus to its value field on close (FLOW-333 C3a), not back to the pick.
    await waitFor(() => { expect(screen.getByLabelText("סכום, ביטוח")).toHaveFocus(); });
  });

  it("הסרת הפיצול stays open on a line the server will not split, and clearing offers no ביטול", async () => {
    const split: LineSplitRead = {
      currency: "ILS",
      lineMinor: 480_000n,
      partsMatch: true,
      parts: [
        { category_id: "c-elec", category_name: "חשמל", project_id: "p-herz", project_name: "פרויקט הרצליה", amount_minor: 144_000n, percent: null, rest: false },
        { category_id: "c-build", category_name: "חומרי בניין", project_id: null, project_name: null, amount_minor: 336_000n, percent: null, rest: true },
      ],
    };
    const line = { ...SAMPLE_EXPENSE_LINE, loanSplit: true };
    const { api, saved } = recordingApi(line);
    showEditor({ line, split, api });
    expect(screen.getByLabelText("סכום, חשמל")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "הסרת הפיצול" }));
    const confirm = await screen.findByRole("dialog", { name: "להסיר את הפיצול?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "הסרה" }));
    expect(await screen.findByText("הפיצול הוסר")).toBeInTheDocument();
    expect(saved).toEqual([[]]);
    // The confirm sheet's own ביטול leaves with the sheet; only then is "no undo" meaningful.
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(screen.queryByRole("button", { name: "ביטול" })).toBeNull();
  });

  it("an unchanged editor closes with no write", async () => {
    const save = vi.fn();
    showEditor({ api: { preview: () => Promise.resolve([]), save } });
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it("the saving state disables every field and ✕", () => {
    showEditor({ parts: expenseParts, saving: true });
    expect(screen.getByRole("button", { name: "סגירה" })).toBeDisabled();
    expect(screen.getByLabelText("אחוז, חשמל")).toBeDisabled();
  });
});

describe("a shared expense from לאישור", () => {
  it("with no part, approves the whole line on the rest's project", async () => {
    const approved: string[] = [];
    const line = { ...SAMPLE_EXPENSE_LINE, projectId: "p-herz", projectName: "פרויקט הרצליה", sharedReview: true };
    const api: LineSplitApi = { ...sampleSplitApi(line), approveWhole: (projectId) => { approved.push(projectId); return Promise.resolve(); } };
    showEditor({ line, api, parts: [] });
    expect(screen.queryByRole("button", { name: "שמירה" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "לאשר בלי פיצול" }));
    await waitFor(() => { expect(approved).toEqual(["p-herz"]); });
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
  });

  it("approving the whole line leaves once the split answers while a held get_dashboard refetch is still open (FLOW-1380)", async () => {
    const line = { ...SAMPLE_EXPENSE_LINE, projectId: "p-herz", projectName: "פרויקט הרצליה", sharedReview: true };
    const approved: string[] = [];
    const api: LineSplitApi = { ...sampleSplitApi(line), approveWhole: (projectId) => { approved.push(projectId); return Promise.resolve(); } };
    const probe = renderWithHeldReads({ line, parts: [], api });
    fireEvent.click(await screen.findByRole("button", { name: "לאשר בלי פיצול" }));
    expect(await screen.findByText("פרטי התנועה")).toBeInTheDocument();
    expect(approved).toEqual(["p-herz"]);
    expect(screen.getByText("אושר בלי פיצול")).toBeInTheDocument();
    await waitFor(() => { expect(probe.reads.dashboard).toBe(1); });
    probe.releaseDashboard();
  });

  it("approving the line says the figures update on the next load when the transaction read fails to refetch (FLOW-1375)", async () => {
    const line = { ...SAMPLE_EXPENSE_LINE, projectId: "p-herz", projectName: "פרויקט הרצליה", sharedReview: true };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["line-split", line.id], { lines: 0 });
    client.setQueryData(["txn", "off", line.id], { id: "old" });
    const api: LineSplitApi = { ...sampleSplitApi(line), approveWhole: () => Promise.resolve() };
    const load = () => Promise.reject(new Error("Failed to fetch"));
    renderWithProviders(
      <>
        <TxnRead id={line.id} load={load} />
        <Routes>
          <Route
            path="/transactions/:transactionId/split-category"
            element={<LineSplitScreen sample={{ line, categories: SAMPLE_SPLIT_CATEGORIES, projects: SAMPLE_SPLIT_PROJECTS, api, parts: [] }} />}
          />
          <Route path="/transactions/:transactionId" element={<p>פרטי התנועה</p>} />
        </Routes>
      </>,
      { route: `/transactions/${line.id}/split-category`, client },
    );
    fireEvent.click(await screen.findByRole("button", { name: "לאשר בלי פיצול" }));
    expect(await screen.findByText("אושר בלי פיצול · הנתונים יתעדכנו בטעינה הבאה")).toBeInTheDocument();
  });

  it("asks for a project when the line has none, and a part brings back the split's save", async () => {
    const line = { ...SAMPLE_EXPENSE_LINE, projectId: null, projectName: null, sharedReview: true };
    const api: LineSplitApi = { ...sampleSplitApi(line), approveWhole: () => Promise.resolve() };
    showEditor({ line, api, parts: [] });
    expect(await screen.findByRole("button", { name: "לאשר בלי פיצול" })).toBeDisabled();
    expect(screen.getByText("בחרו פרויקט לשאר, או הוסיפו חלק.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "חלק נוסף" }));
    expect(await screen.findByRole("button", { name: /^שמירה|^שמירת הפיצול/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "לאשר בלי פיצול" })).toBeNull();
  });
});

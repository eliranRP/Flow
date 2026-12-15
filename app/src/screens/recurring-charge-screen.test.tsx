import type { MissingBill, PaymentRecurring, PartyCharges, RecurringChange } from "@flow/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test-render";
import { ViewerPreview } from "../use-is-viewer";
import {
  RECURRING_CHARGES_FIXTURE_POWER,
  RECURRING_CHARGES_FIXTURE_WATER,
  RECURRING_MISSING_FIXTURE,
} from "../recurring-sample";
import type { ScheduleRow } from "../recurring-schedule";
import { RecurringChargeScreen } from "./recurring-charge-screen";

// The page's reads and RPCs: the fixture's data, and a fake client whose RPCs succeed.
const state = vi.hoisted(() => ({
  data: null as unknown as { status: string },
  client: { rpc: null as unknown as (name: string, args: Record<string, unknown>) => Promise<{ error: null }> },
}));

vi.mock("../recurring-charge-data", async (original) => ({
  ...(await original<typeof import("../recurring-charge-data")>()),
  useChargePageData: () => state.data,
}));

vi.mock("../recurring-actions", async (original) => ({
  ...(await original<typeof import("../recurring-actions")>()),
  liveRpcClient: () => state.client,
}));

const NOW = new Date("2026-10-11T12:00:00Z");

/** A ready page's data from a fixture, with its reads overridden where a test needs. */
type ChargeFixture = {
  row: ScheduleRow;
  split?: boolean;
  bills?: MissingBill[];
  changes?: RecurringChange[];
  lineId: string | null;
  charges: PartyCharges | null;
  recurring: PaymentRecurring | null;
};

function ready(sample: ChargeFixture) {
  return { status: "ready", ...sample };
}

function renderPage(path: string, element = <RecurringChargeScreen now={NOW} />) {
  return renderWithProviders(
    <Routes>
      <Route path="/recurring/:direction/:partyId" element={element} />
      <Route path="/recurring" element={<p>רשימת הקבועים</p>} />
    </Routes>,
    { route: path },
  );
}

/** The charge's project as the page's writes name it (decision 0189): none for a charge with no project. */
function projectOf(row: ScheduleRow) {
  return row.project_id == null ? {} : { p_project_id: row.project_id };
}

/** The RPC calls the page made, by name, with their arguments. */
function calls() {
  return vi.mocked(state.client.rpc).mock.calls;
}

beforeEach(() => {
  state.client = { rpc: vi.fn(() => Promise.resolve({ error: null })) };
  state.data = ready(RECURRING_CHARGES_FIXTURE_WATER);
});

describe("the charge page: the item (the water bill, arrived 38% over)", () => {
  it("shows the one meta line, the amount and the banner the board shows (FLOW-1417)", () => {
    renderPage("/recurring/expense/water");
    expect(document.querySelector(".ui-charge-status")).toBeNull();
    expect(within(document.querySelector(".ui-charge-head") as HTMLElement).getByText("$142")).toBeTruthy();
    expect(screen.getByText("שולם 05/10/2026")).toBeTruthy();
    expect(screen.queryByText(/הוצאה/)).toBeNull();
    expect(within(document.querySelector(".ui-charge-banner") as HTMLElement).getByText("גבוה ב־38% מ־$103 הרגיל")).toBeTruthy();
    expect(screen.getByRole("button", { name: "התעלמות" })).toBeTruthy();
  });

  it("shows a viewer its project and category as read-only rows, with no control", () => {
    renderPage("/recurring/expense/water", <ViewerPreview><RecurringChargeScreen now={NOW} /></ViewerPreview>);
    const card = screen.getByRole("region", { name: "פרויקט וקטגוריה" });
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
    expect(within(card).getByText("Elm Row")).toBeTruthy();
  });

  it("shows the history: the metric and the three newest charges, this one included; the banner says the change, so the head does not (FLOW-1417)", () => {
    renderPage("/recurring/expense/water");
    expect(screen.getByText("לכל החיובים")).toBeTruthy();
    expect(within(document.querySelector(".ui-charge-banner") as HTMLElement).getByText("גבוה ב־38% מ־$103 הרגיל")).toBeTruthy();
    const history = screen.getByText("חיובים קודמים").closest("section") as HTMLElement;
    expect(within(history).queryByText(/מהרגיל|הרגיל/)).toBeNull();
    expect(history.querySelector(".ui-charges-takeaway")).toBeNull();
    expect(within(history).queryByText(/בדרך כלל/)).toBeNull();
    expect(within(history).getByRole("img").getAttribute("aria-label")).toMatch(/^חיובים ב־6 החודשים האחרונים: /);
    expect(within(history).getAllByRole("link")).toHaveLength(3);
  });

  it("ignores the banner's change: the grey line and החזרה replace it, and the toast's ביטול brings it back", async () => {
    renderPage("/recurring/expense/water");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(await screen.findByText("התעלמת מההתראה. היא תחזור בשינוי הבא.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "החזרה" })).toBeTruthy();
    expect(document.querySelector(".ui-charge-banner")).toBeNull();
    // The takeaway now says the change, no longer in the signal colour.
    expect(document.querySelector(".ui-charges-takeaway-bad")).toBeNull();
    expect(document.querySelector(".ui-charges-takeaway")?.textContent).toBe("גבוה ב־38% מ־$103 הרגיל");
    expect(calls()).toContainEqual(["dismiss_recurring_alert", { p_kind: "change", p_key: "tx-water-10" }]);
    expect(await screen.findByText("התעלמת מההתראה")).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    });
    await waitFor(() => {
      expect(document.querySelector(".ui-charge-banner")).toBeTruthy();
    });
    expect(calls()).toContainEqual(["undismiss_recurring_alert", { p_kind: "change", p_key: "tx-water-10" }]);
  });

  it("the recurring row opens the pace sheet with the five choices and the detected note", () => {
    renderPage("/recurring/expense/water");
    fireEvent.click(screen.getByRole("button", { name: /תשלום קבוע/ }));
    const sheet = screen.getByRole("dialog");
    for (const label of ["לא קבוע", "כל חודש", "כל חודשיים", "כל רבעון", "כל שנה"]) {
      expect(within(sheet).getByText(label)).toBeTruthy();
    }
    expect(within(sheet).getByText("זוהה לבד מהתשלומים הקודמים")).toBeTruthy();
    expect(within(sheet).getByText("לא יופיע בקבועים, בהתראות ובתחזית")).toBeTruthy();
  });
});

describe("the charge page: the pace sheet picks", () => {
  it("picking כל רבעון saves the pace on the line and toasts it, with ביטול", async () => {
    renderPage("/recurring/expense/water", <RecurringChargeScreen now={NOW} openSheet="pace" />);
    fireEvent.click(screen.getByRole("radio", { name: "כל רבעון" }));
    expect(await screen.findByText("נשמר: כל רבעון")).toBeTruthy();
    expect(calls()).toContainEqual(["set_payment_pace", { p_id: "tx-water-10", p_pace: "quarter", p_project_id: "p-elm-row" }]);
  });

  it("picking לא קבוע clears the switch and goes back to the list", async () => {
    renderPage("/recurring/expense/water", <RecurringChargeScreen now={NOW} openSheet="pace" />);
    fireEvent.click(screen.getByRole("radio", { name: "לא קבוע" }));
    expect(await screen.findByText("רשימת הקבועים")).toBeTruthy();
    expect(calls()).toContainEqual(["set_payment_recurring", { p_id: "tx-water-10", p_recurring: false, p_project_id: "p-elm-row" }]);
    expect(await screen.findByText("סומן כלא קבוע")).toBeTruthy();
  });
});

describe("the charge page: the late bill (the power bill, with its suggested match)", () => {
  beforeEach(() => {
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
  });

  it("shows the lateness, and the match box with its name, amount and day", () => {
    renderPage("/recurring/expense/power");
    expect(screen.getByText("לא הגיע")).toBeTruthy();
    expect(screen.getByText("החשבון באיחור 8 ימים")).toBeTruthy();
    const box = screen.getByRole("region", { name: "אולי הגיע בשם אחר?" });
    expect(within(box).getByText("Brightline Energy Svcs")).toBeTruthy();
    expect(within(box).getByText("$191")).toBeTruthy();
    expect(within(box).getByText("08/10")).toBeTruthy();
  });

  it("shows a viewer no match answer and no pace sheet, and keeps the ignore", () => {
    renderPage("/recurring/expense/power", <ViewerPreview><RecurringChargeScreen now={NOW} /></ViewerPreview>);
    expect(screen.getByText("החשבון באיחור 8 ימים")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "אולי הגיע בשם אחר?" })).toBeNull();
    expect(screen.queryByRole("button", { name: "כן, זה הוא" })).toBeNull();
    expect(screen.getByRole("button", { name: /תשלום קבוע/ })).toBeDisabled();
    expect(calls()).not.toContainEqual(expect.arrayContaining(["set_payment_pace"]));
  });

  it("כן, זה הוא answers the match as the same party, and ביטול takes it back", async () => {
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "כן, זה הוא" }));
    expect(await screen.findByText("סומן כאותו ספק")).toBeTruthy();
    expect(calls()).toContainEqual(["answer_recurring_match", { p_direction: "expense", p_party_id: "power", p_match_party_id: "power-alt", p_same: true }]);
    expect(screen.queryByRole("button", { name: "כן, זה הוא" })).toBeNull();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    });
    expect(await screen.findByRole("button", { name: "כן, זה הוא" })).toBeTruthy();
    expect(calls()).toContainEqual(["answer_recurring_match", { p_direction: "expense", p_party_id: "power", p_match_party_id: "power-alt", p_same: null }]);
  });

  it("התעלמות החודש sets the late alert aside with the ignore write, and ביטול brings it back (V3-Charge)", async () => {
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות החודש" }));
    expect(await screen.findByText("התעלמת מההתראה")).toBeTruthy();
    expect(calls()).toContainEqual(expect.arrayContaining(["dismiss_recurring_alert"]));
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    });
    expect(await screen.findByText("ההתראה חזרה")).toBeTruthy();
  });

  it("heads with its own Back to קבועים, and keeps the 56px detail bar hidden until the head scrolls away", () => {
    renderPage("/recurring/expense/power");
    expect(screen.getByRole("button", { name: "חזרה ל־קבועים" })).toBeTruthy();
    expect(document.querySelector(".ui-compact-bar-detail")).toHaveAttribute("aria-hidden", "true");
  });

  it("לא answers it as not the same, and toasts that it will not be offered again", async () => {
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "לא" }));
    expect(await screen.findByText("לא נציע שוב")).toBeTruthy();
    expect(calls()).toContainEqual(["answer_recurring_match", { p_direction: "expense", p_party_id: "power", p_match_party_id: "power-alt", p_same: false }]);
  });

  it("an income party is answered the same way, כן, זה הוא", () => {
    const income = { ...RECURRING_CHARGES_FIXTURE_POWER.row, direction: "income" as const, party_id: "rent-elm" };
    const bills = [{ ...RECURRING_MISSING_FIXTURE[0], direction: "income" as const, party_id: "rent-elm", alert_key: "income:rent-elm:USD:2026-10" }] as typeof RECURRING_MISSING_FIXTURE;
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, row: income, bills });
    renderPage("/recurring/income/rent-elm");
    expect(screen.getByRole("button", { name: "כן, זה הוא" })).toBeTruthy();
  });

  it("asks עדיין קבוע? once the match is answered as not this one", async () => {
    renderPage("/recurring/expense/power");
    expect(screen.queryByRole("region", { name: "עדיין קבוע?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "לא" }));
    const ask = await screen.findByRole("region", { name: "עדיין קבוע?" });
    expect(within(ask).getByText("לא שולם ב־03/10, 8 ימים אחרי המועד הרגיל. אם הסתיים, נפסיק לצפות לו בתחזית ובהתראות.")).toBeTruthy();
    expect(within(ask).getByText("אמרת שהשורה שהצענו היא לא זה.")).toBeTruthy();
  });

  it("a late bill with no match asks עדיין קבוע?; כן sets the alert aside, הסתיים ends it", async () => {
    const bills = RECURRING_MISSING_FIXTURE.map((bill) => (bill.party_id === "power" ? { ...bill, suggestion: null } : bill));
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, bills });
    const view = renderPage("/recurring/expense/power");
    const ask = screen.getByRole("region", { name: "עדיין קבוע?" });
    expect(within(ask).getByText("הגיע בשם אחר? אפשר לשייך אותו מדף השורה.")).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "כן, עדיין קבוע" }));
    expect(await screen.findByText("נמשיך לצפות לו")).toBeTruthy();
    expect(calls()).toContainEqual(["dismiss_recurring_alert", { p_kind: "missing", p_key: "expense:power:USD:2026-10" }]);
    view.unmount();
    renderPage("/recurring/expense/power");
    fireEvent.click(within(screen.getByRole("region", { name: "עדיין קבוע?" })).getByRole("button", { name: "הסתיים" }));
    expect(await screen.findByText("Brightline Power הוסר מהקבועים ומהצפי")).toBeTruthy();
    expect(calls()).toContainEqual(["set_payment_recurring", { p_id: RECURRING_CHARGES_FIXTURE_POWER.lineId, p_recurring: false, ...projectOf(RECURRING_CHARGES_FIXTURE_POWER.row) }]);
  });

  it("הסתיים on a party split by project names the project whose charge ends", async () => {
    const bills = RECURRING_MISSING_FIXTURE.map((bill) => (bill.party_id === "power" ? { ...bill, suggestion: null } : bill));
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, bills, split: true });
    renderPage("/recurring/expense/power?project=p-birch-lane");
    fireEvent.click(within(screen.getByRole("region", { name: "עדיין קבוע?" })).getByRole("button", { name: "הסתיים" }));
    expect(await screen.findByText("Brightline Power · Birch Lane הוסר מהקבועים ומהצפי")).toBeTruthy();
  });

  it("an ignored late bill shows its grey line, and no match box", () => {
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, bills: RECURRING_MISSING_FIXTURE.filter((bill) => bill.party_id !== "power") });
    renderPage("/recurring/expense/power");
    expect(screen.getByText("התעלמת מההתראה. היא תחזור אם גם החיוב הבא יאחר.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "אולי הגיע בשם אחר?" })).toBeNull();
    expect(screen.getByRole("button", { name: "החזרה" })).toBeTruthy();
  });

  it("with the late bill's read failed, the alert still shows, and cannot be ignored without its key", () => {
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, bills: undefined, changes: undefined });
    renderPage("/recurring/expense/power");
    expect(screen.getByText("החשבון באיחור 8 ימים")).toBeTruthy();
    expect(screen.getByRole("button", { name: "התעלמות" })).toBeDisabled();
  });
});

describe("the charge page: one alert write at a time, and answers the read takes over (FLOW-1164)", () => {
  const page = () => (
    <Routes>
      <Route path="/recurring/:direction/:partyId" element={<RecurringChargeScreen now={NOW} />} />
    </Routes>
  );
  const never = () => new Promise<{ error: null }>(() => undefined);
  const writes = (name: string) => calls().filter(([called]) => called === name);
  const withoutPower = RECURRING_MISSING_FIXTURE.map((bill) => (bill.party_id === "power" ? { ...bill, suggestion: null } : bill));

  it("sends nothing else while an ignore or an answer is on the wire", () => {
    state.client = { rpc: vi.fn(never) };
    renderPage("/recurring/expense/water");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    fireEvent.click(screen.getByRole("button", { name: "החזרה" }));
    expect(calls().map(([name]) => name)).toEqual(["dismiss_recurring_alert"]);

    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    state.client = { rpc: vi.fn(never) };
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "כן, זה הוא" }));
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(calls().map(([name]) => name)).toEqual(["answer_recurring_match"]);
  });

  it("drops an ignore's local answer once the read has it, so a later alert shows", async () => {
    const view = renderPage("/recurring/expense/water");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(await screen.findByText("התעלמת מההתראה")).toBeTruthy();
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_WATER, changes: [] });
    view.rerender(page());
    expect(screen.getByRole("button", { name: "החזרה" })).toBeTruthy();
    // The server raises the change again: the page shows it, not the old ignore.
    state.data = ready(RECURRING_CHARGES_FIXTURE_WATER);
    view.rerender(page());
    expect(document.querySelector(".ui-charge-banner")).toBeTruthy();
    expect(writes("dismiss_recurring_alert")).toHaveLength(1);
  });

  it("drops a match answer once the read has it, and keeps the not-this-one hint", async () => {
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    const view = renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "לא" }));
    expect(await screen.findByText("לא נציע שוב")).toBeTruthy();
    state.data = ready({ ...RECURRING_CHARGES_FIXTURE_POWER, bills: withoutPower });
    view.rerender(page());
    expect(within(screen.getByRole("region", { name: "עדיין קבוע?" })).getByText("אמרת שהשורה שהצענו היא לא זה.")).toBeTruthy();
    // A new suggestion from the server is offered, not hidden by the old answer.
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    view.rerender(page());
    expect(screen.getByRole("button", { name: "כן, זה הוא" })).toBeTruthy();
  });

  it("disables the alert's answers while one is on the wire, and they work once it settles", async () => {
    let settle: (value: { error: null }) => void = () => undefined;
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    state.client = { rpc: vi.fn((name: string) => (name === "answer_recurring_match" ? new Promise<{ error: null }>((resolve) => { settle = resolve; }) : Promise.resolve({ error: null }))) };
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "לא" }));
    // The ask box shows at once; its answers wait for the match answer instead of dropping a tap.
    const still = within(screen.getByRole("region", { name: "עדיין קבוע?" })).getByRole("button", { name: "כן, עדיין קבוע" });
    expect(still).toBeDisabled();
    expect(within(screen.getByRole("region", { name: "עדיין קבוע?" })).getByRole("button", { name: "הסתיים" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "התעלמות" })).toBeDisabled();
    await act(async () => { settle({ error: null }); await Promise.resolve(); });
    await waitFor(() => { expect(still).toBeEnabled(); });
    fireEvent.click(still);
    await waitFor(() => { expect(writes("dismiss_recurring_alert")).toHaveLength(1); });
  });

  it("disables the ignored line while its ignore is on the wire, and the match box while a restore is", async () => {
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    state.client = { rpc: vi.fn(never) };
    const first = renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(screen.getByRole("button", { name: "החזרה" })).toBeDisabled();
    first.unmount();
    state.client = { rpc: vi.fn(() => Promise.resolve({ error: null })) };
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(await screen.findByText("התעלמת מההתראה")).toBeTruthy();
    vi.mocked(state.client.rpc).mockImplementation(never);
    fireEvent.click(screen.getByRole("button", { name: "החזרה" }));
    const match = screen.getByRole("region", { name: "אולי הגיע בשם אחר?" });
    for (const button of within(match).getAllByRole("button")) expect(button).toBeDisabled();
  });

  it("runs a toast's ביטול tapped during another alert write once, when that write settles", async () => {
    let settle: (value: { error: null }) => void = () => undefined;
    state.data = ready(RECURRING_CHARGES_FIXTURE_POWER);
    renderPage("/recurring/expense/power");
    fireEvent.click(screen.getByRole("button", { name: "כן, זה הוא" }));
    expect(await screen.findByText("סומן כאותו ספק")).toBeTruthy();
    vi.mocked(state.client.rpc).mockImplementation((name: string) => (name === "dismiss_recurring_alert" ? new Promise<{ error: null }>((resolve) => { settle = resolve; }) : Promise.resolve({ error: null })));
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    act(() => { fireEvent.click(screen.getByRole("button", { name: "ביטול" })); });
    const undone = () => calls().filter(([name, args]) => name === "answer_recurring_match" && args.p_same === null);
    expect(undone()).toHaveLength(0);
    await act(async () => { settle({ error: null }); await Promise.resolve(); });
    await waitFor(() => { expect(undone()).toHaveLength(1); });
    await act(async () => { await Promise.resolve(); });
    expect(undone()).toHaveLength(1);
  });

  it("puts the row back and says so when a write fails", async () => {
    state.client = { rpc: vi.fn(() => Promise.resolve({ error: { message: "boom" } })) as unknown as typeof state.client.rpc };
    renderPage("/recurring/expense/water");
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    expect(await screen.findByText("לא הצלחנו לעדכן את השורה.")).toBeTruthy();
    expect(document.querySelector(".ui-charge-banner")).toBeTruthy();
    // The guard is free again: the next tap is sent.
    fireEvent.click(screen.getByRole("button", { name: "התעלמות" }));
    await waitFor(() => { expect(writes("dismiss_recurring_alert")).toHaveLength(2); });
  });
});

describe("the charge page: the states", () => {
  it("a party with no recurring row is the not-found view", () => {
    state.data = { status: "missing" };
    renderPage("/recurring/expense/nobody");
    expect(screen.getByText("החיוב לא נמצא")).toBeTruthy();
  });

  it("a direction that is neither expense nor income is the not-found view", () => {
    renderPage("/recurring/sideways/water");
    expect(screen.getByText("החיוב לא נמצא")).toBeTruthy();
  });

  it("a failed schedule read shows the error with a retry", () => {
    state.data = { status: "error" };
    renderPage("/recurring/expense/water");
    expect(screen.getByRole("heading", { name: "הקבועים לא נטענו" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "נסו שוב" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "צריך עזרה?" })).toHaveAttribute("href", "/help");
  });

  it("while the schedule loads, the page shows its skeleton", () => {
    state.data = { status: "loading" };
    const { container } = renderPage("/recurring/expense/water");
    expect(container.querySelector("[aria-busy='true']") ?? container.querySelector(".ui-charge-page")).toBeTruthy();
  });
});

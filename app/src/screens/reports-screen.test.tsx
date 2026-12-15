import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import {
  REPORTS_BALANCE,
  REPORTS_BALANCE_SUSPENSE,
  REPORTS_BY_PROJECT,
  REPORTS_CEDAR,
  REPORTS_EMPTY,
  REPORTS_MONTHS,
  REPORTS_OCTOBER,
  REPORTS_PROJECT_IDS,
  REPORTS_PROJECT_SHEETS,
  REPORTS_STATEMENT,
  REPORTS_TODAY,
} from "../dev/reports-sample";
import { renderWithProviders } from "../test-render";
import { SKELETON_DELAY_MS } from "../ui/skeleton";
import { BalanceReportScreen, type BalanceSample } from "./reports-balance-screen";
import { ReportsHubScreen, ReportsScreen } from "./reports-hub-screen";
import { barShare, hintFigures, reportHint, rowShare } from "./reports-parts";
import { PnlReportScreen, reportLinesPath, type PnlSample } from "./reports-screen";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
}

const CEDAR = REPORTS_PROJECT_IDS.cedar;
const PNL: PnlSample = { today: REPORTS_TODAY, statement: REPORTS_STATEMENT, byProject: REPORTS_BY_PROJECT, months: REPORTS_MONTHS };
const BALANCE: BalanceSample = { today: REPORTS_TODAY, balance: REPORTS_BALANCE, projects: REPORTS_BY_PROJECT, projectSheets: REPORTS_PROJECT_SHEETS };

function renderPnl(sample: Partial<PnlSample> = {}, route = "/reports/pnl") {
  return renderWithProviders(<><PnlReportScreen sample={{ ...PNL, ...sample }} /><LocationProbe /></>, { route });
}

function renderBalance(sample: Partial<BalanceSample> = {}, route = "/reports/balance") {
  return renderWithProviders(<><BalanceReportScreen sample={{ ...BALANCE, ...sample }} /><LocationProbe /></>, { route });
}

const where = () => screen.getByTestId("where").textContent;
const band = () => document.querySelector(".ui-rep-band");

beforeEach(() => {
  window.localStorage.clear();
});

describe("/reports", () => {
  it("is the hub: a card for each report, then the three breakdowns", () => {
    renderWithProviders(<ReportsHubScreen sample={{ today: REPORTS_TODAY, statement: REPORTS_STATEMENT, byProject: REPORTS_BY_PROJECT, balance: REPORTS_BALANCE }} />, { route: "/reports" });
    const pnl = screen.getByRole("link", { name: /רווח והפסד.*\$29,000/ });
    expect(pnl).toHaveAttribute("href", "/reports/pnl?view=category");
    expect(screen.getByRole("link", { name: /מאזן.*\$285,000/ })).toHaveAttribute("href", "/reports/balance?view=assets");
    expect(screen.getByRole("link", { name: /רווח והפסד לפי פרויקט/ })).toHaveAttribute("href", "/reports/pnl?view=project");
    expect(screen.getByRole("link", { name: /רווח והפסד לפי חודש/ })).toHaveAttribute("href", "/reports/pnl?view=month");
    expect(screen.getByRole("link", { name: /מאזן לפי פרויקט/ })).toHaveAttribute("href", "/reports/balance?view=project");
    // FLOW-1411: a card is its name, its one figure and a muted line with the two behind it; no chart, no figures in the breakdowns.
    expect(pnl).toHaveTextContent(/^רווח והפסדרווח\$29,000הכנסות \+\$96,000 · הוצאות \$67,000$/);
    expect(screen.getByRole("link", { name: /מאזן.*\$285,000/ })).toHaveTextContent(/^מאזןהון עצמי\$285,000נכסים \$814,500 · התחייבויות \$529,500$/);
    expect(document.querySelector(".ui-rep-hub-bars, .ui-rep-hub-split, .ui-rep-hub-facts")).toBeNull();
    const cutsList = document.querySelector<HTMLElement>(".ui-rep-hub-cuts");
    expect(cutsList).not.toBeNull();
    const cuts = within(cutsList as HTMLElement);
    expect(cuts.getByRole("link", { name: /רווח והפסד לפי פרויקט/ })).toHaveTextContent(/^רווח והפסד לפי פרויקט ההוצאות הכלליות בנפרד$/);
    expect(cuts.getByRole("link", { name: /רווח והפסד לפי חודש/ })).toHaveTextContent(/^רווח והפסד לפי חודש$/);
    expect(cuts.getByRole("link", { name: /מאזן לפי פרויקט/ })).toHaveTextContent(/^מאזן לפי פרויקט שווי פחות הלוואה$/);
    expect(cutsList?.textContent).not.toMatch(/\d/);
  });

  it("keeps each card on its own read: a failed balance read keeps the P&L card and shows a retry line", () => {
    renderWithProviders(<ReportsHubScreen sample={{ today: REPORTS_TODAY, statement: REPORTS_STATEMENT, byProject: REPORTS_BY_PROJECT, failed: ["balance"] }} />, { route: "/reports" });
    expect(screen.getByRole("link", { name: /רווח והפסד.*\$29,000/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /מאזן.*\$285,000/ })).toBeNull();
    expect(screen.queryByText("הדוחות לא נטענו")).toBeNull();
    expect(screen.getAllByRole("button", { name: "נסו שוב" })).toHaveLength(1);
  });

  it("shows a retry line for a failed by-project read, and keeps the cards", () => {
    renderWithProviders(<ReportsHubScreen sample={{ today: REPORTS_TODAY, statement: REPORTS_STATEMENT, balance: REPORTS_BALANCE, failed: ["byProject"] }} />, { route: "/reports" });
    expect(screen.getByRole("link", { name: /רווח והפסד.*\$29,000/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /מאזן.*\$285,000/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "נסו שוב" })).toHaveLength(1);
  });

  it("fails as a whole only when both reports failed", () => {
    renderWithProviders(<ReportsHubScreen sample={{ today: REPORTS_TODAY, failed: ["statement", "balance"] }} />, { route: "/reports" });
    expect(screen.getByText("הדוחות לא נטענו")).toBeInTheDocument();
  });

  it("keeps its period in the URL and hands it to the reports", async () => {
    renderWithProviders(<><ReportsHubScreen sample={{ today: REPORTS_TODAY, statement: REPORTS_STATEMENT, balance: REPORTS_BALANCE }} /><LocationProbe /></>, { route: "/reports" });
    fireEvent.click(screen.getByRole("button", { name: "השנה · 2026" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "תקופה" })).getByRole("radio", { name: /חודש שעבר/ }));
    await waitFor(() => { expect(where()).toBe("/reports?period=last_month"); });
    expect(screen.getByRole("link", { name: /רווח והפסד לפי חודש/ })).toHaveAttribute("href", "/reports/pnl?view=month&period=last_month");
  });

  it("sends an old link on with its state: the balance sheet, and the project band's דוחות", () => {
    const routes = (
      <Routes>
        <Route path="/reports" element={<ReportsScreen />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    );
    const first = renderWithProviders(routes, { route: "/reports?kind=balance&asof=last_month" });
    expect(where()).toBe("/reports/balance?view=assets&asof=last_month");
    first.unmount();
    renderWithProviders(routes, { route: `/reports?scope=project&project=${CEDAR}&preview=empty` });
    expect(where()).toBe(`/reports/pnl?view=project&project=${CEDAR}&preview=empty`);
  });
});

describe("the P&L", () => {
  it("leads the band with the net profit, its margin, income and expenses, and the period pill", () => {
    renderPnl();
    expect(screen.getByRole("heading", { level: 1, name: "רווח והפסד" })).toBeInTheDocument();
    expect(band()?.textContent).toContain("$29,000");
    expect(band()?.textContent).toContain("30% מההכנסות");
    // The board's two rows carry no sign: the word says which is income (V3-Report, FLOW-1054).
    expect(band()?.textContent).toContain("הכנסות$96,000");
    expect(band()?.textContent).not.toContain("+$96,000");
    expect(band()?.textContent).toContain("$67,000");
    expect(screen.getByRole("button", { name: "השנה · 2026" })).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("writes each row's share of its group as a percent under its name: costs of a group of several, none on income", () => {
    renderPnl();
    const mortgage = screen.getByRole("link", { name: /ריבית משכנתא/ });
    expect(mortgage.querySelector(".ui-rep-hint-text")?.textContent).toMatch(/^\d{1,3}% מהקבוצה$/);
    const income = screen.getByRole("heading", { name: "הכנסות" }).closest("section");
    expect(income?.querySelector(".ui-rep-hint-text")).toBeNull();
  });

  it("lists the categories under one-line heads with their totals, a row opening its lines", () => {
    renderPnl();
    expect(screen.getByRole("heading", { name: "הוצאות הנכסים" }).closest(".ui-group-head-line")?.textContent).toContain("$47,200");
    const link = screen.getByRole("link", { name: /ריבית משכנתא/ });
    const params = new URLSearchParams(link.getAttribute("href")?.split("?")[1]);
    expect(params.get("category")).toBe("c-mortgage");
    expect(params.get("lfrom")).toBe("2026-01-01");
    expect(params.get("lto")).toBe("2026-10-31");
    expect(params.get("view")).toBeNull();
    expect(screen.getByRole("heading", { name: "לא נספר ברווח" })).toBeInTheDocument();
  });

  it("shows what was left out of the report as a card with no ✕, which opens the review (FLOW-1419)", () => {
    renderPnl();
    expect(screen.getByRole("link", { name: /2 תנועות לא נכללו/ })).toHaveAttribute("href", "/review");
    expect(screen.queryByRole("button", { name: /^הסתרה/ })).toBeNull();
  });

  it("picks the view in the URL", async () => {
    renderPnl();
    fireEvent.click(screen.getByRole("radio", { name: "פרויקט" }));
    await waitFor(() => { expect(where()).toBe("/reports/pnl?view=project"); });
  });

  it("by project: a row per project, the general expenses in their own group, adding up to the band", () => {
    renderPnl({}, "/reports/pnl?view=project");
    const cedar = screen.getByRole("link", { name: /Cedar St/ });
    expect(cedar.textContent).toContain("+$13,000");
    expect(cedar.querySelector(".ui-rep-hint-full")?.textContent).toMatch(/^\d{1,3}% · הכנסות \$30,000 · הוצאות \$17,000$/);
    expect(cedar.querySelector(".ui-rep-hint-short")?.textContent).toMatch(/^\d{1,3}% · הכנסות \$30K · הוצאות \$17K$/);
    // A screen reader reads the full figures once: the short line is hidden from it.
    expect(cedar.querySelector(".ui-rep-hint-short")).toHaveAttribute("aria-hidden", "true");
    expect(cedar.querySelector(".ui-rep-hint-full")?.firstChild?.textContent).toMatch(/^\d{1,3}%$/);
    // The general expenses are one row alone: no percent.
    expect(screen.getByRole("heading", { name: "כלליות · לא פרויקט" }).closest("section")?.querySelector(".ui-rep-hint-text")?.textContent).not.toContain("%");
    expect(cedar).toHaveAttribute("href", `/reports/pnl?view=project&project=${CEDAR}`);
    expect(screen.getByRole("heading", { name: "כלליות · לא פרויקט" }).closest(".ui-group-head-line")?.textContent).toContain("−$5,800");
    expect(band()?.textContent).toContain("$29,000");
  });

  // FLOW-1421 (clean-and-lean § 3): the band says the profit; no "רווח" row under the groups says it again.
  it.each([
    ["by category", "/reports/pnl", {}, "$29,000"],
    ["by project", "/reports/pnl?view=project", {}, "$29,000"],
    ["by month", "/reports/pnl?view=month", {}, "$29,000"],
    ["a project's drill", `/reports/pnl?view=project&project=${CEDAR}`, { drilled: REPORTS_CEDAR }, "$13,000"],
    ["a month's drill", "/reports/pnl?view=month&month=2026-10", { drilled: REPORTS_OCTOBER }, "$3,800"],
    ["the general expenses' drill", "/reports/pnl?view=project&project=overhead", {}, "−$5,800"],
  ] as const)("shows the profit figure once, in the band: %s", (_view, route, sample, figure) => {
    renderPnl(sample, route);
    expect(band()?.textContent).toContain(figure);
    // The compact bar is the band itself once scrolled, hidden from a screen reader until then: not a second figure.
    const page = document.body.cloneNode(true) as HTMLElement;
    page.querySelector(".ui-compact-bar")?.remove();
    expect(page.textContent.split(figure)).toHaveLength(2);
    expect(document.querySelector(".ui-rep-total")).toBeNull();
  });

  it("by project with no general expenses: the projects' head counts them rather than repeat the band", () => {
    const projects = REPORTS_BY_PROJECT.projects.filter((project) => project.key !== "overhead" && project.key !== "unassigned");
    renderPnl({ byProject: { ...REPORTS_BY_PROJECT, projects } }, "/reports/pnl?view=project");
    expect(screen.queryByRole("heading", { name: "כלליות · לא פרויקט" })).toBeNull();
    const head = screen.getByRole("heading", { name: "רווח לפי פרויקט" }).closest(".ui-group-head");
    expect(head?.querySelector(".ui-group-summary")?.textContent).toBe(`${String(projects.length)} פרויקטים`);
    expect(document.querySelector(".ui-rep-total")).toBeNull();
  });

  it("by project with one project and no general expenses: the head reads פרויקט אחד", () => {
    const projects = REPORTS_BY_PROJECT.projects.filter((project) => project.key === CEDAR);
    renderPnl({ byProject: { ...REPORTS_BY_PROJECT, projects } }, "/reports/pnl?view=project");
    const head = screen.getByRole("heading", { name: "רווח לפי פרויקט" }).closest(".ui-group-head");
    expect(head?.querySelector(".ui-group-summary")?.textContent).toBe("פרויקט אחד");
    expect(document.querySelector(".ui-rep-total")).toBeNull();
  });

  it("keeps the profit line of a currency the band does not show", () => {
    const [usd] = REPORTS_STATEMENT.currencies;
    if (usd == null) throw new Error("the sample has a statement");
    renderPnl({ statement: { ...REPORTS_STATEMENT, currencies: [usd, { ...usd, currency: "ILS" }] } });
    expect(screen.getByRole("heading", { name: "ב־ILS" })).toBeInTheDocument();
    const totals = document.querySelectorAll(".ui-rep-total");
    expect(totals).toHaveLength(1);
    expect(totals[0]?.textContent).toContain("₪29,000");
  });

  it("drills a project on the same screen: its name and net in the band, its categories, the way back and on", () => {
    renderPnl({ drilled: REPORTS_CEDAR }, `/reports/pnl?view=project&project=${CEDAR}`);
    expect(screen.getByRole("heading", { level: 1, name: "Cedar St" })).toBeInTheDocument();
    expect(band()?.textContent).toContain("$13,000");
    expect(band()?.textContent).toContain("מתוך רווח $29,000");
    expect(screen.queryByRole("radiogroup", { name: "תצוגה" })).toBeNull();
    expect(screen.getByRole("heading", { name: "הוצאות" }).closest(".ui-group-head-line")?.textContent).toContain("$17,000");
    expect(screen.getByRole("link", { name: /לדף הפרויקט/ })).toHaveAttribute("href", `/projects/${CEDAR}`);
    const lines = new URLSearchParams(screen.getByRole("link", { name: /מס רכוש/ }).getAttribute("href")?.split("?")[1]);
    expect(lines.get("project")).toBe(CEDAR);
    fireEvent.click(screen.getByRole("button", { name: "חזרה ל־לפי פרויקט" }));
    expect(where()).toBe("/reports/pnl?view=project");
  });

  it("drills the general expenses from the by-project read, with no project page to go on to", () => {
    renderPnl({}, "/reports/pnl?project=overhead");
    expect(screen.getByRole("heading", { level: 1, name: "הוצאות כלליות" })).toBeInTheDocument();
    expect(screen.getByText("ייעוץ משפטי")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /לדף הפרויקט/ })).toBeNull();
  });

  it("by month: a row per month, and a month drills into its own P&L with its lines one tap on", () => {
    const view = renderPnl({}, "/reports/pnl?view=month");
    expect(screen.getByRole("link", { name: /אוקטובר 2026/ })).toHaveAttribute("href", "/reports/pnl?view=month&month=2026-10");
    view.unmount();
    renderPnl({ drilled: REPORTS_OCTOBER }, "/reports/pnl?view=month&month=2026-10");
    expect(screen.getByRole("heading", { level: 1, name: "אוקטובר 2026" })).toBeInTheDocument();
    expect(band()?.textContent).toContain("$3,800");
    expect(screen.getByRole("link", { name: /תנועות החודש/ })).toHaveAttribute("href", "/search?period=custom&from=2026-10-01&to=2026-10-31");
    expect(screen.getByRole("button", { name: "חזרה ל־לפי חודש" })).toBeInTheDocument();
  });

  it("in a month's drill, the pill picks another month and stays in the drill (FLOW-1092)", async () => {
    renderPnl({ drilled: REPORTS_OCTOBER }, "/reports/pnl?view=month&month=2026-10");
    fireEvent.click(screen.getByRole("button", { name: "אוקטובר 2026" }));
    const sheet = screen.getByRole("dialog", { name: "חודש" });
    expect(within(sheet).getByRole("radio", { name: "אוקטובר 2026" })).toBeChecked();
    fireEvent.click(within(sheet).getByRole("radio", { name: "יולי 2026" }));
    await waitFor(() => { expect(where()).toBe("/reports/pnl?view=month&month=2026-07"); });
    expect(screen.getByRole("heading", { level: 1, name: "יולי 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "חזרה ל־לפי חודש" })).toBeInTheDocument();
  });

  it("in a month's drill, the pill's chevrons step to the next month either way, none past the last", () => {
    renderPnl({ drilled: REPORTS_OCTOBER }, "/reports/pnl?view=month&month=2026-10");
    // October is the newest month: no later one.
    expect(screen.getByRole("button", { name: "חודש הבא" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "חודש קודם" }));
    expect(where()).toBe("/reports/pnl?view=month&month=2026-09");
    expect(screen.getByRole("heading", { level: 1, name: "ספטמבר 2026" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "חודש הבא" }));
    expect(where()).toBe("/reports/pnl?view=month&month=2026-10");
  });

  it("in a month's drill, while the months are loading, both chevrons wait and say why (FLOW-1102)", () => {
    renderPnl({ drilled: REPORTS_OCTOBER, monthsRead: "loading" }, "/reports/pnl?view=month&month=2026-10");
    for (const name of ["חודש קודם", "חודש הבא"]) {
      const arrow = screen.getByRole("button", { name });
      expect(arrow).toHaveAttribute("aria-disabled", "true");
      expect(arrow).toHaveAccessibleDescription("החודשים עוד נטענים");
    }
    expect(screen.queryByText("לא הצלחנו לטעון את החודשים.")).toBeNull();
  });

  it("in a month's drill, while the months are loading, the pill shimmers after the skeleton delay, hidden from a screen reader (FLOW-1123)", async () => {
    renderPnl({ drilled: REPORTS_OCTOBER, monthsRead: "loading" }, "/reports/pnl?view=month&month=2026-10");
    expect(screen.queryByText("טוען חודשים…")).toBeNull();
    const shimmer = await waitFor(() => {
      const found = document.querySelector(".ui-month-step-band > .ui-month-step-shimmer");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(shimmer).toHaveAttribute("aria-hidden", "true");
    expect(shimmer).toHaveClass("ui-skeleton-bar-band");
    // The month's name stays on the pill.
    expect(screen.getByRole("button", { name: "אוקטובר 2026" })).toBeInTheDocument();
  });

  it("in a month's drill, the pill does not shimmer once the months are in or failed (FLOW-1123)", async () => {
    const view = renderPnl({ drilled: REPORTS_OCTOBER }, "/reports/pnl?view=month&month=2026-10");
    await new Promise((resolve) => setTimeout(resolve, SKELETON_DELAY_MS + 50));
    expect(document.querySelector(".ui-month-step-shimmer")).toBeNull();
    view.unmount();
    renderPnl({ drilled: REPORTS_OCTOBER, monthsRead: "failed" }, "/reports/pnl?view=month&month=2026-10");
    await new Promise((resolve) => setTimeout(resolve, SKELETON_DELAY_MS + 50));
    expect(document.querySelector(".ui-month-step-shimmer")).toBeNull();
    expect(screen.getByText("לא הצלחנו לטעון את החודשים.")).toBeInTheDocument();
  });

  it("in a month's drill, a failed months read says so with a retry, and the chevrons say why they wait (FLOW-1102)", () => {
    renderPnl({ drilled: REPORTS_OCTOBER, monthsRead: "failed" }, "/reports/pnl?view=month&month=2026-10");
    const line = screen.getByText("לא הצלחנו לטעון את החודשים.").closest("[role=status]") as HTMLElement;
    expect(within(line).getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "חודש הבא" })).toHaveAccessibleDescription("החודשים לא נטענו");
    // The month's own figures still show under it.
    expect(screen.getByRole("link", { name: /תנועות החודש/ })).toBeInTheDocument();
  });

  it("in a month's drill, the compact bar names the month once; a project's drill keeps its period after it", () => {
    const view = renderPnl({ drilled: REPORTS_OCTOBER }, "/reports/pnl?view=month&month=2026-10");
    expect(document.querySelector(".ui-rep-bar-title")?.textContent).toBe("אוקטובר 2026");
    view.unmount();
    renderPnl({ drilled: REPORTS_CEDAR }, `/reports/pnl?view=project&project=${CEDAR}`);
    expect(document.querySelector(".ui-rep-bar-title")?.textContent).toMatch(/^Cedar St · \S/);
  });

  it("a month opened from the list, stepped to another month, still goes back to that list (FLOW-1092)", () => {
    function KeyProbe() {
      return <output data-testid="key">{useLocation().key}</output>;
    }
    renderWithProviders(<><PnlReportScreen sample={{ ...PNL, drilled: REPORTS_OCTOBER }} /><LocationProbe /><KeyProbe /></>, { route: "/reports/pnl?view=month" });
    const listKey = screen.getByTestId("key").textContent;
    fireEvent.click(screen.getByRole("link", { name: /אוקטובר 2026/ }));
    expect(where()).toBe("/reports/pnl?view=month&month=2026-10");
    fireEvent.click(screen.getByRole("button", { name: "חודש קודם" }));
    expect(where()).toBe("/reports/pnl?view=month&month=2026-09");
    fireEvent.click(screen.getByRole("button", { name: "חזרה ל־לפי חודש" }));
    // Back to the list's own history entry, not a new one on top of it.
    expect(where()).toBe("/reports/pnl?view=month");
    expect(screen.getByTestId("key").textContent).toBe(listKey);
  });

  it("says when the project is not found, and goes back to the projects", () => {
    renderPnl({ drilled: null }, `/reports/pnl?project=${REPORTS_PROJECT_IDS.maple}`);
    fireEvent.click(screen.getByRole("button", { name: "לפי פרויקט" }));
    expect(where()).toBe("/reports/pnl?view=project");
  });

  it("says when the period has no lines, with one way out", () => {
    renderPnl({ statement: REPORTS_EMPTY });
    expect(screen.getByText("אין תנועות בתקופה הזאת")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "שיתוף הדוח" })).toBeNull();
  });

  it("keeps the band with a retry when the read fails", () => {
    renderPnl({ phase: { kind: "error", offline: false } });
    expect(screen.getByText("הדוח לא נטען")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
  });

  it("picks a preset period and writes it in the URL", async () => {
    renderPnl({}, "/reports/pnl?view=month");
    fireEvent.click(screen.getByRole("button", { name: "השנה · 2026" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "תקופה" })).getByRole("radio", { name: /חודש שעבר/ }));
    await waitFor(() => { expect(where()).toBe("/reports/pnl?view=month&period=last_month"); });
  });
});

describe("the balance sheet", () => {
  it("leads with equity, says it balances, and lists the assets", () => {
    renderBalance();
    // From 100K the band's figure is short, as on Home.
    expect(band()?.textContent).toContain("$285K");
    expect(band()?.textContent).toContain("מאוזן");
    expect(band()?.textContent).toContain("$814,500");
    expect(screen.getByRole("heading", { name: "נכסים" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /פחת שנצבר/ }).textContent).toContain("−$14,000");
    expect(document.querySelector(".ui-rep-warning")).toBeNull();
  });

  it("lists liabilities and equity, with the running profit", () => {
    renderBalance({}, "/reports/balance?view=liabilities");
    expect(screen.getByText("קרן הלוואה")).toBeInTheDocument();
    expect(screen.getByText("רווח שנצבר")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /קרן הלוואה/ })).toHaveAttribute("href", "/reports/account?view=liabilities&account=l-loan&cur=USD");
  });

  it("warns about Suspense with its amount and a way to fix it", () => {
    renderBalance({ balance: REPORTS_BALANCE_SUSPENSE });
    const warning = document.querySelector(".ui-rep-warning");
    if (!(warning instanceof HTMLElement)) throw new Error("no warning");
    expect(warning.textContent).toContain("$1,250");
    expect(within(warning).getByRole("link", { name: "סידור הקטגוריות" })).toHaveAttribute("href", "/settings/categories");
    expect(band()?.textContent).not.toContain("מאוזן");
  });

  it("by project: each property's equity and the rest, adding up to the band, a property drilling in", () => {
    renderBalance({}, "/reports/balance?view=project");
    const oak = screen.getByRole("link", { name: /Oak Ridge/ });
    expect(oak.textContent).toContain("$95,700");
    expect(oak).toHaveAttribute("href", `/reports/balance?view=project&project=${REPORTS_PROJECT_IDS.oak}`);
    expect(screen.getByText("בנק ושאר").closest(".ui-row")?.textContent).toContain("$39,000");
    expect(screen.queryByText("Riverside Commons Phase Two Townhomes")).toBeNull();
  });

  it("drills a property into its own assets and liabilities, its equity in the band", () => {
    const oak = REPORTS_PROJECT_SHEETS.find((sheet) => sheet.project_id === REPORTS_PROJECT_IDS.oak);
    renderBalance(oak == null ? {} : { drilled: oak }, `/reports/balance?view=project&project=${REPORTS_PROJECT_IDS.oak}`);
    expect(screen.getByRole("heading", { level: 1, name: "Oak Ridge" })).toBeInTheDocument();
    expect(band()?.textContent).toContain("$95,700");
    expect(screen.getByRole("heading", { name: "התחייבויות" }).closest(".ui-group-head-line")?.textContent).toContain("$145,300");
    fireEvent.click(screen.getByRole("button", { name: "חזרה ל־לפי פרויקט" }));
    expect(where()).toBe("/reports/balance?view=project");
  });

  it("says in the date sheet that every date counts from the start (FLOW-170)", () => {
    renderBalance();
    fireEvent.click(screen.getByRole("button", { name: "היום" }));
    const group = screen.getByRole("radiogroup", { name: "נכון לתאריך" });
    const note = screen.getByText("המאזן כולל את כל התנועות מההתחלה ועד התאריך שבוחרים");
    expect(group).toHaveAttribute("aria-describedby", note.id);
  });
});

describe("reportLinesPath", () => {
  it("keeps one project's id and name, and the report's own period", () => {
    const path = reportLinesPath({ from: "2026-10-01", to: "2026-10-31" }, "expense", { id: "c-tax", name: "מס רכוש" }, "?view=month&period=custom&from=2026-01-01&to=2026-06-30&month=2026-10", "USD", { id: CEDAR, name: "Cedar St" });
    const params = new URLSearchParams(path.split("?")[1]);
    expect(params.get("lfrom")).toBe("2026-10-01");
    expect(params.get("from")).toBe("2026-01-01");
    expect(params.get("project")).toBe(CEDAR);
    expect(params.get("pname")).toBe("Cedar St");
  });
});

describe("barShare", () => {
  it("is a row's whole percent of its group, a loss by its size, never past 100", () => {
    expect(barShare(1_890_000n, 4_720_000n)).toBe(40);
    expect(barShare(-120_000n, 1_000_000n)).toBe(12);
    expect(barShare(500n, -1_000n)).toBe(50);
    expect(barShare(2_000n, 1_000n)).toBe(100);
    expect(barShare(1_000n, 0n)).toBe(0);
  });
});

describe("rowShare", () => {
  it("says under 1% for a small non-zero row, 0% for a zero row (FLOW-1083)", () => {
    expect(rowShare(1_000n, 1_000_000n)).toBe("under-1");
    expect(rowShare(-1_000n, 1_000_000n)).toBe("under-1");
    expect(rowShare(0n, 1_000_000n)).toBe(0);
    expect(rowShare(1_000n, 0n)).toBe(0);
    expect(rowShare(400_000n, 1_000_000n)).toBe(40);
  });

  it("writes the hint: a $10 row of a $10,000 group reads פחות מ־1%, a zero row 0%", () => {
    const { container: small } = render(<>{reportHint(undefined, rowShare(1_000n, 1_000_000n))}</>);
    expect(small.textContent).toBe("פחות מ־1% מהקבוצה");
    const { container: zero } = render(<>{reportHint("הכנסות $0", rowShare(0n, 1_000_000n))}</>);
    expect(zero.textContent).toBe("0% · הכנסות $0");
  });
});

describe("reportHint", () => {
  it("writes a line with figures in full and short, the short one hidden from a screen reader (FLOW-1082)", () => {
    const { container } = render(<>{reportHint(hintFigures([["הכנסות", 3_000_000n], ["הוצאות", 1_700_000n]], "USD"), 37)}</>);
    expect(container.querySelector(".ui-rep-hint-full")?.textContent).toBe("37% · הכנסות $30,000 · הוצאות $17,000");
    expect(container.querySelector(".ui-rep-hint-short")?.textContent).toBe("37% · הכנסות $30K · הוצאות $17K");
    expect(container.querySelector(".ui-rep-hint-short")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".ui-rep-hint-fit")?.textContent.startsWith("37% · ")).toBe(true);
    const { container: plain } = render(<>{reportHint("מזומן ושאר החשבונות")}</>);
    expect(plain.textContent).toBe("מזומן ושאר החשבונות");
    expect(plain.querySelector(".ui-rep-hint-short")).toBeNull();
  });

  it("writes under 1% as <1% in the short line only, and one line when the figures are the same short (FLOW-1108)", () => {
    const { container } = render(<>{reportHint(hintFigures([["הכנסות", 12_000_000_000n], ["הוצאות", 11_999_000_000n]], "USD"), "under-1")}</>);
    expect(container.querySelector(".ui-rep-hint-full")?.textContent).toBe("פחות מ־1% · הכנסות $120,000,000 · הוצאות $119,990,000");
    expect(container.querySelector(".ui-rep-hint-short")?.textContent).toBe("<1% · הכנסות $120M · הוצאות $120M");
    const { container: small } = render(<>{reportHint(hintFigures([["הכנסות", 50_000n]], "USD"), 12)}</>);
    expect(small.textContent).toBe("12% · הכנסות $500");
    expect(small.querySelector(".ui-rep-hint-fit")).toBeNull();
    const { container: under } = render(<>{reportHint(hintFigures([["הכנסות", 50_000n]], "USD"), "under-1")}</>);
    expect(under.querySelector(".ui-rep-hint-short")?.textContent).toBe("<1% · הכנסות $500");
  });

  it("keeps an amount under $1,000 whole and writes millions short", () => {
    expect(hintFigures([["הכנסות", 100_000n], ["הוצאות", 99_000n]], "USD").short).toBe("הכנסות $1K · הוצאות $990");
    expect(hintFigures([["שווי", 123_456_700n]], "USD").short).toBe("שווי $1.23M");
  });
});

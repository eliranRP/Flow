import { type ProjectDetail } from "@flow/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "../ui/toast";
import { BooksProvider } from "../use-books";
import { ProjectDetailScreen } from "./flow-screens";
import { type ProjectInvestment } from "./project-investment-data";
import { kindSample, type ProjectKind } from "../dev/project-kinds-sample";
import { devProjectsCash } from "../dev/projects-sample";
import { renderWithProviders } from "../test-render";
import { cashMonthName } from "../cash";
import { thisMonth } from "../dev/project-cash-sample";
import { shiftMonthKey } from "../period";

// --- project-menu.test.tsx

function wrap(children: React.ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <BooksProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/projects/p1"]}>{children}</MemoryRouter>
        </ToastProvider>
      </BooksProvider>
    </QueryClientProvider>
  );
}

const project: NonNullable<ProjectDetail> = {
  id: "p1",
  name: "פרויקט לדוגמה",
  status: "active",
  state_label: "פעיל",
  budget_agorot: null,
  income_agorot: 0n,
  direct_agorot: 0n,
  shared_agorot: 0n,
  profit_agorot: 0n,
  categories: [],
  pending_count: 0,
  pending_agorot: 0n,
  transactions: [],
};
const groups = { groups: [{ id: "g1", name: "בניין לדוגמה" }], currentId: "g1" };

const investment: ProjectInvestment = {
  isOverhead: false,
  figures: {
    currency: "ILS",
    purchaseMinor: 18_500_000n,
    arvMinor: null,
    valueMinor: null,
    valueDate: null,
    rehabMinor: 0n,
    rehabOther: [],
    loanMinor: 0n,
    loanOther: [],
    forcedEquityMinor: null,
    currentEquityMinor: null,
  },
  loans: [],
};

function openMenu(withInvestment = false) {
  render(wrap(<ProjectDetailScreen sample={project} sampleGroups={groups} sampleInvestment={withInvestment ? investment : undefined} sampleMenuRow={{ id: "p1", deletable: true } as never} />));
  fireEvent.click(screen.getByRole("button", { name: "עוד" }));
  return screen.getByRole("dialog", { name: "פרויקט לדוגמה" });
}

describe("the project's ⋯ menu matches the board", () => {
  it("lists edit, השקעה והלוואות (a project with an investment figure) and finish, with the hint under each title", () => {
    const menu = openMenu(true);
    expect(within(menu).getByRole("button", { name: /^עריכת פרטים/ })).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: /^השקעה והלוואות/ })).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: /^סיום הפרויקט/ })).toBeInTheDocument();
    expect(menu.querySelector(".ui-row-hint")).not.toBeNull();
  });

  it("hides the השקעה והלוואות row for a project with no investment data, and the edit sheet still opens the page", () => {
    const menu = openMenu();
    expect(within(menu).queryByRole("link", { name: /^השקעה והלוואות/ })).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: /^עריכת פרטים/ }));
    const edit = screen.getByRole("dialog", { name: "עריכת פרויקט" });
    expect(within(edit).getByRole("link", { name: /^נתוני השקעה/ })).toHaveAttribute("href", expect.stringMatching(/^\/projects\/p1\/investment/));
  });

  it("shows the השקעה והלוואות row for a project with a loan and no investment figure, opening the investment page", () => {
    const withLoan = { ...project, loans: [{ id: "l1", name: "הלוואת גישור", currency: "ILS", balance_minor: 80_000_000n, status: "open" }] };
    render(wrap(<ProjectDetailScreen sample={withLoan} sampleGroups={groups} sampleMenuRow={{ id: "p1", deletable: true } as never} />));
    fireEvent.click(screen.getByRole("button", { name: "עוד" }));
    const menu = screen.getByRole("dialog", { name: "פרויקט לדוגמה" });
    expect(within(menu).getByRole("link", { name: /^השקעה והלוואות/ })).toHaveAttribute("href", expect.stringMatching(/^\/projects\/p1\/investment/));
  });

  it("has no add row, group row, overhead switch or ✕, and shows delete for a deletable project", () => {
    const menu = openMenu();
    expect(within(menu).queryByText("הוספה לפרויקט")).not.toBeInTheDocument();
    expect(within(menu).queryByRole("button", { name: /קבוצה/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(menu).queryByRole("button", { name: "סגירה" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: /^מחיקת הפרויקט/ })).toBeInTheDocument();
  });

  it("keeps the overhead switch and the group in the edit sheet", () => {
    const menu = openMenu();
    fireEvent.click(within(menu).getByRole("button", { name: /^עריכת פרטים/ }));
    const edit = screen.getByRole("dialog", { name: "עריכת פרויקט" });
    expect(within(edit).getByRole("switch", { name: "רווח אחרי הוצאות כלליות" })).toBeInTheDocument();
    expect(within(edit).getByRole("button", { name: /קבוצה/ })).toHaveTextContent("בניין לדוגמה");
  });

  it("asks inside the sheet before a finish, says what finishing leaves, and חזרה goes back (FLOW-1044)", () => {
    const menu = openMenu();
    expect(within(menu).getByRole("button", { name: /^סיום הפרויקט/ })).toHaveTextContent("יעבור ל״הסתיימו״. אפשר לבטל.");
    fireEvent.click(within(menu).getByRole("button", { name: /^סיום הפרויקט/ }));
    const confirm = screen.getByRole("dialog", { name: "לסיים את פרויקט לדוגמה?" });
    expect(confirm).toHaveTextContent("התנועות והרווח נשמרים, ואפשר להחזיר אותו בכל זמן.");
    expect(within(confirm).getByRole("button", { name: "סיום הפרויקט" })).toBeEnabled();
    fireEvent.click(within(confirm).getByRole("button", { name: "חזרה" }));
    expect(screen.getByRole("dialog", { name: "פרויקט לדוגמה" })).toBeInTheDocument();
  });

  it("lists רווח מתחילת הפרויקט, opening the profit page", () => {
    const menu = openMenu();
    expect(within(menu).getByRole("link", { name: /^רווח מתחילת הפרויקט/ }).getAttribute("href")).toMatch(/^\/projects\/p1\/profit/);
  });

  it("names the items still waiting in the finish confirm", () => {
    render(wrap(<ProjectDetailScreen sample={project} sampleMenuRow={{ id: "p1", pending_count: 2, deletable: false } as never} />));
    fireEvent.click(screen.getByRole("button", { name: "עוד" }));
    fireEvent.click(screen.getByRole("button", { name: /^סיום הפרויקט/ }));
    expect(screen.getByRole("dialog", { name: /^לסיים את/ })).toHaveTextContent("יש בו 2 פריטים לאישור. הם יחכו גם אחרי הסיום");
  });

  it("asks before a delete, on a button that names it", () => {
    const menu = openMenu();
    fireEvent.click(within(menu).getByRole("button", { name: /^מחיקת הפרויקט/ }));
    const confirm = screen.getByRole("dialog", { name: /^למחוק את/ });
    expect(within(confirm).queryByRole("button", { name: "סגירה" })).not.toBeInTheDocument();
    expect(within(confirm).getByRole("button", { name: "מחיקת הפרויקט" })).toBeInTheDocument();
  });
});
// --- project-detail-kinds.test.tsx

function renderKind(kind: Exclude<ProjectKind, "flip">) {
  const data = kindSample(kind, devProjectsCash.projects[0]);
  return renderWithProviders(
    <ProjectDetailScreen sample={data.project} sampleCash={data.cash} sampleInvestment={data.investment} sampleMenuRow={data.row} />,
  );
}

describe("the project page by kind (FLOW-445b, FLOW-1044)", () => {
  it("a rental: the open month says עד היום, the returns card shows, the profit since the start links, no budget", () => {
    renderKind("rental");
    expect(screen.getByText(/^תזרים .* · עד היום$/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^רווח מתחילת הפרויקט/ })).toHaveTextContent("מאז מרץ 2025");
    expect(screen.getByRole("heading", { name: "השקעה והלוואות" })).toBeInTheDocument();
    expect(screen.getByText("$160K")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "הוספת תקציב" })).not.toBeInTheDocument();
  });

  it("a client job: the contract card and the profit since the start, with no investment card", () => {
    renderKind("client");
    expect(screen.getByRole("heading", { name: "חוזה" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "תקציב" })).not.toBeInTheDocument();
    expect(screen.getByText(`מאז ${cashMonthName(shiftMonthKey(thisMonth, -2), new Date(0))}`)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "השקעה והלוואות" })).not.toBeInTheDocument();
  });

  it("a project with nothing filed yet: the budget card, and no profit rows", () => {
    renderKind("new");
    expect(screen.getByRole("heading", { name: "אין עדיין תנועות" })).toBeInTheDocument();
    expect(screen.queryByText("רווח מתחילת הפרויקט")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "תקציב" })).toBeInTheDocument();
  });

  // FLOW-1434: the dashed "אין תקציב לפרויקט" card is gone. This is the renovation that used to show it
  // (lines already exist, so the page is not the fresh empty state, and the project is still active).
  it("a renovation with no budget shows nothing in its place, even when a budget mark is still stored", () => {
    const data = kindSample("new", devProjectsCash.projects[0]);
    renderWithProviders(
      <ProjectDetailScreen
        sample={{ ...data.project, budget_agorot: null, direct_agorot: 6_130_000n, not_relevant: ["budget"] }}
        sampleCash={data.cash}
        sampleInvestment={data.investment}
        sampleMenuRow={data.row && { ...data.row, type: "שיפוץ", budget_minor: null, spent_minor: 6_130_000, first_month: "2026-06-01" }}
      />,
    );
    expect(screen.getByRole("heading", { name: "קיר תמך חדש" })).toBeInTheDocument();
    expect(screen.queryByText("אין תקציב לפרויקט")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "תקציב" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "הוספת תקציב" })).not.toBeInTheDocument();
    expect(screen.queryByText("תקציב · לא רלוונטי")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "לא רלוונטי" })).not.toBeInTheDocument();
    expect(screen.queryByText("עבר את התקציב")).not.toBeInTheDocument();
  });

  it("a finished renovation keeps its budget card, and a stored budget mark does not hide it", () => {
    const data = kindSample("new", devProjectsCash.projects[0]);
    renderWithProviders(
      <ProjectDetailScreen
        sample={{ ...data.project, status: "finished", state_label: "הסתיים", not_relevant: ["budget"] }}
        sampleCash={data.cash}
        sampleInvestment={data.investment}
        sampleMenuRow={data.row && { ...data.row, type: "שיפוץ", first_month: "2026-06-01" }}
      />,
    );
    expect(screen.getByRole("heading", { name: "תקציב" })).toBeInTheDocument();
    expect(screen.queryByText("אין תקציב לפרויקט")).not.toBeInTheDocument();
    expect(screen.queryByText("תקציב · לא רלוונטי")).not.toBeInTheDocument();
  });
});
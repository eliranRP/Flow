import type { ProjectDetail as ProjectDetailData } from "@flow/shared";
import { useQueryClient } from "@tanstack/react-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { ProjectDetailScreen } from "./flow-screens";
import { ProjectMenu as ProjectActionMenu } from "./project-menu";
import { StoryRoute } from "../ui/story-route";
import { FILLED } from "../ui/investment-card.stories-support";
import { ExampleBar, exampleOnBand, storyBody } from "../ui/screen-stories-support";
import { kindSample, type ProjectKind } from "../dev/project-kinds-sample";
import { devProjectsCash } from "../dev/projects-sample";
import { GEFEN, storyUtilityClient, utilityPayersSample, utilityRefundsSample } from "./utility-refunds-sample";
import { UtilityClientProvider } from "../utility-refunds";

const meta = {
  title: "Screens/Routes",
  parameters: { flowRouter: false },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ProjectDetail: Story = {
  render: () => (
    <StoryRoute entry="/projects/a" tabs>
      <ProjectDetailScreen
        example={exampleOnBand}
        sample={{
          id: "a",
          name: "וילה רעננה",
          status: "active",
          state_label: "משפ׳ כהן · מתחילת הפרויקט",
          budget_agorot: 100_000_000n,
          income_agorot: 90_000_000n,
          direct_agorot: 72_000_000n,
          shared_agorot: 0n,
          profit_agorot: 18_000_000n,
          categories: [
            { id: "c1", name: "חומרים", amount_agorot: 30_000_000n },
            { id: "c2", name: "קבלני משנה", amount_agorot: 22_000_000n },
            { id: "c3", name: "עבודה", amount_agorot: 12_000_000n },
          ],
          pending_count: 1,
          pending_agorot: 8_000_000n,
          transactions: [
            {
              id: "t1",
              description: "חומרי בניין לדוגמה",
              doc_date: "2026-09-14",
              amount_net: -8_500_000n,
              direction: "expense",
              category: "חומרים",
            },
          ],
        }}
      />
    </StoryRoute>
  ),
};

export const ProjectDetailLoading: Story = {
  render: () => (
    <StoryRoute entry="/projects/a?preview=loading" tabs>
      <ProjectDetailScreen example={exampleOnBand} />
    </StoryRoute>
  ),
  // FLOW-1138: after 300ms, the links' card and the month's lines in their shape, no old categories head.
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelectorAll(".ui-skel-group")).toHaveLength(2));
    await expect(canvasElement.querySelector(".ui-project-links")).not.toBeNull();
    await expect(within(canvasElement).queryByText("הוצאות לפי קטגוריה")).toBeNull();
    await expect(within(canvasElement).getAllByText("טוען…")).toHaveLength(1);
  },
};

export const ProjectDetailError: Story = {
  render: () => (
    <StoryRoute entry="/projects/a?preview=error" tabs>
      <ExampleBar />
      <ProjectDetailScreen />
    </StoryRoute>
  ),
};


/** FLOW-169: a uuid, so the reports link it gives is one the reports screen reads as a project. */
const PROJECT_ID = "a0000000-0000-4000-8000-000000000169";

const periodProject: NonNullable<ProjectDetailData> = {
  id: PROJECT_ID,
  name: "וילה לדוגמה",
  status: "active",
  state_label: "פעיל",
  budget_agorot: 100_000_000n,
  income_agorot: 36_600_000n,
  direct_agorot: 26_420_000n,
  shared_agorot: 0n,
  profit_agorot: 10_180_000n,
  categories: [
    { id: "c1", name: "קבלני משנה", amount_agorot: 11_800_000n },
    { id: "c2", name: "חומרים", amount_agorot: 8_240_000n },
    { id: "c3", name: "עבודה", amount_agorot: 4_120_000n },
  ],
  pending_count: 0,
  pending_agorot: 0n,
  transactions: [
    { id: "pt1", description: "חשמלאי לדוגמה", doc_date: "2026-10-05", amount_net: -632_000n, direction: "expense", category: "עבודה" },
    { id: "pt2", description: "החזר ציוד לדוגמה", doc_date: "2026-10-02", amount_net: -150_000n, direction: "expense", category: "ציוד", kept_out: true },
    { id: "pt3", description: "חומרי בניין לדוגמה", doc_date: "2026-09-18", amount_net: -1_200_000n, direction: "expense", category: "חומרים", parts_minor: 800_000n },
    { id: "pt4", description: "תשלום לקוח לדוגמה", doc_date: "2026-08-20", amount_net: 18_600_000n, direction: "income", category: null },
  ],
};

/** FLOW-404. The השקעה card under the categories, with invented figures. */
export const ProjectInvestment: Story = {
  name: "Project with investment card",
  render: () => (
    <StoryRoute entry="/projects/a" tabs>
      <ProjectDetailScreen
        example={exampleOnBand}
        sampleInvestment={{ isOverhead: false, figures: FILLED, loans: [] }}
        sample={{
          id: "a",
          name: "וילה רעננה",
          status: "active",
          state_label: "פעיל",
          budget_agorot: null,
          income_agorot: 40_000_000n,
          direct_agorot: 26_130_000n,
          shared_agorot: 0n,
          profit_agorot: 13_870_000n,
          categories: [
            { id: "c1", name: "חומרים", amount_agorot: 14_280_000n },
            { id: "c2", name: "קבלן משנה", amount_agorot: 11_850_000n },
          ],
          pending_count: 0,
          pending_agorot: 0n,
          transactions: [],
        }}
      />
    </StoryRoute>
  ),
};

/** FLOW-340 C. The short project page: profit on the band, then one row per section. */
const overviewProject: NonNullable<ProjectDetailData> = {
  ...periodProject,
  loans: [
    // The open balances add up to the investment card's יתרת הלוואות (FILLED, ₪800,000).
    { id: "l1", name: "הלוואת גישור לדוגמה", currency: "ILS", balance_minor: 50_000_000n, status: "open" },
    { id: "l2", name: "משכנתא לדוגמה", currency: "ILS", balance_minor: 30_000_000n, status: "open" },
  ],
};
const sectionTo = (target: string) => (target === "overview" ? `/projects/${PROJECT_ID}` : `/projects/${PROJECT_ID}/${target}`);
const filledInvestment = { isOverhead: false, figures: FILLED, loans: [] };

export const ProjectOverview: Story = {
  name: "Project, short page (FLOW-340 C)",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
      <ProjectDetailScreen example={exampleOnBand} sample={overviewProject} sampleInvestment={filledInvestment} sectionTo={sectionTo} />
    </StoryRoute>
  ),
};

/** FLOW-163 (board ReportEntryProject): דוחות on the band before ⋯, opening the reports on this project. */
export const ProjectReportsButton: Story = {
  name: "Project, דוחות on the band (FLOW-163)",
  render: ProjectOverview.render,
  play: async ({ canvasElement }) => {
    // The band's link, not the tab bar's דוחות tab (FLOW-986).
    const band = canvasElement.querySelector<HTMLElement>(".ui-band");
    if (band == null) throw new Error("no band");
    const link = within(band).getByRole("link", { name: "דוחות" });
    await expect(link).toHaveAttribute("href", `/reports?scope=project&project=${PROJECT_ID}`);
  },
};

/** FLOW-334: the ⋯ menu, the overhead switch then "סיום הפרויקט" as a row. */
export const ProjectMenu: Story = {
  name: "Project, ⋯ menu",
  render: ProjectOverview.render,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "עוד" }));
    await storyBody(canvasElement).findByRole("dialog", { name: "וילה לדוגמה" });
  },
};

/** FLOW-360 A: the edit sheet's קבוצה row (opened from the ⋯ menu), then its picker and the new group sheet. */
const sampleGroups = {
  groups: [{ id: "g1", name: "בניין לדוגמה" }, { id: "g2", name: "מתחם לדוגמה" }],
  currentId: null,
};
const groupedRender = (currentId: string | null) => () => (
  <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
    <ProjectDetailScreen
      example={exampleOnBand}
      sample={overviewProject}
      sampleInvestment={filledInvestment}
      sectionTo={sectionTo}
      sampleGroups={{ ...sampleGroups, currentId }}
    />
  </StoryRoute>
);
const openEditSheet: NonNullable<Story["play"]> = async (context) => {
  await ProjectMenu.play?.(context);
  await userEvent.click(await storyBody(context.canvasElement).findByRole("button", { name: /^עריכת פרטים/ }));
  await storyBody(context.canvasElement).findByRole("dialog", { name: "עריכת פרויקט" });
};

export const ProjectMenuGroup: Story = {
  name: "Project, edit sheet with קבוצה",
  render: groupedRender(null),
  play: openEditSheet,
};

export const ProjectGroupPicker: Story = {
  name: "Project, group picker",
  render: groupedRender("g1"),
  play: async (context) => {
    await openEditSheet(context);
    await userEvent.click(await storyBody(context.canvasElement).findByRole("button", { name: /קבוצה/ }));
    await storyBody(context.canvasElement).findByRole("radiogroup", { name: "קבוצה" });
  },
};

/** A finished project offers "החזרה לפעילים" in the same place. */
export const ProjectMenuFinished: Story = {
  name: "Project, ⋯ menu, finished",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
      <ProjectDetailScreen
        example={exampleOnBand}
        sample={{ ...overviewProject, status: "finished", state_label: "הסתיים" }}
        sampleInvestment={filledInvestment}
        sectionTo={sectionTo}
      />
    </StoryRoute>
  ),
  play: ProjectMenu.play,
};

// FLOW-1219: the menu alone, its figures not landed. A preview holds the menu's read off, so the figures stay as they are.
const menuOfLiveProject = {
  projectId: PROJECT_ID,
  name: "וילה לדוגמה",
  budget: 100_000_000n,
  finished: false,
  investmentTo: `/projects/${PROJECT_ID}/investment`,
  hasInvestment: false,
  profitTo: `/projects/${PROJECT_ID}/profit`,
};

/** Seeds the menu's read as failed, so the menu shows ניסיון חוזר where the delete row goes. */
function FailedFigures({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  useState(() => {
    const query = client.getQueryCache().build(client, { queryKey: ["projects-cash", undefined, PROJECT_ID] });
    query.setState({
      ...query.state,
      status: "error",
      fetchStatus: "idle",
      error: new Error("offline"),
      errorUpdateCount: 1,
      errorUpdatedAt: Date.now(),
    });
  });
  return children;
}

/** The menu while its figures are read: the list is busy and says it is checking; the delete row is a placeholder. */
export const ProjectMenuChecking: Story = {
  name: "Project, ⋯ menu while checking",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}?preview=loading`} tabs>
      <ProjectActionMenu {...menuOfLiveProject} />
    </StoryRoute>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "עוד" }));
    const dialog = await storyBody(canvasElement).findByRole("dialog", { name: "וילה לדוגמה" });
    await expect(dialog.querySelector(".ui-project-menu-list")).toHaveAttribute("aria-busy", "true");
    await expect(within(dialog).getByRole("status")).toHaveTextContent("בודקים אם אפשר למחוק…");
  },
};

const linedRow = devProjectsCash.projects.find((project) => project.id === "p1");
/** FLOW-1220: a project with lines cannot be deleted. The delete slot stays as a quiet line, so the rows above do not move. */
export const ProjectMenuCantDelete: Story = {
  name: "Project, ⋯ menu, can't delete",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
      <ProjectDetailScreen
        example={exampleOnBand}
        sample={overviewProject}
        sampleInvestment={filledInvestment}
        sectionTo={sectionTo}
        sampleMenuRow={linedRow && { ...linedRow, deletable: false }}
      />
    </StoryRoute>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "עוד" }));
    const dialog = await storyBody(canvasElement).findByRole("dialog", { name: "וילה לדוגמה" });
    await expect(within(dialog).getByText("אי אפשר למחוק: יש בו תנועות")).toBeInTheDocument();
    await expect(within(dialog).queryByRole("button", { name: /^מחיקת הפרויקט/ })).not.toBeInTheDocument();
  },
};

/** The menu when its figures read failed: the list is not busy, the status line is empty, ניסיון חוזר is offered. */
export const ProjectMenuCheckFailed: Story = {
  name: "Project, ⋯ menu, check failed",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}?preview=error`} tabs>
      <FailedFigures>
        <ProjectActionMenu {...menuOfLiveProject} />
      </FailedFigures>
    </StoryRoute>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "עוד" }));
    const dialog = await storyBody(canvasElement).findByRole("dialog", { name: "וילה לדוגמה" });
    await expect(dialog.querySelector(".ui-project-menu-list")).not.toHaveAttribute("aria-busy");
    await expect(within(dialog).getByRole("button", { name: /ניסיון חוזר/ })).toBeInTheDocument();
  },
};

/** FLOW-961: past the budget, the bar runs on beyond a tick in the error colour, and the note names the overrun. */
export const ProjectOverBudget: Story = {
  name: "Project, over budget",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
      <ProjectDetailScreen example={exampleOnBand} sample={{ ...periodProject, budget_agorot: 20_000_000n }} sectionTo={sectionTo} />
    </StoryRoute>
  ),
};

// The budget card is a renovation's: with no budget, the row's type word ("שיפוץ") is what makes the project one.
const renovationRow = devProjectsCash.projects.find((project) => project.id === "p3");
/** A renovation with no budget; `notRelevant` is what the project read says is marked (get_project, FLOW-1422). */
const noBudget = (notRelevant: string[] = [], viewer = false) => () => (
  <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs viewer={viewer}>
    <ProjectDetailScreen
      example={exampleOnBand}
      sample={{ ...periodProject, budget_agorot: null, pending_count: 2, not_relevant: notRelevant }}
      sampleMenuRow={renovationRow && { ...renovationRow, id: PROJECT_ID, budget_minor: null, deletable: false }}
      sectionTo={sectionTo}
    />
  </StoryRoute>
);

/**
 * FLOW-961: no budget yet: the dashed card in the budget's place opens the edit sheet at the budget. FLOW-1419: no ✕;
 * a quiet לא רלוונטי beside הוספת תקציב.
 */
export const ProjectNoBudget: Story = {
  name: "Project, no budget",
  render: noBudget(),
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole("region", { name: "אין תקציב לפרויקט" });
    await expect(within(card).getByRole("button", { name: "לא רלוונטי" })).toHaveClass("ui-btn-quiet");
    await expect(within(card).queryByRole("button", { name: /הסתרה/ })).toBeNull();
  },
};

/** FLOW-1419: לא רלוונטי puts the card away; a toast offers ביטול, and the same quiet row says so with ביטול. */
export const ProjectBudgetMarkNotRelevant: Story = {
  name: "Project, no budget, לא רלוונטי",
  render: noBudget(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = await canvas.findByRole("region", { name: "אין תקציב לפרויקט" });
    await userEvent.click(within(card).getByRole("button", { name: "לא רלוונטי" }));
    const toast = await canvas.findByText("סומן כלא רלוונטי");
    await expect(within(toast.closest(".ui-toast") ?? canvasElement).getByRole("button", { name: "ביטול" })).toBeInTheDocument();
    await expect(canvas.queryByRole("region", { name: "אין תקציב לפרויקט" })).toBeNull();
    await expect(canvas.getByText("תקציב · לא רלוונטי")).toBeVisible();
    // Held on screen for the shot: a pointer over the toast pauses its time.
    await userEvent.hover(toast);
  },
};

/** FLOW-1419: marked before (on any device, FLOW-1422): the quiet row is the state, and its ביטול brings the card back. */
export const ProjectBudgetNotRelevant: Story = {
  name: "Project, budget לא רלוונטי",
  render: noBudget(["budget"]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("תקציב · לא רלוונטי")).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "אין תקציב לפרויקט" })).toBeNull();
    await expect(canvas.getByText("תקציב · לא רלוונטי").closest(".ui-not-relevant")?.querySelector(".ui-btn-quiet")).toHaveTextContent("ביטול");
  },
};

/** FLOW-1422: the mark is the server's: a viewer, who may not write it, sees the no-budget card with no לא רלוונטי. */
export const ProjectNoBudgetViewer: Story = {
  name: "Project, no budget, viewer",
  render: noBudget([], true),
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole("region", { name: "אין תקציב לפרויקט" });
    await expect(within(card).queryByRole("button", { name: "לא רלוונטי" })).toBeNull();
  },
};

/** FLOW-1422: marked by an editor: a viewer sees neither the card nor the marked row's ביטול. */
export const ProjectBudgetNotRelevantViewer: Story = {
  name: "Project, budget לא רלוונטי, viewer",
  render: noBudget(["budget"], true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("heading", { level: 1 });
    await expect(canvas.queryByRole("region", { name: "אין תקציב לפרויקט" })).toBeNull();
    await expect(canvas.queryByText("תקציב · לא רלוונטי")).toBeNull();
  },
};

/** FLOW-961: offline, the page keeps its figures and says in the band which moment they are from. */
export const ProjectOffline: Story = {
  name: "Project, offline",
  render: () => (
    <StoryRoute entry={`/projects/${PROJECT_ID}`} tabs>
      <ProjectDetailScreen example={exampleOnBand} sample={periodProject} sectionTo={sectionTo} sampleOfflineSince={Date.UTC(2026, 9, 26, 7, 41)} />
    </StoryRoute>
  ),
};

/** FLOW-961: a failed read keeps the band, with נסו שוב and צריך עזרה? (Home v2's failed band). */
export const ProjectDetailFailed: Story = {
  render: () => (
    <StoryRoute entry="/projects/a?preview=error-server" tabs>
      <ExampleBar />
      <ProjectDetailScreen />
    </StoryRoute>
  ),
};

/** The board's three other kinds of project page: a rental, a client job, and a project with nothing filed yet. */
function kindStory(kind: Exclude<ProjectKind, "flip">): Story {
  const data = kindSample(kind, devProjectsCash.projects[0]);
  return {
    render: () => (
      <StoryRoute entry={`/projects/${data.project.id}`} tabs>
        <ProjectDetailScreen
          example={exampleOnBand}
          sample={data.project}
          sampleCash={data.cash}
          sampleInvestment={data.investment}
          sampleMenuRow={data.row}
          sampleNext={data.next}
          sectionTo={(target) => (target === "overview" ? `/projects/${data.project.id}` : `/projects/${data.project.id}/${target}`)}
        />
      </StoryRoute>
    ),
  };
}

export const ProjectRentalPage: Story = { name: "Project, rental", ...kindStory("rental") };
/** A client job: the next-month card shows the client's payment and the subcontractor the owner added. */
export const ProjectClientPage: Story = { name: "Project, client job", ...kindStory("client") };

/** FLOW-1135 (V3-Project-Rent-Utilities): a rental whose tenant did not pay back two bills: the row-card, the חשבונות row. */
export const ProjectRentalUtilities: Story = {
  name: "Project, rental with bills not refunded",
  render: () => {
    const data = kindSample("rental", devProjectsCash.projects[0]);
    const bills = utilityRefundsSample()
      .filter((bill) => bill.project_id === GEFEN)
      .map((bill) => ({ ...bill, project_id: data.project.id, project_name: data.project.name }));
    return (
      <StoryRoute entry={`/projects/${data.project.id}`} tabs>
        {/* The utilities read through a stand-in for Flow's server, as the utility screens' stories do. */}
        <UtilityClientProvider client={storyUtilityClient(bills, utilityPayersSample())}>
          <ProjectDetailScreen
            example={exampleOnBand}
            sample={data.project}
            sampleCash={data.cash}
            sampleInvestment={data.investment}
            sampleMenuRow={data.row}
            sampleNext={data.next}
            sectionTo={(target) => (target === "overview" ? `/projects/${data.project.id}` : `/projects/${data.project.id}/${target}`)}
          />
        </UtilityClientProvider>
      </StoryRoute>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: /2 חשבונות לא הוחזרו/ })).toBeInTheDocument();
    // FLOW-1169 (V3-J-B1-Project): the row opens the bills by type and says what is missing.
    const row = canvas.getByRole("link", { name: /^חשבונות/ });
    await expect(row).toHaveAttribute("href", expect.stringMatching(/\/utilities\/bills$/));
    await expect(row.textContent).toMatch(/מה הוחזר ומה לא · חסר/);
  },
};

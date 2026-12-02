import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invokeEdge, resetBackend } from "../screens/connection-page-test-backend";
import { renderWithProviders } from "../test-render";
import { CONNECT_NO_BANK } from "./copy";
import { StepConnect } from "./steps";

vi.mock("../lib/supabase", async () => (await import("../screens/connection-page-test-backend")).supabaseModule());
vi.mock("../edge", async () => (await import("../screens/connection-page-test-backend")).edgeModule());

afterEach(resetBackend);

function renderStep() {
  const onDone = vi.fn();
  const onSkipStep = vi.fn();
  renderWithProviders(
    <StepConnect mercuryConnected={false} onDone={onDone} onStamp={() => undefined} onSkipStep={onSkipStep} onSkipAll={() => undefined} onBack={() => undefined} />,
    { route: "/setup/2" },
  );
  return { onDone, onSkipStep };
}

async function openSheet(name: "Mercury") {
  const row = screen.getAllByText(name).map((node) => node.closest<HTMLElement>(".ui-onb-conn")).find((found) => found != null);
  if (row == null) throw new Error("missing row");
  fireEvent.click(within(row).getByRole("button", { name: "חיבור" }));
  return screen.findByRole("dialog", { name: `חיבור ${name}` });
}

describe("setup step 2 connects through the shared hooks (FLOW-918)", () => {
  it("continues without a bank as a skipped step, not a done one (FLOW-1161)", () => {
    const { onDone, onSkipStep } = renderStep();
    fireEvent.click(screen.getByRole("button", { name: CONNECT_NO_BANK }));
    expect(onSkipStep).toHaveBeenCalledOnce();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("keeps the Mercury sheet open on a rejected key, with the key field cleared", async () => {
    invokeEdge.mockRejectedValueOnce(new Error("rejected"));
    const { onDone } = renderStep();
    const dialog = await openSheet("Mercury");
    const field = within(dialog).getByLabelText("מפתח API");
    fireEvent.change(field, { target: { value: "sample-token-12" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "חיבור" }));
    expect(await screen.findByText("Mercury דחה את המפתח. צריך מפתח Read Only חדש.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "חיבור Mercury" })).toBeInTheDocument();
    expect(field).toHaveValue("");
    expect(onDone).not.toHaveBeenCalled();
  });
});

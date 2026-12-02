import type { ReactNode } from "react";
import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resetDisconnectsForTests, startDisconnect } from "../connection-undo";
import { renderWithProviders } from "../test-render";
import { ViewerPreview } from "../use-is-viewer";
import { ConnectionsScreen } from "./flow-screens";
import { connectorWord } from "./connections-status";

const expired = {
  name: "אלפא",
  email: "dana@example.com",
  mercuryConnected: true,
  mercuryLastError: "auth",
  assistant: { state: "expired" as const },
  jev: { enabled: false, mode: "shadow" as const, threshold: 0.9, status: "ready" as const },
};

function renderScreen(node: ReactNode) {
  return renderWithProviders(node, { route: "/settings/connections" });
}

describe("connector rows for a viewer (FLOW-507)", () => {
  it("an expired Mercury key reads neutral, like the AI row, with no warning tone", () => {
    renderScreen(
      <ViewerPreview>
        <ConnectionsScreen sample={expired} />
      </ViewerPreview>,
    );
    expect(screen.getAllByText("לא מחובר")).toHaveLength(2);
    expect(screen.queryByText("צריך חיבור")).not.toBeInTheDocument();
    expect(document.querySelector(".ui-row-value-signal")).toBeNull();
  });

  it("an owner still sees צריך חיבור in the signal tone", () => {
    renderScreen(<ConnectionsScreen sample={expired} />);
    expect(screen.getAllByText("צריך חיבור").length).toBeGreaterThanOrEqual(1);
    expect(document.querySelectorAll(".ui-row-value-signal").length).toBeGreaterThanOrEqual(1);
  });

  it("names the read-only words", () => {
    expect(connectorWord("reconnect")).toBe("צריך חיבור");
    expect(connectorWord("reconnect", true)).toBe("לא מחובר");
    expect(connectorWord("connected", true)).toBe("מחובר");
  });
});

describe("a connection waiting on its ביטול (decision 0223)", () => {
  afterEach(resetDisconnectsForTests);

  it("reads מתנתק… on the list for the whole wait, not מחובר", () => {
    // A sample counts its connections as given (none left once the one leaving goes).
    renderScreen(<ConnectionsScreen sample={{ ...expired, mercuryLastError: null, mercuryConnections: 0 }} />);
    expect(screen.getAllByText("מחובר").length).toBeGreaterThanOrEqual(1);
    act(() => { startDisconnect({ provider: "mercury", slot: 1, send: () => Promise.resolve() }); });
    expect(screen.getByText("מתנתק…")).toBeInTheDocument();
  });
});

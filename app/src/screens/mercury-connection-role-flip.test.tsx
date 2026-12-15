import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { backend, mercuryStatus, resetBackend, serve } from "./connection-page-test-backend";
import { renderPage } from "./connection-page-test-support";

// FLOW-1391: the disconnect's inner role gate (decision 0223), moved here from the SUMIT page that
// FLOW-1384 removed. The owner taps ניתוק; the role then changes while ביטול is still on screen.
// A role that cannot disconnect (viewer, editor) sends nothing and says why; a role read that only
// fails to settle is not one of those, so the wait goes on. Invented data only.

const role = vi.hoisted(() => {
  let value: "owner" | "editor" | "viewer" | "unknown" = "owner";
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: typeof value) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
});

vi.mock("../use-is-viewer", async (original) => {
  const real = await original<typeof import("../use-is-viewer")>();
  const { useSyncExternalStore } = await import("react");
  const useRole = () => useSyncExternalStore(role.subscribe, role.get);
  return {
    ...real,
    useCompanyRole: useRole,
    useIsViewer: () => useRole() === "viewer",
    useHoldWrites: () => { const now = useRole(); return now !== "owner" && now !== "editor"; },
    // FLOW-601: the owner's settings (connectors among them) hold for anyone else.
    useHoldOwnerSettings: () => useRole() !== "owner",
  };
});
vi.mock("../lib/supabase", async () => (await import("./connection-page-test-backend")).supabaseModule());
vi.mock("../edge", async () => (await import("./connection-page-test-backend")).edgeModule());

afterEach(() => {
  resetBackend();
  role.set("owner");
});

function flip(next: "editor" | "viewer" | "unknown") {
  act(() => { role.set(next); });
}

/** The live page (a sample never disconnects), on a connected status. */
function openLive() {
  serve({ mercury: mercuryStatus({ org_label: "Cedar Lane Homes LLC", account_labels: [{ id: "acct-chk", label: "Checking", kind: "checking" }], sync_account_ids: ["acct-chk"] }) });
  const live = backend.answer;
  backend.answer = (name, args) => (name === "disconnect_connector" ? Promise.resolve({ data: null, error: null }) : live(name, args));
  renderPage();
  return screen.findByRole("button", { name: "ניתוק" });
}

function disconnects() {
  return backend.calls.filter((name) => name === "disconnect_connector").length;
}

/** Leaving the app ends ביטול's wait at once. */
function hide() {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
}

describe("Mercury page: the disconnect after the role changes (decision 0223)", () => {
  it("disconnects for an owner once ביטול's wait ends", async () => {
    fireEvent.click(await openLive());
    expect(disconnects()).toBe(0);
    hide();
    await waitFor(() => { expect(disconnects()).toBe(1); });
  });

  it.each(["viewer", "editor"] as const)("sends nothing when the role turns %s while ביטול is on screen, and says why", async (next) => {
    fireEvent.click(await openLive());
    flip(next);
    expect(await screen.findByText("החיבור נשאר: אין לך הרשאה לנתק")).toBeInTheDocument();
    hide();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(disconnects()).toBe(0);
  });

  it("keeps the wait when the role read only fails to settle: that is not a viewer", async () => {
    fireEvent.click(await openLive());
    flip("unknown");
    hide();
    await waitFor(() => { expect(disconnects()).toBe(1); });
  });
});

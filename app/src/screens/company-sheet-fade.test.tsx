import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetShownCompanyForTests } from "../lib/company-header";
import { COMPANY_A, COMPANY_B, answer, companiesFor, renderTeam, resetTeamRpc, rpcCalls } from "../team-test-harness";
import { CompanySheet } from "./company-sheet";

vi.mock("../lib/supabase", async () => {
  const { teamClient } = await import("../team-test-client");
  return { getSupabase: () => teamClient };
});

const FADE_ATTRIBUTE = "data-company-switch";
/** The sheet's COMPANY_FADE_MS (FLOW-1049). */
const FADE_MS = 280;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetShownCompanyForTests();
  resetTeamRpc();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Lets the switch's promises and zero-delay timers run, without moving the fake clock on. */
async function settle() {
  for (let i = 0; i < 20; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

/** Opens the sheet on its own and switches to the other company, then waits for the switch to answer. */
async function switchToOtherCompany() {
  answer("list_my_companies", { data: companiesFor("owner", true) });
  const view = renderTeam(<CompanySheet open onOpenChange={() => {}} onLeave={() => {}} />, "/");
  await vi.waitFor(() => { expect(screen.getByRole("radio", { name: "נכסים לדוגמה בע״מ" })).toBeInTheDocument(); });
  answer("list_my_companies", { data: { ...companiesFor("owner", true), active_id: COMPANY_B, role: "editor" } });
  fireEvent.click(screen.getByRole("radio", { name: "נכסים לדוגמה בע״מ" }));
  await settle();
  expect(rpcCalls("switch_company")).toEqual([{ p_company_id: COMPANY_B }]);
  // The run has settled, so its fade timer is scheduled and the success toast is up.
  expect(screen.getByText("עברת ל־נכסים לדוגמה בע״מ")).toBeInTheDocument();
  return view;
}

describe("the company switch's fade timer (FLOW-1433)", () => {
  it("removes the fade attribute 280 ms after the switch answers, when the sheet stays open", async () => {
    await switchToOtherCompany();
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(FADE_MS - 1);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveAttribute(FADE_ATTRIBUTE);
  });

  it("keeps the fade for its 280 ms when the sheet unmounts before then (Home shows its skeleton during a switch)", async () => {
    const view = await switchToOtherCompany();
    vi.advanceTimersByTime(100);
    view.unmount();
    vi.advanceTimersByTime(FADE_MS - 101);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveAttribute(FADE_ATTRIBUTE);
  });

  it("a second switch clears the first fade timer, so the fade lasts 280 ms from the later switch", async () => {
    await switchToOtherCompany();
    vi.advanceTimersByTime(200);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);

    // The sheet stays open (this test's onOpenChange is a no-op), and company A is no longer the open one.
    fireEvent.click(screen.getByRole("radio", { name: "חברה לדוגמה" }));
    await settle();
    expect(rpcCalls("switch_company")).toEqual([{ p_company_id: COMPANY_B }, { p_company_id: COMPANY_A }]);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);

    // 280 ms after the first switch. Its timer must not strip the fade the second switch just started.
    vi.advanceTimersByTime(80);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    // The second switch's own 280 ms, from when it answered.
    vi.advanceTimersByTime(199);
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveAttribute(FADE_ATTRIBUTE);
  });

  it("a fade timer that outlives the page does nothing (no document when it fires)", async () => {
    const view = await switchToOtherCompany();
    view.unmount();
    vi.stubGlobal("document", undefined);
    try {
      expect(() => { vi.advanceTimersByTime(FADE_MS); }).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    // The timer ran (and skipped its removal), so the attribute the switch set is still there; clear it for the next test.
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    document.documentElement.removeAttribute(FADE_ATTRIBUTE);
  });
});

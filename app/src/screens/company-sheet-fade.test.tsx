import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetShownCompanyForTests } from "../lib/company-header";
import { COMPANY_B, answer, companiesFor, renderTeam, resetTeamRpc, rpcCalls } from "../team-test-harness";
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

  it("clears the fade timer and the attribute when the sheet unmounts before the 280 ms", async () => {
    const view = await switchToOtherCompany();
    expect(document.documentElement).toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(100);
    // The cleanup removes the attribute itself and clears the fade timer, so the timer's own removal
    // (a second call) never comes, even once its 280 ms are up.
    const removeSpy = vi.spyOn(document.documentElement, "removeAttribute");
    view.unmount();
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(document.documentElement).not.toHaveAttribute(FADE_ATTRIBUTE);
    vi.advanceTimersByTime(FADE_MS);
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(document.documentElement).not.toHaveAttribute(FADE_ATTRIBUTE);
  });
});

import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test-render";
import { MercuryConnectionRoute } from "./mercury-connection-screen";

vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  }),
}));

describe("Mercury connection page (FLOW-512, FLOW-938)", () => {
  it("asks only for the key: no company number, and no import date (that comes after the key)", () => {
    renderWithProviders(<MercuryConnectionRoute sample={{ connections: [] }} />, { route: "/settings/connections/mercury" });
    expect(screen.queryByRole("radio", { name: "מההתחלה" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("מספר חברה")).not.toBeInTheDocument();
    expect(screen.getByLabelText("מפתח API")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("מפתח API"), { target: { value: "mercury-key-123" } });
    expect(screen.getByRole("button", { name: "חיבור" })).toBeEnabled();
  });
});

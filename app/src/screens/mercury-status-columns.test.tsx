import { screen } from "@testing-library/react";
import { mercuryStatusSchema } from "@flow/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { backend, mercuryStatus, resetBackend, serve } from "./connection-page-test-backend";
import { renderPage } from "./connection-page-test-support";

vi.mock("../lib/supabase", async () => (await import("./connection-page-test-backend")).supabaseModule());
vi.mock("../edge", async () => (await import("./connection-page-test-backend")).edgeModule());

afterEach(resetBackend);

/**
 * FLOW-1400: the bank status read polls every 3 seconds during a sync and on focus, and its view counts
 * `connector_skips` for every row it returns in `skip_count`. It asks only for the columns the app reads.
 */
describe("the Mercury status read's columns (FLOW-1400)", () => {
  it("selects exactly the columns the status schema names, and none the app never reads", async () => {
    serve({ mercury: mercuryStatus({ org_label: "Cedar Lane Homes LLC" }) });
    renderPage();
    expect(await screen.findByText("Cedar Lane Homes LLC")).toBeInTheDocument();
    expect(backend.selects).not.toHaveLength(0);
    for (const columns of backend.selects) {
      const asked = columns.split(",").map((column) => column.trim()).sort();
      expect(asked).toEqual(Object.keys(mercuryStatusSchema.shape).sort());
      for (const unused of ["skip_count", "company_id", "provider", "connected", "next_attempt_at"]) expect(asked).not.toContain(unused);
    }
  });
});

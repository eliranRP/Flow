import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReviewRow } from "@flow/shared";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ReviewQueue, type ReviewPreviewWrite } from "./screens/flow-screens";
import { reviewerQueue } from "./reviewer-sample";
import { ToastProvider } from "./ui/toast";

const paint = reviewerQueue[2];
if (!paint) throw new Error("missing sample row");

function previewWrite(mode: "ok" | "fail" | "offline"): ReviewPreviewWrite {
  return {
    run: () => {
      if (mode === "fail") return Promise.reject(new Error("category kind must match the direction"));
      if (mode === "offline") return Promise.reject(new Error("Failed to fetch"));
      return Promise.resolve();
    },
    onDone: () => undefined,
    onUndo: () => undefined,
  };
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderQueue(row: ReviewRow, mode: "ok" | "fail" | "offline") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/reviewer/review"]}>
          <Routes>
            <Route
              path="/reviewer/review"
              element={<ReviewQueue rows={[row]} search="" sample previewWrite={previewWrite(mode)} />}
            />
            <Route path="/transactions/:transactionId/split-category" element={<p>חלוקה לדוגמה</p>} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("reviewer sample saves", () => {
  it("approves a ready row without a retry", async () => {
    renderQueue(paint, "ok");
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    expect(await screen.findByText("הפריט אושר")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ביטול" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניסיון חוזר" })).not.toBeInTheDocument();
  });

  it("refuses a save with no retry", async () => {
    renderQueue(paint, "fail");
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    await waitFor(() => {
      expect(screen.getByText("לא נשמר. בדקו את הפרטים ונסו שוב.")).toBeInTheDocument();
    });
    expect(screen.queryByText("לא נשמר – אין חיבור")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניסיון חוזר" })).not.toBeInTheDocument();
  });

  it("offers a retry when the sample connection drops", async () => {
    renderQueue(paint, "offline");
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    expect(await screen.findByRole("button", { name: "ניסיון חוזר" })).toBeInTheDocument();
    expect(screen.getByText("לא נשמר – אין חיבור")).toBeInTheDocument();
  });

  it("opens the category picker from אישור when the category is missing (FLOW-960)", async () => {
    const bolts = reviewerQueue[1];
    if (!bolts) throw new Error("missing sample row");
    renderQueue(bolts, "ok");
    expect(screen.queryByText("חסר קטגוריה, הקישו לבחירה")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "קטגוריה: לא נבחר, חסר" }, { timeout: 2500 })).toBeEnabled();
    const approve = screen.getByRole("button", { name: "אישור" });
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    const where = new URL((await screen.findByTestId("where")).textContent, "https://flow.test");
    expect(where.pathname).toMatch(/\/change$/);
  });

  it("opens the category picker from the category row (FLOW-309)", async () => {
    const bolts = reviewerQueue[1];
    if (!bolts) throw new Error("missing sample row");
    renderQueue(bolts, "ok");
    fireEvent.click(await screen.findByRole("button", { name: "קטגוריה: לא נבחר, חסר" }, { timeout: 2500 }));
    const where = new URL((await screen.findByTestId("where")).textContent, "https://flow.test");
    expect(where.pathname).toMatch(/\/change$/);
    expect(where.searchParams.get("item")).toBe(bolts.id);
    expect(where.searchParams.get("pick")).toBe("category");
    expect(where.searchParams.get("from")).toBe("line");
  });

  it("opens the sample split for a shared cost", async () => {
    const shared = reviewerQueue[0];
    if (!shared) throw new Error("missing sample row");
    renderQueue(shared, "ok");
    expect(screen.getByText(/הוצאה משותפת/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "אישור" }));
    expect(await screen.findByText("חלוקה לדוגמה")).toBeInTheDocument();
  });
});

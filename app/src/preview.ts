import { useSearchParams } from "react-router-dom";

export type HomePreview = "off" | "empty" | "loading" | "error" | "error-server";

/**
 * A preview query bypasses sign-in so a reviewer can open empty, loading, and
 * error chrome. It never supplies accounts, documents, or amounts. `demo` is
 * treated as empty: the books come from the bank through the ledger.
 */
export function useHomePreview(): HomePreview {
  const [params] = useSearchParams();
  const value = params.get("preview");
  if (value == null) return "off";
  if (value === "loading") return "loading";
  if (value === "error") return "error";
  if (value === "error-server") return "error-server";
  return "empty";
}

export function usePreviewMode(): boolean {
  return useHomePreview() !== "off";
}

/** The offline and server load previews: the screen's read fails. FLOW-958: Home keeps its band then. */
export function previewFails(preview: HomePreview): boolean {
  return preview === "error" || preview === "error-server";
}

/** Keeps preview and a project filter. The dev review fixture also keeps its query flag. */
export function useFlowSearch(): string {
  const [params] = useSearchParams();
  const next = new URLSearchParams();
  const preview = params.get("preview");
  const project = params.get("project");
  if (preview) next.set("preview", preview);
  if (project) next.set("project", project);
  if (import.meta.env.DEV) {
    const e2e = params.get("e2e");
    if (e2e) next.set("e2e", e2e);
  }
  const value = next.toString();
  return value ? `?${value}` : "";
}

/** Keeps the current preview flag on in-app links. Empty when signed in for real. */
export function usePreviewSearch(): string {
  const [params] = useSearchParams();
  const value = params.get("preview");
  if (!value) return "";
  return `?preview=${encodeURIComponent(value)}`;
}

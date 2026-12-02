/** Pure helpers for the Connections screen (connections-screen.tsx). */

export type ConnectorKind = "loading" | "error" | "reconnect" | "connected" | "disconnected";

export function connectorKind(input: {
  forced: "loading" | "error" | null;
  noCompany: boolean;
  statusLoading: boolean;
  statusFailed: boolean;
  authReconnect: boolean;
  connected: boolean;
}): ConnectorKind {
  if (input.forced === "loading") return "loading";
  if (input.forced === "error") return "error";
  if (input.noCompany) return "disconnected";
  if (input.statusLoading) return "loading";
  if (input.statusFailed) return "error";
  if (input.authReconnect) return "reconnect";
  if (input.connected) return "connected";
  return "disconnected";
}

/** A connector's one-word status (FLOW-512, the board's words). A read-only view can't reconnect,
    so an expired key reads "לא מחובר" there. */
export function connectorWord(kind: ConnectorKind, readOnly = false): string {
  if (kind === "reconnect") return readOnly ? "לא מחובר" : "צריך חיבור";
  if (kind === "connected") return "מחובר";
  return "לא מחובר";
}

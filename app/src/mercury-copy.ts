import { israelSyncPhrase } from "./sync-phrase";

const MERCURY_ERRORS: Record<string, string> = {
  unauthorized: "אין הפעלה מחוברת.",
  "no company": "אין חברה פעילה לחיבור.",
  "api key is required": "צריך מפתח.",
  "import date is invalid": "תאריך הייבוא לא תקין. בחרו תאריך אחר.",
  "could not store the connection": "לא הצלחנו לשמור את החיבור.",
  "Mercury is not connected": "Mercury לא מחובר.",
  sync_failed: "הרענון נכשל. נסו שוב.",
  rate_limited: "הרענון נכשל. נסו שוב.",
  rejected: "Mercury דחה את המפתח. צריך מפתח Read Only חדש.",
  auth: "החיבור ל־Mercury נכשל.",
  // The run could not go on from where it stopped (Mercury sent a page marker twice). A long list is
  // not this: it is read over several runs and shows nothing (FLOW-1162).
  sync_page_cap: "הרענון מ־Mercury נתקע. נסו שוב מאוחר יותר, ואם זה חוזר פנו לתמיכה.",
  sync_skipped: "הרענון דילג. אפשר שוב בעוד דקה.",
  sync_cursor_conflict: "הרענון נכשל. נסו שוב.",
  connect_failed: "לא הצלחנו להתחבר. נסו שוב.",
  transient: "הרענון נכשל. נסו שוב.",
  method: "החיבור נכשל.",
  // FLOW-938: several connections, and the accounts each one syncs.
  already_connected: "החשבונות של המפתח הזה כבר מחוברים ב־Flow, בחיבור אחר.",
  too_many_connections: "אפשר עד 9 חיבורי Mercury לעסק.",
  not_found: "החיבור הזה כבר לא קיים. רעננו את הדף.",
  "connector is not connected": "החיבור הזה כבר לא קיים. רעננו את הדף.",
  "choose at least one account": "בחרו לפחות חשבון אחד.",
  "account is not on this connection": "אחד החשבונות כבר לא ב־Mercury. רעננו את הדף.",
  "import date is after today": "התאריך עוד לא הגיע. בחרו תאריך אחר.",
};

/** FLOW-1178: the connections list says the refresh is stuck before the row's last good update. */
export const MERCURY_STUCK = "הרענון נתקע";

/** FLOW-1162: the Settings חיבורים row's words while a Mercury sync is stuck (the owner, 2026-11-15): the Home attention section's words. */
export const MERCURY_NEEDS_ATTENTION = "דורש טיפול";

/** FLOW-1178: the stuck refresh's box links to the support address (FLOW-850). */
export const MERCURY_SUPPORT = "פנייה לתמיכה";

/** Hebrew for a known Mercury code. An unknown code becomes the generic sentence. */
export function hebrewMercuryError(code: string | null | undefined): string | null {
  if (!code) return null;
  return MERCURY_ERRORS[code] ?? "החיבור נכשל. נסו שוב.";
}

export { israelSyncPhrase };

/**
 * The toast after a manual Mercury refresh (FLOW-509): how many lines it brought in.
 * Only a run that read everything says a count; a run that stops early (the next run
 * carries on) or an older server that sends no count keeps the plain sentence.
 */
/** A refresh that finished, when its answer has no count (or it ended in another tab). */
export const REFRESH_DONE = "הרענון הסתיים.";

export function mercuryRefreshDone(result: unknown): string {
  const done = REFRESH_DONE;
  if (result == null || typeof result !== "object") return done;
  const { complete, inserted } = result as { complete?: unknown; inserted?: unknown };
  if (complete !== true || typeof inserted !== "number" || !Number.isInteger(inserted) || inserted < 0) return done;
  // The count alone says the refresh finished (design lead, FLOW-509).
  if (inserted === 0) return "אין תנועות חדשות";
  if (inserted === 1) return "תנועה חדשה אחת";
  return `${String(inserted)} תנועות חדשות`;
}

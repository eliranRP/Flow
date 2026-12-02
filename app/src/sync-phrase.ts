import { formatDayMonth } from "./ui/date-math";

function israelDayKey(at: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
}

/** The previous Israel calendar day. A 24-hour step that lands on today steps again. */
function previousIsraelDay(now: number): string {
  const today = israelDayKey(now);
  let probe = now - 24 * 60 * 60 * 1000;
  if (israelDayKey(probe) === today) probe -= 24 * 60 * 60 * 1000;
  return israelDayKey(probe);
}

/**
 * Today is a clock, yesterday names אתמול, and an older day is dd/mm (dd/mm/yyyy in another year),
 * as the investment card prints it (FLOW-356, DESIGN-RULES §3.5).
 */
function israelWhen(iso: string, now: number, lead: string): string | null {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const clock = israelClock(iso);
  const day = israelDayKey(at);
  if (clock == null) return null;
  if (day === israelDayKey(now)) return `${lead} ב-${clock}`;
  if (day === previousIsraelDay(now)) return `${lead} אתמול ב-${clock}`;
  return `${lead}\u00A0${formatDayMonth(day, new Date(now))}`;
}

/** Last-sync phrase in Israel time. Today is a clock, yesterday names אתמול, and an older day is dd/mm. */
export function israelSyncPhrase(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  return israelWhen(iso, now, "עודכן");
}

/** Last assistant use, with the same today / yesterday / dd/mm rules. */
export function israelUsePhrase(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  return israelWhen(iso, now, "שימוש אחרון");
}

/** Milliseconds until the Israel calendar day changes. At least one second. */
export function msUntilNextIsraelDay(now = Date.now()): number {
  const today = israelDayKey(now);
  let lo = now;
  let hi = now + 26 * 60 * 60 * 1000;
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (israelDayKey(mid) === today) lo = mid;
    else hi = mid;
  }
  return Math.max(1000, hi - now);
}

/** Israel clock, HH:MM. An unreadable time stays silent. */
export function israelClock(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jerusalem",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));
}


import { israelToday } from "./date-math";

/** The date מתאריך starts on: the 1st of January this year (Israel time). */
export function importFromDefault(now = new Date()): string {
  return `${israelToday(now).slice(0, 4)}-01-01`;
}

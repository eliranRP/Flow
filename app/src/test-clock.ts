import { afterEach, beforeEach, vi } from "vitest";

/**
 * FLOW-1378: a test whose invented figures are of one month (a sample's October 2026) reads "today" for what
 * it shows: a month outside the current year keeps its year, a date outside it shows the year. Left on the real
 * clock it passes only in the sample's own year. This pins `Date` (the timers stay real) to `iso` for each test
 * of the file that calls it, and gives the real clock back after each.
 */
export function pinDate(iso: string): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

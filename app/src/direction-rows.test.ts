import { describe, expect, it } from "vitest";
import { DIRECTION_PAGES_IN_FLIGHT, type DirectionPage, readDirectionRows } from "./direction-rows";

type Line = { id: number };

const PAGE = 200;
const CAP = 5000;

/** The lines of a direction, in the order the server numbers them. */
function direction(count: number): Line[] {
  return Array.from({ length: count }, (_, id) => ({ id }));
}

/**
 * The server's answer to get_breakdown_lines (no key, no project): a null limit takes the first 5,000 lines (FLOW-871,
 * FLOW-1211), a limit takes that many lines at the offset, at most 200; every answer names `has_more` and the direction's `count`.
 */
function serverAnswer(all: Line[], limit: number | null, offset: number): DirectionPage<Line> {
  const lim = limit === null ? CAP : Math.min(Math.max(limit, 1), PAGE);
  const off = limit === null ? 0 : Math.max(offset, 0);
  return { rows: all.slice(off, off + lim), has_more: all.length > off + lim, count: all.length };
}

/** A stubbed read: records each request and how many are in flight at once. */
function stubRead(all: Line[], answer: (limit: number | null, offset: number) => DirectionPage<Line> = (limit, offset) => serverAnswer(all, limit, offset)) {
  const requests: Array<[number | null, number]> = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const readPage = async (limit: number | null, offset: number): Promise<DirectionPage<Line>> => {
    requests.push([limit, offset]);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 0));
    inFlight -= 1;
    return answer(limit, offset);
  };
  return { readPage, requests, maxInFlight: () => maxInFlight };
}

describe("readDirectionRows (FLOW-1429)", () => {
  it("under the cap, one request: the whole direction in the first answer", async () => {
    for (const count of [0, 3, CAP]) {
      const all = direction(count);
      const stub = stubRead(all);
      expect(await readDirectionRows(stub.readPage, PAGE)).toEqual(all);
      expect(stub.requests).toEqual([[null, 0]]);
    }
  });

  it("5,001 lines: the 5,000 rows of the capped answer are kept, and one page is read from offset 5,000", async () => {
    const all = direction(CAP + 1);
    const stub = stubRead(all);
    expect(await readDirectionRows(stub.readPage, PAGE)).toEqual(all);
    expect(stub.requests).toEqual([
      [null, 0],
      [PAGE, CAP],
    ]);
  });

  it("a long direction: the pages from 5,000 use the first answer's count, and the rows are the full ordered list", async () => {
    const all = direction(12_345);
    const stub = stubRead(all);
    const rows = await readDirectionRows(stub.readPage, PAGE);
    expect(rows).toEqual(all);
    expect(rows.map((row) => row.id)).toEqual(all.map((_, index) => index));
    // The kept rows are not read again: no request starts before 5,000, and the pages tile 5,000..12,344 exactly.
    const pages = stub.requests.slice(1);
    expect(stub.requests[0]).toEqual([null, 0]);
    expect(pages.every(([limit]) => limit === PAGE)).toBe(true);
    expect(pages.map(([, offset]) => offset)).toEqual(Array.from({ length: 37 }, (_, index) => CAP + index * PAGE));
  });

  it("never has more page reads in flight than the bound", async () => {
    const stub = stubRead(direction(12_345));
    await readDirectionRows(stub.readPage, PAGE);
    expect(stub.maxInFlight()).toBeLessThanOrEqual(DIRECTION_PAGES_IN_FLIGHT);
    expect(stub.maxInFlight()).toBeGreaterThan(1);
  });

  it("an answer without a count is read page by page from where the kept rows end, one at a time", async () => {
    const all = direction(CAP + 450);
    const stub = stubRead(all, (limit, offset) => {
      const { count: _count, ...answer } = serverAnswer(all, limit, offset) as NonNullable<DirectionPage<Line>>;
      return answer;
    });
    expect(await readDirectionRows(stub.readPage, PAGE)).toEqual(all);
    expect(stub.requests).toEqual([
      [null, 0],
      [PAGE, CAP],
      [PAGE, CAP + PAGE],
      [PAGE, CAP + 2 * PAGE],
    ]);
    expect(stub.maxInFlight()).toBe(1);
  });
  it("joins the pages in page order when later pages finish first", async () => {
    const all = direction(CAP + 5 * PAGE + 17);
    const requests: number[] = [];
    // Each page waits longer the earlier it starts, so the last page finishes first.
    const readPage = async (limit: number | null, offset: number): Promise<DirectionPage<Line>> => {
      requests.push(offset);
      if (limit !== null) await new Promise((resolve) => setTimeout(resolve, (all.length - offset) / 20));
      return serverAnswer(all, limit, offset);
    };
    const rows = await readDirectionRows(readPage, PAGE);
    expect(rows).toEqual(all);
    expect(requests.length).toBe(7);
  });

  it("an answer without a count stops when a later page is missing", async () => {
    const all = direction(CAP + 10);
    let calls = 0;
    const readPage = (limit: number | null, offset: number): Promise<DirectionPage<Line>> => {
      calls += 1;
      if (calls > 2) return Promise.reject(new Error("paged past a missing answer"));
      if (calls === 1) {
        const page = serverAnswer(all, limit, offset);
        if (page == null) return Promise.resolve(null);
        const { count: _count, ...answer } = page;
        return Promise.resolve({ ...answer, has_more: true });
      }
      expect(offset).toBe(CAP);
      return Promise.resolve(null);
    };
    expect(await readDirectionRows(readPage, PAGE)).toEqual(all.slice(0, CAP));
    expect(calls).toBe(2);
  });

  it("fails the whole read when one page fails, rather than leaving a gap", async () => {
    const all = direction(CAP + 4 * PAGE);
    const failAt = CAP + 2 * PAGE;
    const readPage = async (limit: number | null, offset: number): Promise<DirectionPage<Line>> => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (limit !== null && offset === failAt) throw new Error("page refused");
      return serverAnswer(all, limit, offset);
    };
    await expect(readDirectionRows(readPage, PAGE)).rejects.toThrow("page refused");
  });
});

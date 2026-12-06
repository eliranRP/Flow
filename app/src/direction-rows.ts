/** A page of a no-key line read: its rows, `has_more` and (on current servers) the direction's `count`. */
export type DirectionPage<R> = { rows: R[]; has_more: boolean; count?: number } | null;

/** How many page reads run at once. Each page recomputes the whole direction on the server, so the bound stays small (FLOW-1429). */
export const DIRECTION_PAGES_IN_FLIGHT = 3;

/**
 * Every row of one direction, in the order the server numbers them. The first read has no limit, so the server answers
 * its cap (FLOW-871: 5,000 rows) with `has_more` and `count`. Those rows are the first rows in the order the pages use
 * (one numbering, one ORDER BY; see the PR), so they are kept and the rest is read from where they end, in pages of
 * `pageSize`, at most `DIRECTION_PAGES_IN_FLIGHT` at a time, and joined in page order. An answer without `count` (an older
 * server) is read page by page from where the kept rows end, one at a time.
 */
export async function readDirectionRows<R>(readPage: (limit: number | null, offset: number) => Promise<DirectionPage<R>>, pageSize: number): Promise<R[]> {
  const whole = await readPage(null, 0);
  if (whole?.has_more !== true) return whole?.rows ?? [];
  const rows: R[] = [...whole.rows];
  if (whole.count === undefined) {
    for (let offset = rows.length; ; offset += pageSize) {
      const page = await readPage(pageSize, offset);
      rows.push(...(page?.rows ?? []));
      if (page?.has_more !== true) return rows;
    }
  }
  const offsets: number[] = [];
  for (let offset = rows.length; offset < whole.count; offset += pageSize) offsets.push(offset);
  const pages = await inOrder(offsets, DIRECTION_PAGES_IN_FLIGHT, (offset) => readPage(pageSize, offset));
  for (const page of pages) rows.push(...(page?.rows ?? []));
  return rows;
}

/** Runs `run` on each item with at most `limit` calls in flight; the results come back in the items' order. A failure stops the rest. */
async function inOrder<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  let failed = false;
  const worker = async () => {
    let step = queue.next();
    while (!failed && !step.done) {
      const [index, item] = step.value;
      try {
        results[index] = await run(item);
      } catch (error) {
        failed = true;
        throw error;
      }
      step = queue.next();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

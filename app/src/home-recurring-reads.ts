import type { RecurringAmountChange, RecurringChange } from "@flow/shared";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { amountChangesQueryOptions } from "./amount-changes";
import { recurringChangesQueryOptions } from "./forecast";
import { loadReadSchemas } from "./load-read-schemas";
import { useHomePreview, type HomePreview } from "./preview";
import { readyClient } from "./ready-client";

/**
 * FLOW-1442: Home's two recurring-change lists (`recurring_changes`, the 20% changes, and `recurring_amount_changes`, the
 * smaller ones beyond them) are one answer of one read, `recurring_changes_both`, which runs the recurring charges once for
 * both instead of twice. The two keys stay as they were (`recurring-changes`, `recurring-amount-changes`): every other screen
 * that reads one list, and every invalidation, work on them unchanged. Home's boot (home-early-reads.ts) and Home's own hooks
 * give each key a queryFn that takes its half of the one answer. The two queryFns run in the same tick, so they share one
 * request (`flights`); a screen that reads one list alone still uses that list's own read.
 * A failed combined read (or an answer of another shape, such as before the read is deployed) falls back to the key's own read,
 * so Home never shows less than before.
 */
type Both = { changes: RecurringChange[]; amountChanges: RecurringAmountChange[] };

const flights = new WeakMap<QueryClient, Promise<Both>>();

async function readBoth(): Promise<Both> {
  const supabase = await readyClient();
  const { data, error } = await supabase.rpc("recurring_changes_both", {});
  if (error) throw error;
  const answer = data as { changes?: unknown; amount_changes?: unknown } | null;
  const schemas = await loadReadSchemas();
  return {
    changes: schemas.recurringChangesSchema.parse(answer?.changes),
    amountChanges: schemas.recurringAmountChangesSchema.parse(answer?.amount_changes),
  };
}

/** The one request both keys share while it is in flight. */
function sharedRead(client: QueryClient): Promise<Both> {
  let flight = flights.get(client);
  if (flight === undefined) {
    const own = readBoth().finally(() => {
      if (flights.get(client) === own) flights.delete(client);
    });
    flight = own;
    flights.set(client, flight);
  }
  return flight;
}

/** Both keys' options for Home: each key's half of the one read, its own read when that fails. */
export function homeRecurringQueryOptions(preview: HomePreview) {
  const changes = recurringChangesQueryOptions(preview);
  const amountChanges = amountChangesQueryOptions(preview);
  return {
    changes: {
      ...changes,
      queryFn: async ({ client }: { client: QueryClient }): Promise<RecurringChange[]> => {
        try {
          return (await sharedRead(client)).changes;
        } catch {
          return changes.queryFn();
        }
      },
    },
    amountChanges: {
      ...amountChanges,
      queryFn: async ({ client }: { client: QueryClient }): Promise<RecurringAmountChange[]> => {
        try {
          return (await sharedRead(client)).amountChanges;
        } catch {
          return amountChanges.queryFn();
        }
      },
    },
  };
}

/** Home's two lists, one request for both. A failed read hides the rows, as before. */
export function useHomeRecurringQueries() {
  const preview = useHomePreview();
  const options = homeRecurringQueryOptions(preview);
  return {
    changes: useQuery({ ...options.changes, enabled: preview === "off" }),
    amountChanges: useQuery({ ...options.amountChanges, enabled: preview === "off" }),
  };
}

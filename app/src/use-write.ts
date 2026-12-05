import { type MutationOptions, type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { BOOKS_CLOSED_MS, booksClosedNote, booksClosedSettingNote, MY_COMPANIES_KEY, VIEWER_NOTE } from "./company-role-cache";
import { invalidateKeys } from "./ledger-refetch";
import { useInvalidateBooks } from "./use-books";
import { useToast } from "./ui/toast";
import { topToast } from "./ui/top-toast";

export function assertNoError(result: { error: { message: string; code?: string } | null }): void {
  if (!result.error) return;
  const error = new Error(result.error.message);
  if (result.error.code) Object.assign(error, { code: result.error.code });
  throw error;
}

export type WriteFailure = string | {
  message: string;
  retry?: boolean;
  tone?: "bad" | "info";
  /** A shared-cost refusal offers לפיצול instead of a retry. */
  action?: string;
};

/** A database refusal is final. Retry is for a dropped connection or a server error. */
export function isTransientWriteError(error: Error): boolean {
  return /failed to fetch|networkerror|network request failed|load failed|timeout|econnreset|econnrefused|bad gateway|gateway|internal server error|\b500\b|\b502\b|\b503\b|\b504\b/i.test(error.message);
}

/**
 * The server refused because this user may not write the company shown (decision 0167). The books'
 * write RPCs say "no company" when the user only reads it: a viewer, or one the app still took for
 * an owner because it read the role before an invite made them a viewer.
 */
export function isReadOnlyRefusal(error: Error): boolean {
  return error.message.trim() === "no company";
}

/** FLOW-1166: the books' lock refuses a line dated on or before the closed date. Returns that date (ISO), or null. */
export function booksClosedThrough(error: Error): string | null {
  const match = /the books are closed through (\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?!\d)/.exec(error.message);
  return match?.[1] ?? null;
}

/**
 * The closed-books sentence for a refusal, or null for any other error. A setting that would move a
 * closed figure (FLOW-1170) is refused with the line's words and `: this setting changes them`.
 */
export function booksClosedMessage(error: Error): string | null {
  const closedThrough = booksClosedThrough(error);
  if (closedThrough == null) return null;
  return error.message.includes(`${closedThrough}: this setting changes them`) ? booksClosedSettingNote(closedThrough) : booksClosedNote(closedThrough);
}

/** Any refusal of this user's role. The screen's own copy still words a "forbidden". */
function isRoleRefusal(error: Error): boolean {
  return isReadOnlyRefusal(error) || (error as Error & { code?: unknown }).code === "42501" || error.message.trim() === "forbidden";
}

function failureMessage(failure: WriteFailure): string {
  return typeof failure === "string" ? failure : failure.message;
}

function failureRetries(failure: WriteFailure, error: Error): boolean {
  if (typeof failure !== "string" && failure.retry != null) return failure.retry;
  return isTransientWriteError(error);
}

/** FLOW-1250: `keys` cover a query when its key starts with one of them, as useInvalidateBooks matches (`[key]` by prefix). */
function isCoveredBy(key: QueryKey, keys: readonly string[]): boolean {
  return keys.includes(key[0] as string);
}

/** A query the write changed, with the value it held before, so a failure can put it back. */
type Snapshot = { key: QueryKey; before: unknown };

/** What a write's tap changed: the snapshots `optimistic` took, and the undo of `apply` (FLOW-1214). */
type WriteContext = { snapshots: Snapshot[]; undo?: () => void };

/**
 * A write that checks the PostgREST error and toasts a retry for a transient failure. It stays busy
 * until the server answers, unless `optimistic` draws its result at once (decision 0180).
 */
export function useWrite<T = void>(options: {
  run: (payload: T) => Promise<void>;
  keys: readonly string[];
  /**
   * FLOW-1428: the write changes nothing but what `keys` name (a flag one screen shows), so only those reads are refetched and the rest of
   * the cache is not marked stale (the next Home or Projects visit is not a cold boot). Without it, every cached read is marked stale.
   */
  scoped?: boolean;
  /** A function reads the toast after the write, so it can say what the write returned. */
  success?: string | (() => string);
  failure: string | ((error: Error) => WriteFailure);
  onSuccess?: (payload: T) => void;
  /** Runs on every failure, a toast retry's included, before the toast. */
  onError?: (error: Error, payload: T) => void;
  /** Where לפיצול goes when the database refuses one project on a shared cost. */
  onSplit?: () => void;
  /** Runs before a retry, while the toast action is still focused. */
  retryFocus?: () => void;
  /** An error that needs no toast, because the screen already shows the state. */
  silent?: (error: Error) => boolean;
  /** Where this write's toasts sit. לאישור keeps them under its header (decision 0212). */
  place?: "page" | "top";
  /** A retryable failure's toast stays until it is acted on or dismissed (לאישור's approve, decision 0212). */
  persistFailure?: boolean;
  /** The queries the write changes and each one's value after it. The tap shows it at once; a failure restores it. */
  optimistic?: (payload: T) => Array<{ key: QueryKey; update: (old: unknown) => unknown }>;
  /** FLOW-1214: changes what the tap shows without refetching anything; the function it returns undoes that change when the write fails. */
  apply?: (payload: T) => () => void;
  /** Writes in one scope run one after another, in the order tapped (a finish, then its ביטול). */
  scope?: string;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const invalidateAll = useInvalidateBooks();
  const invalidate = (keys: readonly string[]) => (options.scoped === true ? invalidateKeys(client, keys) : invalidateAll(keys));
  const retry = useRef<(payload: T) => void>(() => undefined);
  const retryToast = useRef<number | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const mutationOptions: MutationOptions<void, Error, T, WriteContext> = {
    ...(options.scope == null ? {} : { scope: { id: options.scope } }),
    mutationFn: (payload: T) => options.run(payload),
    onMutate: async (payload) => {
      const id = retryToast.current;
      if (id != null) {
        retryToast.current = null;
        toast.dismiss(id);
      }
      const undo = options.apply?.(payload);
      if (!options.optimistic) return { snapshots: [], undo };
      const updates = options.optimistic(payload);
      await Promise.all(updates.map(({ key }) => client.cancelQueries({ queryKey: key })));
      const snapshots = updates.map(({ key, update }) => {
        const before = client.getQueryData(key);
        client.setQueryData(key, update);
        return { key, before };
      });
      return { snapshots, undo };
    },
    onSuccess: async (_data, payload, context) => {
      // The context is absent when onMutate threw; a write with no optimistic step then has no snapshots to refresh.
      const snapshots = (context as WriteContext | undefined)?.snapshots ?? [];
      if (options.optimistic) {
        // The tapped result is already drawn; the refresh only corrects it, so it runs behind the toast.
        void invalidate(options.keys);
        // FLOW-1250: a snapshot under one of `keys` is refetched by the line above; only the others need their own.
        for (const { key } of snapshots) if (!isCoveredBy(key, options.keys)) void client.invalidateQueries({ queryKey: key });
      } else {
        await invalidate(options.keys);
      }
      const success = typeof options.success === "function" ? options.success() : options.success;
      // Under the header a note stays 4s (decision 0222); elsewhere a confirmation keeps its 3s.
      if (success) toast.show(options.place === "top" ? topToast({ message: success }) : { message: success, ...(options.place ? { place: options.place } : {}) });
      options.onSuccess?.(payload);
    },
    onError: (error, payload, context) => {
      const failure = error instanceof Error ? error : new Error("failed");
      context?.undo?.();
      for (const { key, before } of context?.snapshots ?? []) {
        client.setQueryData(key, before);
        void client.invalidateQueries({ queryKey: key });
      }
      options.onError?.(failure, payload);
      // Read the role again, so the screen drops the controls this user cannot use.
      if (isRoleRefusal(failure)) void client.invalidateQueries({ queryKey: [MY_COMPANIES_KEY] });
      if (options.silent?.(failure) === true) return;
      if (isReadOnlyRefusal(failure)) {
        toast.show({ ...(options.place ? { place: options.place } : {}), tone: "info", message: VIEWER_NOTE });
        return;
      }
      const closedNote = booksClosedMessage(failure);
      if (closedNote != null) {
        // The lock gives the same answer for every write, so the write's own copy and retry do not apply.
        toast.show({ ...(options.place ? { place: options.place } : {}), tone: "info", durationMs: BOOKS_CLOSED_MS, message: closedNote });
        return;
      }
      const reported = typeof options.failure === "function" ? options.failure(failure) : options.failure;
      const retryable = failureRetries(reported, failure);
      const tone = typeof reported === "string" ? "bad" : (reported.tone ?? "bad");
      const split = typeof reported !== "string" && reported.action != null && options.onSplit != null;
      const id = toast.show({
        ...(options.place ? { place: options.place } : {}),
        // Only a failure that offers ניסיון חוזר stays; a notice with nothing to do keeps its time.
        ...(options.persistFailure === true && retryable && !split ? { persist: true } : {}),
        tone,
        message: failureMessage(reported),
        ...(split
          ? { action: reported.action, onAction: () => { options.onSplit?.(); } }
          : retryable
            ? { action: "ניסיון חוזר", onAction: () => { retry.current(payload); } }
            : {}),
      });
      if (retryable && !split) retryToast.current = id;
    },
  };
  const mutation = useMutation(mutationOptions);
  retry.current = (payload) => {
    // After unmount, isPending is the last render's value and can be stale, so only a mounted screen checks it.
    if (mounted.current && mutation.isPending) return;
    options.retryFocus?.();
    mutation.mutate(payload);
  };
  return mutation;
}

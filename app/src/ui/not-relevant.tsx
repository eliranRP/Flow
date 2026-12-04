import { useCallback, useState } from "react";
import { Button } from "./button";
import { useToast } from "./toast";

// FLOW-1419 (decision 0279): an attention card with no natural fix (a renovation's ARV the owner will not set, a project
// with no budget) can be marked "לא רלוונטי" on its item's screen; the card then leaves for good. A mark is kept on this
// device, per item, as the old per-item hide was (decision 0256): `flow.not-relevant.<scope>` holds the marked items,
// e.g. `flow.not-relevant.project:p1` = ["arv", "budget"]. Every read and write is in try/catch: with storage blocked,
// the mark holds for the visit only.

const PREFIX = "flow.not-relevant.";

/** How long the "סומן כלא רלוונטי" toast offers ביטול (the old hide toast's 4 seconds, FLOW-1094). */
export const NOT_RELEVANT_UNDO_MS = 4000;

export function readNotRelevant(scope: string): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(PREFIX + scope) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

/** Marks or unmarks one item, on top of what storage holds now, and returns the new set. */
export function writeNotRelevant(scope: string, item: string, marked: boolean): ReadonlySet<string> {
  const next = new Set(readNotRelevant(scope));
  if (marked) next.add(item);
  else next.delete(item);
  try {
    if (next.size === 0) window.localStorage.removeItem(PREFIX + scope);
    else window.localStorage.setItem(PREFIX + scope, JSON.stringify([...next]));
  } catch {
    // Storage blocked: the mark holds for this visit only.
  }
  return next;
}

/**
 * The items marked לא רלוונטי under `scope`. `mark` shows a toast whose ביטול takes the mark back (it works after the
 * page is left too); `unmark` is the item screen's own way back.
 */
export function useNotRelevant(scope: string): {
  marked: ReadonlySet<string>;
  mark: (item: string) => void;
  unmark: (item: string) => void;
} {
  const [state, setState] = useState(() => ({ scope, marked: readNotRelevant(scope) }));
  const toast = useToast();
  let marked = state.marked;
  if (state.scope !== scope) {
    marked = readNotRelevant(scope);
    setState({ scope, marked });
  }
  const write = useCallback((item: string, on: boolean) => {
    const next = writeNotRelevant(scope, item, on);
    setState((current) => (current.scope === scope ? { scope, marked: next } : current));
  }, [scope]);
  const unmark = useCallback((item: string) => { write(item, false); }, [write]);
  const mark = useCallback((item: string) => {
    write(item, true);
    toast.show({ message: "סומן כלא רלוונטי", action: "ביטול", durationMs: NOT_RELEVANT_UNDO_MS, onAction: () => { write(item, false); } });
  }, [toast, write]);
  return { marked, mark, unmark };
}

/**
 * The quiet "לא רלוונטי" action at the spot an attention card opens. Once marked, the same row reads as the state
 * ("<subject> · לא רלוונטי") with ביטול. Never a filled button (clean-and-lean § 1).
 */
export function NotRelevantRow({ marked, subject, onMark, onUnmark, disabled = false }: {
  marked: boolean;
  /** What is not relevant, for the marked line: "ARV", "תקציב". */
  subject: string;
  onMark: () => void;
  onUnmark: () => void;
  disabled?: boolean;
}) {
  if (!marked) {
    return (
      <div className="ui-not-relevant">
        <Button variant="link" quiet disabled={disabled} onClick={onMark}>לא רלוונטי</Button>
      </div>
    );
  }
  return (
    <div className="ui-not-relevant">
      <span className="ui-not-relevant-state t-meta">{`${subject} · לא רלוונטי`}</span>
      <Button variant="link" quiet disabled={disabled} onClick={onUnmark}>ביטול</Button>
    </div>
  );
}

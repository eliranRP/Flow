import type { ProjectDetail } from "@flow/shared";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { getSupabase } from "../lib/supabase";
import { useHomePreview } from "../preview";
import { assertNoError, useWrite } from "../use-write";
import { Button } from "./button";
import { useToast } from "./toast";

// FLOW-1419 (decision 0279): an attention card with no natural fix (a renovation's ARV the owner will not set) can be
// marked "לא רלוונטי" on its item's screen; the card then leaves for good. FLOW-1422 (decision 0280): the mark is
// kept on the server, per project and kind (projects.not_relevant, which get_project answers), so every device and
// member sees it. The members who may edit the project write it (set_project_not_relevant).

/**
 * The kinds a project can mark: its ARV. The server also keeps "budget" (FLOW-1422), which the app no longer offers since
 * the no-budget card left the project page (FLOW-1434).
 */
export type NotRelevantKind = "arv";

/** How long the "סומן כלא רלוונטי" toast offers ביטול (the old hide toast's 4 seconds, FLOW-1094). */
export const NOT_RELEVANT_UNDO_MS = 4000;

/** The kinds the server answers after a write (`not_relevant`), or null when the answer has none. */
function markedKinds(data: unknown): string[] | null {
  const kinds = typeof data === "object" && data !== null ? (data as { not_relevant?: unknown }).not_relevant : undefined;
  return Array.isArray(kinds) && kinds.every((kind) => typeof kind === "string") ? kinds : null;
}

/**
 * FLOW-1428: puts the server's answer into every cached get_project of the project (one per period; its key has five parts,
 * use-books.ts projectQueryOptions), so no project or returns read is sent for a flag that changes no figure. The app's query
 * client still marks every cached read stale after any write (query-client.ts), as for every other write. A get_project read
 * in flight began before the write, so it may hold old figures or old marks. One that already has data is restarted (TanStack
 * cancels it and sends a new read, so the old answer is dropped; the screen keeps what it shows until the new one lands). A first
 * read with no data (a new period behind keepPreviousData) is joined, not restarted, as on main, so it can land with the marks from
 * before the write. An answer with no marks (an older server) refetches the project's reads instead.
 */
async function applyMarks(client: QueryClient, preview: string, projectId: string, data: unknown): Promise<void> {
  const queryKey = ["project", preview, projectId];
  const predicate = (query: { queryKey: readonly unknown[] }) => query.queryKey.length === 5;
  const kinds = markedKinds(data);
  if (kinds == null) {
    await client.invalidateQueries({ queryKey, predicate });
    return;
  }
  for (const [key] of client.getQueriesData<ProjectDetail>({ queryKey, predicate })) {
    client.setQueryData<ProjectDetail | null | undefined>(key, (old) => (old == null ? old : { ...old, not_relevant: kinds }));
  }
  await client.invalidateQueries({ queryKey, predicate: (query) => predicate(query) && query.state.fetchStatus === "fetching", refetchType: "all" });
}

type Change = { kind: NotRelevantKind; on: boolean };
/** What a tap drew over the read, per kind, until the read agrees (after the write's refetch). */
type Drawn = Partial<Record<NotRelevantKind, boolean>>;

/**
 * The project's kinds marked לא רלוונטי. `saved` is the project read's `not_relevant`; a tap shows at once (decision
 * 0180) and the write runs behind it; a failure takes the tap back and toasts. `mark` shows a toast whose ביטול takes the
 * mark back (it works after the page is left too); `unmark` is the item screen's own way back. `local` (a sample page:
 * stories, a preview) keeps the tap on the page and writes nothing.
 */
export function useNotRelevant(projectId: string, saved: readonly string[] | undefined, local = false): {
  marked: ReadonlySet<string>;
  mark: (kind: NotRelevantKind) => void;
  unmark: (kind: NotRelevantKind) => void;
} {
  const [drawn, setDrawn] = useState<{ projectId: string; kinds: Drawn }>(() => ({ projectId, kinds: {} }));
  const toast = useToast();
  const client = useQueryClient();
  const preview = useHomePreview();
  let kinds = drawn.kinds;
  if (drawn.projectId !== projectId) {
    kinds = {};
    setDrawn({ projectId, kinds });
  }
  /** Drops what a tap drew for `kind` while it still shows `on`, so the read shows again. */
  const settle = useCallback((kind: NotRelevantKind, on: boolean) => {
    setDrawn((current) => {
      if (current.projectId !== projectId || current.kinds[kind] !== on) return current;
      const { [kind]: _dropped, ...rest } = current.kinds;
      return { projectId, kinds: rest };
    });
  }, [projectId]);
  const write = useWrite<Change>({
    // `run` puts the answer into the project reads (and reads one in flight again), so no key is refetched here.
    keys: [],
    // A mark and its ביטול go to the server in the order tapped.
    scope: `not-relevant:${projectId}`,
    failure: "לא הצלחנו לשמור.",
    run: async ({ kind, on }) => {
      if (local) return;
      const supabase = getSupabase();
      if (!supabase || projectId === "") throw new Error("supabase");
      const answer = await supabase.rpc("set_project_not_relevant", { p_project_id: projectId, p_kind: kind, p_marked: on });
      assertNoError(answer);
      await applyMarks(client, preview, projectId, answer.data);
    },
    apply: ({ kind, on }) => {
      setDrawn((current) => (current.projectId === projectId ? { projectId, kinds: { ...current.kinds, [kind]: on } } : current));
      return () => { settle(kind, on); };
    },
    // The project reads hold the write now (applyMarks).
    onSuccess: ({ kind, on }) => { if (!local) settle(kind, on); },
  });
  const marked = new Set(saved ?? []);
  for (const [kind, on] of Object.entries(kinds)) {
    if (on) marked.add(kind);
    else marked.delete(kind);
  }
  const { mutate } = write;
  const unmark = useCallback((kind: NotRelevantKind) => { mutate({ kind, on: false }); }, [mutate]);
  const mark = useCallback((kind: NotRelevantKind) => {
    mutate({ kind, on: true });
    toast.show({ message: "סומן כלא רלוונטי", action: "ביטול", durationMs: NOT_RELEVANT_UNDO_MS, onAction: () => { mutate({ kind, on: false }); } });
  }, [mutate, toast]);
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

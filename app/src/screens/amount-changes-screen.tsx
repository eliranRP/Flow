import "../ui/lazy.css";
import type { RecurringAmountChange } from "@flow/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AMOUNT_CHANGES_KEY, amountChangeView, runAmountUpdate, undoAmountUpdate, useAmountChangesQuery, type AmountUndo } from "../amount-changes";
import { RECURRING_KEYS } from "../pace-write";
import { previewFails, useHomePreview, usePreviewSearch } from "../preview";
import { dismissRecurringAlert, liveRpcClient, restoreRecurringAlert } from "../recurring-actions";
import { chargeHref } from "../recurring-charge";
import { PageLoadFailed, useOnline } from "../ui/band-states";
import { BackButton } from "../ui/back";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { FocusTitle } from "../ui/focus-title";
import { RepeatIcon, TrendDownIcon, TrendUpIcon } from "../ui/icons";
import { ListRow } from "../ui/list-row";
import { ChangedChargesSkeleton } from "../ui/screen-skeletons";
import { useToast } from "../ui/toast";
import { topToast } from "../ui/top-toast";
import { useHoldWrites } from "../use-is-viewer";
import "../ui/css/39-recurring.css";

const NO_CHANGES: readonly RecurringAmountChange[] = [];

/** The reads a write moves: the recurring ones, this list, and the loans' (an escrow change). */
const REFRESH_KEYS = [...RECURRING_KEYS, AMOUNT_CHANGES_KEY, "loans"];

/**
 * FLOW-1437 (decision 0283): סכומים שהשתנו, Home's "הסכום של X השתנה" (or "N סכומים קבועים השתנו") opened: each
 * recurring payment this month off its usual amount (`recurring_amount_changes`), its amount, the usual one and the
 * difference, and for a loan payment the part that explains it. Three answers, each with ביטול:
 * - עדכון מהחודש: a loan payment whose escrow moved dates the new escrow on the loan from the month's 1st (the charge
 *   then expects the schedule's payment, FLOW-1439); any other takes this month's amount as its usual one.
 * - חד-פעמי and התעלמות: the alert is set aside (`dismiss_recurring_alert('change', payment)`, as the 20% change's X);
 *   next month is measured against the usual amount again.
 */
export function AmountChangesScreen({ sample }: { sample?: readonly RecurringAmountChange[] } = {}) {
  const preview = useHomePreview();
  const live = sample == null && preview === "off";
  const query = useAmountChangesQuery(live);
  const search = usePreviewSearch();
  const online = useOnline();
  const client = useQueryClient();
  const toast = useToast();
  const holdWrites = useHoldWrites();
  // The changes answered on this visit: they leave at once; a failed write brings them back.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const data = sample ?? (live ? query.data : preview === "loading" ? undefined : NO_CHANGES);

  const head = (
    <header className="ui-recurring-head">
      <BackButton fallback={`/${search}`} text="בית" />
      <FocusTitle className="t-title">סכומים שהשתנו</FocusTitle>
      <p className="ui-recurring-sub t-meta">החודש, מול הסכום הרגיל</p>
    </header>
  );
  if ((live && query.isError && query.data == null) || previewFails(preview)) {
    return (
      <div className="ui-recurring">
        <div className="ui-recurring-body">
          {head}
          <PageLoadFailed title="הסכומים לא נטענו" offline={!online} onRetry={() => void query.refetch()} />
        </div>
      </div>
    );
  }
  if (data == null) {
    return (
      <div className="ui-recurring">
        <div className="ui-recurring-body">
          {head}
          <ChangedChargesSkeleton />
        </div>
      </div>
    );
  }

  const refresh = () => {
    for (const key of REFRESH_KEYS) void client.invalidateQueries({ queryKey: [key] });
  };
  const failure = () => toast.show(topToast({ message: "לא הצלחנו לעדכן את השורה." }));
  const mark = (id: string, on: boolean) => {
    setAnswered((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  /** One answer: the row leaves, the write runs, and the toast offers ביטול; a failed write brings the row back. */
  async function answer(id: string, write: () => Promise<() => Promise<void>>, message: string) {
    mark(id, true);
    setBusy(id);
    let undo: () => Promise<void>;
    try {
      undo = live ? await write() : () => Promise.resolve();
    } catch {
      mark(id, false);
      failure();
      return;
    } finally {
      setBusy(null);
    }
    if (live) refresh();
    toast.show(topToast({
      message,
      action: "ביטול",
      onAction: () => {
        void (async () => {
          try {
            await undo();
          } catch {
            failure();
            return;
          }
          mark(id, false);
          if (live) refresh();
        })();
      },
    }));
  }

  const setAside = (row: RecurringAmountChange) => async () => {
    await dismissRecurringAlert(liveRpcClient(), row.transaction_id, "change");
    return () => restoreRecurringAlert(liveRpcClient(), row.transaction_id, "change");
  };

  const rows = data.filter((row) => !answered.has(row.transaction_id)).map((row) => ({ row, view: amountChangeView(row) }));
  return (
    <div className="ui-recurring">
      <div className="ui-recurring-body">
        {head}
        {rows.length === 0 ? (
          <EmptyState icon={<RepeatIcon />} title="אין שינויים" body="כל החיובים הקבועים שהגיעו החודש בסכום הרגיל שלהם." />
        ) : (
          <section className="ui-changes" aria-labelledby="amounts-count">
            <h2 id="amounts-count" className="ui-changes-head t-section">{rows.length === 1 ? "סכום אחד לבדיקה" : `${String(rows.length)} סכומים לבדיקה`}</h2>
            <ul className="ui-changes-list" aria-live="polite">
              {rows.map(({ row, view }) => (
                <li key={view.id} className="ui-changes-item ui-amount-item">
                  <ListRow
                    layout="flat"
                    variant="project"
                    icon={view.up ? <TrendUpIcon size={24} stroke={1.9} /> : <TrendDownIcon size={24} stroke={1.9} />}
                    title={view.title}
                    hint={<>צפוי <bdi dir="ltr">{view.usual}</bdi> · <bdi dir="ltr">{view.difference}</bdi>{view.explained == null ? null : <> · {view.explained}</>}</>}
                    agorot={row.amount_minor < 0n ? -row.amount_minor : row.amount_minor}
                    currency={row.currency}
                    href={chargeHref(row.direction, row.party_id, search, row.project_id)}
                  />
                  {holdWrites ? null : (
                    <div className="ui-amount-actions" role="group" aria-label={`תשובה: ${view.title}`}>
                      <Button
                        variant="primary"
                        busy={busy === view.id}
                        onClick={() => void answer(view.id, async () => {
                          const undo: AmountUndo = await runAmountUpdate(liveRpcClient(), view.update);
                          return () => undoAmountUpdate(liveRpcClient(), undo);
                        }, view.update.kind === "escrow" ? `מסים וביטוח עודכנו מהחודש: ${row.party_name}` : `הסכום הרגיל עודכן: ${row.party_name}`)}
                      >
                        עדכון מהחודש
                      </Button>
                      <Button variant="secondary" onClick={() => void answer(view.id, setAside(row), `נשאר חד-פעמי: ${row.party_name}`)}>
                        חד-פעמי
                      </Button>
                      <Button variant="link" onClick={() => void answer(view.id, setAside(row), `הוסתר: ${row.party_name}`)}>
                        התעלמות
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {rows.length === 0 ? null : (
          <p className="ui-changes-note t-caption">עדכון מהחודש קובע את הסכום הרגיל מהחודש. חד-פעמי משאיר אותו כפי שהוא: בחודש הבא החיוב יימדד שוב מול הסכום הרגיל.</p>
        )}
      </div>
    </div>
  );
}

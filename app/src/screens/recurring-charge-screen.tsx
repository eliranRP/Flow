import "../ui/lazy.css";
import type { MissingBill, PaymentRecurring, PartyCharges, RecurringChange, RecurringPace } from "@flow/shared";
import { formatAmountText } from "@flow/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RECURRING_KEYS, runPaceChange, type ClearedEnd, type PaceWrite } from "../pace-write";
import { useHomePreview, usePreviewSearch } from "../preview";
import { useHoldWrites } from "../use-is-viewer";
import { dismissRecurringAlert, answerRecurringMatch, liveRpcClient, restoreRecurringAlert, type AlertKind } from "../recurring-actions";
import { type ChargePageData, useChargePageData } from "../recurring-charge-data";
import { amountOf, askText, bannerText, changeLine, chargeAlert, dayMonth, endedText, ignoredText, metaOf, monthsThrough, statusOf } from "../recurring-charge";
import { chargeKey, type ScheduleRow } from "../recurring-schedule";
import { israelToday } from "../ui/date-math";
import { Button } from "../ui/button";
import { ChoiceSheet } from "../ui/choice-sheet";
import { EmptyState } from "../ui/empty-state";
import { BandOfflineLine, PageLoadFailed, useOnline } from "../ui/band-states";
import { DetailSkeleton } from "../ui/screen-skeletons";
import { DelayedSkeleton, Skeleton } from "../ui/skeleton";
import { paceSheetCopy, paceToast, withClearedEnd, type PaceChoice } from "../ui/pace";
import { PartyChargesHistory, PartyChargesSheet } from "../ui/related-charges";
import { ChargeBanner, ChargeCard, ChargeHead, ChargeIgnored, RecurringRow } from "../ui/recurring-charge-parts";
import { RecurringAskBox, RecurringMatchBox } from "../ui/recurring-match-box";
import { useToast } from "../ui/toast";
import { useWrite } from "../use-write";
import { saveFlow } from "../save-flow";
import { useMachine } from "../use-machine";
import { useChargePick, type ChargePickChoice } from "./recurring-charge-pick";
import { ChargeUsualAmount } from "./recurring-usual-amount";
import { ChargeSkipMonth } from "./recurring-skip-month";
import { ChargeEndDate } from "./recurring-end-date";
import { BackButton } from "../ui/back";
import { CompactBar } from "../ui/compact-bar";
import { DETAIL_BAR, useScrolledPast } from "../ui/screen-header";
import { useBlockedPreview } from "./screen-shared";
import { topToast } from "../ui/top-toast";

/** A dev fixture's party: the schedule row and the reads the page would make, as the server returns them. */
export type ChargeSample = {
  row: ScheduleRow;
  /** The party is split into charges by project (decision 0185). */
  split?: boolean;
  bills?: MissingBill[];
  changes?: RecurringChange[];
  lineId: string | null;
  charges: PartyCharges | null;
  /** FLOW-1139: the charges are still being read (the history's skeleton). */
  chargesLoading?: boolean;
  recurring: PaymentRecurring | null;
  /** Offline: the moment the page's figures are from. */
  offlineSince?: number;
  /** The pickers' choices (FLOW-963), in place of the company's projects and categories. */
  picks?: { projects: ChargePickChoice[]; categories: ChargePickChoice[] };
};

/** What a pace pick changes here: the choice, and the state before it. The undo writes it back. */
type PaceChange = PaceWrite & { undo: boolean; close?: () => void; /** The toast after it, when not the pace sheet's own. */ toast?: string };

/**
 * FLOW-447c: the charge page (קבועים › one party), opened from a row of the list. Its own writes are
 * the list's (ignore, restore) and the match answer, plus the pace sheet; a dev sample keeps them local.
 */
export function RecurringChargeScreen({ sample, openSheet, now = new Date() }: { sample?: ChargeSample; openSheet?: "pace" | "all" | "amount" | "end"; now?: Date } = {}) {
  const params = useParams();
  const [query] = useSearchParams();
  const direction = sample == null ? params.direction : sample.row.direction;
  const partyId = sample == null ? params.partyId : sample.row.party_id;
  const valid = direction === "income" || direction === "expense";
  const live = useChargePageData(valid ? direction : "expense", partyId ?? "", sample == null && valid, query.get("project"));
  const preview = useHomePreview();
  const today = israelToday(now);
  if (sample == null && !valid) return <ChargeMissing />;
  const data: ChargePageData = sample == null ? live : { status: "ready", ...sample, split: sample.split ?? false, bills: sample.bills, changes: sample.changes };
  if (data.status === "loading") {
    return (
      <div className="ui-charge-page">
        <div className="ui-charge-body">
          <ChargeBack />
          {/* FLOW-1139: the page's own shape (the Detail pattern), not list rows. */}
          <DelayedSkeleton offline>
            <DetailSkeleton />
          </DelayedSkeleton>
        </div>
      </div>
    );
  }
  if (data.status === "error") return <ChargeError />;
  if (data.status === "missing" || preview !== "off") return <ChargeMissing />;
  return <ChargeBody key={chargeKey(data.row)} data={data} live={sample == null} today={today} openSheet={openSheet} />;
}

/**
 * FLOW-1048 (V3-Charge, the Detail pattern): the page's own Back, "‹ קבועים", above the status line. Toasts hang
 * under it (decision 0215); once the head scrolls away the 56px detail bar takes over.
 */
function ChargeBack() {
  const search = usePreviewSearch();
  return (
    <div className="ui-charge-back" data-toast-ceiling="">
      <BackButton fallback={`/recurring${search}`} text="קבועים" />
    </div>
  );
}

const HISTORY_BARS = [44, 62, 50, 70, 56, 80] as const;

/**
 * FLOW-1139: the charge's history while its charges load, in its shape: the head, six month bars and three rows.
 * It holds the place the history takes, so it does not push the page when it arrives.
 */
function ChargeHistorySkeleton() {
  return (
    <div className="ui-charges-history ui-charge-history-skel" aria-hidden="true">
      <Skeleton className="ui-charge-history-skel-head" />
      <span className="ui-charge-history-skel-bars">
        {HISTORY_BARS.map((height) => (
          <span key={height} className="ui-skeleton-bar ui-charge-history-skel-bar" style={{ blockSize: `${String(height)}%` }} />
        ))}
      </span>
      {[0, 1, 2].map((row) => (
        <span key={row} className="ui-charge-history-skel-row">
          <Skeleton width="sm" />
          <Skeleton width="sm" />
        </span>
      ))}
    </div>
  );
}

/** The schedule did not load: what happened, the retry and the way to help (FLOW-963). */
export function ChargeError() {
  const client = useQueryClient();
  const online = useOnline();
  return (
    <div className="ui-charge-page">
      <div className="ui-charge-body">
        <ChargeBack />
        <PageLoadFailed title="הקבועים לא נטענו" offline={!online} onRetry={() => void client.invalidateQueries({ queryKey: ["recurring-schedule"] })} />
      </div>
    </div>
  );
}

/** The party is not a recurring row (it was marked not recurring, or the id is wrong). */
export function ChargeMissing() {
  const search = usePreviewSearch();
  return (
    <div className="ui-charge-page">
      <div className="ui-charge-body">
        <ChargeBack />
        <EmptyState title="החיוב לא נמצא" body="אולי סימנתם אותו כלא קבוע, או שהקישור ישן." action={<Button full to={`/recurring${search}`}>לקבועים</Button>} />
      </div>
    </div>
  );
}

function ChargeBody({
  data,
  live,
  today,
  openSheet,
}: {
  data: Extract<ChargePageData, { status: "ready" }>;
  live: boolean;
  today: string;
  openSheet?: "pace" | "all" | "amount" | "end";
}) {
  const { row, lineId, charges, recurring } = data;
  const search = usePreviewSearch();
  const toast = useToast();
  const client = useQueryClient();
  const navigate = useNavigate();
  const blocked = useBlockedPreview();
  // A viewer (or a role still unknown) reads the page: no match answer and no pace sheet; ignore stays, as the server allows it.
  const holdWrites = useHoldWrites();
  const online = useOnline();
  // Offline, the figures on screen are from the last read (FLOW-963).
  const offlineSince = live ? (online ? undefined : data.updatedAt || undefined) : data.offlineSince;
  const income = row.direction === "income";
  const currency = row.currency;
  const thisMonth = today.slice(0, 7);
  // Local answers: an ignore, a match answer and a pace change show at once; a failure takes them back.
  // An ignore and a match answer hold only until the read has them (FLOW-1164), so a later change on
  // the server is not hidden; each is kept with the alert it answered.
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [ignoredLocal, setIgnoredLocal] = useState<{ key: string; ignored: boolean } | null>(null);
  const [matchLocal, setMatchLocal] = useState<{ key: string; answer: "same" | "never" } | null>(null);
  // "Not this one" picks the ask's hint after the read has dropped the suggestion too.
  const [saidNever, setSaidNever] = useState<string | null>(null);
  // The alert's writes (ignore, restore, the match answer): one at a time. While one runs the alert's
  // controls are disabled; a toast's ביטול, which cannot be, waits and runs once when it settles.
  const alertWrite = useMachine(saveFlow);
  const alertBusy = alertWrite.state === "saving";
  const afterAlertWrite = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (alertBusy) return;
    const next = afterAlertWrite.current;
    afterAlertWrite.current = null;
    next?.();
  }, [alertBusy]);
  const [paceLocal, setPaceLocal] = useState<{ recurring: boolean; pace: RecurringPace } | null>(null);
  const [paceOpen, setPaceOpen] = useState(openSheet === "pace");
  const [allOpen, setAllOpen] = useState(openSheet === "all");
  const [saving, setSaving] = useState<PaceChoice | null>(null);
  const paceRow = useRef<HTMLButtonElement>(null);
  const allRef = useRef<HTMLButtonElement>(null);
  // FLOW-865: the end date the last write's switch cleared, which its ביטול puts back.
  const cleared = useRef<ClearedEnd | null>(null);
  // A not-recurring pick leaves the page once its sheet has closed: a navigate during the close would
  // sit under the sheet's own history entry, and Back would return to the page.
  const leaving = useRef(false);
  useEffect(() => {
    if (!paceOpen && leaving.current) {
      leaving.current = false;
      void navigate("/recurring");
    }
  }, [paceOpen, navigate]);

  const arrivedOn = row.state === "arrived" ? charges?.charges[0]?.doc_date ?? null : null;
  const status = statusOf(row, today);
  const amount = amountOf(row);
  const alert = chargeAlert(row, data.bills, data.changes, lineId, data.split);
  const alertKey = alert?.key ?? "";
  const ignoredHere = ignoredLocal?.key === alertKey ? ignoredLocal.ignored : null;
  const matchHere = matchLocal?.key === alertKey ? matchLocal.answer : null;
  const ignored = alert != null && (ignoredHere ?? !alert.active);
  const readSuggestion = alert?.kind === "missing" ? alert.suggestion ?? null : null;
  const suggestion = ignored ? null : readSuggestion;
  const showMatch = suggestion != null && matchHere == null && !holdWrites;
  // A late bill with no match to offer (or one the owner said is not it) asks whether it still recurs.
  const showAsk = alert?.kind === "missing" && !ignored && alert.key != null && !showMatch && !holdWrites && (suggestion == null || matchHere === "never");
  // Once no write runs, a local answer the read now has (or that answered another alert) goes.
  const ignoreRead = !alertBusy && ignoredLocal != null && (ignoredLocal.key !== alertKey || alert == null || ignoredLocal.ignored === !alert.active);
  const matchRead = !alertBusy && matchLocal != null && (matchLocal.key !== alertKey || readSuggestion == null);
  useEffect(() => {
    if (ignoreRead) setIgnoredLocal(null);
    if (matchRead) setMatchLocal(null);
  }, [ignoreRead, matchRead]);
  const isRecurring = paceLocal?.recurring ?? true;
  const pace: RecurringPace = paceLocal?.pace ?? row.pace;
  const overridden = recurring?.override != null;
  const choice: PaceChoice = isRecurring ? pace : "never";
  const money = (minor: bigint) => formatAmountText(minor, currency);
  const pick = useChargePick({ row, live, sample: data.picks });
  const project = pick.projectName ?? row.project_name ?? (row.category_name == null ? "ללא פרויקט" : `ללא פרויקט · ${row.category_name}`);
  const category = pick.categoryName ?? row.category_name ?? "ללא קטגוריה";

  const refresh = () => {
    for (const key of RECURRING_KEYS) void client.invalidateQueries({ queryKey: [key] });
  };

  /** A failed alert write: the row goes back, the guard is free, and the page's usual line says so. */
  function failed() {
    alertWrite.send("stop");
    toast.show(topToast({ message: "לא הצלחנו לעדכן את השורה." }));
  }

  async function ignore(message = "התעלמת מההתראה") {
    if (alert?.key == null || !alertWrite.send("start")) return;
    const { key, kind } = alert;
    setIgnoredLocal({ key, ignored: true });
    try {
      if (live) await dismissRecurringAlert(liveRpcClient(), key, kind);
    } catch {
      setIgnoredLocal(null);
      failed();
      return;
    }
    alertWrite.send("done");
    if (live) refresh();
    toast.show(topToast({ message, action: "ביטול", onAction: () => void restore(key, kind) }));
  }

  async function restore(key: string, kind: AlertKind) {
    if (!alertWrite.send("start")) {
      afterAlertWrite.current = () => void restore(key, kind);
      return;
    }
    setIgnoredLocal({ key, ignored: false });
    try {
      if (live) await restoreRecurringAlert(liveRpcClient(), key, kind);
    } catch {
      setIgnoredLocal({ key, ignored: true });
      failed();
      return;
    }
    alertWrite.send("done");
    if (live) refresh();
    toast.show(topToast({ message: "ההתראה חזרה" }));
  }

  async function answer(same: boolean | null) {
    if (suggestion == null) return;
    if (!alertWrite.send("start")) {
      afterAlertWrite.current = () => void answer(same);
      return;
    }
    setMatchLocal(same === null ? null : { key: alertKey, answer: same ? "same" : "never" });
    setSaidNever(same === false ? alertKey : null);
    try {
      if (live) await answerRecurringMatch(liveRpcClient(), { direction: row.direction, partyId: row.party_id, matchPartyId: suggestion.party_id, same });
    } catch {
      setMatchLocal(null);
      setSaidNever(null);
      failed();
      return;
    }
    alertWrite.send("done");
    if (live) refresh();
    if (same === null) return;
    const message = same ? (income ? "סומן כאותו לקוח" : "סומן כאותו ספק") : "לא נציע שוב";
    toast.show(topToast({ message, action: "ביטול", onAction: () => void answer(null) }));
  }

  const write = useWrite<PaceChange>({
    failure: (error) => (error.message.includes("forbidden") ? "אין הרשאה לעדכן את השורה." : "לא הצלחנו לעדכן את השורה."),
    keys: RECURRING_KEYS,
    place: "top",
    onSuccess: (done) => {
      setSaving(null);
      if (done.next === "never" && !done.undo) leaving.current = true;
      done.close?.();
      if (done.undo) return;
      const clearedEnd = cleared.current;
      const message = withClearedEnd(done.toast ?? (done.next === "never" ? "סומן כלא קבוע" : paceToast(done.next)), clearedEnd?.endsOn ?? null);
      toast.show(topToast({ message, action: "ביטול", onAction: () => {
        undoPace(done, clearedEnd);
      } }));
    },
    onError: () => {
      setSaving(null);
    },
    run: async (change) => {
      if (!live) {
        cleared.current = null;
        setPaceLocal(change.next === "never" ? { recurring: false, pace: change.before.pace } : { recurring: true, pace: change.next });
        return;
      }
      cleared.current = await runPaceChange(liveRpcClient(), change);
    },
  });

  /** The toast's ביטול: the write back, with the end date the write's switch cleared (FLOW-865). */
  function undoPace(done: PaceChange, clearedEnd: ClearedEnd | null) {
    write.mutate({
      id: done.id,
      projectId: done.projectId,
      next: done.before.recurring ? done.before.pace : "never",
      before: { recurring: done.next !== "never", pace },
      undo: true,
      clearedEnd,
    });
  }

  const amountText = `${income && row.state === "arrived" ? "+" : ""}${money(amount.minor)}`;
  // FLOW-1048: the 56px detail bar slides in once the head (status, name, figure, meta) has gone under it.
  const barShown = useScrolledPast(head, true, DETAIL_BAR);
  const subLine = `${pace === "month" ? `בערך ב־${String(row.typical_day)} לחודש · ` : ""}${overridden ? "סימנת" : "זוהה לבד"}`;
  const alertText = alert == null ? null : ignored ? ignoredText(alert.kind) : bannerText(row, alert, today, currency);

  return (
    <div className="ui-charge-page">
      <CompactBar title={row.party_name} figure={amountText} label="קבועים" backTo={`/recurring${search}`} size="detail" shown={barShown} />
      <div className="ui-charge-body">
        <ChargeBack />
        <ChargeHead
          headRef={setHead}
          status={status?.text ?? null}
          statusBad={status?.tone === "bad"}
          name={row.party_name}
          amount={amountText}
          muted={amount.muted}
          income={income && row.state === "arrived"}
          meta={metaOf(row, arrivedOn)}
        />
        {offlineSince == null ? null : <BandOfflineLine since={offlineSince} onPage />}
        {alert != null && alertText != null && !ignored ? (
          <ChargeBanner text={alertText} onIgnore={() => void ignore()} disabled={alert.key == null || alertBusy} />
        ) : null}
        {alert != null && ignored && alertText != null ? (
          <ChargeIgnored text={alertText} onRestore={() => void restore(alert.key ?? "", alert.kind)} disabled={alert.key == null || alertBusy} />
        ) : null}
        {showAsk ? (
          <RecurringAskBox
            text={askText(row, today)}
            hint={saidNever === alertKey ? "אמרת שהשורה שהצענו היא לא זה." : "הגיע בשם אחר? אפשר לשייך אותו מדף השורה."}
            disabled={alertBusy}
            onStill={() => void ignore("נמשיך לצפות לו")}
            onEnded={() => {
              if (write.isPending || (live && blocked()) || (live && lineId == null)) return;
              write.mutate({ id: lineId ?? "", projectId: row.project_id, next: "never", before: { recurring: isRecurring, pace }, undo: false, toast: endedText(row.party_name, data.split ? (row.project_name ?? "ללא פרויקט") : null) });
            }}
          />
        ) : null}
        {showMatch ? (
          <RecurringMatchBox
            name={suggestion.party_name ?? ""}
            amount={money(suggestion.amount_minor)}
            date={dayMonth(suggestion.doc_date)}
            onYes={() => void answer(true)}
            onNo={() => void answer(false)}
            disabled={alertBusy}
            {...(alert?.key == null ? {} : { onIgnore: () => void ignore() })}
          />
        ) : null}
        <ChargeCard
          project={project}
          category={category}
          busy={pick.busy}
          {...(holdWrites ? {} : {
            onProject: () => { if (!(live && blocked())) pick.open("project"); },
            onCategory: () => { if (!(live && blocked())) pick.open("category"); },
          })}
        />
        <section className="ui-card ui-charge-recurring">
          <RecurringRow
            title={income ? "הכנסה קבועה" : "תשלום קבוע"}
            sub={subLine}
            pace={pace}
            disabled={(lineId == null && live) || holdWrites}
            onOpen={() => {
              if (write.isPending || (live && blocked())) return;
              setPaceOpen(true);
            }}
          />
          <ChargeUsualAmount
            row={row}
            lineId={lineId}
            live={live}
            disabled={(lineId == null && live) || holdWrites}
            blocked={() => blocked()}
            openSheet={openSheet === "amount"}
          />
          <ChargeEndDate
            row={row}
            lineId={lineId}
            live={live}
            today={today}
            disabled={(lineId == null && live) || holdWrites}
            blocked={() => blocked()}
            openSheet={openSheet === "end"}
          />
          <ChargeSkipMonth row={row} split={data.split} live={live} today={today} disabled={holdWrites} blocked={() => blocked()} />
          {charges != null ? (
            <PartyChargesHistory
              plain
              data={charges}
              search={search}
              change={changeLine(row, currency, alert != null && !ignored)}
              months={monthsThrough(charges.months, thisMonth)}
              showAllRef={allRef}
              onShowAll={() => {
                setAllOpen(true);
              }}
            />
          ) : data.chargesLoading === true ? (
            <DelayedSkeleton><ChargeHistorySkeleton /></DelayedSkeleton>
          ) : null}
        </section>
      </div>
      {charges != null ? (
        <PartyChargesSheet
          open={allOpen}
          onOpenChange={setAllOpen}
          data={charges}
          search={search}
          context={`${project} · ${category}`}
          returnFocusRef={allRef}
        />
      ) : null}
      {holdWrites ? null : pick.sheet}
      <ChoiceSheet
        copy={paceSheetCopy(recurring?.detected_pace ?? null, row.party_name)}
        open={paceOpen}
        onOpenChange={setPaceOpen}
        value={choice}
        saving={saving}
        returnFocusRef={paceRow}
        panelClassName="ui-pace-sheet"
        onPick={(next, close) => {
          if (write.isPending || (live && blocked())) return;
          if (next === choice) {
            close();
            return;
          }
          setSaving(next);
          write.mutate({ id: lineId ?? "", projectId: row.project_id, next, before: { recurring: isRecurring, pace }, undo: false, close });
        }}
      />
    </div>
  );
}

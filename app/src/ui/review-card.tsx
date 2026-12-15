import { useLayoutEffect, useState, type CSSProperties, type Ref } from "react";
import { formatAmountText } from "@flow/shared";
import { lineSplitPartsLabel } from "../line-split-copy";
import { REVIEW_FLAG_PREFIX, type CopyPart, type ReviewFlagView, type ReviewHeldView, type ReviewPaidView } from "../review-copy";
import { methodLabel, methodSourceName, type TxnMeta } from "../txn-meta";
import { MethodIcon } from "./bank-details";
import { AlertIcon, CheckIcon, ChevronDownIcon, ChevronIcon } from "./icons";
import { NoteIcon, SplitIcon } from "./icons-later";
import { ListRow } from "./list-row";
import { JevTag } from "./suggest-tag";
import { Skeleton } from "./skeleton";
import { Button } from "./button";

/** FLOW-312 item 2 / decision 0125: a split line whose bank amount changed. */
export const SPLIT_MISMATCH_LINE = "הפיצול לא תואם את סכום השורה בבנק.";
/** FLOW-333 C2: the bar's primary on a split_mismatch card. */
export const SPLIT_MISMATCH_ACTION = "עדכון הפיצול";
/** FLOW-333 C2: the bar's secondary on a split_mismatch card; it approves the line as it stands. */
export const SPLIT_MISMATCH_KEEP = "להשאיר כך";
/** The mismatch sentence. להשאיר כך points at it with aria-describedby. */
export const REVIEW_MISMATCH_ID = "review-mismatch";
/** FLOW-327: both fields are missing. The bar's first button points at it. */
export const REVIEW_MISSING_BOTH = "בחרו פרויקט וקטגוריה";
export const REVIEW_MISSING_ID = "review-missing";
/** FLOW-702: the auto job wrote Jev's values on this line; ביטול takes the fill back (decision 0145). */
export const JEV_FILLED = "מולא ע״י Jev";
export const JEV_FILLED_UNDO = "ביטול";
/** FLOW-1166: the held change's hint. The bar's אישור points at it. */
export const REVIEW_HELD_HINT_ID = "review-held-hint";

/** Draws copy parts, each number in its own bdi. */
export function CopyLine({ parts }: { parts: readonly CopyPart[] }) {
  return (
    <>
      {parts.map((part, index) => (typeof part === "string"
        ? <span key={index}>{part}</span>
        : <bdi key={index} className="ui-num" dir="ltr">{part.num}</bdi>))}
    </>
  );
}

export type ReviewSuggestion = {
  project?: string;
  category?: string;
  confidence?: number;
  /** This project line is a guess. A split line is never a suggestion. */
  projectSuggested?: boolean;
  /** This category line is a guess. A rule or an owner pick is not. */
  categorySuggested?: boolean;
  /** Jev filled this suggested project. Shows הצעת Jev instead of הצעה. */
  projectJev?: boolean;
  /** Jev filled this suggested category. A supplier rule or an owner pick is not Jev's. */
  categoryJev?: boolean;
  /** The category is of the other kind: a bounced payment or a refund. Shows החזר. */
  categoryReversal?: boolean;
  /** FLOW-703: Jev suggests no project (overhead). Shown on an empty project row with הצעת Jev. */
  projectNoneJev?: boolean;
};

/** FLOW-703: Jev's "no project / overhead" answer on the project row. תקורה first: at 320 the row cuts the end. */
export const JEV_NO_PROJECT = "תקורה · ללא פרויקט";
/** FLOW-365: a saved split's parts, amounts and names already formatted by the caller. */
export type ReviewSplitSummary = {
  total: string;
  parts: Array<{ key: string; amount: string; project: string; category: string }>;
};

/** FLOW-365: the project row when nothing suggests one. It reads in the accent and asks for a tap. */
export const REVIEW_NO_SUGGESTION = "אין הצעה · הקישו לבחירה";
/** FLOW-365: the split link under the rows. */
export const REVIEW_SPLIT_LINK = "פיצול לכמה פרויקטים או קטגוריות";

type ReviewCardProps = {
  supplier: string;
  sourceLine: string;
  netAgorot: bigint;
  currency?: string;
  vatLine?: string | null;
  suggestion?: ReviewSuggestion;
  /** Queue reason. An unallocated shared cost is not a missing project. */
  reason?: string | null;
  direction?: "income" | "expense";
  /** Opens the project picker, or the split when this line is a split. */
  onProject?: () => void;
  /** FLOW-365: the source pill at the top of the text column (חשבונית מצולמת, שורת בנק). */
  sourcePill?: string;
  /** FLOW-365: a photographed document. Its card shows the receipt thumbnail at the top corner. */
  photo?: boolean;
  /** FLOW-365: opens the split screen for this line. Left out for a viewer. */
  onSplit?: () => void;
  /** FLOW-365: a split already saved. The card shows its parts in place of the two rows. */
  splitSummary?: ReviewSplitSummary | null;
  /** Opens the category picker. A line pick saves that field and does not resolve. */
  onCategory?: () => void;
  projectButtonRef?: Ref<HTMLButtonElement>;
  categoryButtonRef?: Ref<HTMLButtonElement>;
  /** Suggested fields hold their row height until the queue's Jev read settles. */
  pending?: boolean;
  /** FLOW-304. Bank details: a method line under the source line, and the memo. */
  meta?: TxnMeta | null;
  /**
   * FLOW-333 C8: on a `split_mismatch` card, the number of parts. The field rows become one
   * static row "מפוצל · N חלקים"; "loading" holds the row with a skeleton.
   */
  splitParts?: number | "loading";
  /** FLOW-327: why Jev suggests this, one line under the rows. Shown only with a הצעת Jev pill. */
  jevWhy?: readonly CopyPart[] | null;
  /** FLOW-327: at most one anomaly flag, the last block of the card (decision 0131). */
  flag?: ReviewFlagView | null;
  /** FLOW-327: both fields are missing. The card ends with "בחרו פרויקט וקטגוריה". */
  missingBoth?: boolean;
  /**
   * FLOW-702: Jev's auto fill stands on this line. The card says "✦ מולא ע״י Jev" under the rows, one
   * line with no reason (the owner's pick, so it never wraps), and ביטול when `onUndo` is set (a viewer gets
   * the label only). Shown only with a הצעת Jev pill, or with `alone` (FLOW-706: Jev is off, so the
   * card shows the stored values without the pill, and the fill stays undoable).
   */
  jevFilled?: { onUndo?: () => void; busy?: boolean; alone?: boolean } | null;
  /** A storyboard frame (the setup demos, FLOW-506): pending rows hold a still skeleton, no shine. */
  still?: boolean;
  /**
   * FLOW-309 (decision 0165): a connector invoice with its receipts. One muted line under the amount
   * (and the VAT line): "✓ שולם · קבלה dd/mm", or "שולם חלקית · קבלה dd/mm" with no ✓. `reviewPaidView`.
   */
  paid?: ReviewPaidView | null;
  /**
   * FLOW-1166: a sync's change held for this line in a closed period (`reviewHeldView`). The card says what
   * waits and how to take it, in place of the project and category rows: nothing on it can be changed.
   */
  held?: ReviewHeldView | null;
};

/** The document, the amount, and the suggestion. Actions sit outside this card. */
export function ReviewCard({
  supplier,
  sourceLine,
  netAgorot,
  currency = "ILS",
  vatLine,
  suggestion,
  reason,
  direction = "expense",
  onProject,
  onCategory,
  sourcePill,
  photo = false,
  onSplit,
  splitSummary,
  projectButtonRef,
  categoryButtonRef,
  pending = false,
  meta,
  splitParts,
  jevWhy,
  flag,
  missingBoth = false,
  jevFilled,
  still = false,
  paid,
  held,
}: ReviewCardProps) {
  const method = methodLabel(meta);
  // FLOW-439: the card's nickname from the bank, or the account the money left from.
  const methodName = method == null ? null : methodSourceName(meta);
  const memo = meta?.memo ?? null;
  const shown = netAgorot < 0n ? -netAgorot : netAgorot;
  // FLOW-365: the board's figure has no minus: an expense is the plain amount, an income is "+" the amount.
  const amountText = direction === "income"
    ? formatAmountText(shown, currency, { detail: true, direction: "income", plus: true })
    : formatAmountText(shown, currency, { detail: true });
  // A long amount steps its size down to fit a narrow card; it is never cut or wrapped (FLOW-327).
  const figureFit = { "--figure-chars": amountText.length } as CSSProperties;
  const shared = reason === "unallocated_shared";
  const projectValue = suggestion?.project;
  const categoryValue = suggestion?.category;
  const lines: Array<{
    key: string;
    label: string;
    value: string;
    suggested: boolean;
    jev: boolean;
    reversal?: boolean;
    onOpen?: () => void;
  }> = [];
  const projectNone = projectValue == null && suggestion?.projectNoneJev === true;
  if (projectValue || onProject || projectNone) {
    lines.push({
      key: "project",
      label: "פרויקט",
      value: projectValue ?? (projectNone ? JEV_NO_PROJECT : REVIEW_NO_SUGGESTION),
      suggested: (suggestion?.projectSuggested === true && projectValue != null) || projectNone,
      jev: (suggestion?.projectSuggested === true && suggestion.projectJev === true && projectValue != null) || projectNone,
      onOpen: onProject,
    });
  }
  if (categoryValue || onCategory) {
    lines.push({
      key: "category",
      label: "קטגוריה",
      value: categoryValue ?? "לא נבחר",
      suggested: suggestion?.categorySuggested === true && categoryValue != null,
      jev: suggestion?.categorySuggested === true && suggestion.categoryJev === true && categoryValue != null,
      reversal: suggestion?.categoryReversal === true && categoryValue != null,
      onOpen: onCategory,
    });
  }
  const note = shared ? "הוצאה משותפת · אישור יפתח\u00A0פיצול" : null;
  const mismatch = reason === "split_mismatch";
  const jevOnCard = !pending && lines.some((line) => line.jev);
  // FLOW-365: Jev's line sits under the split link whenever the caller has Jev's reason for this line.
  const why = !pending && jevWhy != null && jevWhy.length > 0 ? jevWhy : null;
  const spike = flag?.spike ?? null;
  const filled = jevFilled != null && !pending && (jevOnCard || jevFilled.alone === true) ? jevFilled : null;
  // FLOW-704: a row Jev may fill holds a skeleton while the read waits; the ✦ line under the rows is held
  // too (text hidden), so a fill that lands keeps the card's height.
  // A shared cost takes no project from Jev, so its card holds nothing either.
  const jevSlot = pending && !mismatch && !shared && lines.some((line) => line.value === "לא נבחר" || line.suggested);
  // FLOW-960: Jev's reason heads the project and category box, so the why is read before the choice.
  // A split or a split mismatch has no box: there the reason stays under the parts.
  const jevReason = (
    <>
      {filled ? (
        <p className="t-caption t-muted ui-review-reason ui-review-filled">
          <span className="ui-review-reason-mark" aria-hidden="true">✦</span>
          <span className="ui-review-reason-text">
            {JEV_FILLED}
          </span>
          {filled.onUndo ? (
            <Button
              variant="link"
              busy={filled.busy === true}
              aria-label={`${JEV_FILLED_UNDO} המילוי של Jev`}
              onClick={filled.onUndo}
              className="ui-review-filled-undo ui-btn-link-hint"
            >
              {JEV_FILLED_UNDO}
            </Button>
          ) : null}
        </p>
      ) : null}
      {why && !filled ? (
        <p className="t-caption t-muted ui-review-reason">
          <span className="ui-review-reason-mark" aria-hidden="true">✦</span>
          <span className="ui-review-reason-text"><CopyLine parts={why} /></span>
        </p>
      ) : null}
      {jevSlot ? (
        <p className="t-caption t-muted ui-review-reason ui-review-reason-slot" aria-hidden="true">
          <span className="ui-review-reason-mark">✦</span>
          {/* Held, not shown: the words Jev's fill will carry, so the waiting card keeps its height. */}
          <span className="ui-review-reason-text ui-review-reason-held">{`${JEV_FILLED} ${JEV_FILLED_UNDO}`}</span>
        </p>
      ) : null}
    </>
  );
  const reasonInPanel = !mismatch && splitSummary == null && lines.length > 0;
  const panelMissing = !pending && lines.some((line) => line.value === "לא נבחר" || line.value === REVIEW_NO_SUGGESTION);
  return (
    <article className="ui-review" aria-busy={pending || undefined} data-jev-pending={pending ? "" : undefined}>
      <div className="ui-review-doc">
        <div className="ui-review-copy">
          {sourcePill ? <span className="ui-review-source">{sourcePill}</span> : null}
          <h2 className="ui-review-supplier t-btn">
            {supplier}
          </h2>
          <p className="t-caption t-muted">{sourceLine}</p>
          {method ? (
            <p className="t-caption t-muted ui-review-meta">
              <MethodIcon kind={method.icon} />
              {method.icon === "card" && method.short !== method.spoken ? (
                <>
                  <span className="ui-num" dir="ltr" aria-hidden="true">{method.short}</span>
                  <span className="sr-only">{method.spoken}</span>
                </>
              ) : (
                <bdi dir="auto">{method.short}</bdi>
              )}
              {methodName ? (
                <>
                  <span className="ui-review-meta-sep" aria-hidden="true">·</span>
                  <bdi className="ui-review-meta-name" dir="auto">{methodName}</bdi>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        {/* FLOW-365: a photographed document's thumbnail at the card's end-side top corner (the board's receipt). A bank line has no document. */}
        {photo ? (
        <span className="ui-review-tile" aria-hidden="true">
          <span className="ui-review-paper-head" />
          <span className="ui-review-paper-line" data-w="long" />
          <span className="ui-review-paper-line" data-w="long" />
          <span className="ui-review-paper-line" data-w="short" />
          <span className="ui-review-paper-total" />
        </span>
        ) : null}
      </div>
      {spike?.pill ? (
        <div className="ui-review-amount">
          <p className="t-detail ui-review-figure" style={figureFit}>
            <bdi dir="ltr">{amountText}</bdi>
          </p>
          <span className="ui-status ui-review-spike" aria-hidden="true">
            <bdi className="ui-num" dir="ltr">{spike.pill}</bdi>
          </span>
          <span className="sr-only">{spike.spoken}</span>
        </div>
      ) : (
        <p className="t-detail ui-review-figure" style={figureFit}>
          <bdi dir="ltr">{amountText}</bdi>
        </p>
      )}
      {spike?.usual ? <p className="t-caption t-muted ui-review-usual"><CopyLine parts={spike.usual} /></p> : null}
      {vatLine ? <p className="t-caption t-muted">{vatLine}</p> : null}
      {paid ? <ReviewPaidLine paid={paid} /> : null}
      {memo ? <ReviewMemo memo={memo} /> : null}
      {held ? <ReviewHeldBlock held={held} /> : (
      <div className="ui-review-ai">
        {mismatch ? (
          <ListRow
            variant="static"
            className="ui-review-split-row"
            title={splitParts === "loading" ? <Skeleton width="sm" /> : splitParts == null ? "מפוצל" : <SplitPartsTitle count={splitParts} />}
          />
        ) : splitSummary ? (
          <div className="ui-review-split-sum">
            <div className="ui-review-split-head">
              <SplitIcon size={20} />
              <span className="ui-review-split-title">
                <span className="t-caption t-muted">פיצול</span>
                <span>
                  {`${String(splitSummary.parts.length)} חלקים · `}
                  <bdi className="ui-num" dir="ltr">{splitSummary.total}</bdi>
                </span>
              </span>
              {onSplit ? (
                <button type="button" className="ui-review-split-edit ui-hit" onClick={onSplit}>עריכה</button>
              ) : null}
            </div>
            {splitSummary.parts.map((part) => (
              <div className="ui-review-split-part" key={part.key}>
                <bdi className="ui-num ui-review-split-amount" dir="ltr">{part.amount}</bdi>
                <span className="ui-review-split-name">
                  <span>{part.project}</span>
                  <span className="t-caption t-muted">{part.category}</span>
                </span>
              </div>
            ))}
          </div>
        ) : lines.length > 0 ? (
          <div className={panelMissing ? "ui-review-panel ui-review-panel-missing" : "ui-review-panel"}>
            {reasonInPanel ? jevReason : null}
            {lines.map((line) => pending && (line.value === "לא נבחר" || line.suggested) ? (
              <div className="ui-review-field" aria-hidden="true" key={line.key}>
                <span className="ui-review-field-main">
                  <span className="ui-review-field-label">{line.label}</span>
                  <span className="ui-review-field-value ui-review-skel-value"><Skeleton width="md" still={still} /></span>
                </span>
                {line.suggested ? <span className="ui-review-field-hint">הצעה</span> : null}
              </div>
            ) : (
              <ReviewPanelLine
                key={line.key}
                line={line}
                buttonRef={line.key === "project" ? projectButtonRef : categoryButtonRef}
              />
            ))}
          </div>
        ) : null}
        {onSplit && !mismatch && splitSummary == null ? (
          <button type="button" className="ui-review-split-link ui-hit" onClick={onSplit}>
            <SplitIcon size={18} />
            {REVIEW_SPLIT_LINK}
          </button>
        ) : null}
        {reasonInPanel ? null : jevReason}
        {note == null ? null : pending ? (
          <p className="t-line2 ui-review-note-slot" aria-hidden="true" />
        ) : (
          <p className="t-line2">{note}</p>
        )}
        {mismatch ? (
          <p className="t-line2 ui-review-mismatch" id={REVIEW_MISMATCH_ID}>{SPLIT_MISMATCH_LINE}</p>
        ) : null}
        {missingBoth && !mismatch ? (
          <p className="t-caption t-muted ui-review-missing" id={REVIEW_MISSING_ID}>{REVIEW_MISSING_BOTH}</p>
        ) : null}
      </div>
      )}
      {/* A spike pill is the whole warning: no row at the end repeats it (design lead, 2026-10-09). */}
      {flag && spike?.pill == null && (flag.tone === "loud" || flag.line.length > 0) ? <ReviewFlagBlock flag={flag} /> : null}
    </article>
  );
}

/** FLOW-1166: what the held change is (the reason, then each detail that applies) and how to take it. */
function ReviewHeldBlock({ held }: { held: ReviewHeldView }) {
  return (
    <div className="ui-review-ai">
      <div className="ui-review-panel ui-review-held">
        <p className="t-line2 ui-review-held-reason">{held.reason}</p>
        {held.details.length > 0 ? (
          <ul className="ui-review-held-details">
            {held.details.map((parts, index) => (
              <li className="t-caption" key={index}><CopyLine parts={parts} /></li>
            ))}
          </ul>
        ) : null}
      </div>
      <p className="t-caption t-muted ui-review-held-hint" id={REVIEW_HELD_HINT_ID}>{held.hint}</p>
    </div>
  );
}

/** FLOW-309: the paid line. Readers hear "שולם, קבלה מ־12/10" instead of the ✓ and the "·". */
function ReviewPaidLine({ paid }: { paid: ReviewPaidView }) {
  return (
    <p className="t-caption t-muted ui-review-paid">
      {paid.check ? (
        <span className="ui-review-paid-icon" aria-hidden="true">
          <CheckIcon size={16} />
        </span>
      ) : null}
      <span className="ui-review-paid-text" aria-hidden="true">
        <CopyLine parts={paid.line} />
      </span>
      <span className="sr-only">{paid.spoken}</span>
    </p>
  );
}

/** "מפוצל · N חלקים" with the number in a bdi; one part says "חלק אחד". */
function SplitPartsTitle({ count }: { count: number }) {
  if (count === 1) return <>{lineSplitPartsLabel(1)}</>;
  return (
    <>
      {"מפוצל · "}
      <bdi className="ui-num" dir="ltr">{String(count)}</bdi>
      {" חלקים"}
    </>
  );
}

/**
 * Loud: a warning row with the icon, the title in the text colour and the hint in warning.
 * Quiet: one muted hint line. Both start with a hidden "לבדיקה:". Never a control.
 * An amount spike's "↑ N%" and usual amount sit by the amount instead, with no row here (2026-10-09).
 */
function ReviewFlagBlock({ flag }: { flag: ReviewFlagView }) {
  if (flag.tone === "loud") {
    return (
      <ListRow
        variant="static"
        tone="warning"
        className="ui-review-flag"
        icon={<AlertIcon size={20} />}
        title={(
          <>
            <span className="sr-only">{`${REVIEW_FLAG_PREFIX} `}</span>
            <CopyLine parts={flag.title} />
          </>
        )}
        hint={flag.hint == null ? undefined : <CopyLine parts={flag.hint} />}
        wrapHint
      />
    );
  }
  return (
    <p className="t-caption t-muted ui-review-flag-quiet">
      <span className="ui-review-flag-icon" aria-hidden="true"><AlertIcon size={16} /></span>
      <span className="ui-review-flag-text">
        <span className="sr-only">{`${REVIEW_FLAG_PREFIX} `}</span>
        <CopyLine parts={flag.line} />
      </span>
    </p>
  );
}

/**
 * FLOW-365: one field row of the card's panel. The label sits over the value; a suggestion reads as a
 * grey "הצעה" (or "החזר") beside the chevron, with no pill. A missing value reads in the warning tone,
 * with an alert icon and "חסר" beside the chevron (FLOW-960).
 */
function ReviewPanelLine({
  line,
  buttonRef,
}: {
  line: { key: string; label: string; value: string; suggested: boolean; jev: boolean; reversal?: boolean; onOpen?: () => void };
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const missing = line.value === "לא נבחר" || line.value === REVIEW_NO_SUGGESTION;
  const hint = line.suggested ? "הצעה" : line.reversal ? "החזר" : null;
  // The visible hint is the grey word; a screen reader hears Jev's fill as "הצעת Jev".
  const spoken = line.jev ? "הצעת Jev" : hint;
  const inner = (
    <>
      <span className="ui-review-field-main">
        <span className="ui-review-field-label">{line.label}</span>{" "}
        <span className={missing ? "ui-review-field-value ui-review-field-missing" : "ui-review-field-value"}>{line.value}</span>
      </span>{" "}
      {missing ? (
        // FLOW-960: a missing value is marked by an icon and a word, not only by its colour.
        <span className="ui-review-field-hint ui-review-field-hint-missing"><AlertIcon size={16} />חסר</span>
      ) : line.jev ? <span className="ui-review-field-hint"><JevTag /></span> : hint ? <span className="ui-review-field-hint">{hint}</span> : null}
      {line.onOpen ? <span className="ui-review-field-chevron" aria-hidden="true"><ChevronIcon size={18} /></span> : null}
    </>
  );
  if (line.onOpen == null) return <div className="ui-review-field">{inner}</div>;
  return (
    <button
      type="button"
      className="ui-review-field ui-review-field-button ui-hit"
      ref={buttonRef}
      aria-label={`${line.label}: ${line.value}${missing ? ", חסר" : spoken == null ? "" : `, ${spoken}`}`}
      onClick={line.onOpen}
    >
      {inner}
    </button>
  );
}

/**
 * One memo line with an ellipsis. It is a button only when the text is clipped;
 * a tap shows the whole memo in place. The card remounts per line, so it resets.
 */
function ReviewMemo({ memo }: { memo: string }) {
  const [box, setBox] = useState<HTMLSpanElement | null>(null);
  const [clipped, setClipped] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (box == null || open) return;
    const measure = () => {
      setClipped(box.scrollWidth > box.clientWidth + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, [box, open, memo]);
  const body = (
    <>
      <span className="ui-review-memo-icon" aria-hidden="true">
        <NoteIcon size={16} />
      </span>
      <span className="sr-only">הערה:</span>{" "}
      <span ref={setBox} className="ui-review-memo-text" dir="auto" data-clip-ok="">
        {memo}
      </span>
    </>
  );
  if (!clipped) return <p className="t-caption t-muted ui-review-memo">{body}</p>;
  return (
    <button
      type="button"
      className="t-caption t-muted ui-review-memo ui-review-memo-button ui-hit"
      aria-expanded={open}
      data-open={open ? "" : undefined}
      onClick={() => {
        setOpen((value) => !value);
      }}
    >
      {body}
      <span className="ui-review-memo-chevron" aria-hidden="true">
        <ChevronDownIcon size={16} />
      </span>
    </button>
  );
}

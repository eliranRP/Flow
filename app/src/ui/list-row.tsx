import { isValidElement, useId, type ReactNode, type Ref } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "./avatar";
import { Amount } from "./amount";
import { cx } from "./cx";
import { HintText } from "./hint-cut";
import { MatchText } from "./match-text";
import { textDir, type StatementDetail, type StatementMethod } from "./statement";
import { BankIcon, ChevronIcon, DocumentIcon } from "./icons";
import { Skeleton } from "./skeleton";
import { JevTag, SuggestTag } from "./suggest-tag";

/**
 * FLOW-363 (2d): `flat` is a long list's row (no divider, about a 64px line, no chevron); `inset` is a
 * row inside a card (14px side padding, a hairline between rows). No prop keeps today's row.
 */
export type ListLayout = "flat" | "inset";

type Common = {
  /** FLOW-363 (2d): the row's list layout. The List passes nothing; the screen sets both. */
  layout?: ListLayout;
  title: ReactNode;
  /** Muted line above the title. Project and category rows use it. */
  eyebrow?: string;
  hint?: ReactNode;
  /** The hint wraps instead of ending in an ellipsis. */
  wrapHint?: boolean;
  /**
   * The hint's parts on one line (a transaction row always splits its hint at " · "): whole parts in order,
   * then the parts past the first that do not fit shorten with "…" (FLOW-168). A part drops only when not
   * even a few letters fit, and a date or an amount never shortens.
   */
  hintParts?: readonly ReactNode[];
  /** Hint uses t-caption t-muted, and the control points at it with aria-describedby. */
  describeHint?: boolean;
  /** FLOW-971: an element outside the row that describes it (the change sheet's field error). */
  describedBy?: string;
  href?: string;
  /** The href is an outside page: it opens in a new tab, and the name says so. */
  external?: boolean;
  state?: unknown;
  action?: ReactNode;
  icon?: ReactNode;
  chevron?: boolean;
  /** FLOW-408: a row with no chevron keeps its space, so its amount lines up with linked rows above and below. */
  chevronSpace?: boolean;
  /** Hidden categories use a muted name. */
  muted?: boolean;
  meta?: ReactNode;
  /** FLOW-512: the end value of a menu row (15px, muted, before the chevron). Shorter than the title; it truncates. */
  value?: ReactNode;
  /** Small tint after the title. The change sheet uses "הצעה". */
  tag?: ReactNode;
  /** Replaces the accessible name. Summary rows say "פרויקט: X, שינוי". */
  label?: string;
  /** The title wraps instead of ending in an ellipsis (a description found by a search, FLOW-167). */
  wrapTitle?: boolean;
  /** The whole title for screen readers, when the title shows a part of it (a search snippet, FLOW-167). */
  titleFull?: string;
  /** An email or other Latin value. The title stays LTR so the start remains visible. */
  ltrTitle?: boolean;
  className?: string;
  /** Warning paints the hint and the icon. Muted paints the icon like the hint. */
  tone?: "warning" | "muted";
  /** A line kept out of profit fades, so it reads as set aside (owner's pick C, 2026-10-09); its hint stays at full muted grey (FLOW-352). */
  setAside?: boolean;
  /** The hint slot holds a skeleton bar, at the real hint line height. */
  skelHint?: boolean;
  /** The hint is a polite status, so a failure is announced. */
  hintStatus?: boolean;
  /** The title is a heading. Only a static row uses it. The expired assistant sheet does. */
  heading?: boolean;
};

/**
 * `control="radio"`: a row in a choice list. A role=radio button with the check circle at the inline
 * end (or the start with `marker="start"`); `layout="picker"` puts name, project code and date on one line.
 */
export type RadioListRowProps = {
  control: "radio";
  variant?: undefined;
  /** The name. It is also the accessible name. */
  title: string;
  hint?: string;
  /** Project code, kept on one line. */
  code?: string;
  /** Relative last use, at the inline end. */
  date?: string;
  /** Tint הצעה after the name. The suggestion row sets this; "jev" says הצעת Jev (FLOW-704). */
  tag?: boolean | "jev";
  /** Name, code, and date on one line. The change picker uses this. */
  layout?: "picker";
  /** Live result under the title. Split uses this. */
  description?: ReactNode;
  /** The radio sits on the start side. Split uses this; the period sheet keeps the end. */
  marker?: "start" | "end";
  disabled?: boolean;
  /** Replaces the description while the row cannot be chosen. */
  disabledReason?: string;
  /** The row is writing. A spinner replaces the check, and the cursor is progress. */
  busy?: boolean;
  /** Set as data-value, so a screen can find the row again (FLOW-115). */
  value?: string;
  selected: boolean;
  onSelect: () => void;
};

export type ListRowProps =
  | RadioListRowProps
  | (Common & {
    variant: "project";
    agorot: bigint;
    loss?: boolean;
    currency?: string;
    amounts?: { minor: bigint; currency: string }[];
    amountDirection?: "expense" | "income";
    /** A plus before a positive amount, in the row's own colour (a project's month profit). */
    amountPlus?: boolean;
    /** The Projects list's amount (board): signed, green when money in, muted at zero, cents drawn small and raised. */
    signed?: boolean;
    /** A small mark before the amount. The project page's up mark (FLOW-401). */
    mark?: ReactNode;
    /** A muted line under the amount at the end side (FLOW-367: an open invoice's age). */
    endSub?: ReactNode;
    /** No amount yet: a muted "—" with this hidden word instead (FLOW-401: a bill not in yet). */
    missing?: string;
    /** With no href, the row is a button (an open invoice opens its sheet, FLOW-357). */
    onClick?: () => void;
    buttonRef?: Ref<HTMLButtonElement>;
  })
  | (Common & {
    variant: "transaction";
    agorot: bigint;
    /**
     * "cost": money out in a list already titled as a cost, so no minus (DESIGN-RULES §3.7, FLOW-339).
     * "moved-in": money in that is not income (a loan received, kept out of profit, FLOW-954): "+" in the text colour.
     */
    sign: "in" | "out" | "cost" | "moved-in";
    source: "invoice" | "bank";
    currency?: string;
    /** Hidden word before money in. Default הכנסה; a refund line says זיכוי. */
    inWord?: string;
    /** FLOW-366: a circle with the supplier's initials, in place of the source icon. Decorative. */
    initials?: string;
    /** FLOW-366: the tag line under the hint (13px): "ממתין לאישור", or the reason a line is out of profit. */
    tagLine?: ReactNode;
    /** FLOW-366b: the amount keeps ".00" on a whole figure (the month lines page). Off: whole figures have no cents. */
    wholeCents?: boolean;
  })
  | StatementRowProps
  | (Common & { variant: "item" })
  | (Common & { variant: "static"; busy?: boolean })
  | (Common & { variant: "button"; onClick?: () => void; busy?: boolean; expanded?: boolean; disabled?: boolean; ariaDisabled?: boolean; buttonRef?: Ref<HTMLButtonElement>; clearHint?: boolean })
  | {
    variant: "skeleton";
    layout?: ListLayout;
    /** Holds the icon slot the loaded row has. */
    icon?: boolean;
    /** A short eyebrow over a long value, as an eyebrow row draws (FLOW-358). Default: long title over short hint. */
    eyebrow?: boolean;
    /** The end-side bar for an amount; false for a row with only a chevron or nothing at its end. */
    end?: boolean;
  }
  | (Common & { variant: "danger"; onClick: () => void; busy?: boolean; disabled?: boolean; /** A refused delete keeps its reason at full contrast (FLOW-405). */ clearHint?: boolean; buttonRef?: Ref<HTMLButtonElement> })
  | (Common & { variant: "selectable"; selected: boolean; onSelect: () => void });

function RadioControlRow({
  title,
  hint,
  code,
  date,
  tag,
  layout,
  description,
  marker = "end",
  disabled = false,
  disabledReason,
  busy = false,
  value,
  selected,
  onSelect,
}: RadioListRowProps) {
  const picker = layout === "picker" || code != null || date != null || (tag != null && tag !== false);
  const descId = useId();
  const off = disabled || disabledReason != null;
  const sub = off && disabledReason ? disabledReason : description;
  const radio = (
    <span className="ui-radio" data-on={selected || busy ? "true" : "false"} aria-hidden="true">
      {busy ? <span className="ui-spinner" /> : selected ? "✓" : ""}
    </span>
  );
  const text = picker ? (
    <span className="ui-pick-name">
      <span className="ui-pick-label">{title}</span>
      {tag === "jev" ? <JevTag /> : tag ? <SuggestTag /> : null}
      {sub ? <span className="ui-radio-desc" id={descId}>{sub}</span> : null}
    </span>
  ) : (
    <span className="ui-row-text">
      <span className="ui-row-title">{title}</span>
      {hint ? <span className="ui-row-hint">{hint}</span> : null}
      {sub ? <span className="ui-radio-desc" id={descId}>{sub}</span> : null}
    </span>
  );
  return (
    <button
      type="button"
      className={picker ? "ui-radio-row ui-pick-row" : marker === "start" ? "ui-radio-row ui-radio-start" : "ui-radio-row"}
      role="radio"
      aria-checked={selected}
      aria-disabled={off || busy || undefined}
      aria-busy={busy || undefined}
      aria-label={title}
      data-value={value}
      aria-describedby={sub ? descId : undefined}
      // A busy row keeps focus while it saves (aria-disabled only), so a failure can hand it back (FLOW-115).
      disabled={off}
      onClick={() => {
        if (!off && !busy) onSelect();
      }}
    >
      {marker === "start" ? radio : null}
      {text}
      {code ? <bdi className="ui-pick-code" dir="ltr">{code}</bdi> : null}
      {date ? <span className="ui-pick-date">{date}</span> : null}
      {marker === "start" ? null : radio}
    </button>
  );
}

/**
 * A bank-statement row (FLOW-305, option A): initials avatar, the counterparty, then
 * "✦ project · category"; the amount with small cents at the end and the method under it.
 * Same ui-row base, hit area, pressed tint and focus ring as the other link rows.
 */
export type StatementRowProps = {
  variant: "statement";
  /** A whole amount keeps its ".00" (the board's search results). */
  wholeCents?: boolean;
  /** The counterparty: supplier name, else the line's description. */
  title: string;
  /** The avatar's icon when the name has no letter. */
  fallback: "bank" | "invoice";
  /** Optional: drawn under the amount when passed. */
  method?: StatementMethod | null;
  /** "project · category", already joined. */
  suggestion?: string | null;
  /** The suggestion is Jev's fill: line 2 reads "✦ Jev · …" and the name says הצעת Jev (FLOW-704). */
  suggestionJev?: boolean;
  agorot: bigint;
  currency?: string;
  sign: "in" | "out";
  /** Hidden word before money in. Default הכנסה. */
  inWord?: string;
  href: string;
  state?: unknown;
  /** Typed search text: its first match in the name is tinted (FLOW-323). */
  match?: string;
  /** Muted facts on line 2 after the suggestion, joined with " · " (Search: statuses only, FLOW-339 option C). FLOW-323. */
  details?: StatementDetail[];
  /** A line kept out of profit: it fades but keeps line 2 at full muted grey (owner's pick C; FLOW-352). */
  setAside?: boolean;
  /** Optional accent line under line 2, for a state to act on (Search: "ממתין לאישור"). Off unless passed. */
  note?: string;
};

export function ListRow(props: ListRowProps) {
  const hintId = useId();
  if ("control" in props) return <RadioControlRow {...props} />;
  if (props.variant === "statement") return <StatementRow {...props} />;
  const layoutClass = props.layout === "flat" ? "ui-row-flat" : false;
  if (props.variant === "skeleton") {
    return (
      <div className={cx("ui-row", layoutClass)} aria-hidden="true">
        {props.icon === true ? (
          <span className="ui-row-icon">
            <Skeleton className="ui-skel-icon" />
          </span>
        ) : null}
        <span className="ui-skel-copy">
          <Skeleton width={props.eyebrow === true ? "sm" : "md"} />
          <Skeleton width={props.eyebrow === true ? "md" : "sm"} />
        </span>
        {props.end === false ? null : <Skeleton width="sm" />}
      </div>
    );
  }
  const described = props.describeHint === true && props.hint != null ? hintId : undefined;
  const softDisabled = props.variant === "button" && props.ariaDisabled === true;
  const rowDisabled = ((props.variant === "button" || props.variant === "danger") && props.disabled === true) || softDisabled;
  const busyRow = props.variant === "button" && props.busy === true;
  // A tappable row (a link, or a project row with a button) gets the approved press: opacity only, no scale.
  const tappable = props.href != null || (props.variant === "project" && props.onClick != null);
  // A linked transaction row opens its card, so it carries the chevron unless the caller opts out (FLOW-328).
  // A flat row has no chevron (REDESIGN-PLAN §2.2 row 3: the chevron is inset only).
  const wantsChevron = props.chevron ?? (props.layout !== "flat" && props.variant === "transaction" && props.href != null);
  const showChevron = wantsChevron && props.variant !== "static" && !rowDisabled && !busyRow;
  const toneClass = props.tone === "warning" ? "ui-row-tone-warning" : props.tone === "muted" ? "ui-row-tone-muted" : false;
  const initialsLead = props.variant === "transaction" && props.initials != null && props.icon == null
    ? <span className="ui-row-initials" aria-hidden="true">{props.initials}</span>
    : null;
  const baseIcon =
    props.icon ??
    (props.variant === "transaction" ? props.source === "bank" ? <BankIcon /> : <DocumentIcon size={24} /> : null);
  // A busy action row shows a spinner in place of its icon, so a tap visibly started.
  const icon = busyRow && baseIcon ? <span className="ui-spinner" aria-hidden="true" /> : baseIcon;
  const blockCopy = props.variant === "static";
  const CopyMain = blockCopy ? "div" : "span";
  const CopyText = blockCopy ? "div" : "span";
  // FLOW-125: a Latin-only title in an RTL row runs LTR, so a long one is cut at its end, not its start.
  // A title with any Hebrew keeps the row's direction. A drawn snippet's direction is its whole text's (FLOW-170).
  const titleString = typeof props.title === "string" ? props.title : props.titleFull;
  const autoLtr = !props.ltrTitle && titleString != null && textDir(titleString) === "ltr" && !/[א-ת]/.test(titleString);
  const titleClass = cx(
    "ui-row-title",
    props.muted && "ui-row-title-muted",
    props.wrapTitle && "ui-row-title-wrap",
    props.tag ? "ui-row-title-with-tag" : false,
    autoLtr && !props.tag && "ui-row-title-ltr",
  );
  const titleDir = props.ltrTitle || (autoLtr && !props.tag) ? "ltr" : undefined;
  // A transaction row's hint stays on one line and ends in an ellipsis, so a line never ends on a "·".
  const oneLineHint = props.hintParts != null || (props.variant === "transaction" && !props.wrapHint);
  const hintValue = props.hintParts ?? props.hint;
  const titleBody = (
    <>
      {props.tag ? (
        <span className={cx("ui-row-title-text", autoLtr && "ui-row-title-ltr")} dir={autoLtr ? "ltr" : undefined} data-clip-ok="">
          {titleText(props)}
        </span>
      ) : titleText(props)}
      {props.tag ? <> {props.tag}</> : null}
    </>
  );
  const body = (
    <>
      <CopyMain className="ui-row-main">
        {initialsLead ?? (icon ? <span className="ui-row-icon">{icon}</span> : null)}
        <CopyText className="ui-row-text">
          {props.eyebrow ? <><span className="ui-row-hint">{props.eyebrow}</span> </> : null}
          {props.heading && blockCopy ? (
            <h3 className={titleClass} dir={titleDir}>{titleBody}</h3>
          ) : (
            <span className={titleClass} dir={titleDir}>{titleBody}</span>
          )}
          {/* Outside the title, so it never adds to a clamped title's lines or width. */}
          {props.titleFull != null ? <span className="sr-only">{props.titleFull}</span> : null}
          {/* The spaces between the parts keep their words apart in the row's text (axe joins it as is). */}
          {hintValue != null ? " " : null}
          {hintValue != null ? (
            <span
              id={described}
              role={props.hintStatus ? "status" : undefined}
              className={cx(
                "ui-row-hint",
                props.describeHint === true && "t-caption t-muted",
                props.wrapHint && "ui-row-hint-wrap",
                props.skelHint && "ui-row-hint-skel",
                oneLineHint && "ui-row-hint-line",
              )}
              data-clip-ok={oneLineHint ? "" : undefined}
            >
              {oneLineHint ? hintParts(hintValue) : hintValue}
            </span>
          ) : null}
          {props.variant === "transaction" && props.tagLine != null ? <> <span className="ui-row-tagline">{props.tagLine}</span></> : null}
        </CopyText>
      </CopyMain>
      {props.variant === "project" || props.variant === "transaction" ? " " : null}
      {props.variant === "project" ? props.mark : null}
      {props.variant === "project" && props.endSub != null ? (
        <span className="ui-row-end">
          <RowAmount {...props} />{" "}
          <span className="ui-row-end-sub">{props.endSub}</span>
        </span>
      ) : props.variant === "project" || props.variant === "transaction" ? <RowAmount {...props} /> : null}
      {props.value != null ? <> <span className="ui-row-value">{props.value}</span></> : null}
      {props.meta ? <> <span className="ui-row-meta t-caption t-muted">{props.meta}</span></> : null}
      {props.action}
      {showChevron ? (
        <span className="ui-row-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
      ) : props.chevronSpace === true ? (
        <span className="ui-row-chevron ui-row-chevron-space" aria-hidden="true">
          <ChevronIcon />
        </span>
      ) : null}
      {props.external === true && props.href != null ? <span className="sr-only">{NEW_TAB}</span> : null}
    </>
  );

  if (props.variant === "static") {
    return (
      <div
        className={cx("ui-row", layoutClass, toneClass, props.className)}
        role={described ? "group" : undefined}
        aria-label={described ? rowName(props) : undefined}
        aria-describedby={described}
        aria-busy={props.busy === true || undefined}
      >
        {body}
      </div>
    );
  }
  if (props.variant === "button") {
    return (
      <button
        ref={props.buttonRef}
        type="button"
        className={cx("ui-row", "ui-hit", "m-press", layoutClass, toneClass, props.clearHint === true && rowDisabled && "ui-row-clear-hint", props.className)}
        disabled={props.disabled === true}
        aria-disabled={softDisabled || undefined}
        aria-busy={props.busy === true}
        aria-expanded={props.expanded}
        aria-label={described ? rowName(props) : props.label}
        aria-describedby={described ?? props.describedBy}
        onClick={() => {
          // A busy row stays focusable but ignores taps, so one run cannot start twice.
          if (props.disabled === true || props.ariaDisabled === true || props.busy === true) return;
          props.onClick?.();
        }}
      >
        {body}
      </button>
    );
  }
  if (props.variant === "danger") {
    return (
      <button
        ref={props.buttonRef}
        type="button"
        className={cx("ui-row ui-hit ui-row-danger m-press", layoutClass, props.clearHint === true && props.disabled === true && "ui-row-clear-hint")}
        disabled={props.disabled === true || props.busy === true}
        aria-busy={props.busy === true}
        aria-label={described ? rowName(props) : undefined}
        aria-describedby={described}
        onClick={props.onClick}
      >
        {body}
      </button>
    );
  }
  if (props.variant === "selectable") {
    return (
      <button type="button" className={cx("ui-row ui-hit m-press", layoutClass)} aria-pressed={props.selected} onClick={props.onSelect}>
        {body}
      </button>
    );
  }

  const className = cx(
    props.variant === "project"
      ? "ui-row ui-row-project ui-hit"
      : "ui-row ui-hit",
    tappable && "m-press",
    layoutClass,
    toneClass,
    props.setAside === true && "ui-row-set-aside",
    // A set-aside row whose mark is the tag (no kept-out words in its hint) lets the title use the row's width.
    props.setAside === true && props.tag != null && "ui-row-set-aside-tagged",
    props.className,
  );
  const row = props.variant === "project" && props.href == null && props.onClick != null ? (
    <button
      ref={props.buttonRef}
      type="button"
      className={className}
      aria-label={described ? rowName(props) : props.label}
      aria-describedby={described}
      onClick={props.onClick}
    >
      {body}
    </button>
  ) : props.href && props.external === true ? (
    <a
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      aria-label={externalName(described ? rowName(props) : props.label)}
      aria-describedby={described}
    >
      {body}
    </a>
  ) : props.href ? (
    <Link
      to={props.href}
      state={props.state}
      className={className}
      aria-label={described ? rowName(props) : props.label}
      aria-describedby={described}
    >
      {body}
    </Link>
  ) : (
    <div className={className} role={described ? "group" : undefined} aria-label={described ? rowName(props) : undefined} aria-describedby={described}>
      {body}
    </div>
  );
  return row;
}

const NEW_TAB = "(נפתח בלשונית חדשה)";

/** An outside link's own name keeps the new-tab note the hidden span gives the content. */
function externalName(name: string | undefined): string | undefined {
  return name == null ? undefined : `${name} ${NEW_TAB}`;
}

function rowName(props: { label?: string; title: ReactNode; titleFull?: string }): string | undefined {
  if (props.label) return props.label;
  // A snippet title names the row by its whole text, as the content does (FLOW-167).
  if (props.titleFull != null) return props.titleFull;
  return typeof props.title === "string" ? props.title : undefined;
}

const HINT_SEPARATOR = " · ";

/**
 * A one-line hint "מגדל הים · 03/10 · חלק משותף": whole parts, in order, as many as fit; then the
 * parts past the first that do not fit shorten with "…" while a few letters of each fit (FLOW-168;
 * two can be cut on one line), so a long project after the date is cut, not lost. A part with less
 * room than that drops to a hidden second line with its separator, so a line never ends on "·". A
 * part with no letters (a date, an amount) is never cut: it shows whole or drops. Each part's text
 * takes its own direction, so a Latin name in a Hebrew row is cut at its end, and a cut never ends in a
 * space before its "…" (FLOW-172, `HintText`). Screen readers still read every part.
 */
function hintParts(hint: ReactNode | readonly ReactNode[]): ReactNode {
  const parts = isPartList(hint) ? hint : typeof hint === "string" && hint.includes(HINT_SEPARATOR) ? hint.split(HINT_SEPARATOR) : null;
  if (parts == null) return hint as ReactNode;
  return (
    <span className="ui-hint-parts">
      {parts.map((part, index) => {
        const whole = (typeof part === "string" && !/\p{L}/u.test(part)) || (isValidElement(part) && part.type === WholeHint);
        return (
          <span key={index} className={whole ? "ui-hint-part ui-hint-part-whole" : "ui-hint-part"} data-clip-ok="">
            {index > 0 ? <span className="ui-hint-sep">{HINT_SEPARATOR}</span> : null}
            {typeof part === "string" && !whole ? (
              <HintText text={part} dir="auto" />
            ) : (
              <span className="ui-hint-text" data-clip-ok="">{part}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** A hint part shown whole or dropped, never cut, though it has letters ("הבא 15/11 · $1,312"; FLOW-1338). */
export function WholeHint({ children }: { children: string }) {
  return <>{children}</>;
}

function isPartList(hint: ReactNode | readonly ReactNode[]): hint is readonly ReactNode[] {
  return Array.isArray(hint);
}

function titleText(props: Common): ReactNode {
  const shown = props.ltrTitle ? <bdi dir="ltr">{props.title}</bdi> : props.title;
  // A snippet is hidden from screen readers; the whole text follows the title (see the body).
  return props.titleFull == null ? shown : <span aria-hidden="true">{shown}</span>;
}

function SignedAmount(props: { agorot: bigint; currency?: string; sign: "in" | "out" | "cost" | "moved-in"; inWord?: string; wholeCents?: boolean; spokenOut?: boolean }) {
  const abs = props.agorot < 0n ? -props.agorot : props.agorot;
  const cost = props.sign === "cost";
  if (props.sign === "moved-in") {
    // Money in that is not income: the "+" without the income colour (owner, 2026-10-22).
    return (
      <span className="t-body">
        <Amount agorot={abs} currency={props.currency} direction={props.agorot >= 0n ? "income" : "expense"} cents="always" zeroCents={props.wholeCents === true} />
      </span>
    );
  }
  // The amount's sign wins over the direction: a negative income (an income credit) shows its
  // minus in the main text colour and is never green (decision 0120).
  const income = props.sign === "in" && props.agorot >= 0n;
  // Income is green with a "+" (decision 0181); the hidden word keeps direction out of colour alone (WCAG 1.4.1).
  return (
    <span className="t-body">
      {income ? <span className="sr-only">{props.inWord ?? "הכנסה"} </span> : null}
      {/* A row named by its own text says an expense's word too, not only its minus. */}
      {props.sign === "out" && props.spokenOut === true ? <span className="sr-only">הוצאה </span> : null}
      <Amount
        agorot={abs}
        currency={props.currency}
        direction={income ? "income" : cost ? undefined : "expense"}
        income={income}
        cents="always"
        zeroCents={props.wholeCents === true}
      />
    </span>
  );
}

function StatementRow(props: StatementRowProps) {
  const dir = textDir(props.title);
  const details = (props.details ?? []).filter((detail) => detail.text !== "");
  const line2 = (props.suggestion != null && props.suggestion !== "") || details.length > 0;
  return (
    <Link to={props.href} state={props.state} className={cx("ui-row ui-hit ui-row-statement", props.setAside === true && "ui-row-set-aside")}>
      {/* Named by its own text, whose parts can drop off a narrow line2 but stay in the name (axe label-content-name-mismatch). */}
      <span className="ui-row-main">
        <Avatar name={props.title} fallback={props.fallback} />
        <span className="ui-row-text">
          <span className="ui-row-title ui-statement-title" dir={dir}>
            <MatchText text={props.title} match={props.match} />
          </span>
          {line2 ? " " : null}
          {line2 ? (
            <span className="ui-row-hint ui-statement-line">
              {props.suggestion ? (
                // FLOW-704: whole parts, as in the details below. "✦" always shows; on a Jev fill
                // "Jev" follows when it fits, then the values, which end in "…".
                <span className="ui-statement-suggest ui-hint-parts" data-clip-ok="">
                  <span className="ui-hint-part ui-statement-spark" aria-hidden="true">✦</span>
                  {props.suggestionJev === true ? (
                    <span className="ui-hint-part ui-statement-spark" aria-hidden="true"> Jev</span>
                  ) : null}
                  <span className="ui-hint-part ui-hint-part-keep">
                    {props.suggestionJev === true ? HINT_SEPARATOR : " "}
                    <span className="sr-only">{props.suggestionJev === true ? "הצעת Jev: " : "הצעה: "}</span>
                    {props.suggestion}
                  </span>
                </span>
              ) : null}
              {props.suggestion && details.length > 0 ? " " : null}
              {details.length > 0 ? (
                // FLOW-339 C6-6: whole parts as many as fit, as on a transaction row's hint, so a
                // project or category never ends as one letter and "…". A state to act on
                // ("ממתינה לאישור") never drops: it shortens instead.
                <span className="ui-statement-details ui-hint-parts">
                  {details.map((detail, index) => (
                    <span
                      key={`${String(index)}:${detail.text}`}
                      className={detail.tone === "accent" || detail.keep === true ? "ui-hint-part ui-hint-part-keep" : "ui-hint-part"}
                      data-clip-ok=""
                    >
                      {index > 0 ? <span className="ui-hint-sep">{HINT_SEPARATOR}</span> : null}
                      <span className={detail.tone === "accent" ? "ui-statement-accent" : undefined}>{detail.text}</span>
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
          ) : null}
          {props.note ? <> <span className="ui-statement-note">{props.note}</span></> : null}
        </span>
      </span>{" "}
      <span className="ui-statement-end">
        <SignedAmount agorot={props.agorot} currency={props.currency} sign={props.sign} inWord={props.inWord} wholeCents={props.wholeCents} spokenOut />
        {props.method != null ? " " : null}
        {props.method != null ? (
          <span className="ui-statement-method t-meta">
            <span className="ui-statement-method-icon" aria-hidden="true">{props.method.icon}</span>
            <span aria-hidden={props.method.spoken == null ? undefined : true}>
              {props.method.ltr === true ? <bdi dir="ltr" className="ui-num">{props.method.text}</bdi> : props.method.text}
            </span>
            {props.method.spoken == null ? null : <span className="sr-only">{props.method.spoken}</span>}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

function RowAmount(props: Extract<ListRowProps, { variant: "project" | "transaction" }>) {
  if (props.variant === "transaction") {
    return <SignedAmount agorot={props.agorot} currency={props.currency} sign={props.sign} inWord={props.inWord} wholeCents={props.wholeCents} />;
  }
  if (props.missing != null) {
    return (
      <span className="ui-row-missing t-body">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{props.missing}</span>
      </span>
    );
  }
  if (props.amounts != null && props.amounts.length > 0) {
    return (
      <span className="ui-row-amounts t-body">
        {props.amounts.map((amount) => (
          <Amount
            key={amount.currency}
            agorot={amount.minor}
            currency={amount.currency}
            size="list"
            loss={amount.minor < 0n}
          />
        ))}
      </span>
    );
  }
  if (props.signed === true) {
    const abs = props.agorot < 0n ? -props.agorot : props.agorot;
    const income = props.agorot > 0n;
    return (
      <span className={cx("t-body", props.agorot === 0n && "ui-row-amount-zero")}>
        <Amount agorot={abs} currency={props.currency} direction={income ? "income" : "expense"} income={income} cents="always" zeroCents />
      </span>
    );
  }
  return (
    <Amount
      agorot={props.agorot}
      currency={props.currency}
      size="list"
      loss={props.loss === true}
      direction={props.amountDirection ?? (props.amountPlus === true && props.agorot > 0n ? "income" : undefined)}
      income={props.amountDirection === "income"}
    />
  );
}

export function List({ children, className, layout, busy, role }: { children: ReactNode; className?: string; layout?: ListLayout; /** FLOW-1219: the rows are still being read. */ busy?: boolean; /** "list" when the children are <li> rows. */ role?: "list" }) {
  const layoutClass = layout === "inset" ? "ui-list-inset" : false;
  return <div className={cx("ui-project-list", layoutClass, className)} role={role} aria-busy={busy === true || undefined}>{children}</div>;
}

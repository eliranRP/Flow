import { isValidElement, useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { BannerRow } from "./banner";
import { cx } from "./cx";
import { ChevronIcon, InboxIcon } from "./icons";

/** The words of a row's title, for its link's name under 360px. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/**
 * FLOW-1097: a card's tag for a count, with the Hebrew singular for one: countTag(1, "תשלום אחד", "תשלומים") is
 * "תשלום אחד", countTag(2, …) is "2 תשלומים".
 */
export function countTag(count: number, one: string, many: string): string {
  return count === 1 ? one : `${String(count)} ${many}`;
}

/**
 * FLOW-1043 (BUILD-PLAN §3.5): the "דורש טיפול" row-cards. Each row is a 56px card that links to its page. The review
 * row (a row with `button`) comes first. FLOW-1419 (decision 0279): a card has no ✕ and nothing hides it; it leaves
 * when its issue is handled on the screen it opens. With no rows the section is not drawn.
 */
export function AttentionCards({ rows, title = "דורש טיפול" }: {
  rows: readonly BannerRow[];
  title?: string;
}) {
  // The section is a named region ("דורש טיפול"), as the box it replaces was: the e2e specs and screen readers find it by name.
  const titleId = useId();
  if (rows.length === 0) return null;
  // The review row first; the rest keep their order.
  const ordered = [...rows.filter((row) => row.button != null), ...rows.filter((row) => row.button == null)];
  return (
    <section className="ui-attn" aria-live="polite" aria-labelledby={titleId}>
      <div className="ui-attn-head">
        <h2 className="ui-attn-title t-section" id={titleId}>{title}</h2>
      </div>
      <ul className="ui-attn-list">
        {ordered.map((row) => {
          // FLOW-1097: under 360px a row with both draws its short title and tag on one line instead of its title.
          const short = row.short != null && row.tag != null;
          return (
            <li key={row.id} className="ui-attn-item">
              <div className={cx("ui-attn-card", row.wrapTitle && "ui-attn-card-wrap")}>
                <Link
                  to={row.to}
                  className={cx("ui-attn-link ui-hit m-press", short && "ui-attn-link-short", row.wrapTitle && "ui-attn-link-wrap")}
                  aria-label={short ? textOf(row.title) : undefined}
                >
                  <span className="ui-attn-icon">{row.icon ?? <InboxIcon size={20} />}</span>
                  <span className={cx("ui-attn-text", row.wrapTitle ? "t-caption" : "t-body")} dir="rtl" data-clip-ok="">
                    {row.title}
                  </span>
                  {short ? (
                    // Drawn from data-text (63-attention-cards.css), so the page has the words once: the title.
                    <span className="ui-attn-short" dir="rtl" aria-hidden="true">
                      <span className="ui-attn-short-title t-body" data-clip-ok="" data-text={row.short} />
                      <span className="ui-attn-tag" data-text={row.tag} />
                    </span>
                  ) : null}
                  <span className="ui-attn-chevron">
                    <ChevronIcon size={18} />
                  </span>
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

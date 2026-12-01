import { formatAmountText } from "@flow/shared";
import type { LineSplitRead } from "../line-split";
import { isReversal, type KindedCategory } from "../reversal";
import { ReversalTag } from "./suggest-tag";
import "./split-parts-list.css";

/**
 * FLOW-1374 (owner's pick, option 1; the new card confirmed 2026-12-01): a split line's parts, read-only,
 * on the line's screen. Each part is its category (and project) and its amount; a part with a memo shows
 * it as a muted second line under them, so two parts on one category and project can be told apart. The
 * memo is the person's own text, so it takes its own direction and wraps instead of being cut.
 *
 * As in the editor, a part on a category of the other kind than the line carries the החזר tag, and a
 * gross-up part (a real item that nets against the line, FLOW-946) shows a minus, so the amounts add up
 * to the line. The server sends every part's amount positive. `ui/` does not import `screens/`, so the
 * amount is formatted here as `money()` in line-split-parts does.
 */
export function SplitPartsList({ read, categories = [], direction, lineCategoryId }: {
  read: LineSplitRead | null;
  categories?: readonly KindedCategory[];
  direction?: "income" | "expense";
  lineCategoryId?: string | null;
}) {
  if (read == null || read.parts.length === 0) return null;
  return (
    <ul className="ui-split-list" aria-label="חלקי הפיצול">
      {read.parts.map((part, index) => {
        const memo = part.memo?.trim() ?? "";
        const names = [part.category_name || "חלק", part.project_name].filter((name): name is string => name != null && name !== "");
        const reversal = part.grossUp !== true && direction != null && part.category_id !== lineCategoryId
          && isReversal(categories, part.category_id, direction);
        const amount = formatAmountText(part.amount_minor, read.currency, { detail: true });
        return (
          <li key={index} className="ui-split-list-part">
            <span className="ui-split-list-main">
              <span className="ui-split-list-name t-body">
                {names.join(" · ")}
                {reversal ? <> <ReversalTag /></> : null}
              </span>
              <bdi dir="ltr" className="ui-num ui-split-list-amount t-body">{part.grossUp === true ? `−${amount}` : amount}</bdi>
            </span>
            {memo === "" ? null : (
              <span dir="auto" className="ui-split-list-memo t-caption t-muted">
                {memo}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

import { formatAmountText } from "@flow/shared";
import type { LineSplitRead } from "../line-split";
import "./split-parts-list.css";

/**
 * FLOW-1374 (owner's pick, option 1): a split line's parts, read-only, on the line's screen. Each part
 * is its category (and project) and its amount; a part with a memo shows it as a muted second line
 * under them, so two parts on one category and project can be told apart. The memo is the person's
 * own text, so it takes its own direction and wraps instead of being cut.
 */
export function SplitPartsList({ read }: { read: LineSplitRead | null }) {
  if (read == null || read.parts.length === 0) return null;
  return (
    <ul className="ui-split-list" aria-label="חלקי הפיצול">
      {read.parts.map((part, index) => {
        const memo = part.memo?.trim() ?? "";
        const names = [part.category_name || "חלק", part.project_name].filter((name): name is string => name != null && name !== "");
        return (
          <li key={index} className="ui-split-list-part">
            <span className="ui-split-list-main">
              <span className="ui-split-list-name t-body">{names.join(" · ")}</span>
              <bdi dir="ltr" className="ui-split-list-amount t-body">
                {formatAmountText(part.amount_minor < 0n ? -part.amount_minor : part.amount_minor, read.currency, { detail: true })}
              </bdi>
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

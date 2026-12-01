import { PART_MEMO_MAX } from "../line-split";
import { PART_MEMO_LABEL, PART_MEMO_PLACEHOLDER, partMemoLabel } from "../line-split-copy";

/**
 * FLOW-1360: a split part's own memo, kept apart from the line's note.
 * FLOW-1371: its label stays visible once the box is filled, and the text sets its own direction.
 * The part list's fieldset disables it while a save is out or the line is blocked.
 */
export function PartMemo({ partKey, no, value, onChange }: {
  partKey: string;
  no: number;
  value: string | undefined;
  onChange: (memo: string) => void;
}) {
  const id = `lsplit-memo-${partKey}`;
  return (
    <div className="ui-lsplit-memo-field">
      <label className="ui-lsplit-memo-label" htmlFor={id}>{PART_MEMO_LABEL}</label>
      <input
        type="text"
        id={id}
        className="ui-field-control ui-lsplit-memo"
        aria-label={partMemoLabel(no)}
        placeholder={PART_MEMO_PLACEHOLDER}
        value={value ?? ""}
        maxLength={PART_MEMO_MAX}
        dir="auto"
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => { onChange(event.currentTarget.value); }}
      />
    </div>
  );
}

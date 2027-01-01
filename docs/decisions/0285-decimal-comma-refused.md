# An amount with a decimal comma is refused, never read

**Date:** 2027-01-01
**Status:** Accepted (FLOW-1453; the owner's decision of 2027-01-01).

## Context

Every place that read an amount removed commas first, so `300,00` was stored as 30,000 and `12,5` as 125. The flow-mcp tools did it in the parser; the app's money fields did it while the text was typed.

## Decision

1. A comma separates thousands and nothing else: a first group of one to three digits not starting with 0, then groups of exactly three. Anything else is refused, and the person or assistant is asked for a decimal point. No amount is guessed, and a comma is never read as a decimal point.
2. In the assistant's tools, spaces between real thousands groups (`1 234.50`) are read as before; other inner spaces are refused.
3. In the app, a typed or pasted comma that is not a thousands separator stays in the field, with the message `כתבו נקודה עשרונית במקום פסיק.`, and nothing is saved until it is fixed. While the text being typed can still become thousands (`1,`, `1,50`) the message waits for a blur or a save attempt. The Arabic decimal mark (U+066B) is refused the same way.
4. A refused text's digits are not taken while the field still says the same. The field remembers the text by its digits and points (`300,00` is `30000`), and while it reads the same it is not taken, however it got there: the comma taken out, a letter or a space typed, the comma replaced by a letter, one of several commas taken out, undo or redo. The text and caret stay as they are, the field says `הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.` (on a percent without the word הסכום), and no blur, key, tap or timer changes that. A different digit or point is judged on its own. So is the whole text pasted again (`30,000` over it), but not a keyboard's rewrite of it. A value set from outside (loaded, reset, reopened) starts afresh; a refused text it arrives with is remembered. The add form's amount does the same.

## Alternatives rejected

- **Take the joined amount once the person leaves the field or tries to save.** The browser sends keydown, keypress and click as separate events, and a double tap or a sheet that saves on close can act twice, so a save could store 30,000 in the step that first showed it.

- **Read `300,00` as 300.00.** `1,500` would then be one and a half or fifteen hundred depending on the reader; the owner ruled out guessing.

## Consequences

- A person who did mean the joined digits (30,000 from `300,00`) makes one more edit: a digit deleted and typed again, or the amount pasted over the whole text.
- Deleting `,00` from `300,00` in one edit (a selection or a cut) leaves a `300` that is taken at once, since its digits changed. Backspace one character at a time is different: `300,00`, `300,0`, `300,`, `300`. The text `300,` is itself refused and reads `300`, so that `300` waits with the message, until a point and a digit are added or the amount is typed or pasted again.
- `1,500` cut back one Backspace at a time: in a field that writes its own commas the steps are `150`, `15`, `1`, each taken. The add form writes none: `1,50`, `1,5` and `1,` are refused, and the `1` after them waits with the message until a digit or point changes.
- `12,500` cut from the front down to `500` is taken, in every field. `,50` with its comma taken out is not.
- A stray comma typed into `1,500` and removed needs one more edit; the message says what to do.
- A phone whose decimal keypad offers only a comma (a region that writes decimals with one) can enter whole amounts, but no decimal from that keypad.
- Percent fields are not amounts and are unchanged.

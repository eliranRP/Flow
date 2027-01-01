# An amount with a decimal comma is refused, never read

**Date:** 2027-01-01
**Status:** Accepted (FLOW-1453; the owner's decision of 2027-01-01).

## Context

Every place that read an amount removed commas first, so `300,00` was stored as 30,000 and `12,5` as 125. The flow-mcp tools did it in the parser; the app's money fields did it while the text was typed.

## Decision

1. A comma separates thousands and nothing else: a first group of one to three digits not starting with 0, then groups of exactly three. Anything else is refused, and the person or assistant is asked for a decimal point. No amount is guessed, and a comma is never read as a decimal point.
2. In the assistant's tools, spaces between real thousands groups (`1 234.50`) are read as before; other inner spaces are refused.
3. In the app, a typed or pasted comma that is not a thousands separator stays in the field, with the message `כתבו נקודה עשרונית במקום פסיק.`, and nothing is saved until it is fixed. While the text being typed can still become thousands (`1,`, `1,50`) the message waits for a blur or a save attempt. The Arabic decimal mark (U+066B) is refused the same way.
4. Taking a refused comma out does not join the digits: the field shows what is left, with the caret where it was, says `הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.`, and nothing is saved until another edit (a point, or any other change to the digits). No blur, key, tap or timer takes the amount, and neither does undo or redo. On a percent the message drops the word הסכום. Taking out a stray comma that leaves the amount accepted before it, or only a leading comma, is taken at once. Deleting the comma together with everything after it joins nothing, so `300,00` cut back to `300` is taken at once. The add form's amount does the same.

## Alternatives rejected

- **Take the joined amount once the person leaves the field or tries to save.** The browser sends keydown, keypress and click as separate events, and a double tap or a sheet that saves on close can act twice, so a save could store 30,000 in the step that first showed it.

- **Read `300,00` as 300.00.** `1,500` would then be one and a half or fifteen hundred depending on the reader; the owner ruled out guessing.

## Consequences

- A person who did mean the joined digits (30,000 from `300,00`) edits them once, for example by deleting and typing the last digit.

- A phone whose decimal keypad offers only a comma (a region that writes decimals with one) can enter whole amounts, but no decimal from that keypad.
- Percent fields are not amounts and are unchanged.

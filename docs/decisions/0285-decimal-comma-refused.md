# An amount with a decimal comma is refused, never read

**Date:** 2027-01-01
**Status:** Accepted (FLOW-1453; the owner's decision of 2027-01-01). Items 5 to 7 add percents (FLOW-1454) and second points (FLOW-1455).

## Context

Every place that read an amount removed commas first, so `300,00` was stored as 30,000 and `12,5` as 125. The flow-mcp tools did it in the parser; the app's money fields did it while the text was typed.

## Decision

1. A comma separates thousands and nothing else: a first group of one to three digits not starting with 0, then groups of exactly three. Anything else is refused, and the person or assistant is asked for a decimal point. No amount is guessed, and a comma is never read as a decimal point.
2. In the assistant's tools, spaces between real thousands groups (`1 234.50`) are read as before; other inner spaces are refused.
3. In the app, a typed or pasted comma that is not a thousands separator stays in the field, with the message `כתבו נקודה עשרונית במקום פסיק.`, and nothing is saved until it is fixed. While the text being typed can still become thousands (`1,`, `1,50`) the message waits for a blur or a save attempt. The Arabic decimal mark (U+066B) is refused the same way.
4. A refused text's digits are not taken while the field still says the same. The field remembers the text by its digits and points, leading zeros aside (`300,00` is `30000`, and `0,75` is `75`, so deleting the zero of `075` takes nothing), and while it reads the same it is not taken, however it got there: the comma taken out, a letter or a space typed, the comma replaced by a letter, one of several commas taken out, undo or redo. The text and caret stay as they are, the field says `הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.` (on a percent without the word הסכום), and no blur, key, tap or timer changes that. A different digit or point is judged on its own. So is the whole text pasted again (`30,000` over it), but not a keyboard's rewrite of it. A value set from outside (loaded, reset, reopened) starts afresh; a refused text it arrives with is remembered. The add form's amount does the same. Every text refused since a different amount was last taken is remembered, not only the last one. One digit typed into an emptied field starts over, a composing keyboard's too. A text with a point in it is also remembered with every separator gone (`1.234.50` and `1.234,50` as `123450`), so taking them all out does not take the joined digits. A text that waits under item 7 is remembered the same way. A figure the field would have to cut (`150.500` in the add form) is not a different amount.
5. A percent has no thousands, so a percent field refuses every comma, with the same message, at once. Item 3's timing for text that can still become thousands does not apply, and item 4 does (without the word הסכום).
6. An amount or a percent with more than one decimal point is refused the same way, never cut at the second point: the text stays, the field says `השאירו נקודה עשרונית אחת.` at once, and nothing is saved until it is fixed. A comma's message wins when both are wrong. A text with one point again is judged on its own, so a point typed by accident comes out in one edit. One exception is item 4's joined digits. In a pasted amount, the points of a currency word after the last digit (`1,500.00 ש.ח`) are not decimal points; the add form, which takes no currency word, is unchanged.
7. A second exception: when taking a point out of a refused text would leave more decimals than the field keeps (`1.234.50` to `1.23450`), the field does not cut them to `1.23`. It shows the text as it is and says `הסכום לא נקלט. הקלידו שוב.` until the next edit leaves something it can take whole. A text that waits with a point in it always says this one, never to add a point.

## Alternatives rejected

- **Take the joined amount once the person leaves the field or tries to save.** The browser sends keydown, keypress and click as separate events, and a double tap or a sheet that saves on close can act twice, so a save could store 30,000 in the step that first showed it.

- **Read `300,00` as 300.00.** `1,500` would then be one and a half or fifteen hundred depending on the reader; the owner ruled out guessing.

## Consequences

- A person who did mean the joined digits (30,000 from `300,00`) makes one more edit: a digit deleted and typed again, or the amount pasted over the whole text.
- Deleting `,00` from `300,00` in one edit (a selection or a cut) leaves a `300` that is taken at once, since its digits changed. Backspace one character at a time is different: `300,00`, `300,0`, `300,`, `300`. The text `300,` is itself refused and reads `300`, so that `300` waits with the message, until a point and a digit are added or the amount is typed or pasted again.
- `1,500` cut back one Backspace at a time: in a field that writes its own commas the steps are `150`, `15`, `1`, each taken. The add form writes none: `1,50`, `1,5` and `1,` are refused, and the `1` after them waits with the message until a digit or point changes.
- `12,500` cut from the front down to `500` is taken, in every field. `,50` with its comma taken out is not.
- A stray comma typed into `1,500` and removed needs one more edit; the message says what to do.
- `1.234.567` with both points taken out, meant as `1234567`, waits for one retype.
- A sentence's last point pasted with the amount (`1,500.50.`) is a second point; one Backspace removes it.
- A phone whose decimal keypad offers only a comma (a region that writes decimals with one) can enter whole amounts, but no decimal from that keypad.
- The percent fields of the member report are plain text fields with strict parsers: they refused a comma and a second point already, and are unchanged.

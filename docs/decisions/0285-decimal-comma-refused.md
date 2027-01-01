# An amount with a decimal comma is refused, never read

**Date:** 2027-01-01
**Status:** Accepted (FLOW-1453; the owner's decision of 2027-01-01).

## Context

Every place that read an amount removed commas first, so `300,00` was stored as 30,000 and `12,5` as 125. The flow-mcp tools did it in the parser; the app's money fields did it while the text was typed.

## Decision

1. A comma separates thousands and nothing else: a first group of one to three digits not starting with 0, then groups of exactly three. Anything else is refused, and the person or assistant is asked for a decimal point. No amount is guessed, and a comma is never read as a decimal point.
2. In the assistant's tools, spaces between real thousands groups (`1 234.50`) are read as before; other inner spaces are refused.
3. In the app, a typed or pasted comma that is not a thousands separator stays in the field, with the message `כתבו נקודה עשרונית במקום פסיק.`, and nothing is saved until it is fixed. While the text being typed can still become thousands (`1,`, `1,50`) the message waits for a blur or a save attempt. The Arabic decimal mark (U+066B) is refused the same way.
4. Taking a refused comma out does not join the digits there and then: the text and caret stay, so a point can go where the comma was. The amount is formatted, and can be saved, only after the next edit or after the person leaves the field or tries to save; that first try does not save it.

## Alternatives rejected

- **Read `300,00` as 300.00.** `1,500` would then be one and a half or fifteen hundred depending on the reader; the owner ruled out guessing.

## Consequences

- A phone whose decimal keypad offers only a comma (a region that writes decimals with one) can enter whole amounts, but no decimal from that keypad.
- Percent fields are not amounts and are unchanged.

# A renovation's profit is "רווח", not "רווח נקי"

**Date:** 2026-12-04
**Status:** Accepted (owner, 2026-12-04: the glossary wins, "רווח", for the Clean & Lean review's finding L7, FLOW-1412)
**Amends:** [0261](0261-roi-and-deal-metrics.md)

Amends [0261](0261-roi-and-deal-metrics.md): its "net profit" is called "רווח" in the app. The figure and its working are unchanged.

## Context

0261 named a renovation's profit after the sale "net profit" (רווח נקי): the ARV less the selling costs, the purchase, the renovation and the holding costs. The money-terms glossary (DESIGN-RULES §3.6) says profit is "רווח", and that "נקי" means after tax. The figure is before tax, so "רווח נקי" misled, and the same page and the reports hub said "רווח" in one place and "רווח נקי" in another. The glossary also says "מחיר רכישה" for the purchase price, while the investment page's summary, the new-project form and several hints said "מחיר קנייה".

## Decision

The owner's pick, 2026-12-04:

- The app says "רווח", "רווח צפוי" and "רווח צפוי במכירה" wherever it said "רווח נקי", "רווח נקי צפוי" and "רווח נקי צפוי במכירה" (the investment page and its calculation sheet, the reports and the member report). "איך מחושב הרווח" replaces "איך מחושב הרווח הנקי".
- The purchase price is "מחיר רכישה" everywhere ("מחיר קנייה" and "מחיר הקנייה" are gone). In a list of costs the purchase bucket is "רכישה". "מאז הקנייה" and "מהקנייה", which count time from the purchase, stay.
- A test (`app/src/money-words.test.ts`) fails if any app file carries the old words.
- 0261's numbered points stand. Its use of "net profit" in point 2 and in `get_property_returns`' `netProfitMinor` field is the technical name; only what the app shows changes.

## Alternatives rejected

- Keeping "רווח נקי" for a renovation, as the V3-Calc-FlipProfit board draws it: two words for one figure, and "נקי" says after tax.
- Renaming the `netProfitMinor` field and the MCP output: it is not user-facing and a rename would break readers of the tool for no gain.

## Consequences

- The v3 canvas boards still carry the old words and are listed for the owner to update: `V3-Investment` (the title "רווח נקי צפוי במכירה", the breakdown's profit row, the ARV band row, the "flip • בשיפוץ" subtitle), `V3-Calc-FlipProfit`, `V3-Calc-Roi`, `V3-Calc-Roe` (the "רווח נקי" in their formulas) and `V3-Reports` (the hub cards' eyebrow, mini charts and figure-laden breakdown hints). The code follows this record and FLOW-1408 and FLOW-1411 where the boards differ.
- The exported P&L files (CSV, PDF, the accountant's grid) and the MCP cash-flow statement still carry "רווח נקי" in their rows. They are outside the app's screens and are a follow-up.
- The investment page's "מאיפה הרווח" lists the costs only; the profit is the page's one figure, at the top (FLOW-1408).

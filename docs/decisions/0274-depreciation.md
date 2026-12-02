# Fixed assets that post their own depreciation

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02: "We do need depreciation tracking", and "US tax methods" on the card)

## Context

A rental's depreciation was booked by hand: a journal entry per year or month (0228), worked out outside Flow. For US companies the owner wants depreciation tracked the way the tax return computes it, and posted to the books without anyone doing the math.

## Decision

1. **A fixed asset** (`public.fixed_assets`) has a name, a project, a class, the date placed in service, a cost basis, the part of it that is land (never depreciated), an expense category (default `Depreciation`, made when missing) and Accumulated depreciation as its account. Its months are `public.depreciation_rows`.
2. **The classes are the US tax ones** (IRS Pub 946): `residential_rental` (27.5 years) and `nonresidential_real` (39 years), straight-line with the mid-month convention (Tables A-6, A-7a); `macrs_3`, `macrs_5`, `macrs_7` (200% declining balance) and `macrs_15` (150%), half-year convention (Table A-1); and `straight_line` with a life and salvage the person gives. The months are the exact fractions (the table's percentages for MACRS, each year spread evenly over its months), rounded so they add up to the depreciable basis to the cent. Mid-quarter convention, bonus depreciation and section 179 are out of scope; they are booked by hand.
3. **Posting** is a prepaid schedule's (0233): each month is a journal entry dated the month's last day, expense on the project to Accumulated depreciation, no cash. A daily job (`flow-depreciation-post`) posts what is due; a write posts what is already due at once. Nothing posts on or before the books-closed date, and a close waits for the due months.
4. **Depreciation already booked** is adopted: `prior_depreciation_minor` through `prior_through` stands for those months (rows of kind `prior`, never posted), and the rest of the basis is spread over the later months in the schedule's proportions.
5. **Changes touch the future only.** The months posted stay as posted; what remains is spread again. The class and the date placed in service are fixed once a month is posted. A change is refused rather than dropping depreciation: `prior_through` over a posted month (`depreciation is already posted through prior_through`), a basis below the depreciation posted (`depreciation already posted is above the new basis`), or a change with no month left to carry it (`every month is posted: add the change as its own asset`). The asset reports `unadopted_manual_minor`, depreciation credited by hand to its account and project after `prior_through` that no schedule holds, so it is not counted twice unnoticed.
6. **Disposal** stops the schedule in its month; a backdated disposal posts again the months it changes (its month, or its year for MACRS), outside a closed period: half the month for the mid-month classes (nothing if placed in service the same month), half the year's for MACRS (none in the first year), the full month for straight-line. It reports the adjusted basis, the gain or loss against the proceeds, and the recapture (unrecaptured section 1250 gain for real property, section 1245 otherwise). It does not book the sale; the sale's lines do.
7. **A posted month is locked** like a prepaid entry (`private.prepaid_line_held`): no undo, delete, reversal or change but through the asset.
8. **MCP** (no screen in this phase): `create_fixed_asset`, `update_fixed_asset`, `dispose_fixed_asset`, `delete_fixed_asset` (owner or editor, idempotency key, undo kinds `fixed_asset_*`), `list_fixed_assets`, `get_fixed_asset` (any member). Every change is in the audit trail (0272).

## Alternatives rejected

- **Yearly entries**: the monthly P&L would jump each January.
- **The IRS tables' rounded percentages for the mid-month classes**: the rounded percentages do not add up to the basis; the exact fraction differs from them by less than a cent per thousand.
- **Booking the sale on disposal**: the sale already arrives as bank lines and kept-out categories; a second booking would count it twice.

## Consequences

- Depreciation appears in the project's P&L and the balance sheet's net book value every month.
- An asset placed in service years ago backfills every month at once unless the depreciation booked so far is given as prior.

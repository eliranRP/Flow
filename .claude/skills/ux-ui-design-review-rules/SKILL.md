---
name: ux-ui-design-review-rules
description: Use this when reviewing or improving an existing app screen, flow or design against practical UX/UI rules (hierarchy, onboarding, forms, tables on mobile, permissions, charts, motion).
---

# UX/UI design review rules

Rules distilled from Design Motion's public pattern breakdowns (https://designmotionhq.com/patterns). Sources: designmotionhq.com/patterns pages and Design Motion Facebook reels (captions, transcripts, on-screen text). Labels: "reel demo" = illustrative example from a reel; "(standard, not from Design Motion)" = industry standard such as WCAG.

**Open `rules/00-cheatsheet.md` first**: key numbers (value, rule, file §), the top 15 checks and the Clean & Lean checks. Then open the full rule file for anything you flag.

**Flow repo:** `docs/design/DESIGN-RULES.md` and the owner's decisions win over this skill. When a rule here disagrees, drop the finding and note the conflict once. `rules/clean-and-lean.md` already adapts its rules to them (see its "Flow note" lines).

## Rule format
Each rule is `### n. Title` with these fields (some omit fields that don't apply):
- **Rule**: what to do.
- **Why**: the reason / user effect.
- **Numbers**: concrete values and thresholds.
- **Schema**: ASCII/mermaid diagram of layout, states or timing.
- **Good vs Bad**: concrete examples.
- **How to check**: a testable inspection step.
- **Source**: pattern page and reel URLs.
- **Flow note**: (only in `clean-and-lean.md`) where a rule was adapted to a Flow decision in DESIGN-RULES.

Rules titled "(merged)" are one-line cross-references to the canonical rule in another file.

## Inputs
- The screen(s) or flow: live URL, screenshots, Figma, or code.
- Who it's for and the main task of each screen (if unknown, infer and state the assumption).
- Target viewports: always check desktop and ~375px mobile.

## How to run a review
1. For each screen, state its purpose and its single primary action.
2. Pass through the rule files in this order: hierarchy-and-actions → tables-and-responsive → forms-and-requests → onboarding-and-empty-states → feedback-and-states → data-viz → motion → visual-system-and-accessibility. Skip files that don't apply.
3. Exercise states, not just the happy path: empty, loading, error, offline, long data, keyboard-only, touch.
4. **Clean & Lean pass.** Open `rules/clean-and-lean.md`. First name the screen's one job and find its hero number (the figure the screen exists to show). Then check the screen against rules 1 to 22 of that file. Run rule 23 (the cut pass) last: try deleting each label, icon, line, badge, helper text and card; if nothing can go, say "already lean" and stop.
5. Record only real findings with evidence (what you saw, where). Cut findings (deletions) come before added elements; a fix that only adds a tooltip, icon or subtitle needs a reason.

## Output format
One row per finding, sorted by severity:

| # | Screen / element | Finding | Rule (file § n) | Severity | Concrete fix |

Severity: **High** = blocks a task, loses data, misleads, or fails accessibility; **Medium** = slows or confuses; **Low** = polish.
A fix must be specific (values, copy, component), e.g. "Right-align Amount column, font-variant-numeric: tabular-nums".
End with the top 3 fixes to do first.

## Rule index (142 rules, plus 23 Clean & Lean)
- `rules/00-cheatsheet.md`: key numbers + top 15 checks + Clean & Lean checks — open first
- `rules/hierarchy-and-actions.md`: Hierarchy, emphasis, containers, navigation, actions (14 rules)
- `rules/onboarding-and-empty-states.md`: Onboarding, empty states, success and progress (14 rules)
- `rules/forms-and-requests.md`: Forms, inputs, permissions, checkout, settings (21 rules)
- `rules/tables-and-responsive.md`: Tables, lists, mobile and responsive (27 rules)
- `rules/data-viz.md`: Charts and data visualisation (15 rules)
- `rules/feedback-and-states.md`: Feedback, loading, errors, notifications, undo, autosave (20 rules)
- `rules/motion.md`: Motion, gestures and animation (14 rules)
- `rules/visual-system-and-accessibility.md`: Tokens, type, colour, accessibility, CSS state (17 rules)
- `rules/clean-and-lean.md`: Clean & Lean: one job and hero number, say it once, quiet colour, short copy, calm states, RTL, final cut pass (23 rules, `§ n` = CL n)

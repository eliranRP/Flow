# Clean & Lean

Rules for cutting a screen down to what the user needs: one job, one hero number, few words, calm colour, no repeated facts. Built from agent design skills on GitHub and design guidance from Apple, Microsoft, IBM, Atlassian, Shopify, GOV.UK, Stripe, Mercury, Monzo, Intuit and Nielsen Norman Group (sources at the end). Written for a Hebrew, right-to-left, mobile-first bookkeeping PWA. Sample data is invented.

**Flow decisions win.** [docs/design/DESIGN-RULES.md](../../../../docs/design/DESIGN-RULES.md) and the other rule files come first. Where a rule here would contradict them, the rule is adapted and a **Flow note** says how. Rules 3, 5 and 17 are new; the others refine rules that already exist, and each of those rules has a "See also" line pointing here.

Severity hint: 2, 9, 11 and 22 are usually **high** (they mislead or break the numbers); the rest are **medium/low**.

Format: `### n. Title (CLn)`, then **Rule**, **Why**, **Good vs Bad**, **How to check**, **Source**. "Flow note" appears only where the repo's decisions change the rule.

---

### 1. One job, one primary action per screen (CL1)

**Rule** Name the screen's job in one sentence. Exactly one filled/accent control serves it. Everything else is secondary, a text link, or in a menu. A primary button never sits in a list row; a card holds at most one, and only when it is the focused item (the review card's אישור).

**Why** Equal buttons force a choice before every task, and every extra element competes with the relevant ones (NN/g).

**Good vs Bad**
```
Bad : Home has filled buttons "הוצאה", "הכנסה", "סריקת קבלה", "ייצוא"
Good: one + button opens a sheet with income, expense and scan; export lives in a menu
```

**How to check** Count primary-variant buttons per route (at most 1, none inside a list row; a card's only when it is the focused item). Blur a screenshot: one control should still stand out.

**Flow note** The repo already allows "filled violet at most about twice per screen area" (DESIGN-RULES §2.1, §5). Treat that as the ceiling, one as the goal.

**Source** hierarchy-and-actions § 1; refactoring-ui-skill; ui-ux-pro-max-skill (`primary-action`); impeccable (distill); Shopify layout; Android Material 3 page (button emphasis).

---

### 2. One hero number per card, one dominant number per screen (CL2)

**Rule** A card holds a label, one big figure and at most one comparison line that names what it compares to ("▲ 12% מנובמבר"). One number on the screen is clearly the largest. Each value is encoded once (see § 3).

**Why** Equal tiles make every number equally loud. An arrow, a percent, the word "up" and a sentence for one value is one fact said four times.

**Good vs Bad**
```
Bad : four identical tiles, each with sparkline, icon, arrow, percent and a sentence
Good: one big profit figure with one change line; the other figures in plain rows below
```

**How to check** Rank the font sizes of the numbers in a screenshot: exactly one is largest. Count the encodings per value: at most two (number plus one change cue).

**Flow note** Matches Home's "calm hero" and the Amount roles (band 52, card 28); a tile's sparkline, tally or icon is not added (DESIGN-RULES §5, "don't add hints, legends, status chips to every row").

**Source** unslop (stat cards); unslop-ui (U14, U23); data-viz § 11; Monzo home screen post; NN/g dashboards.

---

### 3. Say it once (CL3)

**Rule** Each fact appears once per screen: a title is not repeated as a section heading, a status is not drawn as badge plus coloured text plus icon, and a total is not shown in both header and footer.

**Why** Repetition costs reading time and makes people check that the copies match.

**Good vs Bad**
```
Bad : header "חשבוניות" and a card titled "החשבוניות שלך"; a row with a red "באיחור" chip, red text and ⚠
Good: the header names the page; each row has one "באיחור" cue
```

**How to check** Look for duplicate strings or values in the text of one viewport. Count status cues per row: at most one.

**Source** Shopify content and layout guidance; impeccable (distill); unslop-ui (U7, U14).

---

### 4. Label only what is ambiguous; delete chrome that narrates (CL4)

**Rule** Delete: eyebrow labels that only restate the heading, subtitles that repeat the heading, helper text that describes what a control visibly does, "·"-joined `label: value` strings, decorative badges and coloured edge stripes. Form fields always keep a visible label.

**Why** Chrome looks like content and pushes the real figures down a 375px screen.

**Good vs Bad**
```
Bad : heading "סקירה כללית" over "לוח בקרה", then "כאן תוכל לראות את כל הנתונים"
Good: "דצמבר 2026"
Bad : "סכום: ₪350 · קטגוריה: דלק · סטטוס: שולם"
Good: "דלק" on the start side, "₪350" on the end side
```

**How to check** Grep for uppercase or tracked label classes above headings, and for helper text starting "כאן" or "לחצו". For each paragraph under a heading ask: does it add a fact?

**Flow note** A short status or time line may still use the Hebrew middle dot (DESIGN-RULES §3.6, §3.7); the cut applies to joining labelled fields. The ScreenHeader kicker that becomes Back's label (§3.7) stays, and so does the IconRow label above its value.

**Source** unslop-ui (U1, U3, U4, U6, U7, U9, U24); Anthropic frontend-design skill; hallmark (Floor rules); hierarchy-and-actions § 9; tables-and-responsive § 5.

---

### 5. Progressive disclosure, two levels at most (CL5)

**Rule** Show the frequent items first. Put rare ones behind one trigger whose label says what it reveals ("עוד פרטים"). Never go more than two levels deep. Never hide what the user needs to decide.

**Why** A smaller first view shows what matters and cuts errors. Three or more levels lose people (NN/g).

**Good vs Bad**
```
Bad : an expense form with 14 fields on first render
Good: amount, supplier, date; "עוד פרטים" for the rest; VAT filled in automatically
```

**How to check** Count controls on first render of a mobile form (flag more than about 5 to 7). Flag nesting three deep. Each trigger names what it opens.

**Flow note** Flow's form of this is the sheet and the next screen: overview screens link inward instead of piling figures on (DESIGN-RULES §6, guide §1 P3).

**Source** NN/g progressive disclosure; Apple layout guidance; GOV.UK question pages; impeccable (distill).

---

### 6. Space groups things, not lines (CL6)

**Rule** Make the gap between groups larger than the gap inside them before reaching for a border or `<hr>`. Keep spacing on the 4px grid, from tokens.

**Why** Lines add ink without adding information. More space around an element also draws focus (Fluent).

**Good vs Bad**
```
Bad : each section a bordered card with an <hr> under its heading and a divider between every row
Good: 32px between sections, 8-12px inside, no rules
```

**How to check** Grep `border`, `divide-`, `<hr`, `Divider` per screen. Confirm the gap between groups exceeds the gap within. Find off-scale values such as `13px`.

**Flow note** Stronger than the generic rule: flat lists have **no** row hairlines and month groups sit 32px apart (DESIGN-RULES §2.4, decision 0120). Only an inset list inside a card keeps one `--color-line` hairline between rows.

**Source** Fluent 2 layout; refactoring-ui-skill; unslop (spacing); Atlassian spacing; hierarchy-and-actions § 5; tables-and-responsive § 8.

---

### 7. Keep structure flat (CL7)

**Rule** Never more than two containers deep. A card is for one focused item or summary with its own action. A collection is a plain list on the page background.

**Why** Nested boxes stack borders and padding and squeeze a phone screen.

**Good vs Bad**
```
Bad : a card holding three mini-cards, each holding a chip
Good: a heading and three list rows
```

**How to check** In the DOM, find card-styled elements (radius plus background) inside other card-styled elements.

**Flow note** Same as DESIGN-RULES §2.1: flat lists on the background, a 20px card only for a focused item or summary.

**Source** impeccable (distill); hallmark (Floor rules); taste-skill ("two boxes deep at most"); hierarchy-and-actions § 4.

---

### 8. Neutral surfaces, one accent, colour only for meaning (CL8)

**Rule** Surfaces, borders and text come from the neutral scale. The accent marks the primary action, the current selection or the key number. Signal colours mean state, never categories or decoration. Colour is never the only cue.

**Why** In a finance tool colour means alarm. Spending it on chrome hides real problems.

**Good vs Bad**
```
Bad : rainbow category pills, a gradient header, a green "הוספה" button beside a green profit
Good: categories in neutral text, violet only on the primary button, red only for an invoice over 30 days
```

**How to check** List the non-neutral colours on each screen. Grep `bad`/`warning`/`income` tokens on things that are not statuses. Every coloured status also has text, a sign or a mark.

**Flow note** Violet is the one accent. Green means money in and nothing else, always with "+"; at most one signal colour per screen; status is coloured text or a 6px dot (DESIGN-RULES §2.1). No gradients (the loading shimmer is the one exception).

**Source** Fluent 2 colour; Shopify visual design; Apple colour guidance; unslop; impeccable (operate); hierarchy-and-actions § 2; data-viz § 3 and § 10.

---

### 9. Income and expense: sign first, colour second, no red for normal spending (CL9)

**Rule** Direction is shown by a sign (or ▲/▼) and colour only reinforces it. Red is for a real problem: a loss, an overdue bill, an overspent budget. Signed values sit in an LTR isolate so the sign stays in front of the number in RTL.

**Why** Colour alone fails colour-blind users, and a screen of red expense rows reads as an emergency.

**Good vs Bad**
```
Bad : every expense in red with no sign; "12%+" after bidi scrambling
Good: "−₪350" in the normal text colour, "+₪1,200" in income green, red only on a loss
```

**How to check** Is red applied to every negative amount? Render negatives and signed percents in RTL: the sign stays on the start side of the digits. In a greyscale screenshot, is direction still clear?

**Flow note** This is the repo's rule already, so use it as written: money in is `income` green with "+", money out stays `text` with U+2212 before ₪, a loss is `bad`, a figure under a label "הוצאות" carries no minus, and a number is never red or green without ▼, ▲ or a sign (DESIGN-RULES §3.5, §5).

**Source** NN/g visual indicators and dashboards; Shopify visual design (red only for blocked or failed); unslop (RTL reference). "No red for normal spending" is this skill's own reading of those sources.

---

### 10. One type scale, two or three weights (CL10)

**Rule** Every size and weight is a named role token. Hierarchy comes from size and colour, not from bold. No raw `text-[..px]`, no 300, 800 or 900. Body and inputs at 16px or more on mobile.

**Why** Each extra size or weight is one more level to decode. Material 3 itself trims its 15 styles to about five.

**Good vs Bad**
```
Bad : eleven sizes, bold labels and bold values
Good: roles from the scale, muted 400 labels and 500 values
```

**How to check** Collect computed font sizes and weights for a screen; each must match a role. Grep `font-bold`, `font-black`, `text-[`.

**Flow note** Adapted. The generic "4 to 5 sizes" and "use Heebo" parts are dropped: Flow has a 16-role scale in Rubik at 400/500/600 (700 is the wordmark only), and a new size is a new role (DESIGN-RULES §2.3). Check against the role table, not a count.

**Source** Android Material 3 page; impeccable (distill); unslop (type); refactoring-ui-skill; Apple typography; Carbon typography; GOV.UK type scale; Vercel web-interface-guidelines; visual-system-and-accessibility § 3.

---

### 11. One money format, from the shared formatter, with tabular figures (CL11)

**Rule** Every amount comes from the one shared formatter and the `Amount` component. One decimal policy per context, never mixed in one view. Use `tabular-nums`. Do not shorten an amount where precision matters.

**Why** Mixed formats look like errors in a bookkeeping app (Intuit, Shopify: "avoid shortening numbers").

**Good vs Bad**
```
Bad : "₪48210", "124,860.40 ש״ח" and "12.5K" on one screen
Good: "₪48,210", "₪124,860", "₪12,500"
```

**How to check** Grep for template strings like `` `₪${ ``, `toFixed(2)` and "ש״ח" glued to numbers. Confirm amounts go through `formatAmount` or `<Amount>`. Grep `tabular-nums`.

**Flow note** Adapted. Do **not** use `Intl.NumberFormat('he-IL', {style:'currency'})`: it puts ₪ after the number. Flow writes `₪200,000` (before the digits, no space), whole shekels on summaries, agorot only on detail, the review card and edit fields and only when non-zero, and never "1.3M" or "אלף" (DESIGN-RULES §3.5). Transaction rows show small raised cents, ".00" included (decision 0120 point 6; §2.8 #5). That also overrides data-viz § 13 (abbreviate, exact on hover) for Flow's figures.

**Source** Intuit content design (numbers); Shopify grammar and mechanics; Atlassian language and grammar; unslop (numbers); Vercel web-interface-guidelines (`tabular-nums`); visual-system-and-accessibility § 4; data-viz § 15.

---

### 12. Lists: name and amount on one line, one density, no controls in the row (CL12)

**Rule** Name on the start side, amount on the end side with tabular figures. An optional muted second line holds the one thing worth saying (date or category). One row height per list. The whole row is the tap target.

**Why** Mercury moved the amount column next to the merchant name to make activity "easier to parse and scan".

**Good vs Bad**
```
Bad : five columns squeezed into 375px, centred amounts, edit and delete icons on every row
Good: two-line rows, amount at the end; tapping opens the detail
```

**How to check** Amount cells are end-aligned with `tabular-nums`. All rows in a list share one height. No buttons inside a row.

**Flow note** Flat lists have no chevrons, except a transaction row that opens its detail (§2.8 transaction row, FLOW-328); an inset row uses the ListRow `control` (chevron, radio, check or switch, §2.8 #3). A swipe action must have a visible fallback (tables § 26). No hairlines on flat lists (see § 6).

**Source** Mercury (new transactions post); GOV.UK table component; Carbon data table; Shopify layout; tables-and-responsive § 3 and § 7.

---

### 13. Quiet loading (CL13)

**Rule** Show nothing before the skeleton delay. Skeletons are the height and shape of what replaces them, for full-view lists and cards. A small spinner lives inside one control or module. Never blank the tab bar or the period bar, and never replace data that is already on screen with a full-screen spinner.

**Why** Flashing loaders feel slower than the wait itself (Stripe: 200 to 300ms delay for most fetches).

**Good vs Bad**
```
Bad : a full-screen spinner every time the month changes
Good: the old month stays, a small indicator after 300ms, new rows crossfade in
```

**How to check** Throttle to Fast 3G: no layout shift when content lands, navigation stays visible, a fast response shows no loader at all. Grep stray `animate-pulse` and `animate-spin`, ignoring the skeleton and spinner components.

**Flow note** Matches the repo's tokens: `--skeleton-delay` 300ms, `--motion-fade` 200ms crossfade, a skeleton that counts the hints its rows will carry (DESIGN-RULES §2.7, §3.7). The shimmer is the one allowed gradient. See also feedback-and-states § 2 for the wait thresholds.

**Source** Stripe Apps loading pattern; NN/g progress indicators and skeleton screens; Carbon loading pattern; Apple loading guidance; Vercel web-interface-guidelines; impeccable (operate).

---

### 14. Quiet empty states: what is missing, plus one matching action (CL14)

**Rule** A short title that says what is missing. One line saying when data will appear. At most one button, whose wording matches the title. When a filter finds nothing, say so plainly. Hide filters and tabs until there is data.

**Why** An illustration, a joke and three buttons turn an empty view into a poster. Stripe: the title says what is missing; the action matches it.

**Good vs Bad**
```
Bad : 240px illustration, "אופס! נראה שאין כאן כלום עדיין", and three buttons
Good: icon, "אין הוצאות החודש", "הוצאות שיתווספו יופיעו כאן.", one button
```

**How to check** Render each list with no data and with a filter that matches nothing. At most one button; count the words of the line; the button's noun matches the title's.

**Flow note** The softening "icon optional" is **dropped**: Flow's empty state is icon (64px), title, one line and at most one button, with no emoji and the action as the 44px secondary button (DESIGN-RULES §2.4, §2.8). A filter that misses offers the wider search as a row, not an empty state (FLOW-342).

**Source** Stripe Apps empty-state pattern; Atlassian empty-state message guidance; Carbon empty states pattern; NN/g empty states; onboarding-and-empty-states § 6 to § 9.

---

### 15. Short copy, one word per concept (CL15)

**Rule** Headings and card titles are five words or fewer. A toast is one short line. A hint is one short sentence. No exclamation marks, greetings or hype. One word per concept across the app.

**Why** On 375px every extra word wraps a line, and consistent words teach the product.

**Good vs Bad**
```
Bad : "!ברוכים הבאים 👋", "לחצו כאן כדי להוסיף הוצאה חדשה למערכת", "הפעולה בוצעה בהצלחה רבה!"
Good: "דצמבר 2026", "הוצאה חדשה", "ההוצאה נשמרה"
```

**How to check** Lint string files for word counts, `!`, emoji and greetings. Grep synonyms of each core noun (money terms table).

**Flow note** Adapted. "Verb plus object" buttons are **dropped**: Flow copy is gender-neutral, with plural imperatives ("העלו") and noun buttons ("שמירה", "ביטול"), and every money word comes from the money-terms table (DESIGN-RULES §3.6). Toast timing and wording follow §2.8.

**Source** Apple writing guidance; Stripe Apps (toasts); GOV.UK question pages (hint text); Atlassian language and grammar; Shopify content; unslop-ui; hierarchy-and-actions § 15.

---

### 16. Icons only when they carry meaning or are the control (CL16)

**Rule** One icon set, one size, one stroke, in the text colour. Remove decorative icons in headings, labels and KPI tiles, emoji used as icons, and arrows glued to button text. An icon-only button is for a universal action and has an `aria-label`. Tab-bar items always have a text label.

**Why** An icon next to words that already say the same thing is noise, and an obscure icon is a wasted feature (NN/g).

**Good vs Bad**
```
Bad : 💰 "הכנסות", 📉 "הוצאות", tinted icon discs on every row, "המשך →"
Good: plain labels; a chevron only where a row opens a detail
```

**How to check** Grep emoji in strings. One icon source and one size token. No icon repeating the label beside it. Directional icons follow RTL.

**Flow note** Flat lists carry no chevron, except a transaction row that opens its detail (§2.8 transaction row, FLOW-328); inset rows use the ListRow `control` chevron (§2.8 #3). Chevrons are SVG: `back` already points right, so do not flip it again; do not mirror +, ✓, ✕, search, calendar or ▼/▲ (DESIGN-RULES §3.4). Transaction rows keep their one grey source icon.

**Source** NN/g icon usability; unslop (icons); unslop-ui (U11, U21); hallmark (Floor rules); visual-system-and-accessibility § 13.

---

### 17. Badges and dots only for real, current state (CL17)

**Rule** A badge or dot renders from data (`status === 'overdue'`), at most one per row. No decorative "חדש", "Beta", "AI" or "Pro" marks. No pulsing dot unless something is live. Counts are plain text or one count mark.

**Why** Fake markers teach people to ignore the real ones.

**Good vs Bad**
```
Bad : a "חדש" badge that stays for months; a hard-coded pulsing "מסונכרן"
Good: muted "סונכרן לפני 5 דקות", computed from the last sync time
```

**How to check** Read each badge's render condition: it must read data. Flag hard-coded badges and `animate-ping` or `animate-pulse` on non-live markers.

**Flow note** The 6px status dot and the count mark on an icon (late recurring items) are existing parts and stay, as long as they are data-driven.

**Source** unslop-ui (U6, U9, U10); Shopify visual design (one severity signal per row); unslop.

---

### 18. One list density per page, sized for thumbs (CL18)

**Rule** One density per page. Group rows under date or month heads instead of repeating the date in every row. Targets are at least 44px.

**Why** Mixed densities feel disjointed, and a repeated date is duplicated information (§ 3).

**Good vs Bad**
```
Bad : 72px cards, then 36px rows, "04/12/2026" repeated 30 times
Good: month heads "דצמבר", 64px rows, date only where it differs
```

**How to check** Measure row heights per list. Look for the same date string repeated within a group. Hit areas at least 44×44.

**Flow note** Flat rows are about 64px (`--row-height`); month heads are `section` 20/500 and groups sit 32px apart (DESIGN-RULES §2.3, §2.4). The 40/48 compact and default heights in tables § 9 apply only where a list is denser by design.

**Source** Shopify layout (one density per page); Carbon data table; Fluent 2 layout; Vercel web-interface-guidelines; tables-and-responsive § 9 and § 21.

---

### 19. Calm motion (CL19)

**Rule** Motion only explains a change. Durations and easings come from the motion tokens. Animate only `transform` and `opacity`. No loops except the skeleton pulse and the inline spinner, no bounce, no `transition: all`, no hover scale, no figure that counts up from zero. Honour reduced motion.

**Why** A bookkeeping app opens many times a day, so motion on frequent actions becomes waiting (Apple, NN/g).

**Good vs Bad**
```
Bad : every card staggers in on every visit, the balance counts up from 0, buttons bounce
Good: content appears at once, a saved row eases in over about 200ms, the figure updates in place
```

**How to check** Grep `transition-all`, `animate-bounce`, `spring`, raw `ms` values outside tokens, and animated `width`, `height`, `top`, `left`. Test with reduced motion on. Count animations running on route load. Ignore the skeleton and spinner components when grepping `animate-pulse` and `animate-spin`.

**Flow note** Adapted. "No page-load choreography" is relaxed to what the repo allows: one page-enter stagger of the first five blocks at 40ms, press at 120ms with scale .985, the one-time cold-start splash, and the other `--motion-*` tokens in §2.7. `--motion-bar-grow` (480ms) is the longest transition on a page; the splash, the peek hint (900ms) and the loading loops (spinner, pull spin, pulse, indeterminate bar) run longer by design. The pull-to-refresh screen moving by `top` is the one allowed non-transform animation (DESIGN-RULES §2.7).

**Source** NN/g animation duration; Carbon motion; Apple motion guidance; impeccable (operate, quieter); Vercel web-interface-guidelines; unslop; motion § 1, § 3, § 15.

---

### 20. Charts: one question, one accent, business units (CL20)

**Rule** The title states the question or takeaway. A line for a trend, bars for a comparison. No pie, donut, gauge or 3D. Accent on the current or forecast series, the rest neutral. Label series directly, not in a legend. Prefer units the owner thinks in (months of runway, ₪ per month) over percentages.

**Why** Length and position are read at a glance; area and colour are not (NN/g). Mercury shows a portfolio "denominated in months, the same language as your business".

**Good vs Bad**
```
Bad : a rainbow donut with a legend, and a gauge reading "בריאות פיננסית 72%"
Good: a sorted bar list of the top five categories, and "מספיק ל־4.5 חודשי הוצאות"
```

**How to check** Grep `Pie`, `Doughnut`, `Gauge`, `Radar`. Count colours per chart. The title states a takeaway, not a chart type.

**Flow note** Home carries no charts beyond its next-month block; extra figures and breakdowns go to the next screen (DESIGN-RULES §5, decision 0235). Apply this rule to screens that do chart.

**Source** NN/g dashboards (preattentive attributes); Mercury (Treasury post); Apple charting guidance; unslop-ui (U12 to U16); data-viz § 6 and § 9.

---

### 21. Home is status plus the next action (CL21)

**Rule** Home shows only the hero figure, a few supporting figures, what needs attention, and the primary action. Promotions and tips go elsewhere or appear once and can be dismissed.

**Why** Monzo's busy concepts were "overwhelming and confusing"; Shopify defines a home page as quick statistics and immediately actionable status.

**Good vs Bad**
```
Bad : balance, six tiles, three charts, tips, a referral banner and "מה חדש"
Good: profit, the pending card, the project rows, + for new
```

**How to check** Count the sections above the fold at 375×667. List each figure against the budget below. Flag any block that cannot be dismissed and is not status.

**Flow note** Adapted. Flow fixes Home's figure budget: the hero is company net profit, then one change, הכנסות, הוצאות, the pending summary, the unpaid total, at most five projects, and next month's forecast block (DESIGN-RULES §3.5, §5, decisions 0032, 0235). Letting the owner hide or reorder sections is **not** adopted; the budget is the rule.

**Source** Monzo (new home screen post); Shopify app home page guidance; NN/g dashboards.

---

### 22. Correct RTL is part of "clean" (CL22)

**Rule** `dir="rtl" lang="he"` on the root. Logical CSS only. Mirror only icons that show direction. Latin text, numbers and user input go in `<bdi>` or an LTR isolate. Phone, email and code inputs are LTR, visually end-aligned.

**Why** A mis-mirrored layout or a sign that jumps to the wrong side reads as broken.

**Good vs Bad**
```
Bad : "₪350-", a back arrow pointing left, a phone number written backwards
Good: "−₪350" isolated, a back chevron pointing right, an LTR phone field aligned to the end
```

**How to check** Grep `left:`, `right:`, `ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right` and `scaleX(-1)` on containers. Screenshot at 375px in RTL.

**Flow note** Repo specifics (DESIGN-RULES §3.4): the one allowed physical `text-align` is for LTR inputs; steppers use outward SVG chevrons, never ‹ ›; do not flip whole containers. Font is Rubik.

**Source** unslop (`references/rtl.md`); Apple layout guidance (right-to-left); Vercel web-interface-guidelines; tables-and-responsive § 7.

---

### 23. Final cut pass: remove one accessory (CL23)

**Rule** Run last. Try deleting each label, icon, line, badge, helper text and card. If nothing is lost, delete it with its wrapper, styles and imports. If nothing can go, report "already lean" and stop. Never change a lean screen just to change it.

**Why** The goal is "sufficient information, and only sufficient information" (NN/g). "Mystery is not minimalism" (impeccable) guards against cutting what the user needs.

**Good vs Bad**
```
Bad : a review whose fixes add a tooltip, an icon and a subtitle "to clarify"
Good: a review whose fixes are mostly deletions, each citing a rule
```

**How to check** Compare additions to deletions in the review output. Each element that stays gets one sentence on what it tells the user.

**Flow note** The same duty as CONTRIBUTING's "remove what your change leaves unused": a deleted element takes its component, story, test and CSS with it.

**Source** Anthropic frontend-design skill; dickwu apple-design-skill; NN/g aesthetic and minimalist design; impeccable (distill); unslop-ui; CONTRIBUTING.md.

---

## Sources

Fetched or read in a local clone on 2026-12-04. Anything not read is left out (see the end).

**Top GitHub design skills by stars** (star counts from the GitHub search on 2026-12-04; they change):

| Repo | Stars | Used for |
|---|---|---|
| https://github.com/anthropics/skills (`frontend-design`) | 204,241 | restraint, copy, one bold place |
| https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | 158,554 | primary action, tabular numbers |
| https://github.com/Leonxlnx/taste-skill | 125,440 | two boxes deep (the rest does not fit a calm app) |
| https://github.com/pbakaus/impeccable | 121,837 | distill, quieter, operate |
| https://github.com/Nutlope/hallmark | 66,653 | floor rules |
| https://github.com/heydamir/unslop | 25,984 | quiet chrome, numbers, RTL reference |
| https://github.com/dickwu/apple-design-skill | 5,663 | lenses, the "remove one accessory" check |
| https://github.com/vercel-labs/web-interface-guidelines | 1,333 | checkable rules |
| https://github.com/felipebasurto/unslop-ui | 1,093 | cutting labels and chrome |
| https://github.com/edisonmbli/refactoring-ui-skill | 605 | laws and audit order |

**Design guidance**
- Apple Human Interface Guidelines: https://developer.apple.com/design/human-interface-guidelines/ (layout, motion, loading, writing, branding, color, typography, charting-data)
- Material 3 (via Android's page; m3.material.io needs JavaScript): https://developer.android.com/develop/ui/compose/designsystems/material3
- Microsoft Fluent 2: https://fluent2.microsoft.design/design-principles, /layout, /color
- IBM Carbon: https://carbondesignsystem.com/patterns/empty-states-pattern/, /patterns/loading-pattern/, /elements/motion/overview/, /elements/typography/overview/, /components/data-table/usage/
- Atlassian: https://atlassian.design/foundations/content/designing-messages/empty-state, /foundations/spacing, /foundations/content/language-and-grammar
- Shopify: https://shopify.dev/docs/apps/design/layout, /visual-design, /content, /content/grammar-and-mechanics, /user-experience/app-home-page
- GOV.UK: https://www.gov.uk/guidance/government-design-principles, https://design-system.service.gov.uk/patterns/question-pages/, /components/table/, /styles/type-scale/
- Stripe: https://stripe.com/blog/accessible-color-systems, https://docs.stripe.com/stripe-apps/patterns/empty-state, /patterns/loading, /patterns/communicating-state
- Mercury: https://mercury.com/blog/new-transactions, https://mercury.com/blog/how-we-reinvented-mercury-treasury
- Monzo: https://www.monzo.com/blog/how-we-built-the-new-home-screen
- Intuit content design, numbers: https://contentdesign.intuit.com/style/numbers/
- Nielsen Norman Group: https://www.nngroup.com/articles/aesthetic-minimalist-design/, /minimize-cognitive-load/, /progressive-disclosure/, /dashboards-preattentive/, /visual-indicators-differentiators/, /icon-usability/, /animation-duration/, /progress-indicators/, /skeleton-screens/, /empty-state-interface-design/

**Not used, because not verified:** Revolut (403), Wise and Ramp (no public UI guidelines), Mercury on visual rules (no post), an Apple "eight principles" claim made in one repo, and an NN/g page on primary vs secondary buttons (404). Material 3's own site was not readable.

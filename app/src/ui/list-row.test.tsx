import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { List, ListRow, type StatementRowProps } from "./list-row";
import { lineTagText } from "./line-marks";
import { SuggestTag } from "./suggest-tag";
import { expectRtl, expectTarget, tokenValue } from "./test-support";

describe("ListRow", () => {
  it("draws a transaction row's initials in place of its source icon, and its tag line under the hint (FLOW-366)", () => {
    const { container } = render(
      <MemoryRouter>
        <ListRow
          variant="transaction"
          title="סטודיו גל"
          hint="דירת הגפן · חומרים"
          agorot={120_000n}
          sign="out"
          source="invoice"
          initials="סג"
          tagLine={lineTagText({ pending: true, inPnl: false, reason: "שיפוץ" })}
          href="/transactions/t9"
        />
      </MemoryRouter>,
    );
    const initials = container.querySelector(".ui-row-initials");
    expect(initials).toHaveTextContent("סג");
    expect(initials).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".ui-row-icon")).toBeNull();
    expect(container.querySelector(".ui-row-tagline")).toHaveTextContent("ממתין לאישור · שיפוץ · לא נספר ברווח");
  });

  it("gives a linked transaction row the trailing chevron (FLOW-328)", () => {
    const { container } = render(
      <MemoryRouter>
        <ListRow variant="transaction" title="מלט" agorot={-100n} sign="out" source="invoice" href="/transactions/t1" />
        <ListRow variant="transaction" title="ספק" agorot={-100n} sign="out" source="invoice" />
        <ListRow variant="transaction" title="ללא חץ" agorot={-100n} sign="out" source="invoice" href="/transactions/t2" chevron={false} />
      </MemoryRouter>,
    );
    const rows = Array.from(container.querySelectorAll(".ui-row"));
    expect(rows.map((row) => row.querySelector(".ui-row-chevron") != null)).toEqual([true, false, false]);
  });

  it("renders project, transaction, review, and supplier rows", () => {
    expectRtl();
    render(
      <MemoryRouter>
        <>
          <ListRow variant="project" title="הרצל" hint="רווחיות 27%" agorot={20000000n} href="/projects/1" />
          <ListRow variant="project" title="הפסד" agorot={-1000000n} loss />
          <ListRow variant="transaction" title="בנק" agorot={1200000n} sign="out" source="bank" />
          <ListRow variant="item" title="ביטוח המגן" hint="ספק · פטור ממע״מ" />
        </>
      </MemoryRouter>,
    );
    expectTarget(screen.getByRole("link", { name: /הרצל/ }));
    expect(screen.getByText("−₪10,000")).toHaveClass("ui-loss");
    expect(screen.getByText("ספק · פטור ממע״מ")).toBeInTheDocument();
    const txnAmount = screen.getByText("−₪12,000");
    expect(txnAmount.closest("bdi")).toHaveAttribute("dir", "ltr");
    expect(txnAmount.textContent).toBe("−₪12,000");
  });

  it("renders a USD transaction amount inside one bdi and honours project currency", () => {
    render(
      <MemoryRouter>
        <>
          <ListRow variant="transaction" title="Wire" agorot={125_000n} sign="out" source="bank" currency="USD" />
          <ListRow variant="project" title="Harbor" agorot={200_000n} currency="USD" />
        </>
      </MemoryRouter>,
    );
    const usdTxn = screen.getByText("−$1,250");
    expect(usdTxn.closest("bdi")?.textContent).toBe("−$1,250");
    // Project rows stay whole units.
    expect(screen.getByText("$2,000").textContent).toBe("$2,000");
    expect(screen.getByText("$2,000").querySelector(".ui-num-cents")).toBeNull();
  });

  it("renders static, button, danger, and selectable rows", () => {
    render(
      <MemoryRouter>
        <>
          <ListRow variant="static" title="אלפא" hint="עוסק מורשה" />
          <ListRow variant="button" title="חיבור Mercury" onClick={() => undefined} />
          <ListRow variant="danger" title="התנתקות" busy onClick={() => undefined} />
          <ListRow variant="selectable" title="וילה" selected onSelect={() => undefined} />
        </>
      </MemoryRouter>,
    );
    expect(screen.getByText("אלפא").closest(".ui-row")?.tagName).toBe("DIV");
    expect(screen.getByText("אלפא").closest(".ui-row-main")?.tagName).toBe("DIV");
    expect(screen.getByRole("button", { name: "חיבור Mercury" }).querySelector(".ui-row-main")?.tagName).toBe("SPAN");
    expect(screen.getByRole("button", { name: "התנתקות" }).querySelector(".ui-row-text")?.tagName).toBe("SPAN");
    expect(screen.getByText("אלפא").closest(".ui-row")).not.toHaveClass("ui-hit");
    expect(screen.getByRole("button", { name: "חיבור Mercury" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "התנתקות" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "וילה" })).toHaveAttribute("aria-pressed", "true");
  });

  it("uses a heading only on a static row", () => {
    render(
      <MemoryRouter>
        <>
          <ListRow variant="static" title="פג תוקף" heading />
          <ListRow variant="button" title="שורה" heading onClick={() => undefined} />
        </>
      </MemoryRouter>,
    );
    const heading = screen.getByRole("heading", { name: "פג תוקף" });
    expect(heading.tagName).toBe("H3");
    expect(heading.closest("span")).toBeNull();
    expect(screen.getByRole("button", { name: "שורה" }).querySelector("[role='heading']")).toBeNull();
    expect(screen.queryByRole("heading", { name: "שורה" })).not.toBeInTheDocument();
  });

  it("keeps an ltr title from the start", () => {
    render(
      <MemoryRouter>
        <ListRow variant="static" title="owner@example.com" ltrTitle />
      </MemoryRouter>,
    );
    const email = screen.getByText("owner@example.com");
    expect(email.tagName).toBe("BDI");
    expect(email).toHaveAttribute("dir", "ltr");
    expect(email.closest(".ui-row-title")).toHaveAttribute("dir", "ltr");
    expect(email.closest(".ui-row")?.tagName).toBe("DIV");
  });

  it("runs a Latin title LTR so a long one is cut at its end (FLOW-125)", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="Example Mortgage Home Loans" agorot={100n} sign="out" source="invoice" />
        <ListRow variant="transaction" title="Example Bank Loan" agorot={100n} sign="out" source="invoice" tag={<span>⊘</span>} />
        <ListRow variant="transaction" title="חשבונית 12" agorot={100n} sign="out" source="invoice" hint="מגדל הים · 03/10" />
        <ListRow variant="project" title="Villa 12 רעננה" agorot={100n} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Villa 12 רעננה")).not.toHaveAttribute("dir");
    const hint = screen.getByText("חשבונית 12").closest(".ui-row")?.querySelector(".ui-row-hint");
    expect(hint).toHaveClass("ui-row-hint-line");
    expect(hint).toHaveAttribute("data-clip-ok");
    // The words shrink; the date and the separator stay whole, so a line never ends on "·".
    expect(hint?.textContent).toBe("מגדל הים · 03/10");
    // Each part carries its separator in front, so a part that drops takes its "·" with it.
    expect([...(hint?.querySelectorAll(".ui-hint-part") ?? [])].map((part) => part.textContent)).toEqual(["מגדל הים", " · 03/10"]);
    // FLOW-168: a part with letters may shorten with "…" and takes its own direction; a date never shortens.
    const parts = [...(hint?.querySelectorAll(".ui-hint-part") ?? [])];
    expect(parts.map((part) => part.classList.contains("ui-hint-part-whole"))).toEqual([false, true]);
    expect(parts.map((part) => part.querySelector(".ui-hint-text")?.getAttribute("dir") ?? null)).toEqual(["auto", null]);
    expect(parts[1]?.querySelector(".ui-hint-sep")?.textContent).toBe(" · ");
    expect(screen.getByText("Example Mortgage Home Loans")).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("Example Mortgage Home Loans")).toHaveClass("ui-row-title-ltr");
    const tagged = screen.getByText("Example Bank Loan");
    expect(tagged).toHaveAttribute("dir", "ltr");
    expect(tagged.closest(".ui-row-title-with-tag")).not.toHaveAttribute("dir");
    expect(screen.getByText("חשבונית 12")).not.toHaveAttribute("dir");
  });

  it("hides a snippet title from screen readers and gives them the whole text, outside the title (FLOW-167)", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="…labour, inspection" titleFull="Service visit, parts, labour, inspection" wrapTitle agorot={100n} sign="out" source="bank" href="/transactions/1" />
      </MemoryRouter>,
    );
    const title = document.querySelector(".ui-row-title");
    expect(title).toHaveClass("ui-row-title-wrap");
    expect(title?.querySelector("[aria-hidden='true']")?.textContent).toBe("…labour, inspection");
    expect(title?.querySelector(".sr-only")).toBeNull();
    expect(screen.getByRole("link")).toHaveAccessibleName(/^Service visit, parts, labour, inspection/);
    expect(screen.getByRole("link")).not.toHaveAccessibleName(/…/);
  });

  it("names a snippet row with a described hint by its whole title (FLOW-167)", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="…labour, inspection" titleFull="Service visit, parts, labour, inspection" wrapTitle hint="06/08" describeHint agorot={100n} sign="out" source="bank" href="/transactions/1" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link")).toHaveAccessibleName("Service visit, parts, labour, inspection");
  });

  it("drops the chevron on a static row and exposes aria-expanded on a disclosure", () => {
    const { container } = render(
      <MemoryRouter>
        <>
          <ListRow variant="static" title="אלפא" chevron />
          <ListRow variant="button" title="חשבונית ותשלום" expanded onClick={() => undefined} />
        </>
      </MemoryRouter>,
    );
    expect(container.querySelector(".ui-row-chevron")).toBeNull();
    expect(screen.getByRole("button", { name: "חשבונית ותשלום" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a spinner instead of the icon and hides the chevron while a button row is busy", () => {
    render(
      <MemoryRouter>
        <ListRow variant="button" title="מרענן…" icon={<svg data-testid="row-icon" />} chevron busy onClick={() => undefined} />
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: "מרענן…" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector(".ui-spinner")).not.toBeNull();
    expect(screen.queryByTestId("row-icon")).toBeNull();
    expect(button.querySelector(".ui-row-chevron")).toBeNull();
  });

  it("ignores taps on a busy button row", () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <ListRow variant="button" title="מרענן…" busy onClick={onClick} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "מרענן…" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("hides the chevron on a disabled row and keeps a clear hint at full opacity", () => {
    render(
      <MemoryRouter>
        <ListRow
          variant="button"
          title="רענון עכשיו"
          hint={<>אפשר לנסות שוב ב-<bdi dir="ltr">12:00</bdi></>}
          chevron
          disabled
          clearHint
          onClick={() => undefined}
        />
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: /רענון עכשיו/ });
    expect(button).toBeDisabled();
    expect(button.querySelector(".ui-row-chevron")).toBeNull();
    expect(button).toHaveClass("ui-row-clear-hint");
    expect(getComputedStyle(button.querySelector(".ui-row-hint") as Element).opacity).toBe("1");
  });

  it("keeps an aria-disabled row focusable and ignores the click", () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <ListRow
          variant="button"
          title="עוזר AI"
          hint="אין עסק עדיין"
          describeHint
          clearHint
          ariaDisabled
          onClick={onClick}
        />
      </MemoryRouter>,
    );
    const row = screen.getByRole("button", { name: "עוזר AI" });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toHaveAttribute("disabled");
    expect(row).toHaveClass("ui-row-clear-hint");
    expect(row.querySelector(".ui-row-chevron")).toBeNull();
    row.focus();
    expect(row).toHaveFocus();
    fireEvent.click(row);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("truncates a long suggestion name and keeps הצעה in the row", () => {
    const name = "חומרי בניין והובלה כללית בע״מ סניף רעננה המרכזי והסביבה הקרובה";
    render(
      <MemoryRouter>
        <div style={{ inlineSize: "320px" }}>
          <ListRow
            variant="button"
            eyebrow="קטגוריה"
            title={name}
            label={`קטגוריה: ${name}, הצעה`}
            tag={<SuggestTag />}
            onClick={() => undefined}
          />
        </div>
      </MemoryRouter>,
    );
    const text = document.querySelector(".ui-row-title-text");
    const tag = document.querySelector(".ui-suggest-tag");
    const title = text?.parentElement;
    expect(text).not.toBeNull();
    expect(tag).not.toBeNull();
    expect(title).toBe(tag?.parentElement);
    expect(title).toHaveClass("ui-row-title-with-tag");
    expect(getComputedStyle(text as Element).textOverflow).toBe("ellipsis");
    expect(getComputedStyle(text as Element).overflow).toBe("hidden");
    expect(getComputedStyle(title as Element).overflow).toBe("visible");
  });

  it("keeps a long change-sheet name at the start, beside הצעה", () => {
    const name = "חומרי בניין והובלה כללית בע״מ סניף רעננה המרכזי והסביבה הקרובה";
    render(
      <MemoryRouter>
        <div className="ui-change-summary" style={{ inlineSize: "320px" }}>
          <ListRow
            variant="button"
            eyebrow="קטגוריה"
            title={name}
            label={`קטגוריה: ${name}, הצעה`}
            tag={<SuggestTag />}
            onClick={() => undefined}
          />
        </div>
      </MemoryRouter>,
    );
    const text = document.querySelector(".ui-row-title-text");
    const title = text?.parentElement;
    expect(text).not.toBeNull();
    expect(title).toHaveClass("ui-row-title-with-tag");
    const textStyle = getComputedStyle(text as Element);
    expect(textStyle.flexGrow).toBe("0");
    expect(textStyle.whiteSpace).toBe("normal");
    expect(textStyle.textOverflow).toBe("clip");
    expect(textStyle.textAlign).toBe("start");
    expect(getComputedStyle(title as Element).justifyContent).toBe("flex-start");
  });

  it("paints a linked transaction row in the warning tone", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="משכנתא" hint="ממתין לבדיקה" tone="warning" agorot={-245000n} sign="out" source="invoice" href="/transactions/1" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /משכנתא/ })).toHaveClass("ui-row-tone-warning");
  });

  it("draws an income row green with a hidden הכנסה and a plus, an expense row with a minus in text", () => {
    const { container } = render(
      <MemoryRouter>
        <>
          <ListRow variant="transaction" title="לקוח לדוגמה" agorot={350000n} sign="in" source="invoice" href="/transactions/9" />
          <ListRow variant="transaction" title="ספק לדוגמה" agorot={120000n} sign="out" source="bank" />
        </>
      </MemoryRouter>,
    );
    const income = screen.getByText("+₪3,500");
    expect(income).toHaveClass("ui-income");
    expect(screen.getByRole("link", { name: /הכנסה/ })).toHaveTextContent("הכנסה +₪3,500");
    expect(container.querySelector(".sr-only")?.textContent).toBe("הכנסה ");
    const expense = screen.getByText("−₪1,200");
    expect(expense).not.toHaveClass("ui-income");
    expect(expense.closest(".t-body")).not.toBeNull();
  });

  it("shows transaction agorot small and raised, no .00 on a whole amount, and keeps project rows whole (decision 0120, option C)", () => {
    const { container } = render(
      <MemoryRouter>
        <>
          <ListRow variant="transaction" title="לקוח לדוגמה" agorot={123_456n} sign="in" source="invoice" />
          <ListRow variant="transaction" title="ספק לדוגמה" agorot={50_000n} sign="out" source="bank" />
          <ListRow variant="project" title="פרויקט לדוגמה" agorot={98_765n} />
        </>
      </MemoryRouter>,
    );
    const figures = Array.from(container.querySelectorAll("bdi.ui-num"));
    expect(figures.map((node) => node.textContent)).toEqual(["+₪1,234.56", "−₪500", "₪988"]);
    expect(figures.map((node) => node.querySelector(".ui-num-cents")?.textContent ?? null)).toEqual([".56", null, null]);
  });

  it("draws no hairline under a row", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="ספק לדוגמה" agorot={50_000n} sign="out" source="bank" />
      </MemoryRouter>,
    );
    const row = screen.getByText("ספק לדוגמה").closest(".ui-row");
    expect(row).not.toBeNull();
    if (row instanceof HTMLElement) expect(getComputedStyle(row).borderBottomWidth).toMatch(/^(0px|0|)$/);
  });

  it("shows a negative income with its minus and no green, and names a refund זיכוי", () => {
    const { container } = render(
      <MemoryRouter>
        <>
          <ListRow variant="transaction" title="זיכוי לקוח" agorot={-20_000n} sign="in" source="invoice" />
          <ListRow variant="transaction" title="זיכוי ספק" agorot={19_400n} sign="in" inWord="זיכוי" source="invoice" />
          <ListRow variant="transaction" title="אפס" agorot={0n} sign="in" source="invoice" />
        </>
      </MemoryRouter>,
    );
    const figures = Array.from(container.querySelectorAll("bdi.ui-num"));
    expect(figures[0]?.textContent).toBe("−₪200");
    expect(figures[0]).not.toHaveClass("ui-income");
    expect(figures[1]).toHaveClass("ui-income");
    expect(figures[2]).not.toHaveClass("ui-income");
    expect(Array.from(container.querySelectorAll(".sr-only")).map((node) => node.textContent)).toEqual(["זיכוי ", "הכנסה "]);
  });

  it("keeps a described field hint at the hint size", () => {
    render(
      <MemoryRouter>
        <ListRow variant="button" title="חיבור לדוגמה" hint="מחובר" describeHint onClick={() => undefined} />
      </MemoryRouter>,
    );
    const hint = screen.getByText("מחובר");
    expect(hint).toHaveClass("t-caption t-muted");
    expect(getComputedStyle(hint).fontSize).toBe(tokenValue("--type-caption-size"));
  });
});

describe("ListRow statement (FLOW-305)", () => {
  function renderRow(props: Partial<StatementRowProps>) {
    return render(
      <MemoryRouter>
        <ListRow
          variant="statement"
          title="חשמל לדוגמה בע״מ"
          fallback="invoice"
          agorot={-120_050n}
          sign="out"
          href="/review/all?item=1"
          {...props}
        />
      </MemoryRouter>,
    );
  }

  it("says הוצאה only before an expense: an income credit keeps its minus with no expense word", () => {
    renderRow({ sign: "in", agorot: -5_000n });
    expect(screen.getByRole("link")).not.toHaveAccessibleName(/הוצאה/);
  });

  it("is one link with a 40px-class avatar, the title, and the amount with cents", () => {
    renderRow({});
    const link = screen.getByRole("link");
    expectTarget(link);
    expect(link).toHaveClass("ui-row", "ui-hit");
    const avatar = link.querySelector(".ui-avatar");
    expect(avatar?.getAttribute("data-initials")).toBe("חל");
    expect(avatar).toHaveAttribute("dir", "rtl");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(link.querySelector(".ui-row-title")).toHaveAttribute("dir", "rtl");
    expect(link.querySelector(".t-body")?.textContent).toBe("הוצאה −₪1,200.50");
    expect(link.querySelector(".ui-num-cents")?.textContent).toBe(".50");
    // No suggestion and no details: no second line, no method unless one is passed.
    expect(link.querySelector(".ui-statement-line")).toBeNull();
    expect(link.querySelector(".ui-statement-method")).toBeNull();
    // Named by its own text, so the name holds every word it shows (axe label-content-name-mismatch).
    expect(link).not.toHaveAttribute("aria-label");
    expect(link).toHaveAccessibleName(/^חשמל לדוגמה בע״מ .*הוצאה ?−₪1,200.50$/);
  });

  it("leads line 2 with the suggestion and hides the ✦ mark", () => {
    renderRow({ suggestion: "וילה לדוגמה · חומרים" });
    const line = screen.getByRole("link").querySelector(".ui-statement-line");
    expect(line?.firstElementChild).toHaveClass("ui-statement-suggest");
    expect(line?.querySelector(".ui-statement-suggest")).toHaveAttribute("data-clip-ok");
    expect(line?.querySelector(".ui-statement-spark")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("link")).toHaveAccessibleName(/^חשמל לדוגמה בע״מ .*הצעה: ?וילה לדוגמה · חומרים .*הוצאה ?−₪1,200.50$/);
  });

  it("draws the details as whole parts, each carrying its separator, so one that does not fit drops whole (FLOW-339 C6-6)", () => {
    renderRow({ details: [{ text: "3 באוק׳" }, { text: "ממתינה לאישור", tone: "accent" }, { text: "" }] });
    const details = screen.getByRole("link").querySelector(".ui-statement-details");
    expect(details).toHaveClass("ui-hint-parts");
    const parts = [...(details?.querySelectorAll(".ui-hint-part") ?? [])];
    expect(parts.map((part) => part.textContent)).toEqual(["3 באוק׳", " · ממתינה לאישור"]);
    expect(parts.every((part) => part.hasAttribute("data-clip-ok"))).toBe(true);
    expect(parts[1]?.querySelector(".ui-statement-accent")?.textContent).toBe("ממתינה לאישור");
    // A state to act on shortens instead of dropping; other parts show whole or not at all.
    expect(parts[1]).toHaveClass("ui-hint-part-keep");
    expect(parts[0]).not.toHaveClass("ui-hint-part-keep");
  });

  it("draws a passed method under the amount, isolating a Latin label, and speaks its words", () => {
    renderRow({ method: { icon: null, text: "••4242", spoken: "כרטיס שמסתיים ב־4242", ltr: true } });
    const method = screen.getByRole("link").querySelector(".ui-statement-method");
    expect(method?.querySelector("bdi")).toHaveAttribute("dir", "ltr");
    expect(method?.querySelector("bdi")?.closest("[aria-hidden='true']")?.textContent).toBe("••4242");
    expect(screen.getByRole("link")).toHaveAccessibleName(/כרטיס שמסתיים ב־4242$/);
  });

  it("shows income green with a plus and the hidden word", () => {
    renderRow({ title: "Northwind Traders", agorot: 500_000n, sign: "in", currency: "USD" });
    const link = screen.getByRole("link");
    expect(link.querySelector(".ui-income")?.textContent).toBe("+$5,000");
    expect(link.querySelector(".t-body")?.textContent).toBe("הכנסה +$5,000");
    expect(link.querySelector(".ui-avatar")?.getAttribute("data-initials")).toBe("NT");
    expect(link.querySelector(".ui-row-title")).toHaveAttribute("dir", "ltr");
  });

  it("falls back to the source icon when the name has no letter", () => {
    renderRow({ title: "4242-1234", fallback: "bank" });
    const avatar = screen.getByRole("link").querySelector(".ui-avatar");
    expect(avatar).toHaveAttribute("data-avatar", "icon");
    expect(avatar?.querySelector("svg")).not.toBeNull();
  });

  it("keeps the new-tab note in an outside link's name, also when the row has its own label (FLOW-335)", () => {
    render(
      <MemoryRouter>
        <ListRow variant="project" title="לקוח" label="לקוח, 01/09" agorot={100n} loss={false} href="https://pay.sumit.co.il/x" external />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "לקוח, 01/09 (נפתח בלשונית חדשה)" });
    expect(link).toHaveAttribute("target", "_blank");
  });
});

describe("ListRow transaction in a cost list (FLOW-339)", () => {
  it("draws a cost with no minus and a refund as זיכוי with a plus", () => {
    render(
      <MemoryRouter>
        <ListRow variant="transaction" title="מלט" agorot={-8_500_000n} sign="cost" source="invoice" href="/t/1" />
        <ListRow variant="transaction" title="החזר" agorot={50_000n} sign="in" inWord="זיכוי" source="invoice" href="/t/2" />
      </MemoryRouter>,
    );
    expect(screen.getByText("מלט").closest(".ui-row")?.querySelector(".ui-num")?.textContent).toBe("₪85,000");
    const refund = screen.getByText("החזר").closest(".ui-row");
    expect(refund?.querySelector(".ui-num")?.textContent).toBe("+₪500");
    expect(refund?.textContent).toContain("זיכוי");
  });
});

describe("ListRow markup (FLOW-310)", () => {
  it("puts no block element inside a button or a link, and a heading only in a static row", () => {
    render(
      <MemoryRouter>
        <ListRow variant="button" title="כפתור" hint="רמז" icon={<span />} onClick={() => undefined} meta="מטא" heading />
        <ListRow variant="danger" title="מחיקה" hint="רמז" onClick={() => undefined} />
        <ListRow variant="item" title="קישור" hint="רמז" href="/a" chevron heading />
        <ListRow variant="project" title="פרויקט" hint="רמז" agorot={100_000n} href="/p" />
        <ListRow variant="transaction" title="תנועה" hint="05/10 · מגדל" agorot={-100_000n} sign="out" source="bank" href="/t" />
        <ListRow variant="static" title="כותרת" hint="רמז" heading />
      </MemoryRouter>,
    );
    for (const control of document.querySelectorAll("button, a")) {
      expect(control.querySelector("div, p, h1, h2, h3, h4, h5, h6, ul, section")).toBeNull();
    }
    expect(screen.getAllByRole("heading").map((node) => node.textContent)).toEqual(["כותרת"]);
  });
});

describe("ListRow and List layouts (FLOW-363 2d)", () => {
  it("draws neither layout class when no layout is passed", () => {
    const { container } = render(
      <MemoryRouter>
        <List>
          <ListRow variant="item" title="ברירת מחדל" hint="רמז" />
          <ListRow variant="static" title="סטטי" />
          <ListRow variant="button" title="כפתור" onClick={() => undefined} />
        </List>
      </MemoryRouter>,
    );
    expect(container.querySelector(".ui-project-list")).not.toHaveClass("ui-list-inset");
    for (const row of container.querySelectorAll(".ui-row")) {
      expect(row).not.toHaveClass("ui-row-flat");
    }
  });

  it("gives a flat row the flat class on every variant, and a flat List no inset class", () => {
    const { container } = render(
      <MemoryRouter>
        <List layout="flat">
          <ListRow layout="flat" variant="item" title="פריט" hint="רמז" href="/a" />
          <ListRow layout="flat" variant="item" title="פריט בלי קישור" hint="רמז" />
          <ListRow layout="flat" variant="static" title="סטטי" />
          <ListRow layout="flat" variant="button" title="כפתור" onClick={() => undefined} />
          <ListRow layout="flat" variant="danger" title="מחיקה" onClick={() => undefined} />
          <ListRow layout="flat" variant="selectable" title="בחירה" selected={false} onSelect={() => undefined} />
          <ListRow layout="flat" variant="project" title="פרויקט" agorot={100_000n} href="/p" />
          <ListRow layout="flat" variant="transaction" title="תנועה" agorot={-100_000n} sign="out" source="bank" />
          <ListRow layout="flat" variant="skeleton" />
        </List>
      </MemoryRouter>,
    );
    expect(container.querySelector(".ui-project-list")).not.toHaveClass("ui-list-inset");
    const rows = container.querySelectorAll(".ui-row");
    expect(rows).toHaveLength(9);
    for (const row of rows) {
      expect(row).toHaveClass("ui-row-flat");
    }
  });

  it("draws no chevron on a flat transaction row with a href", () => {
    const { container } = render(
      <MemoryRouter>
        <ListRow layout="flat" variant="transaction" title="מלט" agorot={-100n} sign="out" source="invoice" href="/transactions/t1" />
      </MemoryRouter>,
    );
    expect(container.querySelector(".ui-row-chevron")).toBeNull();
  });

  it("gives an inset row and an inset List the inset classes on every variant", () => {
    const { container } = render(
      <MemoryRouter>
        <List layout="inset">
          <ListRow layout="inset" variant="item" title="פריט" hint="רמז" href="/a" />
          <ListRow layout="inset" variant="static" title="סטטי" />
          <ListRow layout="inset" variant="button" title="כפתור" onClick={() => undefined} />
          <ListRow layout="inset" variant="danger" title="מחיקה" onClick={() => undefined} />
          <ListRow layout="inset" variant="selectable" title="בחירה" selected onSelect={() => undefined} />
          <ListRow layout="inset" variant="project" title="פרויקט" agorot={100_000n} onClick={() => undefined} />
          <ListRow layout="inset" variant="transaction" title="תנועה" agorot={-100_000n} sign="out" source="bank" />
          <ListRow layout="inset" variant="skeleton" />
        </List>
      </MemoryRouter>,
    );
    expect(container.querySelector(".ui-project-list")).toHaveClass("ui-list-inset");
    const rows = container.querySelectorAll(".ui-row");
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.closest(".ui-list-inset")).not.toBeNull();
      expect(row).not.toHaveClass("ui-row-flat");
    }
  });

  it("keeps a busy button row with a layout at aria-busy and ignores its taps", () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <ListRow layout="flat" variant="button" title="מרענן…" busy onClick={onClick} />
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: "מרענן…" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveClass("ui-row-flat");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("ListRow press (FLOW-363 2d)", () => {
  it("gives every tappable branch m-press and never m-press-scale", () => {
    const noop = () => undefined;
    render(
      <MemoryRouter>
        <>
          <ListRow variant="button" title="כפתור" onClick={noop} />
          <ListRow variant="danger" title="מחיקה" onClick={noop} />
          <ListRow variant="selectable" title="בחירה" selected onSelect={noop} />
          <ListRow variant="item" title="קישור" hint="רמז" href="/a" />
          <ListRow variant="item" title="חיצוני" href="https://example.com" external />
          <ListRow variant="transaction" title="תנועה" agorot={-100n} sign="out" source="bank" href="/t/1" />
          <ListRow variant="project" title="פרויקט" agorot={100n} onClick={noop} />
        </>
      </MemoryRouter>,
    );
    const tappable: Array<[role: "button" | "link", name: string]> = [
      ["button", "כפתור"],
      ["button", "מחיקה"],
      ["button", "בחירה"],
      ["link", "קישור"],
      ["link", "חיצוני"],
      ["link", "תנועה"],
      ["button", "פרויקט"],
    ];
    for (const [role, name] of tappable) {
      const row = screen.getByRole(role, { name: new RegExp(name) });
      expect(row).toHaveClass("m-press");
      expect(row).not.toHaveClass("m-press-scale");
    }
  });

  it("gives no press to a row that is not tappable", () => {
    const { container } = render(
      <MemoryRouter>
        <>
          <ListRow variant="static" title="סטטי" />
          <ListRow variant="item" title="רגיל" hint="רמז" />
          <ListRow variant="transaction" title="בלי קישור" agorot={-100n} sign="out" source="bank" />
          <ListRow variant="project" title="בלי לחיצה" agorot={100n} />
        </>
      </MemoryRouter>,
    );
    const rows = container.querySelectorAll(".ui-row");
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).not.toHaveClass("m-press");
      expect(row).not.toHaveClass("m-press-scale");
    }
  });
});

describe('ListRow control="radio"', () => {
  it("keeps a busy row focusable but ignores its clicks (FLOW-115)", () => {
    const onSelect = vi.fn();
    render(<ListRow control="radio" layout="picker" title="הלוואת דוגמה" value="loan-1" busy selected={false} onSelect={onSelect} />);
    const radio = screen.getByRole("radio", { name: "הלוואת דוגמה" });
    expect(radio).not.toBeDisabled();
    expect(radio).toHaveAttribute("aria-disabled", "true");
    expect(radio).toHaveAttribute("aria-busy", "true");
    expect(radio).toHaveAttribute("data-value", "loan-1");
    fireEvent.click(radio);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("shows disabledReason in picker layout with an accessible description", () => {
    render(<ListRow control="radio" layout="picker" title="הלוואת דוגמה" disabledReason="ההלוואה נפרעה" selected={false} onSelect={vi.fn()} />);
    const radio = screen.getByRole("radio", { name: "הלוואת דוגמה" });
    expect(radio).toBeDisabled();
    expect(radio).toHaveAccessibleDescription("ההלוואה נפרעה");
    expect(screen.getByText("ההלוואה נפרעה")).toBeInTheDocument();
  });

  it("omits aria-describedby in picker layout when there is no description", () => {
    render(<ListRow control="radio" layout="picker" title="הלוואת דוגמה" selected={false} onSelect={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "הלוואת דוגמה" })).not.toHaveAttribute("aria-describedby");
  });

  it("does not call onSelect when disabledReason is set, and calls it once for a live row", () => {
    const onSelect = vi.fn();
    const { rerender } = render(<ListRow control="radio" layout="picker" title="הלוואת דוגמה" disabledReason="ההלוואה נפרעה" selected={false} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("radio", { name: "הלוואת דוגמה" }));
    expect(onSelect).not.toHaveBeenCalled();
    rerender(<ListRow control="radio" title="הלוואת דוגמה" selected={false} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("radio", { name: "הלוואת דוגמה" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("draws the check on the selected row and the marker on the start side when asked", () => {
    const { container } = render(<ListRow control="radio" title="שווה בין כל הפרויקטים" description="₪250 לכל אחד" marker="start" selected onSelect={vi.fn()} />);
    const row = screen.getByRole("radio", { name: "שווה בין כל הפרויקטים" });
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(row).toHaveClass("ui-radio-row", "ui-radio-start");
    expect(container.querySelector(".ui-radio")).toHaveTextContent("✓");
    expect(row.firstElementChild).toHaveClass("ui-radio");
    expect(container.querySelector(".ui-radio-desc")).toHaveTextContent("₪250 לכל אחד");
  });
});

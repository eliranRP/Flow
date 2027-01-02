import { expect, test, type Locator, type Page } from "@playwright/test";

// FLOW-1453: the comma rules of an amount field, with the browser's own keys, clipboard, focus and taps; a percent's
// comma (FLOW-1454) and a second decimal point (FLOW-1455).
// Invented data only. The forecast item page saves by closing, so a save that went through is plain to see.
test.use({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });

const MESSAGE = "כתבו נקודה עשרונית במקום פסיק.";
const JOINED = "הסכום לא נקלט. הוסיפו נקודה או הקלידו שוב.";

type Field = {
  name: string;
  open: (page: Page) => Promise<{ input: Locator; save: Locator }>;
  /** The field's text for these digits (the item page writes the sign and currency too). */
  shows: (amount: string) => RegExp;
};

const plain = (amount: string) => new RegExp(`^${amount.replaceAll(".", "\\.")}$`);

const LOAN: Field = {
  name: "MoneyField (a new loan's amount)",
  open: async (page) => {
    await page.goto("/e2e/loans?sheet=new");
    return { input: page.getByRole("textbox", { name: "סכום מקורי" }), save: page.getByRole("button", { name: "שמירת ההלוואה" }) };
  },
  shows: plain,
};

const LINE: Field = {
  name: "ForecastAmountField (next month's line)",
  open: async (page) => {
    await page.goto("/e2e/project-next-edit");
    return { input: page.getByRole("textbox", { name: "סכום צפוי" }), save: page.getByRole("button", { name: /^שמירה/ }) };
  },
  shows: plain,
};

const ITEM: Field = {
  name: "the forecast item page",
  open: async (page) => {
    await page.goto("/e2e/forecast?preview=1&kind=board");
    await page.getByRole("button", { name: /^Northgate Co,/ }).click();
    return { input: page.getByRole("textbox", { name: "סכום צפוי" }), save: page.getByRole("button", { name: "שמירת השינוי בצפי" }) };
  },
  shows: (amount) => new RegExp(`^[−+]\\D{1,3}${amount.replaceAll(".", "\\.")}$`),
};

const FIELDS = [LOAN, LINE, ITEM];

const POINTS = "השאירו נקודה עשרונית אחת.";

const message = (page: Page) => page.getByText(MESSAGE, { exact: true });

async function empty(input: Locator) {
  await input.press("ControlOrMeta+a");
  await input.press("Backspace");
}

async function paste(page: Page, input: Locator, text: string) {
  await empty(input);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await input.press("ControlOrMeta+v");
}

/** The caret goes right after the comma, and Backspace takes the comma out. */
async function takeOutComma(input: Locator) {
  const at = await input.evaluate((el: HTMLInputElement) => el.value.indexOf(",") + 1);
  await input.evaluate((el: HTMLInputElement, position) => { el.setSelectionRange(position, position); }, at);
  await input.press("Backspace");
}

const takeCaret = (input: Locator, position: number) => input.evaluate((el: HTMLInputElement, at) => { el.setSelectionRange(at, at); }, position);

const caret = (input: Locator) => input.evaluate((el: HTMLInputElement) => el.value.length - (el.selectionStart ?? 0));

for (const field of FIELDS) {
  test.describe(field.name, () => {
    test("typing 1,500 by hand never shows the message", async ({ page }) => {
      const { input } = await field.open(page);
      await empty(input);
      for (const key of "1,500,000") {
        await input.press(key);
        await expect(message(page)).toHaveCount(0);
      }
      await expect(input).toHaveValue(field.shows("1,500,000"));
    });

    test("typed 300,00 is quiet until it is left, and a save does not take it", async ({ page }) => {
      const { input, save } = await field.open(page);
      await empty(input);
      await input.pressSequentially("300,00");
      await expect(message(page)).toHaveCount(0);
      await save.click();
      await expect(message(page)).toBeVisible();
      await expect(input).toHaveValue(field.shows("300,00"));
    });

    test("typed 300,00 says so on blur", async ({ page }) => {
      const { input } = await field.open(page);
      await empty(input);
      await input.pressSequentially("300,00");
      await input.blur();
      await expect(message(page)).toBeVisible();
    });

    test("a pasted 300,00 says so at once, and so does text that cannot be thousands", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "300,00");
      await expect(input).toHaveValue(field.shows("300,00"));
      await expect(message(page)).toBeVisible();
      await empty(input);
      await input.pressSequentially("0,5");
      await expect(message(page)).toBeVisible();
    });

    test("the comma taken out leaves the text and caret, and a point lands in its place", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "300,00");
      await takeOutComma(input);
      await expect(input).toHaveValue(field.shows("30000"));
      expect(await caret(input)).toBe(2);
      await input.press(".");
      await expect(input).toHaveValue(field.shows("300.00"));
      await expect(message(page)).toHaveCount(0);
    });

    test("the comma taken out is not taken by a blur: the field says so until the next edit", async ({ page }) => {
      const { input, save } = await field.open(page);
      await paste(page, input, "300,00");
      await takeOutComma(input);
      await input.blur();
      await save.click();
      await expect(input).toHaveValue(field.shows("30000"));
      await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
    });

    test("deleting the comma and what follows it leaves an accepted 300", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "300,00");
      for (let i = 0; i < 3; i += 1) await input.press("Shift+ArrowLeft");
      await input.press("Backspace");
      await expect(input).toHaveValue(field.shows("300"));
      await expect(message(page)).toHaveCount(0);
      await expect(page.getByText(JOINED, { exact: true })).toHaveCount(0);
    });
  });
}

// The item page: a save that goes through closes the page.
for (const how of ["click", "tap", "double click"] as const) {
  test.describe(`a joined amount and a save by ${how}`, () => {
    test.use({ hasTouch: how === "tap" });
    test("stores nothing until a point is typed", async ({ page }) => {
      const { input, save } = await ITEM.open(page);
      await paste(page, input, "300,00");
      await takeOutComma(input);
      for (let i = 0; i < 2; i += 1) {
        if (how === "click") await save.click();
        else if (how === "tap") await save.tap();
        else await save.dblclick();
      }
      await expect(input).toBeVisible();
      await expect(input).toHaveValue(ITEM.shows("30000"));
      await input.press(".");
      await expect(input).toHaveValue(ITEM.shows("300.00"));
      await save.click();
      await expect(input).toBeHidden();
    });
  });
}

// A form the browser submits on Enter (the paid-at-closing sheet). The browser submits on keypress, which arrives
// after keydown as its own event: the two are sent apart here, and held down they repeat.
test("Enter, its keydown and keypress apart or held down, never saves a joined amount", async ({ page }) => {
  await page.goto("/e2e/loans/loan-bridge?reset=1");
  const row = page.getByRole("button", { name: /^סכום ששולם בסגירה/ });
  const before = await row.textContent();
  await row.click();
  const input = page.getByRole("textbox", { name: "סכום" });
  await paste(page, input, "300,00");
  await takeOutComma(input);
  const cdp = await page.context().newCDPSession(page);
  const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  const send = (type: "rawKeyDown" | "char" | "keyUp", autoRepeat = false) =>
    cdp.send("Input.dispatchKeyEvent", { type, autoRepeat, ...enter, ...(type === "char" ? { text: "\r" } : {}) });
  for (const gap of [15, 30, 50]) {
    await send("rawKeyDown");
    await page.waitForTimeout(gap);
    await send("char");
    await send("keyUp");
    // A saved sheet closes: its closing is given time to finish.
    await page.waitForTimeout(600);
    await expect(input, `Enter with ${String(gap)} ms between keydown and keypress saved`).toBeVisible();
  }
  // Held: the repeats are keydown and keypress pairs with no keyup between them.
  await send("rawKeyDown");
  for (let i = 0; i < 5; i += 1) {
    await page.waitForTimeout(15);
    await send("char", i > 0);
    await send("rawKeyDown", true);
  }
  await send("keyUp");
  await page.waitForTimeout(100);
  await expect(input).toHaveValue("30000");
  await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
  await input.press(".");
  await input.press("Enter");
  await expect(input).toBeHidden();
  await expect(row).toContainText("300");
  expect(await row.textContent()).not.toBe(before);
});

test.describe("MoneyField's other inputs", () => {
  test("the Arabic decimal mark is refused like a comma", async ({ page }) => {
    const { input } = await LOAN.open(page);
    await empty(input);
    await input.pressSequentially("300\u066b00");
    await input.blur();
    await expect(input).toHaveValue("300\u066b00");
    await expect(message(page)).toBeVisible();
  });

  test("a keyboard that recomposes the whole word keeps the field's own comma its own", async ({ page }) => {
    const { input } = await LOAN.open(page);
    await empty(input);
    await input.pressSequentially("1500");
    await expect(input).toHaveValue("1,500");
    await input.press("ControlOrMeta+a");
    const ime = await page.context().newCDPSession(page);
    await ime.send("Input.imeSetComposition", { text: "1,5005", selectionStart: 6, selectionEnd: 6 });
    await expect(input).toHaveValue("15,005");
    await expect(message(page)).toHaveCount(0);
  });
});

test("the investment sheet says it once: the field why, the hold line that nothing was saved", async ({ page }) => {
  await page.goto("/e2e/project-investment?preview=1");
  await page.getByRole("button", { name: /^שווי היום/ }).click();
  const input = page.getByRole("textbox", { name: "סכום" });
  await empty(input);
  await input.pressSequentially("300,00");
  await input.press("Enter");
  await expect(message(page)).toHaveCount(1);
  await expect(page.getByText("השינוי לא נשמר.")).toBeVisible();
});

test("the investment sheet keeps the hold line over a joined amount, and a second tap outside discards it", async ({ page }) => {
  await page.goto("/e2e/project-investment?preview=1");
  const row = page.getByRole("button", { name: /^שווי היום/ });
  const before = await row.textContent();
  await row.click();
  const input = page.getByRole("textbox", { name: "סכום" });
  await paste(page, input, "300,00");
  await takeOutComma(input);
  await page.getByRole("button", { name: "שמירה" }).click();
  await page.waitForTimeout(100);
  await expect(page.getByText("השינוי לא נשמר.")).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(page.getByText("השינוי לא נשמר.")).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(input).toBeHidden();
  await expect(row).toHaveText(before ?? "");
});

test("undo then redo never takes a joined amount", async ({ page }) => {
  await page.goto("/e2e/loans/loan-bridge?reset=1");
  await page.getByRole("button", { name: /^סכום ששולם בסגירה/ }).click();
  const input = page.getByRole("textbox", { name: "סכום" });
  await paste(page, input, "300,00");
  await takeOutComma(input);
  await input.press("ControlOrMeta+z");
  await expect(input).toHaveValue("300,00");
  await input.press("ControlOrMeta+Shift+z");
  await expect(input).toHaveValue("30000");
  await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(input).toBeVisible();
});

// The two forms that lay the field out their own way: at 320 the message has a full line of its own under the amount.
const NARROW = [
  {
    name: "the new project's amounts",
    open: async (page: Page) => {
      await page.goto("/e2e/projects");
      await page.getByRole("button", { name: "פרויקט חדש" }).click();
      return { input: page.getByRole("textbox", { name: "תקציב שיפוץ" }), box: page.locator(".ui-project-amounts > .ui-field").nth(1), next: page.locator(".ui-project-amounts > .ui-field").nth(2) };
    },
  },
  {
    name: "a line split's part",
    open: async (page: Page) => {
      await page.goto("/e2e/split-category");
      await page.getByRole("button", { name: "חלק נוסף" }).click();
      await page.keyboard.press("Escape");
      return { input: page.locator('input[id^="flow-lsplit-amt"]'), box: page.locator(".ui-lsplit-field").first(), next: page.locator(".ui-lsplit-field-message + p").first() };
    },
  },
];

for (const form of NARROW) {
  test.describe(`at 320, ${form.name}`, () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test("has both messages on their own line", async ({ page }) => {
      const { input, box, next } = await form.open(page);
      await paste(page, input, "300,00");
      for (const text of [MESSAGE, JOINED]) {
        if (text === JOINED) await takeOutComma(input);
        const line = page.getByText(text, { exact: true });
        await expect(line).toBeVisible();
        // One read of all four: the sheet may still be sliding in, and four reads would each catch another frame.
        const handles = await Promise.all([input, box, line, next].map((part) => part.elementHandle()));
        const [field, row, said, after] = await page.evaluate((parts) => parts.map((part) => part.getBoundingClientRect().toJSON() as DOMRect), handles);
        if (!field || !row || !said || !after) throw new Error("not drawn");
        // A column beside the amount was under a third of the row.
        expect(said.width).toBeGreaterThan(row.width * 0.6);
        expect(said.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
        expect(said.y + said.height).toBeLessThanOrEqual(after.y + 1);
      }
    });
  });
}

// The paid-at-closing sheet, which Enter or שמירה would save and close.
async function closingPaid(page: Page) {
  await page.goto("/e2e/loans/loan-bridge?reset=1");
  const row = page.getByRole("button", { name: /^סכום ששולם בסגירה/ });
  await row.click();
  return { row, input: page.getByRole("textbox", { name: "סכום" }), save: page.getByRole("button", { name: "שמירה" }) };
}

const waits = async (page: Page, input: Locator, save: Locator, text: string) => {
  await expect(input).toHaveValue(text);
  await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
  await save.click();
  await expect(input).toBeVisible();
};

test("a stored 30,000 corrected by pasting 300,00 is not taken back, and a point lands in its place", async ({ page }) => {
  const { row, input, save } = await closingPaid(page);
  await input.pressSequentially("30000");
  await save.click();
  await expect(input).toBeHidden();
  await row.click();
  await expect(input).toHaveValue("30,000");
  await paste(page, input, "300,00");
  await takeOutComma(input);
  await waits(page, input, save, "30000");
  await input.focus();
  await takeCaret(input, 3);
  await input.press(".");
  await expect(input).toHaveValue("300.00");
  await save.click();
  await expect(input).toBeHidden();
});

for (const key of ["a", "Space", "/", "ץ"]) {
  test(`a ${key} after the comma is gone, or over it, takes nothing`, async ({ page }) => {
    const { input, save } = await closingPaid(page);
    const type = () => (key.length > 1 ? input.press(key) : input.pressSequentially(key));
    await paste(page, input, "300,00");
    await takeOutComma(input);
    await type();
    await waits(page, input, save, `300${key === "Space" ? " " : key}00`);
    await paste(page, input, "300,00");
    await takeCaret(input, 4);
    await input.press("Shift+ArrowLeft");
    await type();
    await waits(page, input, save, `300${key === "Space" ? " " : key}00`);
  });
}

test("both commas of 1,23,456 taken out one at a time take nothing", async ({ page }) => {
  const { input, save } = await closingPaid(page);
  await paste(page, input, "1,23,456");
  await takeOutComma(input);
  await takeOutComma(input);
  await waits(page, input, save, "123456");
});

// The add form writes no commas, so a refused text reached by deleting a digit is the person's too.
const CUT_BACK = [
  { what: "300,000 cut to 300,00", joined: "30000", edit: async (_page: Page, input: Locator) => { await input.pressSequentially("300,000"); await input.press("Backspace"); } },
  { what: "1,500 cut to 1,50", joined: "150", edit: async (_page: Page, input: Locator) => { await input.pressSequentially("1,500"); await input.press("Backspace"); } },
  {
    what: "15,005 cut back to 15,00",
    joined: "1500",
    edit: async (page: Page, input: Locator) => {
      await paste(page, input, "15,00");
      await input.press("5");
      await input.press("Backspace");
    },
  },
];

for (const { what, joined, edit } of CUT_BACK) {
  test(`the add form after ${what}, then the comma taken out, takes nothing`, async ({ page }) => {
    await page.goto("/add?preview=1");
    await page.getByRole("button", { name: /מזומן/ }).first().click();
    const input = page.locator('input[placeholder="0.00"]');
    const save = page.getByRole("button", { name: "שמירת ההוצאה" });
    await input.click();
    await edit(page, input);
    await save.click();
    await expect(message(page)).toBeVisible();
    await input.focus();
    await takeOutComma(input);
    await expect(input).toHaveValue(joined);
    await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
    await save.click();
    await expect(input).toBeVisible();
    await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
  });
}

// A percent takes no comma: it says so as soon as one is there (FLOW-1454).
const RATE = async (page: Page) => {
  await page.goto("/e2e/loans?sheet=new");
  return page.getByRole("textbox", { name: "ריבית שנתית" });
};

test("a percent's comma stays, and taken out it does not leave 65", async ({ page }) => {
  const input = await RATE(page);
  await input.click();
  await input.pressSequentially("6,");
  await expect(message(page)).toBeVisible();
  await input.press("5");
  await expect(input).toHaveValue("6,5");
  await takeOutComma(input);
  await expect(input).toHaveValue("65");
  await expect(page.getByText("לא נקלט. הוסיפו נקודה או הקלידו שוב.", { exact: true })).toBeVisible();
  await input.press(".");
  await expect(input).toHaveValue("6.5");
  await expect(page.getByText("לא נקלט. הוסיפו נקודה או הקלידו שוב.", { exact: true })).toHaveCount(0);
});

test("a percent's pasted comma says so at once", async ({ page }) => {
  const input = await RATE(page);
  await paste(page, input, "33,33");
  await expect(input).toHaveValue("33,33");
  await expect(message(page)).toBeVisible();
});

for (const field of [...FIELDS, { name: "PercentField (a new loan's rate)", open: async (page: Page) => ({ input: await RATE(page) }), shows: plain }]) {
  test.describe(`a second point, ${field.name}`, () => {
    test("stays and says to leave one, and Backspace takes a stray one out", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "12.5");
      await input.press(".");
      await expect(input).toHaveValue(field.shows("12.5."));
      await expect(page.getByText(POINTS, { exact: true })).toBeVisible();
      await input.press("Backspace");
      await expect(input).toHaveValue(field.shows("12.5"));
      await expect(page.getByText(POINTS, { exact: true })).toHaveCount(0);
    });

    // Decimals a field would cut are not cut once a point is taken out: a percent keeps at most four here.
    test("1.234.50 with its second point taken out is not cut to 1.23", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "1.234.50001");
      await input.evaluate((el: HTMLInputElement) => { const at = el.value.lastIndexOf(".") + 1; el.setSelectionRange(at, at); });
      await input.press("Backspace");
      await expect(input).toHaveValue(field.shows("1.23450001"));
      await expect(page.getByText(/^(הסכום )?לא נקלט\. הקלידו שוב\.$/)).toBeVisible();
    });

    test("a pasted 1.234.50 is kept, not cut", async ({ page }) => {
      const { input } = await field.open(page);
      await paste(page, input, "1.234.50");
      await expect(input).toHaveValue(field.shows("1.234.50"));
      await expect(page.getByText(POINTS, { exact: true })).toBeVisible();
    });
  });
}

// Both points out of a refused 1.234.50 join its digits, as a comma out of 300,00 does (FLOW-1455).
test("1.234.50 with both points taken out is not 123,450", async ({ page }) => {
  const { input, save } = await ITEM.open(page);
  await paste(page, input, "1.234.50");
  for (const point of ["last", "first"] as const) {
    await input.evaluate((el: HTMLInputElement, which) => {
      const at = (which === "last" ? el.value.lastIndexOf(".") : el.value.indexOf(".")) + 1;
      el.setSelectionRange(at, at);
    }, point);
    await input.press("Backspace");
  }
  await expect(input).toHaveValue(ITEM.shows("123450"));
  await expect(page.getByText(JOINED, { exact: true })).toBeVisible();
  await save.click();
  await expect(input).toBeVisible();
});

// A leading zero says nothing: "0,75" with its comma and then the zero deleted is not 75% (FLOW-1454).
test("a percent's 0,75 with the comma and the zero deleted is not 75", async ({ page }) => {
  const input = await RATE(page);
  await paste(page, input, "0,75");
  await takeOutComma(input);
  await takeCaret(input, 1);
  await input.press("Backspace");
  await expect(input).toHaveValue("75");
  await expect(page.getByText("לא נקלט. הוסיפו נקודה או הקלידו שוב.", { exact: true })).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";

/** "+ חלק נוסף" adds a part on the line's category at once; its project button then picks the project. */
async function addPart(page: Page, project: string) {
  await page.getByRole("button", { name: "חלק נוסף" }).click();
  await page.getByRole("button", { name: /, פרויקט, שינוי$/ }).last().click();
  await page.getByRole("dialog", { name: /^(בחירת פרויקט|פרויקט לחלק \d+)$/ }).getByRole("radio", { name: project }).click();
  // FLOW-922b: the compact part picker picks and closes on the tap; it has no שמירה.
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.use({ viewport: { width: 390, height: 844 } });

const refusal = "לא נשמר. בדקו את הפרטים ונסו שוב.";
const offline = "לא נשמר – אין חיבור";

async function toast(page: Page, message: string) {
  await expect(page.locator(".ui-toast").getByText(message)).toBeVisible();
}

function toastAction(page: Page, name: string) {
  return page.locator(".ui-toast button", { hasText: name });
}

async function horizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const view = document.documentElement;
    if (view.scrollWidth > view.clientWidth + 1) {
      problems.push(`page +${String(view.scrollWidth - view.clientWidth)}px`);
    }
    const offenders: string[] = [];
    for (const node of document.body.querySelectorAll("*")) {
      if (!(node instanceof HTMLElement)) continue;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (style.position === "fixed") continue;
      const box = node.getBoundingClientRect();
      if (box.width < 1 && box.height < 1) continue;
      const pastEnd = box.right - view.clientWidth;
      const pastStart = -box.left;
      if (pastEnd > 1 || pastStart > 1) {
        const name = typeof node.className === "string" && node.className ? node.className : node.tagName;
        offenders.push(`${name} +${String(Math.round(Math.max(pastEnd, pastStart)))}px`);
      }
    }
    if (offenders.length > 0) problems.push(offenders.slice(0, 6).join("; "));
    return problems;
  });
}

async function expectNoOverflow(page: Page) {
  expect(await horizontalOverflow(page)).toEqual([]);
}

test("the reviewer index is marked as sample data and the lines add up", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer");
  await expect(page.getByText("נתוני דוגמה · Example data")).toBeVisible();
  await expect(page.getByRole("heading", { name: "תצוגת ביקורת" })).toBeVisible();
  await expect(page.getByText("₪1,800")).toBeVisible();
  await expect(page.getByText("₪850")).toBeVisible();
  await expect(page.getByText("₪950")).toBeVisible();
  await expect(page.getByText("₪1,000").first()).toBeVisible();
  await expectNoOverflow(page);
});

test("home links open a queue, a filed list, and each save", async ({ page }) => {
  await page.goto("/reviewer");
  const links: Array<[string, RegExp]> = [
    ["תור לאישור", /\/reviewer\/review$/],
    ["תור, שמירה שנדחית", /\/reviewer\/review\?save=fail$/],
    ["תור, בלי חיבור", /\/reviewer\/review\?save=offline$/],
    ["שויכו היום", /\/reviewer\/filed$/],
    ["שויכו היום, אין תנועות", /\/reviewer\/filed\?empty=1$/],
    ["קטגוריה, מלט", /\/reviewer\/category$/],
    ["קטגוריה, אין תנועות", /\/reviewer\/category\?empty=1$/],
    ["קטגוריה, עוד תנועות", /\/reviewer\/category\?more=1$/],
    ["לאישור בפרויקט", /\/reviewer\/waiting$/],
    ["תור של הפרויקט", /\/reviewer\/project$/],
    ["תור של הפרויקט, אין פריטים", /\/reviewer\/project\?empty=1$/],
    ["שמירה שמצליחה", /\/reviewer\/save\?save=ok$/],
    ["שמירה שנדחית", /\/reviewer\/save\?save=fail$/],
    ["שמירה בלי חיבור", /\/reviewer\/save\?save=offline$/],
    ["שמירה, עלות משותפת", /\/reviewer\/save\?save=shared$/],
  ];
  for (const [name, url] of links) {
    await page.goto("/reviewer");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByText("נתוני דוגמה · Example data")).toBeVisible();
  }
});

test("the queue opens a shared split, blocks a missing category, and approves the rest", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/review");
  await expect(page.getByText("הוצאה משותפת")).toBeVisible();
  await expect(page.getByText("1 מתוך 3")).toBeVisible();
  await page.getByRole("link", { name: /אושרו אוטומטית היום/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/filed$/);
  await page.goto("/reviewer/review");
  await expect(page.getByRole("link", { name: /אושרו אוטומטית היום/ })).toHaveCount(1);
  await expectNoOverflow(page);
  const approve = page.getByRole("button", { name: "אישור" });
  expect(await approve.evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
  await approve.click();
  await expect(page).toHaveURL(/\/reviewer\/split\?save=ok$/);
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "שמירה", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^השאר,/ })).toContainText("בלי פרויקט");
  const close = page.getByRole("button", { name: "סגירה" });
  expect(await close.evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
  await addPart(page, "בית הספר אלון");
  await page.getByLabel("סכום, מלט").fill("1");
  await close.click();
  await toast(page, "הפיצול נשמר");
  await expect(page).toHaveURL(/\/reviewer\/review(\?save=ok)?$/);

  await page.goto("/reviewer/review");
  await page.getByRole("button", { name: "דלג" }).click();
  // The skipped card leaves with its exit motion; wait for the missing-category card before acting on it.
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  // 0091: a missing category is a "לא נבחר" row. FLOW-960: אישור stays enabled and says a tap opens the picker.
  await expect(page.getByRole("button", { name: "קטגוריה: לא נבחר, חסר" })).toBeVisible();
  await expect(page.getByRole("button", { name: "אישור" })).toBeEnabled();
  await expect(page.getByText("חסר קטגוריה · אישור יפתח את הבחירה")).toBeVisible();
  const held = page.getByRole("button", { name: "קטגוריה: לא נבחר, חסר" });
  await expect(held).toBeEnabled();
  await page.getByRole("link", { name: "שינוי" }).click();
  await expect(page).toHaveURL(/\/reviewer\/save\?save=ok&item=q-bolts$/);
  await page.goto("/reviewer/review");
  await page.getByRole("button", { name: "דלג" }).click();
  await page.getByRole("button", { name: "דלג" }).click();
  await expect(page.getByRole("heading", { name: "צבעי הכרמל בע״מ" })).toBeVisible();
  await page.getByRole("button", { name: "אישור" }).click();
  await toast(page, "הפריט אושר");
  await expect(page.getByRole("heading", { name: "עגורני החוף בע״מ" })).toBeVisible();
  // A shared card's approve opens the split sheet; the split is completed, saved, and then approved.
  await page.getByRole("button", { name: "אישור" }).click();
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
  await addPart(page, "מחסן הנמל");
  await page.getByLabel("סכום, מלט").fill("1");
  await page.getByRole("button", { name: "סגירה" }).click();
  await toast(page, "הפיצול נשמר");
  await expect(page).toHaveURL(/\/reviewer\/review(\?save=ok)?$/);
  await page.getByRole("button", { name: "אישור" }).click();
  // ברגי is still held without a category; picking one lets it approve, and the queue ends.
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  await pickCategory(page, "שינוע");
  await page.getByRole("button", { name: "אישור" }).click();
  await expect(page.getByText("הכול אושר")).toBeVisible();
  await page.getByRole("link", { name: "לתצוגת הביקורת" }).click();
  await expect(page).toHaveURL(/\/reviewer$/);
});

test("a refused queue save has no retry, and a dropped connection does", async ({ page }) => {
  // A skip writes nothing (device order only), so the save failures are reached by an approve on a ready card.
  const toReady = async () => {
    await page.getByRole("button", { name: "דלג" }).click();
    await page.getByRole("button", { name: "דלג" }).click();
    await expect(page.getByRole("heading", { name: "צבעי הכרמל בע״מ" })).toBeVisible();
  };
  await page.goto("/reviewer/review?save=fail");
  await toReady();
  await page.getByRole("button", { name: "אישור" }).click();
  await toast(page, refusal);
  await expect(toastAction(page, "ניסיון חוזר")).toHaveCount(0);
  await page.goto("/reviewer/review?save=offline");
  await toReady();
  await page.getByRole("button", { name: "אישור" }).click();
  await toast(page, offline);
  const retry = toastAction(page, "ניסיון חוזר");
  await expect(retry).toBeVisible();
  expect(await retry.evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
  await retry.click();
  await toast(page, offline);
});

test("the category page shows the materials line, and can be empty", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/category");
  await expect(page.getByRole("heading", { name: "מלט" })).toBeVisible();
  await expect(page.getByRole("button", { name: "חזרה ל־בית הספר אלון" })).toBeVisible();
  await expect(page.getByText("₪140")).toBeVisible();
  await expect(page.getByText("₪80")).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "חזרה" }).click();
  await expect(page).toHaveURL(/\/reviewer$/);
  await page.goto("/reviewer/category?empty=1");
  await expect(page.getByText("אין תנועות בקטגוריה הזו")).toBeVisible();
  await expectNoOverflow(page);
});

test("the project queue goes back, and its empty state offers חזרה לפרויקט", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/project");
  await expect(page.getByRole("heading", { name: "לאישור" })).toBeVisible();
  await expect(page.getByText("₪150")).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "חזרה" }).click();
  await expect(page).toHaveURL(/\/reviewer$/);
  await page.goto("/reviewer/project?empty=1");
  await expect(page.getByText("אין פריטים לאישור בפרויקט הזה")).toBeVisible();
  await expect(page.getByText("אין פריטים של הפרויקט הזה בתור.")).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("link", { name: "חזרה לפרויקט" }).click();
  await expect(page).toHaveURL(/\/reviewer$/);
});

test("filed today lists both rows, opens one, and can be empty", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/filed");
  await expect(page.getByRole("heading", { name: "שויכו היום" })).toBeVisible();
  await expect(page.getByRole("link", { name: /מחצבת הדקל/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /שינוע הנמל/ })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("link", { name: /מחצבת הדקל/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/transaction\/t-sample-sand$/);
  await expect(page.getByText("₪140")).toBeVisible();
  await expect(page.locator(".t-body")).toHaveText("בית הספר אלון · מלט");
  await page.getByRole("button", { name: "חזרה" }).click();
  await page.getByRole("link", { name: /ליסינג הדרך/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/transaction\/t-sample-split$/);
  await expect(page.getByRole("list", { name: "פיצול" })).toBeVisible();
  await expect(page.getByText("60%")).toBeVisible();
  await expect(page.getByText("40%")).toBeVisible();
  await expect(page.getByText("בית הספר אלון")).toBeVisible();
  await expect(page.getByText("מחסן הנמל")).toBeVisible();
  await page.getByRole("button", { name: "חזרה" }).click();
  await expect(page.getByRole("heading", { name: "שויכו היום" })).toBeVisible();
  await page.goto("/reviewer/filed?empty=1");
  await expect(page.getByRole("heading", { name: "עוד לא שויך כלום היום" })).toBeVisible();
  await expectNoOverflow(page);
});

async function pickCategory(page: Page, name: string) {
  await page.getByRole("button", { name: /קטגוריה:/ }).click();
  await page.getByRole("radio", { name }).click();
  await page.getByRole("dialog").getByRole("button", { name: "שמירה", exact: true }).click();
}

test("the change sheet can succeed, refuse, or lose the connection", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/save?save=fail");
  await expectNoOverflow(page);
  await pickCategory(page, "שינוע");
  await toast(page, refusal);
  await expect(toastAction(page, "ניסיון חוזר")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "שינוע" })).toHaveAttribute("aria-checked", "false");
  await page.goto("/reviewer/save?save=offline");
  await pickCategory(page, "שינוע");
  await toast(page, offline);
  await expect(page.getByRole("heading", { name: "בחירת קטגוריה" })).toBeVisible();
  const retry = toastAction(page, "ניסיון חוזר");
  await expect(retry).toBeVisible();
  expect(await retry.evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
  await retry.click();
  await toast(page, offline);
  await expect(page.getByRole("heading", { name: "בחירת קטגוריה" })).toBeVisible();
  await page.goto("/reviewer/save?save=ok");
  await pickCategory(page, "שינוע");
  await toast(page, "השיוך נשמר");
  await expect(page).toHaveURL(/\/reviewer\/review$/);
});

test("a tap on the toast does not close the sheet under it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/save?save=offline");
  await pickCategory(page, "שינוע");
  await toast(page, offline);
  const sheet = page.getByRole("dialog", { name: "בחירת קטגוריה" });
  await expect(sheet).toBeVisible();
  const toastBox = await page.locator(".ui-toast").boundingBox();
  const sheetBox = await sheet.boundingBox();
  const headBox = await sheet.locator(".ui-sheet-head").boundingBox();
  expect(toastBox).not.toBeNull();
  expect(sheetBox).not.toBeNull();
  if (toastBox && sheetBox && headBox) {
    expect(toastBox.y).toBeGreaterThanOrEqual(0);
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(844);
    const aboveSheet = toastBox.y + toastBox.height <= sheetBox.y + 1;
    const fullHeight = toastBox.height >= 40;
    const close = sheet.getByRole("button", { name: "סגירה" });
    const closeBox = await close.boundingBox();
    expect(fullHeight).toBe(true);
    expect(toastBox.y).toBeGreaterThanOrEqual(0);
    if (closeBox) {
      const coversClose = toastBox.y < closeBox.y + closeBox.height && toastBox.y + toastBox.height > closeBox.y;
      expect(aboveSheet || !coversClose).toBe(true);
    }
  }
  await toastAction(page, "ניסיון חוזר").click();
  await expect(sheet).toBeVisible();
  await toast(page, offline);
  await page.locator(".ui-toast-text").click();
  await expect(page.locator(".ui-toast")).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expectNoOverflow(page);
});

test("category, project queue, and waiting stay inside the sample", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/category");
  await page.getByRole("link", { name: /חול/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/transaction\/t-sample-sand$/);
  await expect(page.getByText("נתוני דוגמה · Example data")).toBeVisible();

  await page.goto("/reviewer/category?more=1");
  await expect(page.getByRole("button", { name: "עוד תנועות" })).toBeVisible();
  await expect(page.getByText("₪140")).toBeVisible();
  await expect(page.getByText("₪80")).toHaveCount(0);
  await page.getByRole("button", { name: "עוד תנועות" }).click();
  await expect(page.getByText("₪140")).toBeVisible();
  await expect(page.getByText("₪80")).toBeVisible();
  await expect(page.getByText("₪180")).toHaveCount(0);
  await expectNoOverflow(page);

  await page.goto("/reviewer/waiting");
  await expect(page.getByRole("heading", { name: "לאישור" })).toBeVisible();
  await expect(page.getByText("₪150")).toBeVisible();
  await expect(page.getByText("₪300")).toBeVisible();
  // FLOW-971: a waiting row is named by its supplier, as on the board.
  await page.getByRole("link", { name: /ברגי העמק/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/save\?save=ok&item=q-bolts$/);
  await expect(page.getByText("ברגי העמק בע״מ · ₪150")).toBeVisible();
  await page.goto("/reviewer/waiting");
  await page.getByRole("link", { name: /צבעי הכרמל/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/save\?save=ok&item=q-paint$/);
  await expect(page.getByText("צבעי הכרמל בע״מ · ₪300")).toBeVisible();

  await page.goto("/reviewer/project");
  await page.getByRole("link", { name: /אושרו אוטומטית היום/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/filed$/);
  await page.goto("/reviewer/project");
  await page.getByRole("link", { name: "שינוי" }).click();
  await expect(page).toHaveURL(/\/reviewer\/save\?save=ok&item=q-bolts$/);
  await expect(page.getByText("ברגי העמק בע״מ · ₪150")).toBeVisible();
  await page.goto("/reviewer/project");
  await page.getByRole("button", { name: "דלג" }).click();
  await expect(page.getByRole("heading", { name: "צבעי הכרמל בע״מ" })).toBeVisible();
  await page.getByRole("button", { name: "אישור" }).click();
  await toast(page, "הפריט אושר");
  await expect(toastAction(page, "ביטול")).toBeVisible();
  await toastAction(page, "ביטול").click();
  await expect(page.getByRole("heading", { name: "צבעי הכרמל בע״מ" })).toBeVisible();
  await expectNoOverflow(page);
});

test("a shared-cost save offers לפיצול and stays on the sheet", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/save?save=shared");
  await page.getByRole("button", { name: /פרויקט:/ }).click();
  await page.getByRole("radio", { name: "מחסן הנמל" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "שמירה", exact: true }).click();
  await toast(page, "עלות משותפת מפוצלת במסך הפיצול.");
  await expect(page.getByRole("heading", { name: "בחירת פרויקט" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "מחסן הנמל" })).toHaveAttribute("aria-checked", "false");
  const split = toastAction(page, "לפיצול");
  await expect(split).toBeVisible();
  expect(await split.evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
  await split.click();
  await expect(page).toHaveURL(/\/reviewer\/split\?save=shared$/);
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
});

test("reviewer screens stay inside the viewport at 320 in both themes", async ({ page }) => {
  const routes = ["/reviewer", "/reviewer/review", "/reviewer/waiting", "/reviewer/category?more=1", "/reviewer/save?save=ok", "/reviewer/split-expense", "/reviewer/unsplit"];
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const route of routes) {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.goto(route);
      await expect(page.getByText("נתוני דוגמה · Example data")).toBeVisible();
      await expectNoOverflow(page);
    }
  }
});

test("a refused split save has no retry", async ({ page }) => {
  await page.goto("/reviewer/split?save=fail");
  await addPart(page, "בית הספר אלון");
  await page.getByLabel("סכום, מלט").fill("1");
  await page.getByRole("button", { name: "סגירה" }).click();
  await toast(page, refusal);
  await expect(toastAction(page, "ניסיון חוזר")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
});

test("a split expense saves the category on the tap and keeps it after close", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/split-expense");
  // FLOW-1048: the page's own name (24/600); the detail bar echoes it, hidden until the head scrolls away.
  await expect(page.locator("p.ui-txn-supplier", { hasText: /^ליסינג הדרך בע״מ$/ })).toBeVisible();
  await expect(page.getByText("מפוצל · 6 פרויקטים")).toBeVisible();
  await expect(page.getByText("01/07/2026")).toBeVisible();
  // The exact amount: the compact top bar also carries "ליסינג הדרך בע״מ · ₪3,200", which a substring matches.
  await expect(page.getByText("−₪3,200", { exact: true })).toBeVisible();
  // FLOW-320: the category row opens the category picker, and the pick closes it.
  await expect(page.getByRole("button", { name: "שמירה" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "שמירה ואישור" })).toHaveCount(0);
  await page.getByRole("button", { name: /מלט/ }).click();
  await expect(page.getByRole("dialog", { name: "בחירת קטגוריה" })).toBeVisible();
  await page.getByRole("radio", { name: "שינוע" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "שמירה", exact: true }).click();
  await toast(page, "השיוך נשמר");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /שינוע/ })).toBeVisible();
  await expect(page.getByText("מפוצל · 6 פרויקטים")).toBeVisible();
  // FLOW-366: the פיצול row on the card opens the split.
  await page.getByRole("button", { name: /^פיצול/ }).click();
  await expect(page).toHaveURL(/\/reviewer\/split$/);
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
  await expect(page.getByText("ליסינג הדרך")).toBeVisible();
});

test("a split returns to one project and the project totals follow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/unsplit");
  await expect(page.getByText("נתוני דוגמה · Example data")).toBeVisible();
  await expect(page.getByRole("heading", { name: "פיצול", exact: true })).toBeVisible();
  await expect(page.getByText("כולל חלק מהוצאות משותפות")).toHaveCount(6);
  const alon = page.getByRole("article", { name: "בית הספר אלון" });
  const namal = page.getByRole("article", { name: "מחסן הנמל" });
  await expect(alon.getByText("₪533.44")).toBeVisible();
  // The editor opens on the saved split; with every part removed, the rest takes the whole line.
  await expect(page.getByRole("button", { name: /^השאר, נשאר בשורה, בית הספר אלון, שינוע/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^הסרה: החלק / })).toHaveCount(5);
  // Clearing the split puts the whole line back on its own project.
  await page.getByRole("button", { name: "הסרת הפיצול" }).click();
  await page.getByRole("dialog", { name: "להסיר את הפיצול?" }).getByRole("button", { name: "הסרה" }).click();
  await toast(page, "הפיצול הוסר");
  await expect(page.getByText("כולל חלק מהוצאות משותפות")).toHaveCount(0);
  await expect(alon.getByText("₪3,200")).toBeVisible();
  await expect(namal.getByText("₪0")).toBeVisible();
  await expect(page.getByText("מפוצל · 6 פרויקטים")).toHaveCount(0);
  await toastAction(page, "ביטול").click();
  await expect(page.getByText("כולל חלק מהוצאות משותפות")).toHaveCount(6);
  await expect(alon.getByText("₪533.44")).toBeVisible();
});

test("approving ברגי העמק leaves שויכו היום automatic only, and ביטול brings the card back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/reviewer/project");
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  await expect(page.getByText("₪150")).toBeVisible();
  await page.getByRole("link", { name: "שינוי" }).click();
  await pickCategory(page, "שינוע");
  await toast(page, "השיוך נשמר");
  await page.getByRole("button", { name: "סגירה" }).click();
  await expect(page.getByRole("button", { name: "אישור" })).toBeEnabled();
  await page.getByRole("button", { name: "אישור" }).click();
  await toast(page, "הפריט אושר");
  // FLOW-309: the owner's own approval is not an automatic filing, so the count stays.
  await expect(page.locator(".ui-review-auto")).toContainText("4");
  const undo = toastAction(page, "ביטול");
  await expect(undo).toBeVisible();
  await page.locator(".ui-toast").hover();
  await undo.click();
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  await page.goto("/reviewer/filed");
  await expect(page.getByRole("heading", { name: "שויכו היום" })).toBeVisible();
  await expect(page.getByRole("link", { name: /ברגי העמק/ })).toHaveCount(0);
});

test("a saved split category is not a suggestion and אישור is enabled", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/project");
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  await expect(page.getByText("מפוצל · 2 פרויקטים")).toBeVisible();
  await expect(page.getByText("הצעה")).toHaveCount(0);
  // 0091: no category yet. FLOW-960: אישור stays enabled (a tap opens the picker); the category row is a button too.
  await expect(page.getByRole("button", { name: "אישור" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "קטגוריה: לא נבחר, חסר" })).toBeEnabled();
  await page.getByRole("link", { name: "שינוי" }).click();
  await expect(page).toHaveURL(/item=q-bolts/);
  await expect(page.getByRole("switch", { name: "לזכור לספק הזה" })).toHaveCount(0);
  await expect(page.getByText("הצעה")).toHaveCount(0);
  await pickCategory(page, "שינוע");
  await toast(page, "השיוך נשמר");
  await expect(page.getByRole("dialog", { name: "שינוי שיוך" })).toBeVisible();
  await expect(page.getByRole("button", { name: "קטגוריה: שינוע, שינוי" })).toBeVisible();
  await expect(page.getByText("הצעה")).toHaveCount(0);
  await page.getByRole("button", { name: "סגירה" }).click();
  await expect(page).toHaveURL(/\/reviewer\/project/);
  await expect(page.getByRole("heading", { name: "ברגי העמק בע״מ" })).toBeVisible();
  await expect(page.getByText("שינוע")).toBeVisible();
  await expect(page.getByText("הצעה")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "אישור" })).toBeEnabled();
});

test("a review split keeps the sheet open and shows the category on the card", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/reviewer/review");
  await page.getByRole("link", { name: "שינוי" }).click();
  await expect(page).toHaveURL(/item=q-shared/);
  await expect(page.getByRole("button", { name: "פרויקט: עלות משותפת · טרם פוצלה, שינוי" })).toBeVisible();
  await expect(page.getByText("הצעה")).toHaveCount(0);
  await pickCategory(page, "שינוע");
  await toast(page, "השיוך נשמר");
  await expect(page.getByRole("dialog", { name: "שינוי שיוך" })).toBeVisible();
  await expect(page.getByRole("button", { name: "קטגוריה: שינוע, שינוי" })).toBeVisible();
  await page.getByRole("button", { name: "סגירה" }).click();
  await expect(page).toHaveURL(/\/reviewer\/review/);
  await expect(page.getByRole("heading", { name: "עגורני החוף בע״מ" })).toBeVisible();
  await expect(page.getByText("שינוע")).toBeVisible();
  await expect(page.getByText("עלות משותפת · טרם פוצלה")).toBeVisible();
});

test("ביטול השינוי is reachable in the reviewer, and a second close discards", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 693 });
  await page.goto("/reviewer/save?save=ok&item=q-bolts");
  const sheet = page.getByRole("dialog", { name: "שינוי שיוך" });
  await expect(sheet.getByRole("button", { name: "פרויקט: מפוצל · 2 פרויקטים, שינוי" })).toBeVisible();
  await sheet.getByRole("button", { name: "סגירה" }).click();
  const cancel = sheet.getByRole("button", { name: "ביטול השינוי" });
  await expect(cancel).toBeVisible();
  await expect(cancel).toHaveClass(/ui-btn-quiet/);
  await expect(sheet.locator(".t-caption.t-muted", { hasText: "בחרו קטגוריה." })).toBeVisible();
  await sheet.getByRole("button", { name: "סגירה" }).click();
  await expect(page).toHaveURL(/\/reviewer$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

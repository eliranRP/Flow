import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

async function backTo(page: Page, name: string) {
  await page.getByRole("button", { name }).click();
}

test("an expense opened from a project returns to that project", async ({ page }) => {
  await page.goto("/e2e/project");
  await page.getByRole("link", { name: "הוצאה לבדיקה" }).click();
  await expect(page.getByRole("heading", { name: "הוצאה לבדיקה" })).toBeVisible();
  await backTo(page, "חזרה");
  await expect(page).toHaveURL(/\/e2e\/project$/);
  await expect(page.getByRole("heading", { name: "פרויקט לבדיקה" })).toBeVisible();
});

test("browser back matches the expense button", async ({ page }) => {
  await page.goto("/e2e/project");
  await page.getByRole("link", { name: "הוצאה לבדיקה" }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/e2e\/project$/);
  await expect(page.getByRole("heading", { name: "פרויקט לבדיקה" })).toBeVisible();
});

test("a fresh expense falls back to the project list", async ({ page }) => {
  await page.goto("/e2e/expense");
  await backTo(page, "חזרה");
  await expect(page).toHaveURL(/\/projects\?preview=1$/);
  await expect(page.getByRole("heading", { name: "פרויקטים" })).toBeVisible();
});

test("scroll on the project is still there after the expense", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/e2e/project");
  const link = page.getByRole("link", { name: "הוצאה לבדיקה" });
  await link.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await link.click();
  await backTo(page, "חזרה");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
});

test("a screen opened from a scrolled page starts at the top, its first line below the header", async ({ browser }) => {
  // The owner's phone: iPhone Safari kept the list's scroll, so the month page opened under its compact bar.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.goto("/e2e/project");
    const link = page.getByRole("link", { name: "רווח חודש לדוגמה" });
    await link.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await link.click();
    const title = page.getByRole("heading", { name: "רווח אוקטובר" });
    await expect(title).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    // No compact bar over the page, and the title and the line under it are fully on screen.
    await expect(page.locator(".ui-compact-bar:not(.ui-compact-bar-gone)")).toHaveCount(0);
    const titleBox = await title.boundingBox();
    expect(titleBox?.y).toBeGreaterThanOrEqual(0);
    const subtitle = page.locator("header.ui-page > p.t-line2").first();
    const subtitleBox = await subtitle.boundingBox();
    expect(subtitleBox?.y).toBeGreaterThan((titleBox?.y ?? 0) + (titleBox?.height ?? 0) - 1);
    // Back still returns to the list where it was.
    await page.goBack();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  } finally {
    await context.close();
  }
});

test("each screen returns to where it was opened, and a fresh visit uses its parent", async ({ page }) => {
  // 20 full page loads. Since FLOW-804 each one on the dev server also fetches every screen on
  // demand, which takes this loop past the default 30 s.
  test.setTimeout(60_000);
  const paths: Array<[string, string, string, RegExp]> = [
    ["פרויקט לדוגמה", "חזרה", "/projects/herzl?preview=1", /\/projects\?preview=1$/],
    ["תנועה לדוגמה", "חזרה", "/transactions/1?preview=1", /\/projects\?preview=1$/],
    ["פיצול לדוגמה", "חזרה", "/transactions/1/split-category?preview=1", /\/transactions\/1\?preview=1$/],
    ["קטגוריות לדוגמה", "חזרה", "/settings/categories?preview=1", /\/settings\?preview=1$/],
    ["חיבורים לדוגמה", "חזרה", "/settings/connections?preview=1", /\/settings\?preview=1$/],
    ["חשבוניות לדוגמה", "חזרה", "/unpaid?preview=1", /\/\?preview=1$/],
    ["התקנה לדוגמה", "סגירה", "/install?preview=1", /\/settings\?preview=1$/],
    ["שינוי לדוגמה", "סגירה", "/review/change?preview=1", /\/review\?preview=1$/],
  ];
  for (const [label, control, fresh, parent] of paths) {
    await page.goto("/e2e/project");
    await page.getByRole("link", { name: label }).click();
    await backTo(page, control);
    await expect(page).toHaveURL(/\/e2e\/project$/);
    await page.goto(fresh);
    await backTo(page, control);
    await expect(page).toHaveURL(parent);
  }
});

test("the Mercury page returns to Connections on browser back and on its Back link", async ({ page }) => {
  await page.goto("/settings/connections?preview=1");
  await page.getByRole("link", { name: /^Mercury/ }).click();
  await expect(page).toHaveURL(/\/settings\/connections\/mercury\?preview=1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/connections\?preview=1$/);
  await page.goto("/e2e/project");
  await page.goto("/settings/connections?preview=1");
  await page.getByRole("link", { name: /^Mercury/ }).click();
  await page.getByRole("button", { name: "חזרה ל־חיבורים" }).click();
  await expect(page).toHaveURL(/\/settings\/connections\?preview=1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/e2e\/project$/);
});

test("the AI page returns to Connections on browser back and on its Back link", async ({ page }) => {
  await page.goto("/settings/connections?preview=1");
  await page.getByRole("link", { name: /^חיבור ל־AI/ }).click();
  await expect(page).toHaveURL(/\/settings\/connections\/ai\?preview=1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/connections\?preview=1$/);
  await page.goto("/e2e/project");
  await page.goto("/settings/connections?preview=1");
  await page.getByRole("link", { name: /^חיבור ל־AI/ }).click();
  await page.getByRole("button", { name: "חזרה ל־חיבורים" }).click();
  await expect(page).toHaveURL(/\/settings\/connections\?preview=1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/e2e\/project$/);
});

test("the add sheet closes back to the screen that opened it", async ({ page }) => {
  await page.goto("/?preview=1");
  await page.getByRole("link", { name: "הוספה", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "הוספה" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?preview=1$/);
  await page.getByRole("link", { name: "הוספה", exact: true }).click();
  await page.getByRole("button", { name: "סגירה" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?preview=1$/);
});

test("a transaction row opens its picker, and Back, Escape and חזרה return to the detail", async ({ page }) => {
  await page.goto("/e2e/project");
  await page.goto("/reviewer/split-expense");
  const row = page.getByRole("button", { name: /מלט/ });
  const picker = page.getByRole("dialog", { name: "בחירת קטגוריה" });
  await row.click();
  await expect(picker).toBeVisible();
  await expect(page.getByRole("heading", { name: "שינוי שיוך" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/reviewer\/split-expense$/);
  await expect(row).toBeFocused();
  await row.click();
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
  await row.click();
  await picker.getByRole("button", { name: "חזרה" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/e2e\/project$/);
});

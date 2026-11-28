import { expect, test, type Page } from "@playwright/test";

// LOCAL PREVIEW HARNESS, SIMULATED Reddit API (scripts/preview-server.ts): the real game code and webview, not the
// Devvit runtime. Each test plays as a fresh player (?as=<name>) because the harness keeps one in-memory edition.
const player = (tag: string) => `e2e_${tag}_${Date.now().toString(36)}`;

async function open(page: Page, as: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/?as=${as}`);
  const skip = page.getByRole("button", { name: "Skip the intro" });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  return errors;
}

test("the front page renders today's paper from the API", async ({ page }) => {
  const errors = await open(page, player("front"));
  await expect(page.getByRole("button", { name: /Cut today.s headline/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Today's tiles — tap one to start")).toBeVisible();
  await expect(page.locator(".credit")).toContainText(/tiles/i);
  expect(errors).toEqual([]);
});

test("core loop: cut tiles into a headline, file it, and get a stamped result", async ({ page }) => {
  const errors = await open(page, player("file"));
  await page.getByRole("button", { name: /Cut today.s headline/ }).click({ timeout: 15_000 });
  const tray = page.locator(".pagearea button:not([disabled])");
  await expect(tray.first()).toBeVisible();
  for (let k = 0; k < 3; k++) await tray.nth(k).click();
  const fileBtn = page.getByRole("button", { name: "File", exact: true });
  await expect(fileBtn).toBeEnabled();
  await fileBtn.click();
  await expect(page.getByRole("button", { name: /Judge today.s headlines|Your result/ })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test("the card fits the phone width with no horizontal scroll", async ({ page }) => {
  await open(page, player("fit"));
  await expect(page.getByRole("button", { name: /Cut today.s headline/ })).toBeVisible({ timeout: 15_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

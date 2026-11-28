import { expect, test } from "@playwright/test";

test.describe("landing page smoke", () => {
  test("loads with title, meta and no console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/Clippings/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\S/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\S/);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the pitch deck loads", async ({ page }) => {
    const res = await page.goto("/deck/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("body")).toContainText(/Clippings/i);
  });

  test("unknown paths answer 404 like GitHub Pages", async ({ request }) => {
    const res = await request.get("/no-such-page");
    expect(res.status()).toBe(404);
  });
});

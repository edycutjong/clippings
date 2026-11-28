import { expect, test } from "@playwright/test";

for (const [name, width, height] of [["mobile", 375, 812], ["tablet", 768, 1024], ["desktop", 1440, 900]] as const) {
  test(`landing page fits a ${name} viewport (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const h1 = await page.locator("h1").first().boundingBox();
    expect(h1).not.toBeNull();
    expect(h1!.x + h1!.width).toBeLessThanOrEqual(width);
    // primary links and buttons above the fold are comfortably tappable
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main a.btn, main button, header a.btn, header button")]
        .filter((el) => el.offsetParent !== null)
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.top < window.innerHeight && r.height > 0 && r.height < 36).length,
    );
    expect(small).toBe(0);
  });
}

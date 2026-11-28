import { defineConfig, devices } from "@playwright/test";

// Two surfaces, both served locally:
//  - site:    the landing page + deck (vite preview of dist-site/), port 4174
//  - webview: the in-post game card from dist/client, served by scripts/preview-server.ts — a LOCAL PREVIEW HARNESS
//             with a SIMULATED Reddit API (the real play + close code over in-memory fakes and a fixture subreddit).
//             It is not the Devvit runtime; the real game runs inside a Reddit post.
// Run `npm run build && npm run site:build` first (CI does).
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [["html", { open: "never" }], ["list"]] : "list",
  use: { trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [
    { name: "site", testMatch: /site-.*\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:4174" } },
    { name: "webview", testMatch: /webview-.*\.spec\.ts/, use: { ...devices["Pixel 7"], baseURL: "http://localhost:5178" } },
  ],
  webServer: [
    { command: "npx vite preview -c vite.site.config.ts", url: "http://localhost:4174/", reuseExistingServer: !process.env.CI, timeout: 60_000 },
    { command: "npx tsx scripts/preview-server.ts --port 5178", url: "http://localhost:5178/", reuseExistingServer: !process.env.CI, timeout: 60_000 },
  ],
});

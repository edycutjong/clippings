# Contributing

Thanks for your interest in improving Clippings! 🎉

## Getting Started
1. Fork the repo and branch from `main`: `git checkout -b feat/your-feature`
2. Install dependencies: `npm install` (Node.js 22)
3. Run the local gate: `npm run ci`
4. Try the webview without Reddit on the local preview harness (simulated Reddit API):
   `npm run build && npm run preview:webview` → http://localhost:5178/
5. Run it for real in your own test subreddit: `npx devvit login`, `npm run upload`, `npx devvit playtest <your_test_subreddit>`.
   Please do not `devvit publish` a fork under this app's name.

There are no environment variables: Devvit supplies Redis, the Reddit API and the scheduler at runtime.

## Before You Open a PR
- `npm run ci` passes (audit, lint, typecheck, tests with coverage, build).
- `npm run site:build && npm run e2e` passes (Playwright).
- Add or update tests for any behavior change. Name a regression test after the defect it pins.
- Keep commits conventional (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `ci:`); releases are cut from them.

## Reporting Bugs / Requesting Features
Open an issue using the provided templates. Include repro steps, expected vs.
actual behavior, and environment details. For anything that lets a blocked word
reach a tile, please use the private route in [SECURITY.md](SECURITY.md).

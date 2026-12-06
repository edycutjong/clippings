<div align="center">
  <img src="docs/assets/icon-animated.svg" alt="Clippings Icon" width="144">
  <h1>Clippings ✂️</h1>
  <p><em>Make today's headline from words cut out of this subreddit's own posts. The best one titles tomorrow's post.</em></p>
  <img src="docs/assets/readme-hero-animated.svg" alt="Clippings poster: the cut-paper masthead, a filed headline and tomorrow's post title" width="100%">

  <br/>

  [![Play on Reddit](https://img.shields.io/badge/▶_Play-r%2FClippingsKitchen-c4122f?style=for-the-badge)](https://www.reddit.com/r/ClippingsKitchen/)
  [![Devvit App](https://img.shields.io/badge/🚀_Devvit-App-ff4500?style=for-the-badge)](https://developers.reddit.com/apps/clippings-press)
  [![Website](https://img.shields.io/badge/🌐_Website-clippings.edycu.dev-1C1A16?style=for-the-badge)](https://clippings.edycu.dev/)
  [![For Judges](https://img.shields.io/badge/⚖️_For-Judges-06b6d4?style=for-the-badge)](JUDGE.md)
  [![Architecture](https://img.shields.io/badge/🏗️_Architecture-Diagram-f59e0b?style=for-the-badge)](https://raw.githubusercontent.com/edycutjong/clippings/main/docs/architecture.png)
  [![Built for Reddit Game of the Day](https://img.shields.io/badge/Devpost-Reddit_Game_of_the_Day_2026-8b5cf6?style=for-the-badge)](https://redditgameofday2026.devpost.com/)
  [![Devpost entry](https://img.shields.io/badge/Devpost-Entry-003E54?style=for-the-badge&logo=devpost&logoColor=white)](https://devpost.com/software/clippings)
  [![Write-up on dev.to](https://img.shields.io/badge/dev.to-Write--up-0A0A0A?style=for-the-badge&logo=devdotto&logoColor=white)](https://dev.to/edycutjong/devvits-redis-throws-on-a-watch-conflict-6-surprises-building-a-daily-reddit-game-e1g)
  [![Post on X](https://img.shields.io/badge/X-Post-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/edycutjong/status/2129524575126069522)

  <br/>

  ![Devvit Web](https://img.shields.io/badge/Devvit_Web_0.15.6-ff4500?style=flat)
  ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
  ![React API](https://img.shields.io/badge/React_19_API_(Preact_compat)-20232a?style=flat&logo=react)
  ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white)
  ![Vitest](https://img.shields.io/badge/Vitest-122_tests-6E9F18?style=flat&logo=vitest&logoColor=white)
  [![CI](https://github.com/edycutjong/clippings/actions/workflows/ci.yml/badge.svg)](https://github.com/edycutjong/clippings/actions/workflows/ci.yml)
  [![Release](https://img.shields.io/github/v/release/edycutjong/clippings?style=flat)](https://github.com/edycutjong/clippings/releases)
  [![License](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)

</div>

---

## 📸 See it in Action

<div align="center">
  <img src="https://raw.githubusercontent.com/edycutjong/clippings/main/docs/broll.gif" alt="Clippings: tiles cut from a subreddit's posts, a headline filed with its scoop score, pairs voted, and the winner becoming tomorrow's post title" width="100%">
  <p><sub>Local preview of the real Clippings webview and game code: sample subreddit, posts and players (written by us), scripted votes, simulated Reddit API and clock. Real time, one cut (the overnight close), then it loops; touch rings, pencil mark and captions added; some UI copy has changed since the capture. <a href="evidence/broll-capture-2026-11-28.txt">How it was made</a></sub></p>
</div>

### How to play

The loop above is one day of Clippings. The subreddit supplies the words, its members file and judge headlines, and the winner becomes a real post title in the sub's feed; no author writes the puzzle, and there is no AI in the product. A day has four steps:

1. **Cut.** Tiles are words cut from the subreddit's own recent posts and comments. When the sub has a recent post whose title passes the safety checks, the highest-scoring one is the day's story and the composer links to it ("Headline this: “…” ↗"); otherwise it says "Headline anything". A **SCOOP** counts the tiles in your line that nobody filed before you today.
2. **File.** Tap tiles onto the rail (2 to 8 tiles, it must fit the column) and file the headline: one line per person per edition. It is typeset as a ransom-note line and you get the scoop verdict at once.
3. **Judge.** Vote on up to 6 pairs of other readers' headlines a day ("Which one runs?").
4. **Close.** At the daily close (scheduled for 13:00 UTC) the top headline **becomes the title of the next daily post**, with a byline, and the front page credits its sources. Top means the best pair win rate, discounted when few pairs were judged (a Wilson lower bound, so 7 wins of 10 beats 1 of 1); ties go to the most pairs won, then scoop, then the earliest filing. With no votes, the highest scoop wins.

Any Clippings post opens today's edition; an older post shows a strip naming it ("No. 4 ran as “…” · today's paper is No. 6", or "No. 1's post · today's paper is No. 6" for the install post).

## 💡 The Problem & Solution

### The Problem

A small hobby subreddit usually has nobody to write a daily game of its own. A daily puzzle written by its developer is the same in every community, so it says nothing about the people playing it.

### The Solution

Clippings makes the subreddit itself the raw material. The members supply the words, the members vote on the winner, and the winner lands in the feed as a real post title. There is no author to staff, and no AI in the product: the daily content is the community's own text.

- **Community-sourced tiles with credit lines.** The front page says how many threads (a post and its comments) and redditors the tiles were cut from, from real counts. Usernames are never stored with tiles.
- **A word blocklist before any tile is cut.** An obscenity dataset (with l33t variants), harm and violence verbs, a HARD tier that is never cut, a SOFT tier that is cut but never shown as a teaser, and the mods' own extra words. Harm combinations such as `YOU` plus a SOFT death word are refused at filing.
- **Thin days do not break the game.** The source widens to 7 days, then to up to 3 source subreddits the mods name (one that cannot be read is skipped), then tops up with plainly labelled **HOUSE** tiles, which never count toward the scoop.

## 🏗️ Architecture & Tech Stack

<div align="center">
  <a href="https://raw.githubusercontent.com/edycutjong/clippings/main/docs/architecture.png"><img src="https://raw.githubusercontent.com/edycutjong/clippings/main/docs/architecture.png" alt="Clippings architecture: webview, server routes, Redis keys, scheduler jobs, Reddit API and the tile pipeline" width="100%"></a>
  <p><sub>Drawn from the code as built. Click for the full-size image.</sub></p>
</div>

| Layer | What | Where |
|---|---|---|
| Webview | Inline feed card and expanded view: front page, composer, stamp, vote, result, morgue | `src/client/` |
| Server routes | `/api/edition`, `/api/file`, `/api/pairs`, `/api/vote`, `/api/share`, `/api/archive`, `/api/height` | `src/server/index.ts` |
| Tile pipeline | read, clean, blocklist, cut, select, glue and HOUSE tiles | `src/server/tiles/` |
| Play | filing and scoop, pair dealing, Wilson-score ranking, streaks, flair | `src/server/play/` |
| Close | idempotent daily close: crown the winner, title tomorrow's post, credits, Copy desk | `src/server/close/` |
| State | Redis day keys with `watch`/`multi`/`exec` and retention | `src/server/state/` |
| Scheduler | `daily-close` (cron `0 13 * * *`, UTC) and a self-enqueueing `close-catchup` | `devvit.json` |
| Fonts | Abril Fatface, Newsreader, Old Standard TT, Pathway Gothic One, Courier Prime (all OFL, self-hosted; Newsreader, Courier Prime and Old Standard TT subset to Latin-1); the UnifrakturMaguntia nameplate is outlined into an SVG path, not loaded as a font | `src/client/fonts.css` |

## 🏆 Devvit Integration

Clippings only works on Devvit Web: it needs the Reddit API to read the host sub, a scheduler to close the day, Redis for live per-day counts, and `submitCustomPost` to turn the winner into the next post.

| Platform capability | How Clippings uses it |
|---|---|
| Scheduler (`cron` + one-off tasks) | `daily-close` runs the close; `close-catchup` re-enqueues itself with an attempt counter when a stage runs past its 20 s budget (stops at 10) |
| `reddit` API: read | the sub's recent posts, and the newest comments on the week's top posts, become the day's tiles |
| `submitCustomPost` | the next daily post, titled with yesterday's winning headline and a byline |
| Post and user flair | progress line on the post, winner flair that never overwrites a flair the user chose |
| Comments | a stickied, app-authored **Copy desk** comment; a player's share is one labelled reply under it, never top level |
| Redis | day keys, tile use counts (`hIncrBy`), filing and vote transactions with `watch`/`multi`/`exec`, streak bitfield, close mutex owned by token |
| Triggers | `onAppInstall`, `onAppUpgrade`, `onPostDelete`, `onCommentDelete` (a deleted source item is never cut) |
| Mod menu and settings | "open today's edition now", pause, "spike a headline"; settings for source subreddits and extra blocked words |
| Journeys | funnel events, fire and forget (they never throw into the game) |

## 📊 Engineering Rigor

| Metric | Value |
|---|---|
| Tests | **122** across 8 files (`npm test`), 73.5 % line coverage of `src/server` + `src/shared` (`npm run test:coverage`) |
| Property-based verification | **3,000 generated cases** (fast-check, 3 properties × 1,000): no blocked or mod-listed word ever becomes a tile; the tray always holds 16–24 distinct tiles, ≤ 3 per source item; same sub + edition + posts → same tray. It found one real defect (a mod-blocked word could enter as a HOUSE tile on a thin day), now fixed and pinned by `regression: mod-listed words on thin days` |
| E2E | **9** Playwright tests: landing page + deck, and the webview's cut → file → stamp loop on the local preview harness (simulated Reddit API) |
| Upload readiness | **19** checks before any upload (`npm run upload:check`): `devvit.json` valid against Reddit's schema, every referenced file built, every endpoint routed, one Devvit version |
| Type check | `npm run typecheck` runs `tsc --noEmit` on the server and client configs |
| Live checks on the dev subreddit | loop probe 13/13 on seven logged dev-sub upgrades (v0.0.11 to v0.0.24; latest deployed v0.0.27 not re-probed), logs in [`evidence/`](evidence/) |

### Attacks defeated

| Control | Why it is load-bearing | Test |
|---|---|---|
| Mod-listed words never become tiles, HOUSE included | a moderator's extra blocklist must bind every tile source | `src/server/tiles/tiles.property.test.ts`, `src/server/tiles/tiles.test.ts` (regression) |
| Harm combinations refused at filing | `YOU` plus a SOFT death word would turn a player's headline into an attack on another user | `src/server/play/play.test.ts:142`, `src/server/tiles/tiles.test.ts:72` |
| HARD and SOFT bands never overlap | a word cannot be both unfit to cut and safe to show | `src/server/tiles/tiles.test.ts:66` |
| Filing is one transaction | a failure inside it writes nothing, and a retry files normally | `src/server/play/play.test.ts:160`, `:172` |
| One filing per player per edition | a second filing returns the stored line (409), so counts cannot be inflated | `src/server/play/play.test.ts:119` |
| Tray from another edition cannot file | tile ids repeat daily, so a stale tab must not file into today | `src/server/play/play.test.ts:107` |
| Votes only on dealt pairs, capped at 6 per edition | no vote stuffing by forging a pair id | `src/server/play/play.test.ts:300`, `:306` |
| Close runs exactly once | a crash mid-close resumes at every stage with one post, once-counted win | `src/server/close/close.test.ts:248` |
| Publish retried after Reddit accepted the post | reconcile adopts the existing post instead of posting twice | `src/server/close/close.test.ts:127` |
| Mutex released by its owner's token only | a deferred run never deletes a successor's lock | `src/server/close/close.test.ts:182` |
| No source-author usernames in Redis tile data | the sub's authors stay anonymous (players' own handles are stored with their filings) | `src/server/close/close.test.ts:53` |
| Spiked or held lines are never crowned | a mod can pull a headline before the close | `src/server/close/close.test.ts:330` |

### Honest limits (9)

1. **The live closes so far ran in a developer playtest sub.** Edition 1 was posted by the install trigger. The **scheduled** close (`0 13 * * *`) then fired by itself at 13:01 UTC on each of the 7 days we pulled logs for (29 Nov to 5 Dec, 2.8 to 4.3 s per close, each publishing the next edition post; [`evidence/live-closes-2026-12-05.txt`](evidence/live-closes-2026-12-05.txt)), which confirms the cron runs in UTC. Nobody filed in that sub, so all 7 were no-winner closes.
2. **No outside players yet.** The loop was proven on real Devvit Redis by a scripted live probe and in local previews, not by a crowd. The probe stubs Reddit writes, so no winner-titled post exists on Reddit yet. No phone run of the in-post card is logged.
3. **The GIF is a simulation.** Sample sub, sample players, scripted votes, simulated Reddit API and clock (see the caption under it). The real server code runs; the platform does not.
4. **Thin source subs can miss the tile floor.** The demo sub's own text measured 1 item and 3 usable words (after the per-post cap) against a bar of 10 and 30, so its first edition used HOUSE tiles. The ladder (7 days, source subs, HOUSE) exists for exactly this and is tested, but a real thin sub is still a weaker game.
5. **A Reddit timeout after a share reply was accepted can duplicate the reply on retry.** The port has no reply lookup.
6. **Journeys receipts have not been observed.**
7. **The server bundle is large** (word lists for the blocklist and tile filter are bundled into it). It started fine on every logged dev-sub upgrade (v0.0.11 to v0.0.24), but there is no cold-start benchmark.
8. **Whether Devvit gates `/internal/*` from webview fetches is not established** by the documentation we have; the internal routes assume it does.
9. **No client unit harness.** The core cut → file → stamp loop has a Playwright test on the local preview harness; reload timing and double taps were walked headless instead of tested.

Bugs found in review rounds during the build became regression tests (epoch on filing, share desk lock and edition pin, the close mutex, the watched vote re-score) or code fixes (the client rollover re-fetch in `src/client/App.tsx` has no automated test).

## 🚀 Getting Started

### Prerequisites

- Node.js 22 (built on 22.22) and npm
- A Reddit account with a Devvit app (see the [Devvit docs](https://developers.reddit.com/docs/)); the first upload of a new app name stops at a browser step to create the app

### Installation

```bash
npm install
npm run ci                  # audit + lint + typecheck + 122 tests with coverage + build
npx devvit login
npm run upload              # build + upload-readiness check + devvit upload; never publish it for judging
npx devvit playtest <your_test_subreddit>
```

The app installs into the subreddit, opens **No. 1** on install, and is scheduled to close each day at 13:00 UTC. A moderator can run **Clippings: open today's edition now** from the subreddit menu if a close is missed.

## 🧪 Testing & CI

**6-stage pipeline** on every push to `main` ([`ci.yml`](.github/workflows/ci.yml)): Quality → Security → Build → E2E → Performance → Deploy Gate.

```bash
# ── Code quality ─────────────────────────────
npm run lint                # ESLint (typescript-eslint + React hooks rules)
npm run typecheck           # server + client tsconfigs
npm test                    # vitest: 122 tests, 8 files (incl. 3 fast-check properties)
npm run test:coverage       # + v8 coverage of src/server and src/shared
npm run ci                  # audit + lint + typecheck + coverage + build

# ── E2E + performance ────────────────────────
npm run build && npm run site:build
npm run e2e                 # Playwright: landing page + webview on the local preview harness
npm run lighthouse          # Lighthouse CI on the landing page + deck

# ── Ship ─────────────────────────────────────
npm run upload:check        # devvit.json schema, built files, routed endpoints, one Devvit version
npm run tile-report -- <dump.json>   # usable-tile report for a dump of a sub's posts and comments
```

| Stage | Tool | Gate |
|---|---|---|
| 1 · Code Quality | ESLint · tsc · vitest + fast-check, coverage (Node 22 and 24) | blocking |
| 2 · Security | TruffleHog (full history) · `npm audit` on runtime deps · license check | blocking |
| 3 · Build | `vite build` for the app and the site · webview bundle budget (baseline 524 KB) | blocking |
| 4 · E2E | Playwright, 9 tests (desktop + Pixel 7) | blocking |
| 5 · Performance | Lighthouse CI | advisory |
| 6 · Deploy Gate | upload-readiness check on `main` | blocking |
| Alongside | CodeQL · gitleaks (full history) · Dependabot alerts + grouped monthly updates · secret scanning with push protection | — |

No Reddit credential lives in this repo or in CI: the Devvit upload is a manual, logged-in step, and Stage 6 proves `main` is ready for it. Releases are tagged automatically from conventional commits ([`release.yml`](.github/workflows/release.yml)).

## 📁 Project Structure

```
src/
  client/    webview: front page, composer, vote, result, morgue
  server/
    tiles/   read, clean, blocklist, cut, select
    play/    filing + scoop, pairs, ranking, streaks, flair
    close/   daily close, clock, tomorrow's post title
    state/   Redis keys and transactions
  shared/    types shared by client and server
docs/        architecture.png/.html, broll.gif, brand assets, DX-REPORT.md
evidence/    raw logs: live probes, uploads, measurements
scripts/     tile-report, preview server (local, simulated Reddit API), upload-readiness check
e2e/         Playwright tests
.github/     CI, CodeQL, gitleaks, release, Pages workflows; community files
devvit.json  permissions, scheduler, triggers, menu, settings
```

## 🗺️ Roadmap

- [x] Community-sourced tiles with credit lines, blocklist, HOUSE top-up
- [x] Filing with instant scoop score, pair voting, winner titles tomorrow's post
- [x] Streaks, flair, Copy desk, mod menu
- [x] Journeys events wired (Devvit drops them until an app passes review, so no receipt is observable while the app stays unpublished)
- [x] Observe the scheduled close on the platform (7 consecutive, 29 Nov to 5 Dec)
- [ ] A public judged subreddit with real players
- [ ] Phone playtest of the inline card

## 📽️ Demo Materials

- **App:** <https://developers.reddit.com/apps/clippings-press> (unpublished; installed in a developer playtest subreddit)
- **Architecture:** [`docs/architecture.png`](https://raw.githubusercontent.com/edycutjong/clippings/main/docs/architecture.png)
- **Platform friction log:** [`docs/DX-REPORT.md`](docs/DX-REPORT.md)

## 📄 License

MIT. See [LICENSE](LICENSE).

## 🙏 Acknowledgments

Built for the Reddit Game of the Day Hackathon on Devvit Web. Word filtering uses [obscenity](https://github.com/jo3-l/obscenity) and [wordlist-english](https://www.npmjs.com/package/wordlist-english). Type is set in OFL faces from [Fontsource](https://fontsource.org/).

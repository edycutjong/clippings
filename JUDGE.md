# Clippings — for judges

> **Cut a headline from words your subreddit already posted. The sub votes. The prize is the title of tomorrow's post.**

## The 30-second path

1. Open the demo post: **[Clippings No. 1 in r/ClippingsKitchen](https://www.reddit.com/r/ClippingsKitchen/comments/1ye2u86/)**, or the newest post in [r/ClippingsKitchen](https://www.reddit.com/r/ClippingsKitchen/) (a new edition every day at 13:00 UTC). The app is installed there and stays unpublished, as the event asks.
2. Tap a tile in **Today's cuttings**, or **Cut today's headline**. Every tile is a word cut from that subreddit's own posts and comments; the credit line says how many threads and redditors supplied them.
3. Tap tiles into the rail, then **File**. The scoop score stamps instantly.
4. **Judge today's headlines**: pick the better line in each pair. Your picks move the board.
5. Come back after the daily close (13:00 UTC): the winning headline is the title of the next day's post, credited to its author. **Past front pages** shows every edition.

No sign-up and no setup: it runs inside a Reddit post. Moderators get a subreddit menu (open today's edition, spike a headline, pause, tile report).

## Receipts

Every number below comes from a command or a log in this repo.

| What | Number | Source |
|---|---|---|
| Live loop probe on real Devvit Redis | **13/13 steps** (open edition, tray, filing, 409 on a second filing, retry path, pairs, votes move rank, share, close crowns, morgue, streak) in **3,435–3,690 ms**, 7 runs | [`evidence/live-upgrade-hardening-2026-11-28.txt`](evidence/live-upgrade-hardening-2026-11-28.txt) and the other `evidence/*live*` logs |
| Scheduled daily close, live on Reddit | fired by itself at 13:01 UTC on **7 days** (29 Nov to 5 Dec) in the developer playtest sub, **2.8 to 4.3 s** per close, each publishing the next edition | [`evidence/live-closes-2026-12-05.txt`](evidence/live-closes-2026-12-05.txt) |
| Installed app version | **v0.0.29** in r/ClippingsKitchen (6 Dec 2026) | [app page](https://developers.reddit.com/apps/clippings-press) |
| Tests | **122** in 8 files (vitest) | `npm test` |
| Property-based verification | **3,000 generated cases** (3 properties × 1,000): no blocked or moderator-listed word ever becomes a tile; the tray always holds 16–24 distinct tiles with ≤ 3 per source item; the same sub, edition and posts always cut the same tray | [`src/server/tiles/tiles.property.test.ts`](src/server/tiles/tiles.property.test.ts) |
| Defect the property test found | a moderator-blocked word could still enter as a HOUSE tile on a thin day; fixed, and pinned by a regression test named for it | `fix:` commit 23920c3, `src/server/tiles/tiles.test.ts` |
| E2E | **9 Playwright tests**: landing page (smoke, deck, 404, 375/768/1440 px) and the webview's core loop on the local preview harness | [`e2e/`](e2e/) |
| Upload readiness | **19 checks**: `devvit.json` valid against Reddit's schema, every referenced file built, every trigger/scheduler/menu/form endpoint routed, one Devvit version | `npm run upload:check` (CI Stage 6) |

## Reproduce

**Real path (the product):** a Reddit account and a test subreddit you moderate.

```bash
npm install
npx devvit login
npm run upload                      # build + readiness check + devvit upload (never publish)
npx devvit playtest <your_test_subreddit>
```

The install opens **No. 1**; the scheduler closes each day at 13:00 UTC.

**Local preview harness (not the product):** `npm run build && npm run preview:webview` serves the real webview and the real play/close code over in-memory fakes and a written fixture subreddit, with a **simulated Reddit API**. It is what the E2E tests and the README GIF use. Nothing it shows comes from a real subreddit.

## Honest limitations

1. **A thin subreddit makes a weaker game.** Tiles come only from the sub's own text (then up to three source subs, then HOUSE words). A quiet sub gets HOUSE tiles, and they are labelled.
2. **No outside players yet.** The scheduled close has run live (7 days in the playtest sub), but nobody filed there, so no edition has been titled by a real winning headline yet. The public demo sub went live on 6 Dec 2026.
3. **Journeys events are dropped until an app passes review**, and the app stays unpublished for judging, so no Journeys receipt is observable.

## Links

- Play: <https://www.reddit.com/r/ClippingsKitchen/>
- Repo: <https://github.com/edycutjong/clippings>
- Devpost entry: <https://devpost.com/software/clippings>
- App: <https://developers.reddit.com/apps/clippings-press>
- Architecture: [`docs/architecture.png`](https://raw.githubusercontent.com/edycutjong/clippings/main/docs/architecture.png) · Platform friction log: [`docs/DX-REPORT.md`](docs/DX-REPORT.md)
- Hackathon: <https://redditgameofday2026.devpost.com/>

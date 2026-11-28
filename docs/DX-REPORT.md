# Devvit DX report — Clippings

A running log of friction met while building on Devvit Web 0.15.6. Each entry: what happened, what we did.
It also feeds the developer-satisfaction survey.

## 2026-11-27 — scaffold + platform spike (P1a)

1. **`bitfield` is not on the transaction client.** `RedisClient.watch()` returns a `TxClientLike` that has `set`, `hSet`,
   `hIncrBy`, `zAdd` and more, but no `bitfield` (checked in `@devvit/redis/RedisClient.d.ts`). So a filing transaction can't
   set the streak bit atomically along with the filing. What we do (in the filing route, still being built): set the streak bit right after `exec` succeeds. It's
   idempotent (set bit N to 1), so a retry can't double-count it.
2. **A new app has to be created in the browser before its first upload.** `devvit upload` on an unknown app name prints
   "Please open Reddit to continue" with a `developers.reddit.com/new` link and waits for Enter. A headless build can't get past
   that step, so creating the app is a human step.
3. **`hMGet` is on the allowlist.** The Redis docs say allowlisted commands "may be disabled for your app", so the game reads
   with one `hGet` per field and never uses `hMGet`. The spike probes `hMGet` once, only to log whether it's enabled.
4. **Trigger payloads.** `onPostDelete` / `onCommentDelete` bodies carry `postId` / `commentId` (from
   `@devvit/protos/types/devvit/events/v1alpha/events.d.ts`). The handlers normalise the ids to `t3_` / `t1_`.
5. **Server bundle size.** The word lists (SCOWL, ≈ 111k words, `wordlist-english`) make `dist/server/index.cjs` ≈ 2.9 MB at first upload, 3.8 MB by v0.0.13.
   No problem so far. We'll watch upload time and cold start.

## 2026-11-28 — first live install (P1a, r/semalam_market_dev)

6. **A watch conflict throws instead of returning null.** In the spike, `exec()` after a conflicting write threw
   `2 UNKNOWN: redis: transaction failed`. node-redis (and our port contract) return `null`. A retry loop written as
   `landed = !!(await tx.exec())` would fail on the first conflict instead of retrying. What we do: the Redis adapter wraps
   `watch()` so a "transaction failed" error from `exec()` becomes `null` and every other error still throws
   (`src/server/state/tx.ts`, 4 tests, one with a class that has `#private` fields like Devvit's clients).
7. **One `distinguish(true)` call failed to decode; cause unconfirmed.** On the same desk comment, the close's call at creation
   and the spike's next call raised no error. The spike's call 12 minutes later threw
   `proto: (line 1:226): invalid value for string field value: true`. We saw it once and haven't reproduced it, so it may be
   flaky rather than "already sticky". The game only distinguishes once, at creation, inside a try/catch. The spike now reads
   `isStickied()` first and checks the state after any call.
8. **Scheduler delivery confirmed.** A one-off `runJob` for +5 s arrived at the task endpoint as `{ data: {...} }`. The
   install run enqueued it and the upgrade run read it back.
9. **`onAppUpgrade` is a headless test hook.** `devvit upload` and then `devvit install <sub>` upgrades the install and fires
   `onAppUpgrade`. We use it to log the tray report on every upgrade. On playtest subs only (named `*_dev` by our convention, not a platform flag), it also re-runs the spike and a thin-day ladder simulation, without anyone opening a mod menu.

## 2026-11-28 — platform limits met while building (P5)

10. **Journeys events are dropped until an app passes review.** Devvit docs, [Devvit Journeys](https://developers.reddit.com/docs/capabilities/analytics/devvit-journeys): "Your app will only emit journey events after it has been approved in the review process." The hackathon asks entrants not to publish, so an unpublished
    game has no Journeys data to show. What we do: the events are wired, fire and forget, and never throw into the game.
11. **User actions run as the app account for unapproved apps** (Devvit docs, "Differences during playtesting"). A player's
    "share" therefore posts from the app; we label the reply as app-authored.
12. **No automated check ran inside the Reddit post itself.** We verified the webview in a local preview over the real game
    code plus a live loop probe on the dev sub's Redis, and logged no phone run of the in-post card (README, honest limit 2).

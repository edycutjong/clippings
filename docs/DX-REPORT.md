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
5. **Server bundle size.** The word lists (SCOWL, ≈ 111k words, `wordlist-english`) make `dist/server/index.cjs` ≈ 2.9 MB.
   No problem so far. We'll watch upload time and cold start.

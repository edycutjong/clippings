// The daily close — the heart of the game. Staged and resumable: every stage checks its field in `close:{N}` first and
// writes it last, so a run that dies midway is finished by the catch-up job or the next cron tick and never posts twice.
// Critical path: crown → harvest/cut → publish (reconcile first) → rolled. Ancillary (own try/catch, never block rolled):
// post flair, winner's user flair, Copy desk, close report.
import type { KV, RedditPort } from "../ports.ts";
import type { EditionMeta, Story, Tile } from "../../shared/types.ts";
import { K, RETENTION_S, editionKeys } from "../state/keys.ts";
import { harvest, WIDEN_MS, EDITION_MARKER } from "../tiles/harvest.ts";
import { cutTray, pickStory, TRAY_SIZE, type CutResult, type SourceItem } from "../tiles/cut.ts";
import { checkLine } from "../tiles/combos.ts";
import { isBlocked, parseModWords } from "../tiles/blocklist.ts";
import { datelineDate, nextCloseAt } from "./clock.ts";
import { winnerFlair } from "../play/flair.ts";
import { DESK_PREFIX, deskText, flairText, markerRe, waitingTitle, winnerTitle } from "./titles.ts";

export const MUTEX_MS = 300_000;
export const STAGE_BUDGET_MS = 20_000;
export const RECENT_EDITIONS = 3;
export const MAX_SOURCE_SUBS = 3;
export const MAX_CATCHUP_ATTEMPTS = 10;

export type Settings = { sourceSubs: string[]; modWords: Set<string> };
export type Jobs = { enqueueCatchup(runAt: Date, data: Record<string, unknown>): Promise<void> };

export type CloseDeps = {
  kv: KV;
  reddit: RedditPort;
  jobs: Jobs;
  sub: string;
  settings: () => Promise<Settings>;
  now: () => number;
  log: (line: string) => void;
};

export type Headline = { tiles: string[]; text: string; user: string; at: number; order: number; scoop: number };
export type Winner = { hlId: string; text: string; user: string; scoop: number; chosenBy: "votes" | "scoop" };

export type CloseResult =
  | { action: "paused" | "not-due" | "busy" | "already-rolled"; n: number }
  | { action: "deferred"; n: number; stage: string }
  | { action: "rolled"; n: number; opened: number; postId: string; winner: Winner | null; tiles: number; houseCount: number };

type HarvestStage = {
  tiles: Tile[];
  teaser: string[];
  srcPosts: number;
  srcAuthors: number;
  srcSubs: Record<string, number>;
  houseCount: number;
  newWords: number;
  words: string[];
  story?: Story;
  ladder: string[];
  stats: CutResult["stats"];
  harvestedAt: number;
};

export function parseSettings(raw: { sourceSubs?: string; modWords?: string }): Settings {
  const sourceSubs = (raw.sourceSubs ?? "")
    .split(",")
    .map((s) => s.trim().replace(/^\/?r\//i, ""))
    .filter((s) => /^[A-Za-z0-9_]{2,21}$/.test(s))
    .slice(0, MAX_SOURCE_SUBS);
  return { sourceSubs, modWords: parseModWords(raw.modWords) };
}

/** One function decides who may appear anywhere: front page, pairs, crown, report, morgue. */
export function eligible(hl: Headline, id: string, spiked: Record<string, string>, held: Record<string, string>, modWords: Set<string>) {
  if (spiked[id] || held[id]) return false;
  const words = hl.text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.some((w) => isBlocked(w, modWords))) return false;
  return checkLine(hl.text.split(/\s+/)).ok;
}

async function crown(d: CloseDeps, n: number, modWords: Set<string>): Promise<Winner | null> {
  const [all, spiked, held] = await Promise.all([d.kv.hGetAll(K.hl(n)), d.kv.hGetAll(K.spiked(n)), d.kv.hGetAll(K.held(n))]);
  const ranked = await d.kv.zRange(K.rank(n), 0, -1, { by: "rank", reverse: true });
  const votes = await d.kv.hGetAll(`ed:${n}:votes`);
  const anyVotes = Object.keys(votes).some((k) => k.endsWith(":n") && Number(votes[k]) > 0);
  for (const { member } of ranked) {
    const raw = all[member];
    if (!raw) continue;
    const hl = JSON.parse(raw) as Headline;
    if (spiked[member] || held[member]) continue;
    if (!eligible(hl, member, spiked, held, modWords)) {
      // a top line that trips a rule is HELD for the mods, never posted; the runner-up is crowned
      await d.kv.hSet(K.held(n), { [member]: "1" });
      d.log(`CLOSE held ${n} ${member}`);
      continue;
    }
    return { hlId: member, text: hl.text, user: hl.user, scoop: hl.scoop, chosenBy: anyVotes ? "votes" : "scoop" };
  }
  return null;
}

/** F1 source-sub rung: post text only (no comment crawl), relabelled so it is never the story. Shared with the tile report. */
export async function sourceSubItems(
  reddit: CloseDeps["reddit"],
  o: { sub: string; now: number; appUser: string; deleted: Set<string> },
): Promise<SourceItem[]> {
  const extra = await harvest(reddit, { ...o, since: o.now - WIDEN_MS, postLimit: 50, commentPosts: 0 });
  return extra.items.filter((i) => i.isPost).map((i) => ({ ...i, isPost: false, sub: o.sub }));
}

async function cutForEdition(d: CloseDeps, n: number, next: number, s: Settings): Promise<HarvestStage> {
  const now = d.now();
  const appUser = await d.reddit.appUsername();
  const deleted = new Set(Object.keys(await d.kv.hGetAll(K.deleted)));
  const last = Number((await d.kv.get(K.harvestLast)) ?? 0);
  const since = last > 0 ? last : now - WIDEN_MS;
  const ladder: string[] = [];

  const recentRows = await d.kv.zRange(K.recent, 0, -1, { by: "rank" });
  const recentWords = new Set(recentRows.filter((r) => r.score > next - 1 - RECENT_EDITIONS).map((r) => r.member));
  // words older than the freshness window are dropped, so the set stays a few days of tiles (best-effort, never blocks the cut)
  const aged = recentRows.filter((r) => r.score <= next - 1 - RECENT_EDITIONS).map((r) => r.member);
  if (aged.length) await d.kv.zRem(K.recent, aged).catch((e) => d.log(`CLOSE recent-words trim failed: ${String(e)}`));
  const yRaw = n > 0 ? await d.kv.get(K.tiles(n)) : undefined;
  const yesterdayWords = new Set((yRaw ? (JSON.parse(yRaw) as Tile[]) : []).filter((t) => !t.glue && !t.house).map((t) => t.text.toLowerCase()));

  const base = { sub: d.sub, now, appUser, deleted };
  // ONE crawl of the 7-day window; the normal day uses the items newer than the last harvest, the F1 widen uses all of them
  const week = (await harvest(d.reddit, { ...base, since: now - WIDEN_MS })).items;
  let items: SourceItem[] = week.filter((i) => (i.createdAt ?? 0) > since);
  const run = (its: SourceItem[]) => {
    const story = pickStory(its, d.sub, next, (t) => EDITION_MARKER.test(t), s.modWords);
    return cutTray({ items: its, subreddit: d.sub, edition: next, recentWords, yesterdayWords, modWords: s.modWords, story });
  };
  let cut = run(items);
  const community = (c: CutResult) => c.tiles.filter((t) => !t.glue && !t.house).length;

  // F1 thin-day ladder: widen to 7 days → source subs → HOUSE (inside cutTray, up to 16)
  if (community(cut) < TRAY_SIZE && since > now - WIDEN_MS) {
    ladder.push("widen-7d");
    items = week;
    cut = run(items);
  }
  if (community(cut) < TRAY_SIZE && s.sourceSubs.length) {
    for (const src of s.sourceSubs) {
      try {
        items = items.concat(await sourceSubItems(d.reddit, { ...base, sub: src }));
        ladder.push(`source:${src}`);
      } catch (e) {
        ladder.push(`source-failed:${src}`);
        d.log(`CLOSE source-sub ${src} failed: ${String(e)}`);
      }
    }
    cut = run(items);
  }
  if (cut.houseCount) ladder.push(`house:${cut.houseCount}`);
  const { tiles, teaser, srcPosts, srcAuthors, srcSubs, houseCount, newWords, words, story, stats } = cut;
  return { tiles, teaser, srcPosts, srcAuthors, srcSubs, houseCount, newWords, words, story, ladder, stats, harvestedAt: now };
}

async function publish(d: CloseDeps, next: number, winner: Winner | null, h: HarvestStage): Promise<string> {
  // reconcile before submit: a crash after Reddit accepted the post must not post twice
  const mine = await d.reddit.findAppPosts(d.sub, 100);
  const found = mine.find((p) => markerRe(next).test(p.title));
  if (found) {
    d.log(`CLOSE publish reconciled ${next} ${found.id}`);
    return found.id;
  }
  const title = winner ? winnerTitle(winner.text, winner.user, next) : waitingTitle(next);
  const fallback = `Clippings No. ${next}: today's word tiles are cut from this subreddit's own posts. Open the post to file a headline.`;
  const post = await d.reddit.submitCustomPost(d.sub, title, { edition: next }, fallback);
  d.log(`CLOSE published ${next} ${post.id} tiles=${h.tiles.filter((t) => !t.glue).length} house=${h.houseCount}`);
  return post.id;
}

export async function ensureDesk(d: { reddit: RedditPort; log: (line: string) => void }, postId: string): Promise<string> {
  const existing = (await d.reddit.findAppComments(postId)).find((c) => c.body.startsWith(DESK_PREFIX));
  if (existing) return existing.id;
  const c = await d.reddit.submitComment(postId, deskText());
  try {
    await d.reddit.distinguishComment(c.id, true);
  } catch (e) {
    d.log(`CLOSE desk sticky failed (kept as a labelled top-level comment): ${String(e)}`);
  }
  return c.id;
}

function reportText(n: number, top: { text: string; user: string }[], chosenBy: string, filed: number): string {
  const lines = top.map((t, i) => `${i + 1}. “${t.text}” (${i === 0 ? "winner, " : ""}by u/${t.user})`).join(" ");
  return `${DESK_PREFIX} No. ${n} closed: ${lines || "no headlines filed"} · chosen by ${chosenBy} · ${filed} lines filed`;
}

/**
 * Run (or resume) the close of the current edition and open the next. With no edition yet (fresh install) it opens No. 1.
 * `force` skips the closesAt check (the mod menu "open today's edition now" still never closes early unless due; see index.ts).
 */
export async function runClose(d: CloseDeps, opts: { source: string; force?: boolean; attempt?: number } = { source: "cron" }): Promise<CloseResult> {
  const t0 = d.now();
  const n = Number((await d.kv.get(K.current)) ?? 0);
  if (await d.kv.get(K.paused)) return { action: "paused", n };
  if (n > 0 && !opts.force) {
    const closesAt = Number((await d.kv.hGet(K.meta(n), "closesAt")) ?? 0);
    if (closesAt && d.now() < closesAt) return { action: "not-due", n };
  }
  const prog = await d.kv.hGetAll(K.close(n));
  if (prog.rolled) return { action: "already-rolled", n };
  // the mutex value is this run's token: a run only ever releases its own lock, never a successor's
  const token = `${t0}:${Math.random().toString(36).slice(2, 10)}`;
  const release = async () => {
    if ((await d.kv.get(K.closing(n))) === token) await d.kv.del(K.closing(n));
  };
  const got = await d.kv.set(K.closing(n), token, { nx: true, expiration: new Date(t0 + MUTEX_MS) });
  if (!got) {
    if (opts.source === "catchup" && (opts.attempt ?? 0) < MAX_CATCHUP_ATTEMPTS) {
      await d.jobs.enqueueCatchup(new Date(d.now() + 60_000), { n, attempt: (opts.attempt ?? 0) + 1 });
    }
    return { action: "busy", n };
  }
  // re-read after the mutex: another run may have rolled, or finished stages, between our first read and the lock —
  // the stage map this run resumes from is the one read under the lock, never the pre-lock copy
  const next = n + 1;
  let s: Settings;
  try {
    const fresh = await d.kv.hGetAll(K.close(n));
    if (Number((await d.kv.get(K.current)) ?? 0) !== n || fresh.rolled) {
      await release();
      return { action: "already-rolled", n };
    }
    for (const k of Object.keys(prog)) delete prog[k];
    Object.assign(prog, fresh);
    s = await d.settings();
  } catch (e) {
    await release().catch(() => {}); // a failed read under the lock never holds the 5-minute mutex
    throw e;
  }
  let criticalFailed = false;
  const overBudget = () => d.now() - t0 > STAGE_BUDGET_MS;
  const attempt = opts.attempt ?? 0;
  /**
   * Self-enqueue a catch-up. Catch-up runs carry attempt+1 (max 10) instead of a dedupe key, so a deferral inside a
   * catch-up is never swallowed by the key its own parent took; first-hand runs (cron/install/menu) dedupe per edition.
   */
  const selfEnqueue = async (delayMs: number) => {
    if (opts.source === "catchup") {
      if (attempt < MAX_CATCHUP_ATTEMPTS) await d.jobs.enqueueCatchup(new Date(d.now() + delayMs), { n, attempt: attempt + 1 });
      else d.log(`CLOSE catch-up attempts exhausted for edition ${n}; next cron tick resumes`);
      return;
    }
    if (await d.kv.set(K.catchupSelf(n), "1", { nx: true, expiration: new Date(d.now() + 60_000) })) {
      try {
        await d.jobs.enqueueCatchup(new Date(d.now() + delayMs), { n, attempt: 1 });
      } catch (e) {
        // a failed enqueue must not keep the dedupe key, or the retry right after it (the finally block) is swallowed
        await d.kv.del(K.catchupSelf(n)).catch(() => {});
        throw e;
      }
    }
  };
  const stage = async (name: string, fn: () => Promise<Record<string, string>>) => {
    // a failed ancillary stage gets ONE retry on a resumed run, then stays failed-final
    if (prog[name] && !prog[name]!.startsWith("failed:")) return;
    const out = await fn();
    Object.assign(prog, out, { [name]: out[name] ?? "1" });
    await d.kv.hSet(K.close(n), { ...out, [name]: prog[name]! });
  };
  const ancillary = async (name: string, fn: () => Promise<Record<string, string>>) => {
    try {
      await stage(name, fn);
    } catch (e) {
      const v = `${prog[name]?.startsWith("failed:") ? "failed-final" : "failed"}:${String((e as Error).message ?? e).slice(0, 120)}`;
      prog[name] = v;
      await d.kv.hSet(K.close(n), { [name]: v });
      d.log(`CLOSE ${name} ${v}`);
    }
  };
  const defer = async (name: string): Promise<CloseResult> => {
    await release(); // hand off before the catch-up fires; the finally's release is then a no-op (token no longer ours)
    await selfEnqueue(1_000);
    d.log(`CLOSE deferred ${n} after ${name} (${d.now() - t0} ms)`);
    return { action: "deferred", n, stage: name };
  };

  try {
    // 2. crown (freeze first)
    await stage("crowned", async () => {
      if (n === 0) return { crowned: "none", winner: "" };
      await d.kv.set(K.closed(n), "1");
      const w = await crown(d, n, s.modWords);
      return { crowned: w ? w.chosenBy : "none", winner: w ? JSON.stringify(w) : "" };
    });
    if (overBudget()) return await defer("crowned");
    const winner: Winner | null = prog.winner ? JSON.parse(prog.winner) : null;

    // 3–4c. harvest + cut + story for N+1
    await stage("harvested", async () => ({ harvest: JSON.stringify(await cutForEdition(d, n, next, s)) }));
    if (overBudget()) return await defer("harvested");
    const h = JSON.parse(prog.harvest!) as HarvestStage;

    // 5. publish (reconcile first)
    await stage("posted", async () => ({ newPostId: await publish(d, next, winner, h) }));
    const postId = prog.newPostId!;
    if (overBudget()) return await defer("posted");

    // ancillary stages — each in its own try/catch, never blocking the roll
    await ancillary("flaired", async (): Promise<Record<string, string>> => {
      await d.reddit.setPostFlair(d.sub, postId, flairText(next, 0));
      return {};
    });
    await ancillary("userFlaired", async () => {
      if (!winner) return { userFlaired: "no-winner" };
      // guarded win count: the guard flag and the increment land in ONE transaction — never twice, never lost
      let landed = false;
      for (let i = 0; i < 3 && !landed; i++) {
        const tx = await d.kv.watch(K.winner(n));
        if (await d.kv.hGet(K.winner(n), "counted")) {
          await tx.unwatch();
          landed = true;
          break;
        }
        await tx.multi();
        await tx.hSet(K.winner(n), { counted: "1" });
        await tx.hIncrBy(K.user(winner.user), "wins", 1);
        landed = !!(await tx.exec());
      }
      if (!landed) throw new Error("win count: 3 transaction conflicts");
      // C2: "Front-page byline ×k" — only over an empty flair or our own last text, never a flair the user chose
      const r = await winnerFlair(d.kv, { get: (u) => d.reddit.getUserFlair(d.sub, u), set: (u, t) => d.reddit.setUserFlair(d.sub, u, t) }, winner.user);
      return { userFlaired: r };
    });
    await ancillary("desk", async () => ({ deskId: await ensureDesk(d, postId) }));
    await ancillary("reported", async (): Promise<Record<string, string>> => {
      if (n === 0) return { reported: "none" };
      // a desk that failed on its own day is created now, so the report always has a home
      let deskId = await d.kv.hGet(K.meta(n), "deskId");
      const postN = await d.kv.hGet(K.meta(n), "postId");
      if (!deskId && postN) {
        deskId = await ensureDesk(d, postN);
        await d.kv.hSet(K.meta(n), { deskId });
      }
      if (!deskId) return { reported: "no-post" };
      const [all, ranked, spiked, held] = await Promise.all([
        d.kv.hGetAll(K.hl(n)),
        d.kv.zRange(K.rank(n), 0, -1, { by: "rank", reverse: true }),
        d.kv.hGetAll(K.spiked(n)),
        d.kv.hGetAll(K.held(n)),
      ]);
      const top = ranked
        .map((r) => ({ id: r.member, hl: all[r.member] ? (JSON.parse(all[r.member]!) as Headline) : null }))
        .filter((x): x is { id: string; hl: Headline } => !!x.hl && eligible(x.hl, x.id, spiked, held, s.modWords))
        .slice(0, 3)
        .map((x) => ({ text: x.hl.text, user: x.hl.user }));
      await d.reddit.editComment(deskId, reportText(n, top, winner?.chosenBy ?? "nobody", Object.keys(all).length));
      return {};
    });
    // no budget check here: `rolled` is a handful of Redis writes and must not wait on a re-enqueue

    // 8. rolled — write N+1, then flip ed:current (set, never incrBy), then the rolled field
    const now = d.now();
    if (n > 0 && winner) {
      await d.kv.hSet(K.winner(n), { hlId: winner.hlId, text: winner.text, user: winner.user, scoop: String(winner.scoop), chosenBy: winner.chosenBy });
      const postIdN = (await d.kv.hGet(K.meta(n), "postId")) ?? "";
      const mN = await d.kv.hGetAll(K.meta(n));
      const row = {
        n, date: datelineDate(Number(mN.openedAt ?? now)), text: winner.text, user: winner.user, postId: postIdN, titled: postId,
        chosenBy: winner.chosenBy, srcPosts: Number(mN.srcPosts ?? 0), srcAuthors: Number(mN.srcAuthors ?? 0),
      };
      await d.kv.zAdd(K.morgue, { member: JSON.stringify(row), score: n });
    }
    const meta: Record<string, string> = {
      n: String(next),
      postId,
      openedAt: String(now),
      closesAt: String(nextCloseAt(now)),
      srcPosts: String(h.srcPosts),
      srcAuthors: String(h.srcAuthors),
      srcSubs: JSON.stringify(h.srcSubs),
      houseCount: String(h.houseCount),
      newWords: String(h.newWords),
      teaser: JSON.stringify(h.teaser),
      ladder: h.ladder.join(","),
    };
    if (h.story) meta.story = JSON.stringify(h.story);
    if (prog.deskId && !prog.deskId.startsWith("failed:")) meta.deskId = prog.deskId;
    await d.kv.hSet(K.meta(next), meta);
    await d.kv.set(K.tiles(next), JSON.stringify(h.tiles));
    if (h.words.length) await d.kv.zAdd(K.recent, ...h.words.map((w) => ({ member: w, score: next })));
    // retention: every per-edition key of the closed edition expires (meta + winner stay: the morgue and old posts read them);
    // per-user keys (filed / issued / voted) get the same TTL where they are written, so Redis never grows without bound
    if (n > 0) for (const key of editionKeys(n)) await d.kv.expire(key, RETENTION_S);
    await d.kv.set(K.harvestLast, String(h.harvestedAt));
    await d.kv.set(K.current, String(next));
    await d.kv.hSet(K.close(n), { rolled: String(now) });
    d.log(`CLOSE rolled ${n}→${next} post=${postId} winner=${winner ? winner.hlId : "none"} ladder=${h.ladder.join(",") || "-"} ${d.now() - t0} ms`);
    return { action: "rolled", n, opened: next, postId, winner, tiles: h.tiles.filter((t) => !t.glue).length, houseCount: h.houseCount };
  } catch (e) {
    criticalFailed = true;
    d.log(`CLOSE critical failure at edition ${n}: ${String((e as Error).stack ?? e).slice(0, 400)}`);
    throw e;
  } finally {
    await release().catch(() => {});
    if (criticalFailed) {
      try {
        await selfEnqueue(60_000);
      } catch (e) {
        d.log(`CLOSE could not enqueue catch-up: ${String(e)}`);
      }
    }
  }
}

/** Read model for the webview: today's paper. */
export async function readEdition(kv: KV): Promise<{ meta: EditionMeta | null; tiles: Tile[]; teaser: string[]; paused: boolean }> {
  const n = Number((await kv.get(K.current)) ?? 0);
  const paused = !!(await kv.get(K.paused));
  if (!n) return { meta: null, tiles: [], teaser: [], paused };
  const [m, rawTiles] = await Promise.all([kv.hGetAll(K.meta(n)), kv.get(K.tiles(n))]);
  let story: Story | undefined = m.story ? JSON.parse(m.story) : undefined;
  // a deleted story post falls back at read time (one field read: the deleted hash grows with the sub, never read whole here)
  if (story && (await kv.hGet(K.deleted, story.postId))) story = undefined;
  const meta: EditionMeta = {
    n,
    postId: m.postId,
    openedAt: Number(m.openedAt ?? 0),
    closesAt: Number(m.closesAt ?? 0),
    srcPosts: Number(m.srcPosts ?? 0),
    srcAuthors: Number(m.srcAuthors ?? 0),
    srcSubs: m.srcSubs ? JSON.parse(m.srcSubs) : {},
    houseCount: Number(m.houseCount ?? 0),
    newWords: Number(m.newWords ?? 0),
    story,
    deskId: m.deskId,
  };
  return { meta, tiles: rawTiles ? JSON.parse(rawTiles) : [], teaser: m.teaser ? JSON.parse(m.teaser) : [], paused };
}

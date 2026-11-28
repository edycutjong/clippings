// The daily loop the webview talks to: read today's paper, file a headline (scoop), vote pairs, share, the morgue,
// the mod spike. Pure over the two ports (KV + RedditPort) so every rule is unit-tested with in-memory fakes.
import type { KV, RedditPort, TxLike } from "../ports.ts";
import { K, RETENTION_S } from "../state/keys.ts";
import { eligible, ensureDesk, readEdition, type Headline } from "../close/dailyClose.ts";
import { flairText } from "../close/titles.ts";
import { stampLabel } from "../../shared/titles.ts";
import { creditLine } from "../tiles/cut.ts";
import { isBlocked } from "../tiles/blocklist.ts";
import { checkLine } from "../tiles/combos.ts";
import { fnv1a, mulberry32 } from "../tiles/prng.ts";
import { COLUMN_MAX, MAX_TILES, MIN_TILES, PAIR_CAP, STREAK_LOOKBACK, columnWidth, compositeScore, pairKey, renderLine, scoopEligible, streakFrom } from "./rank.ts";
import { snipFor } from "./snip.ts";
import type { ArchiveRow, EditionView, FiledLine, PairView, PastWinner, Tile, TopLine, UserState } from "../../shared/types.ts";

export type PlayDeps = {
  kv: KV;
  reddit: RedditPort;
  sub: string;
  now: () => number;
  log: (line: string) => void;
  modWords: Set<string>;
};

export type Reply<T> = { status: 200; body: T } | { status: 400 | 401 | 403 | 404 | 409 | 422 | 500; body: { error: string; code: string } & Partial<T> };

const ok = <T>(body: T): Reply<T> => ({ status: 200, body });
const fail = <T>(status: 400 | 401 | 403 | 404 | 409 | 422 | 500, code: string, error: string, extra: Partial<T> = {}): Reply<T> => ({
  status,
  body: { error, code, ...extra },
});

const TX_TRIES = 3;
const uk = (u: string) => u.toLowerCase();
/** The 422 names the clash to fix (the tiles are already on the player's screen); unknown rules keep the generic line. */
const COMBO_NOTE: Record<string, string> = {
  "soft×you": "The desk won't aim a sharp word at someone. Swap the YOU / YOUR tile or the sharp one",
  "self×death": "The desk won't run a line that reads as self-harm. Swap the MY / MYSELF tile or the dark one",
  "no×death": "The desk won't run a line that reads as self-harm. Swap the NO tile or the dark one",
};
/** Per-user, per-edition keys expire with the edition (best-effort; the next write retries a failed TTL). */
const keep = (kv: KV, key: string) => kv.expire(key, RETENTION_S).catch(() => {});

async function currentN(kv: KV): Promise<number> {
  return Number((await kv.get(K.current)) ?? 0);
}

async function loadTiles(kv: KV, n: number): Promise<Tile[]> {
  const raw = await kv.get(K.tiles(n));
  return raw ? (JSON.parse(raw) as Tile[]) : [];
}

type Board = { all: Record<string, string>; spiked: Record<string, string>; held: Record<string, string>; order: string[] };

/** Every headline of edition n in full rank order, plus the moderation sets — one read for the eligible() decisions. */
async function board(kv: KV, n: number): Promise<Board> {
  const [all, spiked, held, ranked] = await Promise.all([
    kv.hGetAll(K.hl(n)),
    kv.hGetAll(K.spiked(n)),
    kv.hGetAll(K.held(n)),
    kv.zRange(K.rank(n), 0, -1, { by: "rank", reverse: true }),
  ]);
  return { all, spiked, held, order: ranked.map((r) => r.member) };
}

function eligibleOrder(b: Board, modWords: Set<string>): { id: string; hl: Headline }[] {
  const out: { id: string; hl: Headline }[] = [];
  for (const id of b.order) {
    const raw = b.all[id];
    if (!raw) continue;
    const hl = JSON.parse(raw) as Headline;
    if (eligible(hl, id, b.spiked, b.held, modWords)) out.push({ id, hl });
  }
  return out;
}

/**
 * Lines that can be dealt in a pair: one per headline text (the first filed keeps it) and never the viewer's own line or a
 * copy of its text — "Which one runs?" between two identical lines reads as a bug. /api/pairs and pairsLeft share it.
 */
function pairable(b: Board, modWords: Set<string>, ownId: string | null | undefined): { id: string; hl: Headline }[] {
  const key = (t: string) => t.trim().replace(/\s+/g, " ").toUpperCase();
  const own = ownId ? b.all[ownId] : undefined;
  const taken = new Set<string>(own ? [key((JSON.parse(own) as Headline).text)] : []);
  const out: { id: string; hl: Headline }[] = [];
  for (const x of eligibleOrder(b, modWords)) {
    const k = key(x.hl.text);
    if (x.id === ownId || taken.has(k)) continue;
    taken.add(k);
    out.push(x);
  }
  return out;
}

/** Rank so far = 1 + eligible lines ordered ahead (the zset order is the full tie-break). null when not eligible. */
function rankOf(list: { id: string }[], id: string): number | null {
  const i = list.findIndex((x) => x.id === id);
  return i < 0 ? null : i + 1;
}

/** Pairs actually judged today: skips ("s") and finalist pairs ("f") are seen, not judged. */
async function realVotes(kv: KV, n: number, u: string): Promise<number> {
  return Object.values(await kv.hGetAll(K.voted(n, u))).filter((v) => v === "1").length;
}

/** Teaser row: the close's 4 picks that are still fresh, then other fresh community tiles (never HOUSE/SOFT), then the rest. */
export function freshTeaser(tiles: Tile[], picked: string[], use: Record<string, string | number>): string[] {
  const n = (id: string) => Number(use[id] ?? 0);
  const ok = tiles.filter((t) => !t.glue && !t.house && !t.soft).map((t) => t.id);
  const pickedOk = picked.filter((id) => ok.includes(id));
  const order = [
    ...pickedOk.filter((id) => !n(id)),
    ...ok.filter((id) => !n(id) && !pickedOk.includes(id)),
    ...ok.filter((id) => n(id)).sort((a, b) => n(a) - n(b)), // all used: least-used first, scarcity order kept
  ];
  // a thin tray (< 4 community tiles): HOUSE fills the row — HOUSE is only excluded while community tiles exist
  for (const t of tiles) if (order.length < 4 && t.house && !order.includes(t.id)) order.push(t.id);
  return order.slice(0, 4);
}

async function streakOf(kv: KV, user: string, n: number): Promise<number> {
  const span = Math.min(n, STREAK_LOOKBACK);
  if (span < 1) return 0;
  const cmds: (string | number)[] = [];
  for (let i = 0; i < span; i++) cmds.push("get", "u1", n - i);
  const bits = await kv.bitfield(K.streak(user), ...cmds);
  return streakFrom(bits, n);
}

function toFiled(id: string, hl: Headline, rank: number | null, streak: number, shown = 0): FiledLine {
  return { id, text: hl.text, tiles: hl.tiles, scoop: hl.scoop, order: hl.order, rank, streak, shown };
}

async function pastWinner(kv: KV, n: number): Promise<PastWinner | null> {
  if (n < 1) return null;
  const w = await kv.hGetAll(K.winner(n));
  if (!w.text) return null;
  const meta = await kv.hGetAll(K.meta(n));
  return {
    n,
    text: w.text,
    user: w.user ?? "",
    scoop: Number(w.scoop ?? 0),
    chosenBy: w.chosenBy === "votes" ? "votes" : "scoop",
    srcPosts: Number(meta.srcPosts ?? 0),
    srcAuthors: Number(meta.srcAuthors ?? 0),
  };
}

// ---------------------------------------------------------------- read model
export async function editionView(
  d: PlayDeps,
  user: string | null,
  postEdition: number | null,
  pre?: Awaited<ReturnType<typeof readEdition>>,
): Promise<EditionView> {
  const ed = pre ?? (await readEdition(d.kv));
  const base: EditionView = {
    edition: ed.meta,
    tiles: ed.tiles,
    teaser: ed.teaser,
    snip: snipFor(ed.meta?.story),
    credit: ed.meta ? creditLine(ed.meta) : "",
    paused: ed.paused,
    closed: false,
    now: d.now(),
    user: user ? { name: user } : null,
    use: {},
    top: [],
    filedCount: 0,
    yesterday: null,
    post: null,
    me: null,
    columnMax: COLUMN_MAX,
    sub: d.sub,
  };
  if (!ed.meta) return base;
  const n = ed.meta.n;
  const [use, b, yesterday, closed] = await Promise.all([d.kv.hGetAll(K.use(n)), board(d.kv, n), pastWinner(d.kv, n - 1), d.kv.get(K.closed(n))]);
  const list = eligibleOrder(b, d.modWords);
  const top: TopLine[] = list.slice(0, 3).map(({ id, hl }) => ({ id, text: hl.text, user: hl.user, scoop: hl.scoop, tiles: hl.tiles }));
  // HOUSE tiles never show a count: strip any stray field so the tray cannot mark them
  const houseIds = new Set(ed.tiles.filter((t) => t.house || t.glue).map((t) => t.id));
  const cleanUse: Record<string, number> = {};
  for (const [id, v] of Object.entries(use)) if (!houseIds.has(id)) cleanUse[id] = Number(v);

  let post: EditionView["post"] = null;
  if (postEdition && postEdition !== n) {
    post = { n: postEdition, ranLine: await pastWinner(d.kv, postEdition - 1), crowned: await pastWinner(d.kv, postEdition) };
  }

  let me: UserState | null = null;
  if (user) {
    const [ownId, votedCount, issuedCount, ustats, shared] = await Promise.all([
      d.kv.get(K.filed(n, uk(user))),
      realVotes(d.kv, n, uk(user)),
      d.kv.hLen(K.issued(n, uk(user))),
      d.kv.hGetAll(K.user(user)),
      d.kv.hGet(K.shared(n), uk(user)),
    ]);
    const streak = await streakOf(d.kv, uk(user), n);
    const raw = ownId ? b.all[ownId] : undefined;
    const shown = ownId ? Number((await d.kv.hGet(K.votes(n), `${ownId}:n`)) ?? 0) : 0;
    const filed = raw && ownId ? toFiled(ownId, JSON.parse(raw) as Headline, rankOf(list, ownId), streak, shown) : null;
    me = {
      filed,
      streak,
      votedCount,
      pairsLeft: closed ? 0 : await pairsLeft(d, n, uk(user), b),
      wins: Number(ustats.wins ?? 0),
      shared: !!shared && shared !== "pending", // same predicate as shareLine: only a stored comment id means posted
    };
  }
  const columnMax = Number((await d.kv.hGet(K.meta(n), "columnMax")) ?? COLUMN_MAX);
  return { ...base, closed: !!closed, columnMax, teaser: freshTeaser(ed.tiles, ed.teaser, use), use: cleanUse, top, filedCount: Object.keys(b.all).length, yesterday, post, me };
}

// ---------------------------------------------------------------- filing
export type FileBody = { headline: FiledLine; filedCount: number };

export async function fileHeadline(d: PlayDeps, user: string | null, tileIds: unknown, edition?: unknown): Promise<Reply<FileBody>> {
  if (!user) return fail(401, "login", "Log in to file your headline — your tiles are kept");
  const n = await currentN(d.kv);
  if (!n) return fail(409, "no-edition", "The first edition is still at the printer");
  // tile ids (c0.., g0..) repeat every edition: a tray composed in another edition would file different words under this name
  if (edition !== undefined && edition !== n) return fail(409, "stale", `That edition went to press. Today's paper is No. ${n}`);
  if (await d.kv.get(K.closed(n))) return fail(409, "closed", "This edition has gone to press — tomorrow's is coming");
  if (!Array.isArray(tileIds) || tileIds.some((x) => typeof x !== "string")) return fail(400, "bad-body", "Send the tile ids you placed");
  const ids = tileIds as string[];
  if (ids.length < MIN_TILES || ids.length > MAX_TILES) return fail(400, "count", `A headline is ${MIN_TILES}–${MAX_TILES} tiles`);
  const tiles = await loadTiles(d.kv, n);
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const placed = ids.map((id) => byId.get(id));
  if (placed.some((t) => !t)) return fail(400, "stale", "Those tiles are from another edition — reload today's paper");
  const cutIds = ids.filter((id) => !byId.get(id)!.glue);
  if (new Set(cutIds).size !== cutIds.length) return fail(400, "dup", "Each cut tile can be used once");
  if (!cutIds.length) return fail(422, "glue-only", "Use at least one tile cut from today's posts");
  const texts = placed.map((t) => t!.text);
  const meta = await d.kv.hGetAll(K.meta(n));
  const max = Number(meta.columnMax ?? COLUMN_MAX);
  if (columnWidth(texts) > max) return fail(422, "runs-over", "RUNS OVER — trim a tile to fit the column");
  const words = texts.join(" ").toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.some((w) => isBlocked(w, d.modWords))) return fail(422, "blocked", "The desk won't run that line — try another tile");
  const combo = checkLine(texts);
  if (!combo.ok) return fail(422, "blocked", COMBO_NOTE[combo.rule ?? ""] ?? "The desk won't run that line — try another tile");
  const text = renderLine(texts);
  const scoopIds = [...new Set(cutIds.filter((id) => scoopEligible(byId.get(id))))];

  // (1) filing order: outside the transaction, a gap is harmless (it is only the tie-break)
  const order = await d.kv.incrBy(K.seq(n), 1);
  const hlId = `h${order}`;
  const fk = K.filed(n, uk(user));
  for (let attempt = 0; attempt < TX_TRIES; attempt++) {
    // (2) watch the freeze flag and THIS user's key only — two different filers never abort each other
    let tx: TxLike | undefined;
    try {
    tx = await d.kv.watch(K.closed(n), fk);
    if (await d.kv.get(K.closed(n))) {
      await tx!.unwatch();
      return fail(409, "closed", "This edition has gone to press — tomorrow's is coming");
    }
    const existing = await d.kv.get(fk);
    if (existing) {
      await tx!.unwatch();
      const raw = await d.kv.hGet(K.hl(n), existing);
      await d.kv.bitfield(K.streak(uk(user)), "set", "u1", n, 1).catch(() => [0]); // repair a bit lost to a crash after exec
      const prev = raw ? toFiled(existing, JSON.parse(raw) as Headline, null, await streakOf(d.kv, uk(user), n)) : undefined;
      return fail<FileBody>(409, "filed", "You've filed today's headline", prev ? { headline: prev } : {});
    }
    // (4) pre-read use counts one field at a time (hMGet is allowlisted, may be disabled)
    let scoopPre = 0;
    for (const id of scoopIds) if (Number((await d.kv.hGet(K.use(n), id)) ?? 0) === 0) scoopPre++;
    const hl: Headline = { tiles: ids, text, user, at: d.now(), order, scoop: scoopPre };
    await tx!.multi();
    await tx!.set(fk, hlId);
    await tx!.hSet(K.byUser(n), { [uk(user)]: hlId });
    await tx!.hSet(K.hl(n), { [hlId]: JSON.stringify(hl) });
    for (const id of scoopIds) await tx!.hIncrBy(K.use(n), id, 1);
    await tx!.zAdd(K.rank(n), { member: hlId, score: compositeScore(0, 0, scoopPre, order) });
    const res = await tx!.exec();
    if (!res) continue; // froze or double-submitted: nothing was written, re-check
    await keep(d.kv, fk);
    // (7) the true scoop = hIncrBy results equal to 1 (atomic per tile); correct a same-tile race
    const incr = res.slice(3, 3 + scoopIds.length).map(Number);
    const scoop = incr.filter((v) => v === 1).length;
    // (8) after exec the filing is kept; everything below is best-effort and never turns a kept filing into an error
    let rank: number | null = null;
    try {
      if (scoop !== scoopPre) {
        hl.scoop = scoop;
        await d.kv.hSet(K.hl(n), { [hlId]: JSON.stringify(hl) });
        await rescoreLine(d, n, hlId, hl); // from the stored counts, never a hard 0 votes over a vote that landed first
      }
      rank = rankOf(eligibleOrder(await board(d.kv, n), d.modWords), hlId);
    } catch (e) {
      hl.scoop = scoop;
      d.log(`FILE after-exec scoop/rank failed (filing kept): ${String(e)}`);
    }
    const after = await afterFiling(d, n, user, hl, meta.postId);
    return ok({ headline: toFiled(hlId, hl, rank, after.streak), filedCount: after.filedCount });
    } catch (e) {
      // a throw between watch and exec never leaves the watch open (every exit unwatches)
      await tx?.unwatch().catch(() => {});
      throw e;
    }
  }
  return fail(409, "busy", "The press is busy — try again in a moment");
}

async function afterFiling(d: PlayDeps, n: number, user: string, hl: Headline, postId: string | undefined) {
  let streak = 0;
  let filedCount = 0;
  try {
    // bitfield is not on Devvit's tx client: set the edition bit right after exec (idempotent)
    await d.kv.bitfield(K.streak(uk(user)), "set", "u1", n, 1);
    streak = await streakOf(d.kv, uk(user), n);
    await d.kv.hIncrBy(K.user(user), "filed", 1);
    const best = Number((await d.kv.hGet(K.user(user), "bestScoop")) ?? 0);
    if (hl.scoop > best) await d.kv.hSet(K.user(user), { bestScoop: String(hl.scoop) });
  } catch (e) {
    d.log(`FILE after-exec stats failed: ${String(e)}`);
  }
  try {
    filedCount = await d.kv.hLen(K.byUser(n));
    if (postId) await d.reddit.setPostFlair(d.sub, postId, flairText(n, filedCount));
  } catch (e) {
    d.log(`FILE post flair failed (logged, never shown): ${String(e)}`);
  }
  return { streak, filedCount };
}

// ---------------------------------------------------------------- pairs
export type PairsBody = { pairs: PairView[]; issued: number; cap: number; available: number };

type PairState = { out: PairView[]; pool: string[]; count: number; view: (key: string) => PairView | null };

/**
 * The one pair pool both /api/pairs and the front page's `pairsLeft` read, so the CTA never disagrees with the server:
 * outstanding issued-but-unvoted pairs, then unissued real pairs (least-shown first, seeded tie-break), then — only when
 * fewer than 3 real pairs exist — yesterday's finalists (`f:` ids, no rank effect).
 */
async function pairState(d: PlayDeps, n: number, u: string): Promise<PairState> {
  const [issued, voted, ownId, b, votes] = await Promise.all([
    d.kv.hGetAll(K.issued(n, u)),
    d.kv.hGetAll(K.voted(n, u)),
    d.kv.get(K.filed(n, u)),
    board(d.kv, n),
    d.kv.hGetAll(K.votes(n)),
  ]);
  const list = pairable(b, d.modWords, ownId);
  const text = new Map(list.map((x) => [x.id, x.hl.text]));
  const tilesOf = new Map(list.map((x) => [x.id, x.hl.tiles]));
  const prevText = new Map<string, string>();
  if (n > 1) {
    const pb = await board(d.kv, n - 1);
    const shownText = new Set<string>();
    for (const { id, hl } of eligibleOrder(pb, d.modWords).slice(0, 8))
      if (uk(hl.user) !== u && !shownText.has(hl.text)) { shownText.add(hl.text); prevText.set(`f:${id}`, hl.text); }
  }
  const view = (key: string): PairView | null => {
    const [a, c] = key.split("|") as [string, string];
    const fin = a.startsWith("f:");
    const ta = fin ? prevText.get(a) : text.get(a);
    const tc = fin ? prevText.get(c) : text.get(c);
    if (!ta || !tc) return null;
    return fin
      ? { a: { id: a, text: ta }, b: { id: c, text: tc }, finalists: true }
      : { a: { id: a, text: ta, tiles: tilesOf.get(a) }, b: { id: c, text: tc, tiles: tilesOf.get(c) }, finalists: false };
  };
  const out: PairView[] = [];
  for (const key of Object.keys(issued)) {
    if (voted[key]) continue;
    const v = view(key);
    if (v) out.push(v);
  }
  const shown = (id: string) => Number(votes[`${id}:n`] ?? 0);
  const rnd = mulberry32(fnv1a(`${d.sub}:${n}:${u}`));
  const real: { key: string; s: number; r: number }[] = [];
  if (list.length > 80) list.sort((x, y) => shown(x.id) - shown(y.id)).splice(80);
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const key = pairKey(list[i]!.id, list[j]!.id);
      if (!issued[key] && !voted[key]) real.push({ key, s: shown(list[i]!.id) + shown(list[j]!.id), r: rnd() });
    }
  real.sort((x, y) => x.s - y.s || x.r - y.r);
  const realTotal = (list.length * (list.length - 1)) / 2;
  const fin: string[] = [];
  const fids = [...prevText.keys()];
  if (realTotal < 3)
    for (let i = 0; i < fids.length; i++)
      for (let j = i + 1; j < fids.length; j++) {
        const key = pairKey(fids[i]!, fids[j]!);
        if (!issued[key] && !voted[key]) fin.push(key);
      }
  return { out, pool: [...real.map((x) => x.key), ...fin], count: Object.keys(issued).length, view };
}

/** Pairs this player can still be dealt today (outstanding + new, capped). Same pool as /api/pairs. */
async function pairsLeft(d: PlayDeps, n: number, u: string, known?: Board): Promise<number> {
  // a count, never the O(n²) pool (this runs on every /api/edition, QA r2); the page's board is reused when the caller has it
  const [issued, voted, ownId, b] = await Promise.all([d.kv.hGetAll(K.issued(n, u)), d.kv.hGetAll(K.voted(n, u)), d.kv.get(K.filed(n, u)), known ?? board(d.kv, n)]);
  const live = new Set(pairable(b, d.modWords, ownId).map((x) => x.id));
  const realTotal = (live.size * (live.size - 1)) / 2;
  const isLiveReal = (key: string) => {
    const [a, c] = key.split("|") as [string, string];
    return live.has(a) && live.has(c);
  };
  const seen = new Set([...Object.keys(issued), ...Object.keys(voted)].filter(isLiveReal));
  const outstanding = Object.keys(issued).filter((k) => !voted[k] && (isLiveReal(k) || k.startsWith("f:"))).length;
  let fresh = realTotal - seen.size;
  if (realTotal < 3 && n > 1) {
    // finalists only matter on a quiet day: build that small pool exactly (≤ 8 lines → ≤ 28 pairs)
    const st = await pairState(d, n, u);
    fresh = st.pool.length;
  }
  return outstanding + Math.min(fresh, Math.max(0, PAIR_CAP - Object.keys(issued).length));
}

export async function issuePairs(d: PlayDeps, user: string | null, want = 3): Promise<Reply<PairsBody>> {
  if (!user) return fail(401, "login", "Log in to judge the headlines");
  const n = await currentN(d.kv);
  if (!n || (await d.kv.get(K.closed(n)))) return ok({ pairs: [], issued: 0, cap: PAIR_CAP, available: 0 });
  const u = uk(user);
  const st = await pairState(d, n, u);
  const out = st.out.slice(0, want);
  let count = st.count;
  const room = Math.max(0, PAIR_CAP - count);
  // cap rule (decided P1b): new pairs are clamped to the 6-per-edition cap; a request when the cap is already spent → 403
  if (out.length === 0 && st.pool.length && room === 0) return fail(403, "cap", `You've judged ${PAIR_CAP} pairs today — that's the desk's limit`);
  const take = st.pool.slice(0, Math.max(0, Math.min(want - out.length, room)));
  if (take.length) {
    await d.kv.hSet(K.issued(n, u), Object.fromEntries(take.map((k) => [k, "1"])));
    await keep(d.kv, K.issued(n, u));
  }
  count += take.length;
  for (const key of take) {
    const v = st.view(key);
    if (v) out.push(v);
  }
  const available = st.out.length - Math.min(st.out.length, want) + Math.min(st.pool.length - take.length, Math.max(0, PAIR_CAP - count));
  return ok({ pairs: out, issued: count, cap: PAIR_CAP, available });
}

// ---------------------------------------------------------------- vote
export type VoteBody = { topId: string | null; topChanged: boolean; rank: number | null; votedCount: number };

/**
 * Write one line's rank score from the stored vote counts. The counts are watched, so a write computed from counts that changed
 * before it landed aborts and recomputes: whichever voter writes last writes the latest counts, and the zset cannot keep a stale
 * score that the crown would read. A spiked/held line is never re-added.
 */
async function rescoreLine(d: PlayDeps, n: number, id: string, hl: Headline): Promise<void> {
  let last = 0;
  for (let attempt = 0; attempt < TX_TRIES; attempt++) {
    // the moderation sets and the line itself are watched too: a spike/hold or a scoop correction landing mid-write retries it
    const tx = await d.kv.watch(K.votes(n), K.spiked(n), K.held(n), K.hl(n));
    try {
      const [w, shown, spiked, held, raw] = await Promise.all([
        d.kv.hGet(K.votes(n), `${id}:w`),
        d.kv.hGet(K.votes(n), `${id}:n`),
        d.kv.hGet(K.spiked(n), id),
        d.kv.hGet(K.held(n), id),
        d.kv.hGet(K.hl(n), id),
      ]);
      if (spiked || held) {
        await tx.unwatch();
        return;
      }
      const cur = raw ? (JSON.parse(raw) as Headline) : hl; // the stored scoop, not the copy read before the vote's tx
      last = compositeScore(Number(w ?? 0), Number(shown ?? 0), cur.scoop, cur.order);
      await tx.multi();
      await tx.zAdd(K.rank(n), { member: id, score: last });
      if (await tx.exec()) return;
    } catch (e) {
      await tx.unwatch().catch(() => {});
      throw e;
    }
  }
  // every try lost a race (busy minute): write the newest score read rather than leave an older one in place
  if (last) await d.kv.zAdd(K.rank(n), { member: id, score: last });
  d.log(`VOTE rescore of ${id} lost ${TX_TRIES} races; wrote the newest score read`);
}

export async function castVote(d: PlayDeps, user: string | null, body: unknown): Promise<Reply<VoteBody>> {
  if (!user) return fail(401, "login", "Log in to judge the headlines");
  const { a, b, winner } = (body ?? {}) as { a?: unknown; b?: unknown; winner?: unknown };
  if (typeof a !== "string" || typeof b !== "string" || a === b || (winner !== a && winner !== b && winner !== "skip")) return fail(400, "bad-body", "Pick one of the two lines");
  const n = await currentN(d.kv);
  const u = uk(user);
  const key = pairKey(a, b);
  if (!(await d.kv.hGet(K.issued(n, u), key))) return fail(403, "not-issued", "That pair wasn't dealt to you");
  // a finalists pair or a skip only marks the pair as seen: no count, no rank (a skip is spent, never re-dealt)
  const finalist = a.startsWith("f:") || winner === "skip";
  const before = eligibleOrder(await board(d.kv, n), d.modWords)[0]?.id ?? null;
  const loser = winner === a ? b : a;
  for (let attempt = 0; attempt < TX_TRIES; attempt++) {
    let tx: TxLike | undefined;
    try {
    tx = await d.kv.watch(K.closed(n), K.voted(n, u));
    if (await d.kv.get(K.closed(n))) {
      await tx!.unwatch();
      return fail(409, "closed", "This edition has gone to press");
    }
    if (await d.kv.hGet(K.voted(n, u), key)) {
      await tx!.unwatch();
      return fail(409, "voted", "You've judged this pair");
    }
    let rescore: { id: string; hl: Headline }[] = [];
    if (finalist) {
      await tx!.multi();
      await tx!.hSet(K.voted(n, u), { [key]: winner === "skip" ? "s" : "f" });
    } else {
      const read = async (id: string) => ({
        w: Number((await d.kv.hGet(K.votes(n), `${id}:w`)) ?? 0),
        n: Number((await d.kv.hGet(K.votes(n), `${id}:n`)) ?? 0),
        hl: JSON.parse((await d.kv.hGet(K.hl(n), id)) ?? "null") as Headline | null,
      });
      const [rw, rl] = [await read(winner as string), await read(loser)];
      const [spiked, held] = await Promise.all([d.kv.hGetAll(K.spiked(n)), d.kv.hGetAll(K.held(n))]);
      const live = (id: string) => !spiked[id] && !held[id];
      await tx!.multi();
      await tx!.hSet(K.voted(n, u), { [key]: "1" });
      await tx!.hIncrBy(K.votes(n), `${winner as string}:w`, 1);
      await tx!.hIncrBy(K.votes(n), `${winner as string}:n`, 1);
      await tx!.hIncrBy(K.votes(n), `${loser}:n`, 1);
      // a spiked/held line is never re-added to the rank by a vote
      if (rw.hl && live(winner as string)) await tx!.zAdd(K.rank(n), { member: winner as string, score: compositeScore(rw.w + 1, rw.n + 1, rw.hl.scoop, rw.hl.order) });
      if (rl.hl && live(loser)) await tx!.zAdd(K.rank(n), { member: loser, score: compositeScore(rl.w, rl.n + 1, rl.hl.scoop, rl.hl.order) });
      rescore = [rw.hl && live(winner as string) ? { id: winner as string, hl: rw.hl } : null, rl.hl && live(loser) ? { id: loser, hl: rl.hl } : null].filter(
        (x): x is { id: string; hl: Headline } => !!x,
      );
    }
    const res = await tx!.exec();
    if (!res) continue;
    await keep(d.kv, K.voted(n, u));
    // a same-line race between two voters: re-score both from the stored counts, under a watch on the counts (convergent)
    for (const { id, hl } of rescore) await rescoreLine(d, n, id, hl);
    const list = eligibleOrder(await board(d.kv, n), d.modWords);
    const ownId = await d.kv.get(K.filed(n, u));
    const topId = list[0]?.id ?? null;
    return ok({ topId, topChanged: topId !== before, rank: ownId ? rankOf(list, ownId) : null, votedCount: await realVotes(d.kv, n, u) });
    } catch (e) {
      // a throw between watch and exec never leaves the watch open (every exit unwatches)
      await tx?.unwatch().catch(() => {});
      throw e;
    }
  }
  return fail(409, "busy", "The desk is busy — try that vote again");
}

// ---------------------------------------------------------------- share (a reply under the stickied Copy desk)
export function shareText(hl: Pick<Headline, "text" | "user" | "scoop" | "order">): string {
  const stamp = stampLabel(hl.scoop, hl.order);
  return `Filed via Clippings: “${hl.text}” — ${stamp} · headline by u/${hl.user}`;
}

export async function shareLine(d: PlayDeps, user: string | null, edition?: unknown): Promise<Reply<{ commentId: string }>> {
  if (!user) return fail(401, "login", "Log in to post to the thread");
  const cur = await currentN(d.kv);
  // the card's edition (today or yesterday): a result card held open across the close still shares ITS line to ITS desk
  const pinned = typeof edition === "number" && Number.isInteger(edition) && edition > 0;
  if (pinned && (edition < cur - 1 || edition > cur)) return fail(409, "stale", "That edition's thread has closed — today's paper is open");
  const n = pinned ? (edition as number) : cur;
  const u = uk(user);
  const id = await d.kv.get(K.filed(n, u));
  const raw = id ? await d.kv.hGet(K.hl(n), id) : undefined;
  if (!raw || !id) return fail(404, "not-filed", "File a headline first");
  // only a stored comment id means "posted": "" (an older failed try) and "pending" (an older crash mid-post) allow a retry
  const done = await d.kv.hGet(K.shared(n), u);
  if (done && done !== "pending") return fail(409, "shared", "Already posted to the thread");
  const hl = JSON.parse(raw) as Headline;
  // a line the mods spiked, or one the desk held, never goes to the public thread
  const [spiked, held] = await Promise.all([d.kv.hGetAll(K.spiked(n)), d.kv.hGetAll(K.held(n))]);
  if (!eligible(hl, id, spiked, held, d.modWords)) return fail(409, "pulled", "The desk pulled this line, so it can't go to the thread");
  // per-player in-flight lock that expires by itself: a double tap posts once, and a failed try never blocks the retry
  if (!(await d.kv.set(K.sharing(n, u), "1", { nx: true, expiration: new Date(d.now() + 60_000) }))) {
    return fail(409, "sharing", "Posting to the thread, one moment");
  }
  try {
    // re-read under the lock: a second tab that passed the first check while this player's post was landing stops here
    const landed = await d.kv.hGet(K.shared(n), u);
    if (landed && landed !== "pending") return fail(409, "shared", "Already posted to the thread");
    const deskId = await deskFor(d, n);
    if (!deskId) return fail(409, "no-desk", "The Copy desk comment isn't up yet — try again in a moment");
    const c = await d.reddit.submitComment(deskId, shareText(hl));
    await d.kv.hSet(K.shared(n), { [u]: c.id });
    await keep(d.kv, K.shared(n)); // yesterday's hash may be created after its roll's expire pass
    return ok({ commentId: c.id });
  } catch (e) {
    d.log(`SHARE failed: ${String(e)}`);
    return fail(500, "share-failed", "Couldn't reach the thread — try again");
  } finally {
    await d.kv.del(K.sharing(n, u)).catch(() => {});
  }
}

/** Today's Copy desk. A desk whose close-time stage failed is created by the first share, one creator at a time. */
async function deskFor(d: PlayDeps, n: number): Promise<string | undefined> {
  const m = await d.kv.hGetAll(K.meta(n));
  if (m.deskId) return m.deskId;
  if (!m.postId) return undefined;
  if (!(await d.kv.set(K.deskLock(n), "1", { nx: true, expiration: new Date(d.now() + 30_000) }))) return undefined;
  let deskId: string;
  try {
    deskId = await ensureDesk(d, m.postId);
  } catch (e) {
    await d.kv.del(K.deskLock(n)).catch(() => {}); // a failed creation never blocks the next sharer for 30 s
    throw e;
  }
  await d.kv.hSet(K.meta(n), { deskId });
  d.log(`SHARE re-created the Copy desk for edition ${n}: ${deskId}`);
  return deskId;
}

// ---------------------------------------------------------------- the morgue
export async function archive(d: PlayDeps, cursor = 0): Promise<{ rows: ArchiveRow[]; next: number | null }> {
  const start = Math.max(0, Math.floor(cursor));
  const rows = await d.kv.zRange(K.morgue, start, start + 19, { by: "rank", reverse: true });
  // ≤ 20 single-field lookups instead of reading the whole (append-only) deleted hash per page
  const parsed = rows.map((r) => JSON.parse(r.member) as ArchiveRow);
  const gone = await Promise.all(parsed.map((row) => (row.postId ? d.kv.hGet(K.deleted, row.postId) : Promise.resolve(undefined))));
  return {
    rows: parsed.map((row, i) => (gone[i] ? { ...row, postId: "" } : row)),
    next: rows.length === 20 ? start + 20 : null,
  };
}

// ---------------------------------------------------------------- moderation
export async function spikeOptions(d: PlayDeps): Promise<{ label: string; value: string }[]> {
  const n = await currentN(d.kv);
  if (!n) return [];
  const list = eligibleOrder(await board(d.kv, n), new Set());
  return list.slice(0, 25).map(({ id, hl }) => ({ label: `“${hl.text}” — u/${hl.user}`.slice(0, 90), value: id }));
}

export async function spikeHeadline(d: PlayDeps, hlId: string): Promise<{ ok: boolean; text?: string }> {
  const n = await currentN(d.kv);
  const raw = n ? await d.kv.hGet(K.hl(n), hlId) : undefined;
  if (!raw) return { ok: false };
  await d.kv.hSet(K.spiked(n), { [hlId]: String(d.now()) });
  await d.kv.zRem(K.rank(n), [hlId]);
  d.log(`SPIKE headline ${n} ${hlId}`);
  return { ok: true, text: (JSON.parse(raw) as Headline).text };
}

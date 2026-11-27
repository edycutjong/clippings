// Dev subs only: run the WHOLE daily loop (open → file ×3 → pairs → votes → share → close → morgue) on the real Devvit
// Redis under a throwaway key prefix, with real Reddit READS and stubbed Reddit WRITES (no posts, comments or flair),
// so the platform semantics the scoop depends on (exec result order, hIncrBy return values, variadic bitfield, watch
// conflicts) are proven live without touching the live edition or posting as fake users. Every touched key expires in 1 h.
import type { KV, RedditPort, TxLike } from "./ports.ts";
import { runClose, parseSettings, type CloseDeps } from "./close/dailyClose.ts";
import { archive, castVote, editionView, fileHeadline, issuePairs, shareLine, type PlayDeps } from "./play/play.ts";
import { K } from "./state/keys.ts";
import type { Tile } from "../shared/types.ts";

export function prefixed(base: KV, prefix: string): { kv: KV; touched: Set<string> } {
  const touched = new Set<string>();
  const p = (k: string) => {
    const full = `${prefix}${k}`;
    touched.add(full);
    return full;
  };
  const kv: KV = {
    get: (k) => base.get(p(k)),
    set: (k, v, o) => base.set(p(k), v, o),
    del: (...ks) => base.del(...ks.map(p)),
    incrBy: (k, by) => base.incrBy(p(k), by),
    hGet: (k, f) => base.hGet(p(k), f),
    hGetAll: (k) => base.hGetAll(p(k)),
    hSet: (k, fv) => base.hSet(p(k), fv),
    hSetNX: (k, f, v) => base.hSetNX(p(k), f, v),
    hIncrBy: (k, f, by) => base.hIncrBy(p(k), f, by),
    hLen: (k) => base.hLen(p(k)),
    zAdd: (k, ...m) => base.zAdd(p(k), ...m),
    zRange: (k, a, b, o) => base.zRange(p(k), a, b, o),
    zRem: (k, ms) => base.zRem(p(k), ms),
    expire: (k, s) => base.expire(p(k), s),
    bitfield: (k, ...c) => base.bitfield(p(k), ...c),
    async watch(...ks) {
      const tx = await base.watch(...ks.map(p));
      const wrapped: TxLike = {
        multi: () => tx.multi(),
        exec: () => tx.exec(),
        unwatch: () => tx.unwatch(),
        discard: () => tx.discard(),
        set: (k, v) => tx.set(p(k), v),
        hSet: (k, fv) => tx.hSet(p(k), fv),
        hIncrBy: (k, f, by) => tx.hIncrBy(p(k), f, by),
        zAdd: (k, ...m) => tx.zAdd(p(k), ...m),
      };
      return wrapped;
    },
  };
  return { kv, touched };
}

/** Real reads, stubbed writes: the probe never posts, comments or sets flair. */
function readOnly(r: RedditPort, log: (l: string) => void): RedditPort {
  let n = 0;
  const posts: { id: string; title: string }[] = [];
  return {
    appUsername: () => r.appUsername(),
    getNewPosts: (s, l) => r.getNewPosts(s, l),
    getComments: (id, l) => r.getComments(id, l),
    async submitCustomPost(_s, title) {
      const id = `t3_probe${++n}`;
      posts.push({ id, title });
      log(`LOOP-PROBE (stub) would post: ${title.slice(0, 120)}`);
      return { id };
    },
    findAppPosts: async () => posts,
    setPostFlair: async () => {},
    submitComment: async () => ({ id: `t1_probe${++n}` }),
    distinguishComment: async () => {},
    editComment: async () => {},
    findAppComments: async () => [],
    getUserFlair: async () => "",
    setUserFlair: async () => {},
  };
}

export async function runLoopProbe(base: KV, reddit: RedditPort, sub: string, log: (l: string) => void) {
  const t0 = Date.now();
  const { kv, touched } = prefixed(base, `probe:${t0}:`);
  const r = readOnly(reddit, log);
  let clock = t0;
  const cd: CloseDeps = { kv, reddit: r, jobs: { enqueueCatchup: async () => {} }, sub, settings: async () => parseSettings({ sourceSubs: "Devvit" }), now: () => clock, log: () => {} };
  const d: PlayDeps = { kv, reddit: r, sub, now: () => clock, log, modWords: new Set() };
  const results: Record<string, unknown> = {};
  const check = (name: string, ok: boolean, detail: unknown) => {
    results[name] = ok ? "ok" : `FAIL ${JSON.stringify(detail).slice(0, 160)}`;
    log(`LOOP-PROBE ${name} ${ok ? "ok" : "FAIL"} ${JSON.stringify(detail).slice(0, 200)}`);
  };
  try {
    const open = await runClose(cd, { source: "install" });
    check("open-edition", open.action === "rolled", open.action);
    const tiles = JSON.parse((await kv.get(K.tiles(1))) ?? "[]") as Tile[];
    const cut = tiles.filter((t) => !t.glue && !t.house);
    check("tray", cut.length >= 6, { cut: cut.length, house: tiles.filter((t) => t.house).length });
    if (cut.length < 6) return results;
    const f1 = await fileHeadline(d, "probe_a", [cut[0]!.id, cut[1]!.id]);
    check("file-scoop-2", f1.status === 200 && f1.body.headline.scoop === 2 && f1.body.headline.streak === 1, f1.status === 200 ? f1.body.headline : f1.body);
    const f2 = await fileHeadline(d, "probe_b", [cut[1]!.id, cut[2]!.id]);
    check("file-scoop-1 (exec result order)", f2.status === 200 && f2.body.headline.scoop === 1, f2.status === 200 ? f2.body.headline.scoop : f2.body);
    const f3 = await fileHeadline(d, "probe_c", [cut[3]!.id, cut[4]!.id]);
    const again = await fileHeadline(d, "probe_a", [cut[5]!.id, cut[4]!.id]);
    check("second-filing-409", again.status === 409 && (again.body as { code?: string }).code === "filed", again.status);
    // a watch conflict through the same adapter the game uses must come back as null (the retry path), never a throw
    const ctx = await kv.watch("conflict");
    await kv.set("conflict", "other-writer");
    await ctx.multi();
    await ctx.set("conflict", "mine");
    const cres = await ctx.exec();
    check("watch-conflict→null (retry path)", cres === null && (await kv.get("conflict")) === "other-writer", cres);
    const v = await editionView(d, "probe_d", null);
    check("use-counts", v.use[cut[1]!.id] === 2 && v.use[cut[0]!.id] === 1 && v.filedCount === 3, v.use);
    const pr = await issuePairs(d, "probe_d", 3);
    check("pairs-3", pr.status === 200 && pr.body.pairs.length === 3, pr.status === 200 ? pr.body.pairs.length : pr.body);
    if (pr.status === 200 && f3.status === 200) {
      for (const p of pr.body.pairs) {
        const w = p.a.id === f3.body.headline.id || p.b.id === f3.body.headline.id ? f3.body.headline.id : p.a.id;
        const vr = await castVote(d, "probe_d", { a: p.a.id, b: p.b.id, winner: w });
        if (vr.status !== 200) check("vote", false, vr.body);
      }
      const top = (await editionView(d, null, null)).top[0];
      check("votes-move-rank", top?.id === f3.body.headline.id, top);
    }
    const sh = await shareLine(d, "probe_a");
    check("share", sh.status === 200, sh.status === 200 ? "stub reply" : sh.body);
    clock = Number((await kv.hGet(K.meta(1), "closesAt")) ?? clock) + 1_000;
    const close = await runClose(cd, { source: "cron" });
    check("close-crowns", close.action === "rolled" && close.winner?.user === "probe_c" && close.winner.chosenBy === "votes", close.action === "rolled" ? close.winner : close.action);
    const m = await archive(d);
    check("morgue", m.rows.length === 1 && m.rows[0]!.user === "probe_c", m.rows[0]);
    const s2 = await editionView(d, "probe_a", null);
    check("streak-carries", s2.me?.streak === 1 && s2.yesterday?.user === "probe_c", { streak: s2.me?.streak, y: s2.yesterday?.user });
  } catch (e) {
    check("threw", false, String((e as Error).stack ?? e).slice(0, 300));
  } finally {
    for (const k of touched) await base.expire(k, 3600).catch(() => {});
  }
  const fails = Object.values(results).filter((x) => x !== "ok").length;
  log(`LOOP-PROBE done ${Object.keys(results).length - fails}/${Object.keys(results).length} ok in ${Date.now() - t0} ms (prefix probe:${t0}:, keys expire in 1 h)`);
  await base.hSet("loop-probe:last", { at: String(t0), results: JSON.stringify(results) });
  return results;
}

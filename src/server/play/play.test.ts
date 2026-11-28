import { describe, expect, it } from "vitest";
import { archive, castVote, editionView, fileHeadline, freshTeaser, issuePairs, shareLine, shareText, spikeHeadline, type PlayDeps } from "./play.ts";
import { columnWidth, compositeScore, renderLine, streakFrom, wilson } from "./rank.ts";
import { winnerFlair } from "./flair.ts";
import { runClose, parseSettings, type CloseDeps } from "../close/dailyClose.ts";
import { K, RETENTION_S, editionKeys } from "../state/keys.ts";
import { FakeKV, FakeReddit } from "../__tests__/fakes.ts";
import { APP, COMMENTS, NOW, POSTS } from "../tiles/__fixtures__/sample.ts";
import type { Tile } from "../../shared/types.ts";

async function setup() {
  const kv = new FakeKV();
  const reddit = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
  const logs: string[] = [];
  let t = NOW;
  const cd: CloseDeps = {
    kv,
    reddit,
    jobs: { enqueueCatchup: async () => {} },
    sub: "kitchenmishaps",
    settings: async () => parseSettings({}),
    now: () => t,
    log: (l) => logs.push(l),
  };
  const d: PlayDeps = { kv, reddit, sub: "kitchenmishaps", now: () => t, log: (l) => logs.push(l), modWords: new Set() };
  await runClose(cd, { source: "install" });
  const tiles = JSON.parse((await kv.get(K.tiles(1)))!) as Tile[];
  const cut = tiles.filter((x) => !x.glue && !x.house);
  const glue = (text: string) => tiles.find((x) => x.glue && x.text === text)!.id;
  return { kv, reddit, d, cd, logs, tiles, cut, glue, setNow: (x: number) => (t = x), getNow: () => t };
}

/** Advance past closesAt and run the close (the cron path). */
async function closeDay(s: Awaited<ReturnType<typeof setup>>) {
  const n = Number(await s.kv.get(K.current));
  s.setNow(Number(await s.kv.hGet(K.meta(n), "closesAt")) + 1_000);
  return runClose(s.cd, { source: "cron" });
}

describe("formulas", () => {
  it("typesets ! and ? against the word before them; width counts the rendered line", () => {
    expect(renderLine(["MY", "FICUS", "IS", "DEAD", "!"])).toBe("MY FICUS IS DEAD!");
    expect(columnWidth(["WHY", "SOURDOUGH", "?"])).toBe("WHY SOURDOUGH?".length);
  });
  it("Wilson lower bound: n=0 → 0, more evidence ranks higher at the same rate", () => {
    expect(wilson(0, 0)).toBe(0);
    expect(wilson(8, 10)).toBeGreaterThan(wilson(4, 5));
    expect(wilson(5, 5)).toBeLessThan(1);
  });
  it("12 unvoted lines → the highest scoop is #1, then the earliest filer", () => {
    const lines = Array.from({ length: 12 }, (_, i) => ({ id: `h${i + 1}`, s: compositeScore(0, 0, i % 5, i + 1) }));
    lines.sort((a, b) => b.s - a.s);
    expect(lines[0]!.id).toBe("h5"); // scoop 4, order 5 beats h10 (scoop 4, order 10)
    expect(lines[1]!.id).toBe("h10");
  });
  it("a vote outranks any scoop", () => {
    expect(compositeScore(1, 1, 0, 50)).toBeGreaterThan(compositeScore(0, 0, 8, 1));
  });
  it("streak counts back from N, or from N−1 when today is not filed yet", () => {
    expect(streakFrom([1, 1, 1, 0, 1], 5)).toBe(3);
    expect(streakFrom([0, 1, 1, 0], 4)).toBe(2);
    expect(streakFrom([0, 0], 2)).toBe(0);
  });
});

describe("filing + scoop", () => {
  it("files a line: scoop = fresh cut tiles, glue never counts, flair line updates, result has rank + streak", async () => {
    const s = await setup();
    const ids = [s.glue("MY"), s.cut[0]!.id, s.cut[1]!.id, s.glue("!")];
    const r = await fileHeadline(s.d, "alice", ids);
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body.headline.scoop).toBe(2);
    expect(r.body.headline.rank).toBe(1);
    expect(r.body.headline.streak).toBe(1);
    expect(r.body.headline.text).toBe(`MY ${s.cut[0]!.text} ${s.cut[1]!.text}!`);
    expect(await s.kv.hGetAll(K.use(1))).toEqual({ [s.cut[0]!.id]: "1", [s.cut[1]!.id]: "1" });
    expect(s.reddit.flairs.at(-1)!.text).toBe("EDITION 1 · 1 FILED");
  });

  it("a second player re-using a tile gets scoop only for the fresh one", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    const r = await fileHeadline(s.d, "bob", [s.cut[0]!.id, s.cut[2]!.id]);
    expect(r.status === 200 && r.body.headline.scoop).toBe(1);
  });

  it("HOUSE tiles never count toward scoop and never enter use", async () => {
    const s = await setup();
    const house: Tile = { id: "h0", text: "KETTLE", house: true };
    const tiles = JSON.parse((await s.kv.get(K.tiles(1)))!) as Tile[];
    await s.kv.set(K.tiles(1), JSON.stringify([...tiles, house]));
    const r = await fileHeadline(s.d, "alice", [s.cut[0]!.id, "h0"]);
    expect(r.status === 200 && r.body.headline.scoop).toBe(1);
    expect((await s.kv.hGetAll(K.use(1)))["h0"]).toBeUndefined();
  });

  it("no '0' is ever shown: a scoop-0 share reads {ordinal} ON THE PAGE (filing order, never 'No.', which is the edition)", () => {
    expect(shareText({ text: "A B", user: "x", scoop: 0, order: 7 })).toBe("Filed via Clippings: “A B” — 7TH ON THE PAGE · headline by u/x");
    expect(shareText({ text: "A B", user: "x", scoop: 0, order: 1 })).toBe("Filed via Clippings: “A B” — FIRST ON THE PAGE · headline by u/x");
    expect(shareText({ text: "A B", user: "x", scoop: 0, order: 22 })).toBe("Filed via Clippings: “A B” — 22ND ON THE PAGE · headline by u/x");
    expect(shareText({ text: "A B", user: "x", scoop: 0, order: 13 })).toBe("Filed via Clippings: “A B” — 13TH ON THE PAGE · headline by u/x");
    expect(shareText({ text: "A B", user: "x", scoop: 3, order: 7 })).toContain("— SCOOP · 3 ·");
    expect(shareText({ text: "A B", user: "x", scoop: 2, order: 1 })).toContain("— FIRST ON THE PAGE · SCOOP 2 ·");
  });

  it("a tray from another edition never files: tile ids repeat daily, so the edition the player composed in must match", async () => {
    const s = await setup();
    const ids = [s.cut[0]!.id, s.cut[1]!.id];
    expect((await fileHeadline(s.d, "alice", ids, 1)).status).toBe(200);
    expect((await closeDay(s)).action).toBe("rolled");
    const stale = await fileHeadline(s.d, "bob", ids, 1); // c0/c1 exist in No. 2 too, with different words
    expect(stale.status === 409 && stale.body.code).toBe("stale");
    expect(await s.kv.hLen(K.byUser(2))).toBe(0);
    expect((await fileHeadline(s.d, "bob", ids, null)).status).toBe(409); // a client that sent no edition is refused too
    expect((await fileHeadline(s.d, "bob", ids, 2)).status).toBe(200);
  });

  it("second filing → 409 with the stored line so the client renders the result card", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    const r = await fileHeadline(s.d, "Alice", [s.cut[2]!.id, s.cut[3]!.id]);
    expect(r.status).toBe(409);
    expect((r.body as { code?: string }).code).toBe("filed");
    expect(r.body.headline?.text).toBe(`${s.cut[0]!.text} ${s.cut[1]!.text}`);
    expect((await s.kv.hGetAll(K.use(1)))[s.cut[2]!.id]).toBeUndefined(); // the rejected filing inflated nothing
  });

  it("rejects: logged out 401, stale ids 400, reused cut tile 400, glue-only 422, runs over 422, too few 400", async () => {
    const s = await setup();
    expect((await fileHeadline(s.d, null, [s.cut[0]!.id, s.cut[1]!.id])).status).toBe(401);
    expect((await fileHeadline(s.d, "a", ["c999", s.cut[0]!.id])).status).toBe(400);
    expect((await fileHeadline(s.d, "a", [s.cut[0]!.id, s.cut[0]!.id])).status).toBe(400);
    expect((await fileHeadline(s.d, "a", [s.glue("THE"), s.glue("OF")])).status).toBe(422);
    expect((await fileHeadline(s.d, "a", [s.cut[0]!.id])).status).toBe(400);
    await s.kv.hSet(K.meta(1), { columnMax: "8" });
    const over = await fileHeadline(s.d, "a", [s.cut[0]!.id, s.cut[1]!.id, s.cut[2]!.id]);
    expect(over.status).toBe(422);
    expect((over.body as { code?: string }).code).toBe("runs-over");
  });

  it("blocks a harm combination (YOU + a SOFT death word) at filing", async () => {
    const s = await setup();
    const tiles = JSON.parse((await s.kv.get(K.tiles(1)))!) as Tile[];
    await s.kv.set(K.tiles(1), JSON.stringify([...tiles, { id: "c90", text: "DEAD", soft: true, src: "t3_x", item: "t3_x" }]));
    const r = await fileHeadline(s.d, "a", [s.glue("YOU"), "c90"]);
    expect(r.status).toBe(422);
    expect((r.body as { code?: string }).code).toBe("blocked");
    expect((r.body as { error?: string }).error).toContain("Swap the YOU / YOUR tile"); // the note names the clash to fix
  });

  it("a closed edition refuses filings (409)", async () => {
    const s = await setup();
    await s.kv.set(K.closed(1), "1");
    const r = await fileHeadline(s.d, "a", [s.cut[0]!.id, s.cut[1]!.id]);
    expect(r.status).toBe(409);
    expect((r.body as { code?: string }).code).toBe("closed");
  });

  it("a failure injected inside the filing transaction writes nothing; a retry files normally", async () => {
    const s = await setup();
    s.kv.failOn = (op, key) => op === "hIncrBy" && key === K.use(1);
    await expect(fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id])).rejects.toThrow(/injected/);
    expect(await s.kv.get(K.filed(1, "alice"))).toBeUndefined();
    expect(await s.kv.hGetAll(K.use(1))).toEqual({});
    expect(await s.kv.hGetAll(K.hl(1))).toEqual({});
    s.kv.failOn = undefined;
    const r = await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    expect(r.status === 200 && r.body.headline.scoop).toBe(2);
  });

  it("a failure in the pre-read (before exec) writes nothing either", async () => {
    const s = await setup();
    s.kv.failOn = (op, key) => op === "hGet" && key === K.use(1);
    await expect(fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id])).rejects.toThrow(/injected/);
    s.kv.failOn = undefined;
    expect(await s.kv.get(K.filed(1, "alice"))).toBeUndefined();
    expect((await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id])).status).toBe(200);
  });

  it("scarcity is visible before filing: 5 lines filed → the 6th player's tray marks exactly the used tiles", async () => {
    const s = await setup();
    const plays = [
      [0, 1],
      [1, 2],
      [3, 4],
      [0, 5],
      [6, 1],
    ];
    for (const [i, [a, b]] of plays.entries()) await fileHeadline(s.d, `p${i}`, [s.cut[a!]!.id, s.cut[b!]!.id]);
    const v = await editionView(s.d, "sixth", null);
    expect(v.use).toEqual({
      [s.cut[0]!.id]: 2,
      [s.cut[1]!.id]: 3,
      [s.cut[2]!.id]: 1,
      [s.cut[3]!.id]: 1,
      [s.cut[4]!.id]: 1,
      [s.cut[5]!.id]: 1,
      [s.cut[6]!.id]: 1,
    });
    expect(v.filedCount).toBe(5);
    expect(v.top).toHaveLength(3);
    expect(v.me?.filed).toBeNull();
  });
});

describe("pairs + votes", () => {
  async function withLines(count: number) {
    const s = await setup();
    for (let i = 0; i < count; i++) await fileHeadline(s.d, `p${i}`, [s.cut[i]!.id, s.cut[i + 1]!.id]);
    return s;
  }

  it("retention: per-user keys expire where written, every shared key of the closed edition expires at the roll", async () => {
    const s = await withLines(4);
    const r = await issuePairs(s.d, "p0", 3);
    if (r.status !== 200) throw new Error("no pairs");
    const p = r.body.pairs[0]!;
    expect((await castVote(s.d, "p0", { a: p.a.id, b: p.b.id, winner: p.a.id })).status).toBe(200);
    for (const key of [K.filed(1, "p0"), K.issued(1, "p0"), K.voted(1, "p0")]) expect(s.kv.ttl.get(key)).toBe(RETENTION_S);
    expect(s.kv.ttl.has(K.byUser(1))).toBe(false); // nothing shared expires while the edition is open
    expect((await closeDay(s)).action).toBe("rolled");
    for (const key of editionKeys(1)) expect(s.kv.ttl.get(key)).toBe(RETENTION_S);
    expect(s.kv.ttl.has(K.meta(1)) || s.kv.ttl.has(K.winner(1))).toBe(false); // the morgue and old posts still read these
  });
  it("a vote's re-score never leaves a stale score: counts that change under it abort the write and it recomputes", async () => {
    const s = await withLines(4);
    const r = await issuePairs(s.d, "p0", 3);
    if (r.status !== 200) throw new Error("no pairs");
    const p = r.body.pairs[0]!;
    const win = p.a.id;
    // another voter's commit lands between this re-score's read of `w` and its write (it reads the old w, then w moves)
    const orig = s.kv.hGet.bind(s.kv);
    let reads = 0;
    s.kv.hGet = async (key: string, field: string) => {
      const v = await orig(key, field);
      if (key === K.votes(1) && field === `${win}:w` && ++reads === 2) {
        await s.kv.hIncrBy(K.votes(1), `${win}:w`, 1);
        await s.kv.hIncrBy(K.votes(1), `${win}:n`, 1);
      }
      return v;
    };
    expect((await castVote(s.d, "p0", { a: p.a.id, b: p.b.id, winner: win })).status).toBe(200);
    s.kv.hGet = orig;
    const hl = JSON.parse((await s.kv.hGet(K.hl(1), win))!) as { scoop: number; order: number };
    const score = (await s.kv.zRange(K.rank(1), 0, -1)).find((x) => x.member === win)!.score;
    expect(score).toBe(compositeScore(2, 2, hl.scoop, hl.order)); // both votes, not the stale (1, 2)
  });

  it("never deals your own line, never a pair you voted, outstanding pairs come back first", async () => {
    const s = await withLines(4);
    const own = (await s.kv.get(K.filed(1, "p0")))!;
    const r = await issuePairs(s.d, "p0", 3);
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body.pairs).toHaveLength(3); // 3 other lines → exactly 3 pairs
    expect(r.body.pairs.every((p) => p.a.id !== own && p.b.id !== own)).toBe(true);
    const again = await issuePairs(s.d, "p0", 3);
    expect(again.status === 200 && again.body.issued).toBe(3); // outstanding, not re-counted
    const p = r.body.pairs[0]!;
    expect((await castVote(s.d, "p0", { a: p.a.id, b: p.b.id, winner: p.a.id })).status).toBe(200);
    expect((await castVote(s.d, "p0", { a: p.a.id, b: p.b.id, winner: p.b.id })).status).toBe(409);
    const after = await issuePairs(s.d, "p0", 3);
    expect(after.status === 200 && after.body.pairs.some((x) => x.a.id === p.a.id && x.b.id === p.b.id)).toBe(false);
  });

  it("two players filing the same text: one of them is dealt, never as a pair of twins, never against your own copy", async () => {
    const s = await setup();
    const same = [s.cut[0]!.id, s.cut[1]!.id];
    await fileHeadline(s.d, "twinA", same);
    await fileHeadline(s.d, "twinB", same); // same tiles, same text, filed later
    await fileHeadline(s.d, "other", [s.cut[2]!.id, s.cut[3]!.id]);
    await fileHeadline(s.d, "judge", [s.cut[4]!.id, s.cut[5]!.id]);
    const v = await editionView(s.d, "judge", null);
    expect(v.me!.pairsLeft).toBe(1); // the front-page count agrees with the deal below
    const r = await issuePairs(s.d, "judge", 3);
    if (r.status !== 200) throw new Error("no pairs");
    expect(r.body.pairs.every((p) => p.a.text !== p.b.text)).toBe(true);
    expect(r.body.pairs).toHaveLength(1); // twinA vs other only: twinB's copy is not dealt
    const mine = await issuePairs(s.d, "twinB", 3); // twinB never judges a copy of their own line
    if (mine.status !== 200) throw new Error("no pairs");
    const p0 = r.body.pairs[0]!;
    const twinText = [p0.a, p0.b].find((x) => "tiles" in x && x.tiles?.join() === same.join())!.text;
    expect(mine.body.pairs.every((p) => p.a.text !== twinText && p.b.text !== twinText)).toBe(true);
  });

  it("a vote lifts the winner to the top and says so", async () => {
    const s = await withLines(3);
    // p0's line leads on scoop+order; p2 votes p1's line over it
    const r = await issuePairs(s.d, "p2", 3);
    if (r.status !== 200) throw new Error("pairs");
    const l0 = (await s.kv.get(K.filed(1, "p0")))!;
    const l1 = (await s.kv.get(K.filed(1, "p1")))!;
    const pair = r.body.pairs.find((x) => [x.a.id, x.b.id].sort().join() === [l0, l1].sort().join())!;
    const v = await castVote(s.d, "p2", { a: pair.a.id, b: pair.b.id, winner: l1 });
    expect(v.status === 200 && v.body.topId).toBe(l1);
    expect(v.status === 200 && v.body.topChanged).toBe(true);
  });

  it("refuses a pair that was not dealt (403) and logged-out votes (401)", async () => {
    const s = await withLines(3);
    expect((await castVote(s.d, "p0", { a: "h2", b: "h3", winner: "h2" })).status).toBe(403);
    expect((await castVote(s.d, null, { a: "h2", b: "h3", winner: "h2" })).status).toBe(401);
  });

  it("server cap: past 6 issued pairs in one edition → 403", async () => {
    const s = await withLines(6); // 5 other lines → 10 real pairs
    const voteAll = async () => {
      const r = await issuePairs(s.d, "judge", 3);
      if (r.status !== 200) return r.status;
      for (const p of r.body.pairs) await castVote(s.d, "judge", { a: p.a.id, b: p.b.id, winner: p.a.id });
      return r.body.pairs.length;
    };
    expect(await voteAll()).toBe(3);
    expect(await voteAll()).toBe(3);
    expect(await voteAll()).toBe(403);
  });

  it("alone in a quiet sub: no real pairs and no yesterday → 0 pairs (straight to the result card)", async () => {
    const s = await withLines(1);
    const r = await issuePairs(s.d, "p0", 3);
    expect(r.status === 200 && r.body.pairs).toEqual([]);
  });

  it("quiet day after a real one: topped up with labelled Yesterday's finalists, no rank effect", async () => {
    const s = await withLines(4);
    await closeDay(s);
    await fileHeadline(s.d, "loner", [s.cut[0]!.id, s.cut[1]!.id].map((id) => id)).catch(() => {});
    const tiles2 = JSON.parse((await s.kv.get(K.tiles(2)))!) as Tile[];
    const c2 = tiles2.filter((x) => !x.glue && !x.house);
    await fileHeadline(s.d, "loner", [c2[0]!.id, c2[1]!.id]);
    const r = await issuePairs(s.d, "loner", 3);
    if (r.status !== 200) throw new Error("pairs");
    expect(r.body.pairs.length).toBeGreaterThan(0);
    expect(r.body.pairs.every((p) => p.finalists && p.a.id.startsWith("f:"))).toBe(true);
    const rankBefore = await s.kv.zRange(K.rank(2), 0, -1, { by: "rank" });
    const p = r.body.pairs[0]!;
    expect((await castVote(s.d, "loner", { a: p.a.id, b: p.b.id, winner: p.a.id })).status).toBe(200);
    expect(await s.kv.zRange(K.rank(2), 0, -1, { by: "rank" })).toEqual(rankBefore);
  });
});

describe("pair pool agrees with the front page (QA r1)", () => {
  it("alone on a quiet day after a real one: pairsLeft counts yesterday's finalists, so the Judge CTA shows", async () => {
    const s = await setup();
    for (let i = 0; i < 4; i++) await fileHeadline(s.d, `p${i}`, [s.cut[i]!.id, s.cut[i + 1]!.id]);
    await closeDay(s);
    const c2 = (JSON.parse((await s.kv.get(K.tiles(2)))!) as Tile[]).filter((x) => !x.glue && !x.house);
    await fileHeadline(s.d, "loner", [c2[0]!.id, c2[1]!.id]);
    const v = await editionView(s.d, "loner", null);
    expect(v.me!.pairsLeft).toBeGreaterThan(0);
    const r = await issuePairs(s.d, "loner", 3);
    expect(r.status === 200 && r.body.pairs.length).toBe(Math.min(3, v.me!.pairsLeft));
  });

  it("available says whether 'Judge 3 more' has anything new; a skip is spent and never re-dealt", async () => {
    const s = await setup();
    for (let i = 0; i < 4; i++) await fileHeadline(s.d, `p${i}`, [s.cut[i]!.id, s.cut[i + 1]!.id]);
    const r = await issuePairs(s.d, "p0", 3); // 3 other lines → exactly 3 real pairs
    if (r.status !== 200) throw new Error("pairs");
    expect(r.body.available).toBe(0);
    const p = r.body.pairs[0]!;
    expect((await castVote(s.d, "p0", { a: p.a.id, b: p.b.id, winner: "skip" })).status).toBe(200);
    expect(await s.kv.hGetAll(K.votes(1))).toEqual({}); // a skip counts nothing
    const again = await issuePairs(s.d, "p0", 3);
    expect(again.status === 200 && again.body.pairs.some((x) => x.a.id === p.a.id && x.b.id === p.b.id)).toBe(false);
  });

  it("a retry after a crash past exec repairs the streak bit on the 409 path", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    await s.kv.bitfield(K.streak("alice"), "set", "u1", 1, 0); // simulate the bit lost to a crash after exec
    const r = await fileHeadline(s.d, "alice", [s.cut[2]!.id, s.cut[3]!.id]);
    expect(r.status).toBe(409);
    expect(r.body.headline?.streak).toBe(1);
  });
});

describe("QA r2 regressions", () => {
  it("the teaser row prefers fresh tiles (use = 0), never HOUSE or SOFT", () => {
    const tiles = [
      { id: "c0", text: "A1" }, { id: "c1", text: "A2" }, { id: "c2", text: "A3" }, { id: "c3", text: "A4" },
      { id: "c4", text: "B1" }, { id: "c5", text: "B2", soft: true }, { id: "h0", text: "H", house: true }, { id: "c6", text: "B3" },
    ];
    expect(freshTeaser(tiles, ["c0", "c1", "c2", "c3"], { c0: 2, c2: 1 })).toEqual(["c1", "c3", "c4", "c6"]);
  });

  it("freshTeaser edges: all used → least-used first; thin tray → HOUSE fills to 4; HOUSE-only → HOUSE", () => {
    const t = (id: string, extra: object = {}) => ({ id, text: id.toUpperCase(), ...extra });
    const tray = [t("c0"), t("c1"), t("c2"), t("c3"), t("c4")];
    expect(freshTeaser(tray, ["c0", "c1", "c2", "c3"], { c0: 3, c1: 1, c2: 2, c3: 5, c4: 4 })).toEqual(["c1", "c2", "c0", "c4"]);
    const thin = [t("c0"), t("c1"), t("h0", { house: true }), t("h1", { house: true }), t("h2", { house: true })];
    expect(freshTeaser(thin, ["c0", "c1"], {})).toEqual(["c0", "c1", "h0", "h1"]);
    expect(freshTeaser([t("h0", { house: true }), t("h1", { house: true })], [], {})).toEqual(["h0", "h1"]);
  });

  it("skips and finalist pairs are seen, not judged: votedCount counts real votes only", async () => {
    const s = await setup();
    for (let i = 0; i < 4; i++) await fileHeadline(s.d, `p${i}`, [s.cut[i]!.id, s.cut[i + 1]!.id]);
    const r = await issuePairs(s.d, "p0", 3);
    if (r.status !== 200) throw new Error("pairs");
    const [x, y] = r.body.pairs;
    await castVote(s.d, "p0", { a: x!.a.id, b: x!.b.id, winner: "skip" });
    const v = await castVote(s.d, "p0", { a: y!.a.id, b: y!.b.id, winner: y!.a.id });
    expect(v.status === 200 && v.body.votedCount).toBe(1);
    expect((await editionView(s.d, "p0", null)).me?.votedCount).toBe(1);
  });

  it("a failure after exec (streak write) never turns a kept filing into an error", async () => {
    const s = await setup();
    s.kv.failOn = (op) => op === "bitfield";
    const r = await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    expect(r.status).toBe(200);
    expect(await s.kv.get(K.filed(1, "alice"))).toBeTruthy();
  });
});

describe("the loop end to end", () => {
  it("file → vote → cron close: the winner titles tomorrow's post with a byline, the morgue lists it, flair lands", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    await fileHeadline(s.d, "bob", [s.cut[2]!.id, s.cut[3]!.id]);
    await fileHeadline(s.d, "cara", [s.cut[4]!.id, s.cut[5]!.id]);
    const bobLine = (await s.kv.get(K.filed(1, "bob")))!;
    for (const judge of ["alice", "cara"]) {
      const r = await issuePairs(s.d, judge, 3);
      if (r.status !== 200) throw new Error("pairs");
      for (const p of r.body.pairs) {
        const w = p.a.id === bobLine || p.b.id === bobLine ? bobLine : p.a.id;
        await castVote(s.d, judge, { a: p.a.id, b: p.b.id, winner: w });
      }
    }
    const r = await closeDay(s);
    expect(r.action).toBe("rolled");
    const title = s.reddit.submitted.at(-1)!.title;
    expect(title).toContain(`${s.cut[2]!.text} ${s.cut[3]!.text}`);
    expect(title).toContain("u/bob");
    expect(title).toContain("Clippings No. 2");
    const m = await archive(s.d);
    expect(m.rows).toHaveLength(1);
    expect(m.rows[0]).toMatchObject({ n: 1, user: "bob", chosenBy: "votes" });
    expect(m.rows[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.reddit.userFlairs.get("bob")).toBe("Front-page byline");
    // today's front page shows yesterday's winner + byline
    const v = await editionView(s.d, "bob", null);
    expect(v.yesterday).toMatchObject({ n: 1, user: "bob", chosenBy: "votes" });
    // running the close twice creates one post
    const posts = s.reddit.submitted.length;
    expect((await runClose(s.cd, { source: "cron" })).action).toBe("not-due");
    expect(s.reddit.submitted.length).toBe(posts);
  });

  it("streak increments once per edition and carries across editions", async () => {
    const s = await setup();
    const r1 = await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    expect(r1.status === 200 && r1.body.headline.streak).toBe(1);
    expect((await fileHeadline(s.d, "alice", [s.cut[2]!.id, s.cut[3]!.id])).status).toBe(409);
    await closeDay(s);
    const t2 = (JSON.parse((await s.kv.get(K.tiles(2)))!) as Tile[]).filter((x) => !x.glue && !x.house);
    const v = await editionView(s.d, "alice", null);
    expect(v.me?.streak).toBe(1); // not filed today yet: counts back from yesterday
    const r2 = await fileHeadline(s.d, "alice", [t2[0]!.id, t2[1]!.id]);
    expect(r2.status === 200 && r2.body.headline.streak).toBe(2);
  });

  it("an older edition's post knows which line it ran and which it crowned (PostStrip)", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    await closeDay(s);
    const v = await editionView(s.d, null, 1);
    expect(v.post).toMatchObject({ n: 1, ranLine: null, crowned: { user: "alice" } });
    expect((await editionView(s.d, null, 2)).post).toBeNull();
  });
});

describe("moderation + share", () => {
  it("a spiked line leaves the front page, the pairs and the crown", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    await fileHeadline(s.d, "bob", [s.cut[2]!.id, s.cut[3]!.id]);
    await fileHeadline(s.d, "cara", [s.cut[4]!.id, s.cut[5]!.id]);
    const a = (await s.kv.get(K.filed(1, "alice")))!;
    expect((await spikeHeadline(s.d, a)).ok).toBe(true);
    const v = await editionView(s.d, null, null);
    expect(v.top.map((x) => x.id)).not.toContain(a);
    const p = await issuePairs(s.d, "dan", 3);
    expect(p.status === 200 && p.body.pairs.flatMap((x) => [x.a.id, x.b.id])).not.toContain(a);
    await closeDay(s);
    expect(s.reddit.submitted.at(-1)!.title).not.toContain("u/alice");
  });

  it("share posts ONE labelled reply under the stickied Copy desk, never top-level", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    const deskId = (await s.kv.hGet(K.meta(1), "deskId"))!;
    expect(deskId).toBeTruthy();
    const r = await shareLine(s.d, "alice");
    expect(r.status).toBe(200);
    const c = s.reddit.appComments.at(-1)!;
    expect(c.parent).toBe(deskId);
    expect(c.body.startsWith("Filed via Clippings:")).toBe(true);
    expect((await shareLine(s.d, "alice")).status).toBe(409);
    expect((await shareLine(s.d, "nobody")).status).toBe(404);
  });

  it("share: a failed post allows the retry (no false 'already posted'), a spiked line never goes out, a missing desk is re-created", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    s.reddit.fail.add("submitComment");
    expect((await shareLine(s.d, "alice")).status).toBe(500);
    s.reddit.fail.delete("submitComment");
    const retry = await shareLine(s.d, "alice");
    expect(retry.status).toBe(200);
    expect(await s.kv.hGet(K.shared(1), "alice")).toBe(retry.status === 200 ? retry.body.commentId : "");
    // spiked by the mods → refused
    const f = await fileHeadline(s.d, "bob", [s.cut[2]!.id, s.cut[3]!.id]);
    if (f.status !== 200) throw new Error("bob did not file");
    await spikeHeadline(s.d, f.body.headline.id);
    const pulled = await shareLine(s.d, "bob");
    expect(pulled.status === 409 && pulled.body.code).toBe("pulled");
    // the close-time desk stage failed → the first share creates the desk
    await s.kv.hSet(K.meta(1), { deskId: "" });
    await fileHeadline(s.d, "cara", [s.cut[4]!.id, s.cut[5]!.id]);
    const before = s.reddit.appComments.length;
    expect((await shareLine(s.d, "cara")).status).toBe(200);
    const desk = (await s.kv.hGet(K.meta(1), "deskId"))!;
    expect(desk).toBeTruthy();
    expect(s.reddit.appComments.at(-1)!.parent).toBe(desk);
    expect(s.reddit.appComments.length).toBeLessThanOrEqual(before + 2); // at most the desk + the share
  });

  it("read model says closed while frozen, a legacy 'pending' share reads not-posted, a failed desk creation frees its lock", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id]);
    await s.kv.hSet(K.shared(1), { alice: "pending" });
    let v = await editionView(s.d, "alice", 1);
    expect(v.closed).toBe(false);
    expect(v.me?.shared).toBe(false); // the button stays live: the server allows the retry
    await s.kv.hSet(K.meta(1), { deskId: "" });
    s.reddit.fail.add("findAppComments");
    expect((await shareLine(s.d, "alice")).status).toBe(500);
    expect(await s.kv.get(K.deskLock(1))).toBeFalsy();
    s.reddit.fail.delete("findAppComments");
    expect((await shareLine(s.d, "alice")).status).toBe(200);
    await s.kv.set(K.closed(1), "1");
    v = await editionView(s.d, "alice", 1);
    expect(v.closed).toBe(true);
    expect(v.me?.pairsLeft).toBe(0);
  });

  it("share is pinned to the card's edition: a line filed yesterday still goes to yesterday's desk after the close", async () => {
    const s = await setup();
    await fileHeadline(s.d, "alice", [s.cut[0]!.id, s.cut[1]!.id], 1);
    const desk1 = (await s.kv.hGet(K.meta(1), "deskId"))!;
    expect((await closeDay(s)).action).toBe("rolled");
    expect((await shareLine(s.d, "alice")).status).toBe(404); // no edition → today's (No. 2), where alice filed nothing
    const r = await shareLine(s.d, "alice", 1);
    expect(r.status).toBe(200);
    expect(s.reddit.appComments.at(-1)!.parent).toBe(desk1);
    const far = await shareLine(s.d, "alice", 99); // out-of-window editions are refused, never re-pointed at today
    expect(far.status === 409 && far.body.code).toBe("stale");
  });

  it("winner flair never overwrites a flair the user chose; our own flair is updated", async () => {
    const kv = new FakeKV();
    const flairs = new Map<string, string>([["chooser", "Sourdough witch"]]);
    const port = { get: async (u: string) => flairs.get(u), set: async (u: string, t: string) => void flairs.set(u, t) };
    expect(await winnerFlair(kv, port, "chooser")).toBe("kept-user-flair");
    expect(flairs.get("chooser")).toBe("Sourdough witch");
    await kv.hIncrBy(K.user("champ"), "wins", 1);
    expect(await winnerFlair(kv, port, "champ")).toBe("set");
    await kv.hIncrBy(K.user("champ"), "wins", 1);
    expect(await winnerFlair(kv, port, "champ")).toBe("set");
    expect(flairs.get("champ")).toBe("Front-page byline ×2");
  });
});

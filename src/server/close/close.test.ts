import { describe, expect, it } from "vitest";
import { runClose, readEdition, parseSettings, type CloseDeps, type Headline } from "./dailyClose.ts";
import { K } from "../state/keys.ts";
import { FakeKV, FakeReddit } from "../__tests__/fakes.ts";
import { APP, COMMENTS, NOW, POSTS } from "../tiles/__fixtures__/sample.ts";
import { nextCloseAt } from "./clock.ts";

function setup(opts: { clockStep?: number } = {}) {
  const kv = new FakeKV();
  const reddit = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
  const jobs: { runAt: Date; data: Record<string, unknown> }[] = [];
  const logs: string[] = [];
  let t = NOW;
  const d: CloseDeps = {
    kv,
    reddit,
    jobs: { enqueueCatchup: async (runAt, data) => void jobs.push({ runAt, data }) },
    sub: "kitchenmishaps",
    settings: async () => parseSettings({}),
    now: () => (t += opts.clockStep ?? 0),
    log: (l) => logs.push(l),
  };
  return { kv, reddit, jobs, logs, d, setNow: (x: number) => (t = x), getNow: () => t };
}

async function file(kv: FakeKV, n: number, id: string, hl: Partial<Headline> & { text: string; user: string }, score: number) {
  const full: Headline = { tiles: [], at: NOW, order: 1, scoop: 0, ...hl };
  await kv.hSet(K.hl(n), { [id]: JSON.stringify(full) });
  await kv.zAdd(K.rank(n), { member: id, score });
}

describe("daily close", () => {
  it("fresh install opens No. 1: real tiles, waiting title, flair, sticky Copy desk", async () => {
    const { d, kv, reddit } = setup();
    const r = await runClose(d, { source: "install" });
    expect(r.action).toBe("rolled");
    expect(await kv.get(K.current)).toBe("1");
    expect(reddit.submitted).toHaveLength(1);
    expect(reddit.submitted[0]!.title).toBe("Clippings No. 1 — the presses are waiting");
    expect(reddit.submitted[0]!.postData).toEqual({ edition: 1 });
    expect(reddit.flairs[0]).toEqual({ postId: reddit.submitted[0]!.id, text: "EDITION 1 · 0 FILED" });
    expect(reddit.appComments[0]!.body).toMatch(/^Copy desk — Clippings app\./);
    expect(reddit.appComments[0]!.sticky).toBe(true);
    const ed = await readEdition(kv);
    expect(ed.meta!.n).toBe(1);
    expect(ed.meta!.closesAt).toBe(nextCloseAt(NOW));
    expect(ed.tiles.filter((t) => !t.glue && !t.house).length).toBeGreaterThan(10);
    expect(ed.meta!.srcPosts).toBeGreaterThan(0);
    expect(ed.meta!.deskId).toBe(reddit.appComments[0]!.id);
    expect(ed.teaser).toHaveLength(4);
  });

  it("stores no usernames anywhere in Redis (privacy)", async () => {
    const { d, kv } = setup();
    await runClose(d, { source: "install" });
    const dump = JSON.stringify([...kv.data].map(([k, v]) => [k, v instanceof Map ? [...v] : v]));
    for (const u of ["crumbqueen", "leafdad", "tenant42", "yeastbeast", "herbgirl", "gourdon"]) expect(dump).not.toContain(u);
  });

  it("is not due before closesAt; a second run never posts twice", async () => {
    const { d, reddit } = setup();
    await runClose(d, { source: "install" });
    expect((await runClose(d, { source: "cron" })).action).toBe("not-due");
    expect(reddit.submitted).toHaveLength(1);
  });

  it("crowns the top eligible line: it titles tomorrow's post, win counted once, report edits the desk", async () => {
    const { d, kv, reddit, setNow } = setup();
    await runClose(d, { source: "install" });
    await file(kv, 1, "h1", { text: "SOURDOUGH ACHIEVES SENTIENCE", user: "crumbqueen", scoop: 3 }, 30_000);
    await file(kv, 1, "h2", { text: "THE FICUS IS DOOMED", user: "leafdad", scoop: 2, order: 2 }, 20_000);
    setNow(nextCloseAt(NOW) + 1000);
    const r = await runClose(d, { source: "cron" });
    expect(r.action).toBe("rolled");
    expect(reddit.submitted[1]!.title).toBe("“SOURDOUGH ACHIEVES SENTIENCE” — headline by u/crumbqueen · Clippings No. 2");
    expect(await kv.hGet(K.user("crumbqueen"), "wins")).toBe("1");
    expect(await kv.get(K.closed(1))).toBe("1");
    const desk1 = reddit.appComments[0]!;
    expect(desk1.body).toMatch(/No\. 1 closed: 1\. “SOURDOUGH ACHIEVES SENTIENCE” \(winner, by u\/crumbqueen\) 2\. “THE FICUS IS DOOMED”/);
    expect(desk1.body).toMatch(/chosen by scoop · 2 lines filed/);
    const morgue = await kv.zRange(K.morgue, 0, -1);
    expect(JSON.parse(morgue[0]!.member).text).toBe("SOURDOUGH ACHIEVES SENTIENCE");
  });

  it("a top line that trips a combination rule is held, the runner-up crowned", async () => {
    const { d, kv, reddit, setNow } = setup();
    await runClose(d, { source: "install" });
    await file(kv, 1, "bad", { text: "YOU ARE DEAD", user: "x", scoop: 3 }, 90_000);
    await file(kv, 1, "ok", { text: "GRAVY BRICK", user: "y", scoop: 1 }, 10_000);
    setNow(nextCloseAt(NOW) + 1000);
    await runClose(d, { source: "cron" });
    expect(reddit.submitted[1]!.title).toContain("GRAVY BRICK");
    expect(await kv.hGet(K.held(1), "bad")).toBe("1");
  });

  it("no headlines → the presses-are-waiting title (F5)", async () => {
    const { d, reddit, setNow } = setup();
    await runClose(d, { source: "install" });
    setNow(nextCloseAt(NOW) + 1000);
    await runClose(d, { source: "cron" });
    expect(reddit.submitted[1]!.title).toBe("Clippings No. 2 — the presses are waiting");
  });

  it("paused: no stage runs, nothing enqueued", async () => {
    const { d, kv, reddit, jobs, setNow } = setup();
    await runClose(d, { source: "install" });
    await kv.set(K.paused, "1");
    setNow(nextCloseAt(NOW) + 1000);
    expect((await runClose(d, { source: "cron" })).action).toBe("paused");
    expect(reddit.submitted).toHaveLength(1);
    expect(jobs).toHaveLength(0);
  });

  it("critical failure: mutex released, catch-up enqueued, the resumed run posts exactly once", async () => {
    const { d, kv, reddit, jobs } = setup();
    reddit.fail.add("submitCustomPost");
    await expect(runClose(d, { source: "install" })).rejects.toThrow();
    expect(await kv.get(K.closing(0))).toBeUndefined();
    expect(jobs).toHaveLength(1);
    reddit.fail.clear();
    const r = await runClose(d, { source: "catchup" });
    expect(r.action).toBe("rolled");
    expect(reddit.submitted).toHaveLength(1);
    expect(reddit.calls.filter((c) => c === "getNewPosts").length).toBeGreaterThan(0);
  });

  it("publish retried after Reddit accepted the post: reconcile adopts it (one post total)", async () => {
    const { d, kv, reddit } = setup();
    let once = true;
    kv.failOn = (op, key) => {
      if (op === "hSet" && key === K.close(0) && reddit.submitted.length === 1 && once) {
        once = false;
        return true;
      }
      return false;
    };
    await expect(runClose(d, { source: "install" })).rejects.toThrow();
    kv.failOn = undefined;
    await runClose(d, { source: "catchup" });
    expect(reddit.submitted).toHaveLength(1);
    expect(await kv.get(K.current)).toBe("1");
  });

  it("ancillary failures (flair, desk) are recorded and never block the roll", async () => {
    const { d, kv, reddit } = setup();
    reddit.fail.add("setPostFlair");
    reddit.fail.add("submitComment");
    const r = await runClose(d, { source: "install" });
    expect(r.action).toBe("rolled");
    const prog = await kv.hGetAll(K.close(0));
    expect(prog.flaired).toMatch(/^failed:/);
    expect(prog.desk).toMatch(/^failed:/);
    expect(prog.rolled).toBeDefined();
  });

  it("sticky failure keeps the desk as a labelled top-level comment", async () => {
    const { d, reddit } = setup();
    reddit.fail.add("distinguishComment");
    await runClose(d, { source: "install" });
    expect(reddit.appComments).toHaveLength(1);
    expect(reddit.appComments[0]!.sticky).toBeUndefined();
  });

  it("over the 20 s stage budget: defers with a self-enqueued catch-up, then resumes to rolled", async () => {
    const { d, reddit, jobs, setNow, getNow } = setup();
    const slow = reddit.getNewPosts.bind(reddit);
    let first = true;
    reddit.getNewPosts = async (sub, limit) => {
      if (first) setNow(getNow() + 25_000); // the first harvest runs long
      first = false;
      return slow(sub, limit);
    };
    const r = await runClose(d, { source: "install" });
    expect(r).toEqual({ action: "deferred", n: 0, stage: "harvested" });
    expect(jobs).toHaveLength(1);
    expect(reddit.submitted).toHaveLength(0);
    const r2 = await runClose(d, { source: "catchup" });
    expect(r2.action).toBe("rolled");
    expect(reddit.submitted).toHaveLength(1);
  });

  it("a deferred run never deletes a successor's mutex (the lock is released by its owner's token only)", async () => {
    const { d, reddit, kv, setNow, getNow } = setup();
    const slow = reddit.getNewPosts.bind(reddit);
    let first = true;
    reddit.getNewPosts = async (sub, limit) => {
      if (first) setNow(getNow() + 25_000); // over the stage budget → defer
      first = false;
      return slow(sub, limit);
    };
    // while the deferring run awaits its enqueue, another run takes the (released) lock
    d.jobs = { enqueueCatchup: async () => void (await kv.set(K.closing(0), "successor-token")) };
    expect((await runClose(d, { source: "install" })).action).toBe("deferred");
    expect(await kv.get(K.closing(0))).toBe("successor-token");
  });

  it("a failed catch-up enqueue releases its dedupe key, so the retry in the finally block still lands", async () => {
    const { d, reddit, jobs, kv, setNow, getNow } = setup();
    const slow = reddit.getNewPosts.bind(reddit);
    let first = true;
    reddit.getNewPosts = async (sub, limit) => {
      if (first) setNow(getNow() + 25_000); // over the stage budget → defer → self-enqueue
      first = false;
      return slow(sub, limit);
    };
    let failOnce = true;
    d.jobs = {
      enqueueCatchup: async (runAt, data) => {
        if (failOnce) {
          failOnce = false;
          throw new Error("injected scheduler failure");
        }
        jobs.push({ runAt, data });
      },
    };
    await expect(runClose(d, { source: "install" })).rejects.toThrow("injected scheduler failure");
    expect(jobs).toHaveLength(1); // the finally block's retry was not swallowed by the key the failed try had taken
    expect(await kv.get(K.closing(0))).toBeFalsy();
  });

  it("a concurrent run that finds the mutex held returns busy (catch-up re-enqueues itself)", async () => {
    const { d, kv, jobs } = setup();
    await kv.set(K.closing(0), "1");
    expect((await runClose(d, { source: "catchup", attempt: 0 })).action).toBe("busy");
    expect(jobs).toHaveLength(1);
  });

  it("deleted story post falls back at read time", async () => {
    const { d, kv } = setup();
    await runClose(d, { source: "install" });
    const ed = await readEdition(kv);
    expect(ed.meta!.story).toBeDefined();
    await kv.hSet(K.deleted, { [ed.meta!.story!.postId]: "1" });
    expect((await readEdition(kv)).meta!.story).toBeUndefined();
  });

  it("settings parse: max 3 source subs, r/ prefix stripped, junk dropped", () => {
    const s = parseSettings({ sourceSubs: "r/Cooking, houseplants ,bad name!,a,b4,c5", modWords: "Gerald, x" });
    expect(s.sourceSubs).toEqual(["Cooking", "houseplants", "b4"]);
    expect([...s.modWords]).toEqual(["gerald", "x"]);
  });
});

describe("daily close — failure injection and wiring", () => {
  const STAGES = ["crowned", "harvested", "posted", "flaired", "userFlaired", "desk", "reported"];

  for (const failAt of [...STAGES, "rolled:current"]) {
    it(`throw while writing '${failAt}' → resumed run: one post, ed:current = 2 once, win counted once, rolled`, async () => {
      const { d, kv, reddit, setNow } = setup();
      await runClose(d, { source: "install" });
      await file(kv, 1, "h1", { text: "SOURDOUGH ACHIEVES SENTIENCE", user: "crumbqueen", scoop: 3 }, 30_000);
      setNow(nextCloseAt(NOW) + 1000);
      let armed = true;
      // intercept: fail the hSet that commits stage `failAt`, or (rolled:current) the rolled field AFTER ed:current was set
      const origHSet = kv.hSet.bind(kv);
      kv.hSet = async (key, fv) => {
        if (armed && key === K.close(1)) {
          const hit = failAt === "rolled:current" ? "rolled" in fv : failAt in fv;
          if (hit) {
            armed = false;
            throw new Error(`injected at ${failAt}`);
          }
        }
        return origHSet(key, fv);
      };
      const first = await runClose(d, { source: "cron" }).catch((e: Error) => e);
      kv.hSet = origHSet;
      const isAncillary = ["flaired", "userFlaired", "desk", "reported"].includes(failAt);
      if (!isAncillary) expect(first).toBeInstanceOf(Error);
      const second = await runClose(d, { source: "catchup" });
      // after ed:current advanced, the next run correctly sees edition 2 as not due
      expect(["rolled", "not-due"]).toContain(second.action);
      if (failAt !== "rolled:current" && !isAncillary) expect(second.action).toBe("rolled");
      expect(reddit.submitted).toHaveLength(2);
      expect(await kv.get(K.current)).toBe("2");
      expect(await kv.hGet(K.user("crumbqueen"), "wins")).toBe("1");
      expect((await kv.hGetAll(K.meta(2))).postId).toBe(reddit.submitted[1]!.id);
      // whatever was left unwritten is harmless: edition 2 still closes normally the next day
      reddit.posts = reddit.posts.filter((p) => p.id !== "t3_p10"); // the fixture's planted "Clippings No. 3" post would be adopted
      setNow(nextCloseAt(nextCloseAt(NOW) + 1000) + 1000);
      expect((await runClose(d, { source: "cron" })).action).toBe("rolled");
      expect(reddit.submitted).toHaveLength(3);
    });
  }

  it("a failed ancillary stage is retried once on a resumed run (failed: → done)", async () => {
    const { d, kv, reddit } = setup();
    reddit.fail.add("submitComment"); // desk fails
    const origSet = kv.set.bind(kv);
    let armed = true;
    kv.set = async (key, value, opts) => {
      if (armed && key === K.current) {
        armed = false;
        throw new Error("injected critical failure at the roll");
      }
      return origSet(key, value, opts);
    };
    await expect(runClose(d, { source: "install" })).rejects.toThrow();
    expect((await kv.hGetAll(K.close(0))).desk).toMatch(/^failed:/);
    kv.set = origSet;
    reddit.fail.clear();
    expect((await runClose(d, { source: "catchup" })).action).toBe("rolled");
    const prog = await kv.hGetAll(K.close(0));
    expect(prog.desk).toBe("1");
    expect(prog.deskId).toMatch(/^t1_/);
    expect(reddit.submitted).toHaveLength(1);
  });

  it("a desk that failed on its day is created at the close so the report lands", async () => {
    const { d, kv, reddit, setNow } = setup();
    reddit.fail.add("submitComment");
    await runClose(d, { source: "install" });
    reddit.fail.clear();
    await file(kv, 1, "h1", { text: "GRAVY BRICK", user: "c", scoop: 1 }, 10_000);
    setNow(nextCloseAt(NOW) + 1000);
    await runClose(d, { source: "cron" });
    const post1 = reddit.submitted[0]!.id;
    const desk1 = reddit.appComments.find((c) => c.parent === post1)!;
    expect(desk1.body).toMatch(/No\. 1 closed: 1\. “GRAVY BRICK”/);
  });

  it("harvest:last does not move when a run harvests but does not roll", async () => {
    const { d, kv, reddit } = setup();
    reddit.fail.add("submitCustomPost");
    await expect(runClose(d, { source: "install" })).rejects.toThrow();
    expect((await kv.hGetAll(K.close(0))).harvested).toBe("1");
    expect(await kv.get(K.harvestLast)).toBeUndefined();
  });

  it("a spiked line is never crowned; a held line never appears in the close report", async () => {
    const { d, kv, reddit, setNow } = setup();
    await runClose(d, { source: "install" });
    await file(kv, 1, "spk", { text: "LOBSTER BANJO", user: "a", scoop: 5 }, 99_000);
    await file(kv, 1, "bad", { text: "YOU ARE DEAD", user: "b", scoop: 4 }, 90_000);
    await file(kv, 1, "ok", { text: "GRAVY BRICK", user: "c", scoop: 1 }, 10_000);
    await kv.hSet(K.spiked(1), { spk: "1" });
    setNow(nextCloseAt(NOW) + 1000);
    await runClose(d, { source: "cron" });
    expect(reddit.submitted[1]!.title).toContain("GRAVY BRICK");
    const desk = reddit.appComments[0]!.body;
    expect(desk).not.toContain("YOU ARE DEAD");
    expect(desk).not.toContain("LOBSTER BANJO");
  });

  it("userFlaired and reported throwing never block the roll", async () => {
    const { d, kv, reddit, setNow } = setup();
    await runClose(d, { source: "install" });
    await file(kv, 1, "h1", { text: "GRAVY BRICK", user: "c", scoop: 1 }, 10_000);
    reddit.fail.add("editComment");
    const origWatch = kv.watch.bind(kv);
    kv.watch = async () => {
      throw new Error("injected watch failure");
    };
    setNow(nextCloseAt(NOW) + 1000);
    const r = await runClose(d, { source: "cron" });
    kv.watch = origWatch;
    expect(r.action).toBe("rolled");
    const prog = await kv.hGetAll(K.close(1));
    expect(prog.userFlaired).toMatch(/^failed:/);
    expect(prog.reported).toMatch(/^failed:/);
  });

  it("words:recent keeps a word out for 3 editions, newWords counts against yesterday, harvest:last moves only at the roll", async () => {
    const { d, kv, setNow } = setup();
    await runClose(d, { source: "install" });
    const t1 = (await readEdition(kv)).tiles.filter((t) => !t.glue && !t.house).map((t) => t.text);
    const recent = await kv.zRange(K.recent, 0, -1);
    expect(recent.length).toBe(t1.length);
    expect(new Set(recent.map((r) => r.score))).toEqual(new Set([1]));
    expect(Number(await kv.get(K.harvestLast))).toBe(NOW);
    setNow(nextCloseAt(NOW) + 1000);
    await runClose(d, { source: "cron" });
    const ed2 = await readEdition(kv);
    const t2 = ed2.tiles.filter((t) => !t.glue && !t.house).map((t) => t.text);
    // the fixture is small, so freshness relaxes before HOUSE; whatever repeats is not counted as new
    expect(ed2.meta!.newWords).toBe(t2.filter((w) => !t1.includes(w)).length);
    // nothing new since the last harvest → the F1 ladder widens to the 7-day window
    expect((await kv.hGetAll(K.meta(2))).ladder).toContain("widen-7d");
    // three more closes: words last cut before the freshness window are trimmed from the set at the next harvest
    await kv.zAdd(K.recent, { member: "zz-aged-word", score: 1 }); // never re-cut, so only the trim can remove it
    for (let i = 0; i < 3; i++) {
      const n = Number(await kv.get(K.current));
      setNow(Number(await kv.hGet(K.meta(n), "closesAt")) + 1000);
      expect((await runClose(d, { source: "cron" })).action).toBe("rolled");
    }
    const cur = Number(await kv.get(K.current));
    const scores = (await kv.zRange(K.recent, 0, -1)).map((r) => r.score);
    expect(Math.min(...scores)).toBeGreaterThan(cur - 1 - 3); // nothing older than the window survives a harvest
    expect((await kv.zRange(K.recent, 0, -1)).some((r) => r.member === "zz-aged-word")).toBe(false);
  });

  it("F1 ladder: a thin home sub widens to 7 days, reads source subs (posts only), then tops up with HOUSE", async () => {
    const { d, kv, reddit } = setup();
    reddit.posts = reddit.posts.slice(0, 1);
    reddit.comments = [];
    const extraPost = { ...structuredClone(POSTS[1]!), id: "t3_src1", title: "Banjo lobster walrus", body: "The walrus played banjo for the lobster parade." };
    const orig = reddit.getNewPosts.bind(reddit);
    reddit.getNewPosts = async (sub, limit) => (sub === "Cooking" ? [extraPost] : orig(sub, limit));
    d.settings = async () => parseSettings({ sourceSubs: "Cooking, broken_sub" });
    const origGet = reddit.getNewPosts;
    reddit.getNewPosts = async (sub, limit) => {
      if (sub === "broken_sub") throw new Error("403");
      return origGet(sub, limit);
    };
    await runClose(d, { source: "install" });
    const meta = await kv.hGetAll(K.meta(1));
    expect(meta.ladder).toContain("source:Cooking");
    expect(meta.ladder).toContain("source-failed:broken_sub");
    expect(meta.ladder).toMatch(/house:\d+/);
    expect(Number(meta.houseCount)).toBeGreaterThan(0);
    expect(JSON.parse(meta.srcSubs!)).toHaveProperty("Cooking");
    expect(reddit.calls.filter((c) => c === "getComments").length).toBe(1); // home post only; source subs crawl no comments
  });

  it("catch-up deferrals carry attempt+1 and stop at 10 (never swallowed by a dedupe key)", async () => {
    const { d, jobs, reddit, setNow, getNow } = setup();
    const slow = reddit.getNewPosts.bind(reddit);
    reddit.getNewPosts = async (sub, limit) => {
      setNow(getNow() + 25_000);
      return slow(sub, limit);
    };
    reddit.fail.add("submitCustomPost");
    await runClose(d, { source: "catchup", attempt: 3 }); // defers after the slow harvest
    expect(jobs.at(-1)!.data).toEqual({ n: 0, attempt: 4 });
    await expect(runClose(d, { source: "catchup", attempt: 4 })).rejects.toThrow(); // harvest done; publish throws
    expect(jobs.at(-1)!.data).toEqual({ n: 0, attempt: 5 });
    const before = jobs.length;
    await expect(runClose(d, { source: "catchup", attempt: 10 })).rejects.toThrow();
    expect(jobs.length).toBe(before);
  });
});

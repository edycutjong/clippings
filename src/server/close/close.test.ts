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

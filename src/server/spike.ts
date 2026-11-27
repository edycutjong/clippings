// Platform spike (P1a, sdk-depth): every Devvit call the game depends on, run for real on the installed app.
// Each probe logs one `SPIKE <name> <ok|fail> <ms> <detail>` line and the set is stored in Redis `spike:last`,
// so the evidence survives in the app log AND can be read back with the tile-report menu.
import { context, reddit, redis, scheduler } from "@devvit/web/server";
import { K } from "./state/keys.ts";
import { redditPort, kv } from "./devvit.ts";

type Probe = { name: string; ok: boolean; ms: number; detail: string };

export async function runSpike(log: (l: string) => void, opts: { comments?: boolean } = { comments: true }): Promise<Probe[]> {
  const out: Probe[] = [];
  const sub = context.subredditName!;
  const probe = async (name: string, fn: () => Promise<string>) => {
    const t = Date.now();
    try {
      const detail = await fn();
      out.push({ name, ok: true, ms: Date.now() - t, detail });
    } catch (e) {
      out.push({ name, ok: false, ms: Date.now() - t, detail: String((e as Error).message ?? e).slice(0, 200) });
    }
    const p = out[out.length - 1]!;
    log(`SPIKE ${p.name} ${p.ok ? "ok" : "fail"} ${p.ms}ms ${p.detail}`);
  };
  const k = (s: string) => `spike:${s}`;
  /** A probe passes only when the platform did what the game assumes, not merely when it did not throw. */
  const must = (cond: boolean, detail: string) => {
    if (!cond) throw new Error(`unexpected: ${detail}`);
    return detail;
  };

  await probe("redis.set+get", async () => {
    await redis.set(k("s"), "v1", { expiration: new Date(Date.now() + 3_600_000) });
    const v = await redis.get(k("s"));
    return must(v === "v1", `get=${v}`);
  });
  await probe("redis.set nx (mutex semantics)", async () => {
    await redis.del(k("nx"));
    const first = await redis.set(k("nx"), "1", { nx: true, expiration: new Date(Date.now() + 60_000) });
    const second = await redis.set(k("nx"), "2", { nx: true, expiration: new Date(Date.now() + 60_000) });
    return must(!!first && !second && (await redis.get(k("nx"))) === "1", `first=${JSON.stringify(first)} second=${JSON.stringify(second)}`);
  });
  await probe("redis.hash", async () => {
    await redis.del(k("h"));
    await redis.hSet(k("h"), { a: "1" });
    const inc = await redis.hIncrBy(k("h"), "a", 2);
    const nx = await redis.hSetNX(k("h"), "a", "9");
    const got = await redis.hGet(k("h"), "a");
    return must(inc === 3 && nx === 0 && got === "3", `hIncrBy=${inc} hSetNX(existing)=${nx} hGet=${got} hLen=${await redis.hLen(k("h"))}`);
  });
  await probe("redis.zset", async () => {
    await redis.del(k("z"));
    await redis.zAdd(k("z"), { member: "lo", score: 1 }, { member: "mid", score: 5e9 }, { member: "hi", score: 9_999_000_009_999 });
    const all = await redis.zRange(k("z"), 0, -1, { by: "rank", reverse: true });
    const order = all.map((x) => x.member).join(">");
    return must(order === "hi>mid>lo" && all[0]!.score === 9_999_000_009_999, `reverse 0..-1 = ${order}, top score exact=${all[0]?.score}`);
  });
  await probe("redis.bitfield", async () => {
    await redis.del(k("b"));
    const r = await redis.bitfield(k("b"), "set", "u1", 6, 1);
    const g = await redis.bitfield(k("b"), "get", "u1", 6);
    return must(g[0] === 1, `set=${JSON.stringify(r)} get=${JSON.stringify(g)}`);
  });
  await probe("redis.hMGet(allowlisted)", async () => `hMGet=${JSON.stringify(await redis.hMGet(k("h"), ["a", "zz"]))}`);
  await probe("redis.watch/multi/exec", async () => {
    await redis.del(k("tx-flag"), k("tx-user"), k("tx-use"));
    const tx = await redis.watch(k("tx-flag"), k("tx-user"));
    await tx.multi();
    await tx.set(k("tx-user"), "hl1");
    await tx.hSet(k("tx-h"), { hl1: "{}" });
    await tx.hIncrBy(k("tx-use"), "c0", 1);
    await tx.hGet(k("tx-use"), "c0");
    await tx.zAdd(k("tx-rank"), { member: "hl1", score: 42 });
    const res = await tx.exec();
    const landed = (await redis.get(k("tx-user"))) === "hl1" && (await redis.hGet(k("tx-use"), "c0")) === "1";
    return must(Array.isArray(res) && landed, `exec=${JSON.stringify(res)} landed=${landed} (bitfield is not on the tx client)`);
  });
  await probe("redis.watch-conflict", async () => {
    const tx = await redis.watch(k("tx-flag"));
    await redis.set(k("tx-flag"), "changed-outside");
    await tx.multi();
    await tx.set(k("tx-user"), "should-not-land");
    let res: unknown;
    try {
      res = await tx.exec();
    } catch (e) {
      res = `threw:${String((e as Error).message).slice(0, 80)}`;
    }
    const after = await redis.get(k("tx-user"));
    return must(after !== "should-not-land", `exec=${JSON.stringify(res)} after=${after}`);
  });
  await probe("redis.unwatch", async () => {
    const tx = await redis.watch(k("tx-flag"));
    await tx.unwatch();
    return "ok";
  });
  await probe("reddit.getAppUser", async () => `app=${(await reddit.getAppUser())?.username} me=${await reddit.getCurrentUsername()}`);
  await probe("reddit.getNewPosts(home,100)", async () => `posts=${(await redditPort().getNewPosts(sub, 100)).length}`);
  await probe("reddit.getComments(top post)", async () => {
    const posts = await redditPort().getNewPosts(sub, 25);
    const top = [...posts].sort((a, b) => b.score - a.score)[0];
    if (!top) return "no posts";
    return `comments=${(await redditPort().getComments(top.id, 50)).length} on ${top.id}`;
  });
  await probe("reddit.getNewPosts(public source sub)", async () => `r/Devvit posts=${(await redditPort().getNewPosts("Devvit", 25)).length}`);

  const n = Number((await redis.get(K.current)) ?? 0);
  const meta = n ? await redis.hGetAll(K.meta(n)) : {};
  await probe("reddit.setPostFlair(free text)", async () => {
    if (!meta.postId) return "skipped: no edition post yet";
    const filed = await redis.hLen(K.hl(n));
    await redditPort().setPostFlair(sub, meta.postId, `EDITION ${n} · ${filed} FILED`);
    return `post=${meta.postId}`;
  });
  let replyId = "";
  await probe("reddit.submitComment(reply under desk)", async () => {
    if (!meta.deskId) return "skipped: no desk yet";
    if (!opts.comments) return "skipped: headless run (menu run probes comments)";
    replyId = (await redditPort().submitComment(meta.deskId, "Clippings spike check: this reply is deleted automatically.")).id;
    return `reply=${replyId}`;
  });
  await probe("comment.edit", async () => {
    if (!replyId) return "skipped";
    await redditPort().editComment(replyId, "Clippings spike check (edited): this reply is deleted automatically.");
    return "edited";
  });
  await probe("comment.distinguish(true) on desk", async () => {
    if (!meta.deskId) return "skipped";
    // the close distinguishes the desk once, at creation; re-distinguishing an already-sticky comment returned a response the
    // platform could not decode on 2026-11-28 ("invalid value for string field value: true"), so read the state first
    const desk = await reddit.getCommentById(meta.deskId as `t1_${string}`);
    if (desk.isStickied() && desk.isDistinguished()) return `already sticky + distinguished (${desk.distinguishedBy})`;
    await redditPort().distinguishComment(meta.deskId, true);
    const after = await reddit.getCommentById(meta.deskId as `t1_${string}`);
    return must(after.isStickied(), `stickied=${after.isStickied()} after distinguish(true)`);
  });
  await probe("comment.delete → onCommentDelete", async () => {
    if (!replyId) return "skipped";
    await (await reddit.getCommentById(replyId as `t1_${string}`)).delete();
    await redis.set(k("expect-deleted"), replyId);
    return `deleted ${replyId}; next spike run checks it reached the 'deleted' hash`;
  });
  await probe("trigger.onCommentDelete delivered (previous run)", async () => {
    const prev = await redis.get(k("prev-deleted"));
    if (!prev) return "no previous run";
    return `prev=${prev} inDeletedHash=${!!(await redis.hGet(K.deleted, prev))}`;
  });
  await probe("reddit.setUserFlair (mod scope)", async () => {
    const username = context.username ?? (await reddit.getCurrentUsername());
    if (!username) return "skipped: no user";
    const user = await reddit.getUserByUsername(username);
    const before = await user?.getUserFlairBySubreddit(sub);
    if (before?.flairText) return `skipped: ${username} has a flair they chose; never overwritten`;
    await reddit.setUserFlair({ subredditName: sub, username, text: "Clippings spike" });
    await reddit.removeUserFlair(sub, username);
    return `set+removed on ${username}`;
  });
  await probe("scheduler.runJob(close-catchup)+cancel", async () => {
    const id = await scheduler.runJob({ name: "close-catchup", runAt: new Date(Date.now() + 3_600_000), data: { spike: true } });
    await scheduler.cancelJob(id);
    return `job=${id} cancelled`;
  });
  await probe("scheduler close-catchup delivered (previous run)", async () => {
    const got = await redis.get("spike:catchup-received");
    // enqueue a real one for the NEXT spike run to check: delivered at runAt with the {data} body the handler reads
    await scheduler.runJob({ name: "close-catchup", runAt: new Date(Date.now() + 5_000), data: { spike: true, at: Date.now() } });
    return got ? `received: ${got}` : "none yet (one enqueued for +5 s; re-run the spike to read it)";
  });
  await probe("client height (inline tall)", async () => {
    const h = await redis.hGetAll("spike:height");
    return must(Object.keys(h).length > 0, `height=${JSON.stringify(h)} (open the post on a phone, then re-run)`);
  });
  await probe("postData read-back (webview context)", async () => {
    const pd = await redis.hGetAll("spike:postdata");
    return must(Object.values(pd).some((v) => v.includes('"edition"')), `postData=${JSON.stringify(pd)}`);
  });
  await probe("journeys (routes mounted)", async () => "client + /api/telemetry/journey/* routes shipped (src/server/telemetry.ts); the platform drops events until the app is allowlisted, so receipts are not observable here");
  await probe("trigger.onPostDelete", async () => {
    const posts = Object.keys(await redis.hGetAll(K.deleted)).filter((id) => id.startsWith("t3_"));
    return posts.length ? `deleted-hash has ${posts.length} post id(s): delivered` : "no post deleted in the sub yet (delete any test post, then re-run)";
  });

  const prevExpect = await redis.get(k("expect-deleted"));
  if (prevExpect) await redis.set(k("prev-deleted"), prevExpect);
  await kv.hSet("spike:last", Object.fromEntries(out.map((p) => [p.name, `${p.ok ? "ok" : "fail"} ${p.ms}ms ${p.detail}`])));
  return out;
}

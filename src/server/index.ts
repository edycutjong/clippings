import { Hono } from "hono";
import type { Context as HonoContext } from "hono";
import { getRequestListener } from "@hono/node-server";
import { context, createServer, getServerPort, reddit } from "@devvit/web/server";
import { closeDeps, kv, readSettings, redditPort } from "./devvit.ts";
import { readEdition, runClose } from "./close/dailyClose.ts";
import { K } from "./state/keys.ts";
import { creditLine, cutTray, pickStory } from "./tiles/cut.ts";
import { harvest, EDITION_MARKER, WIDEN_MS } from "./tiles/harvest.ts";
import { runSpike } from "./spike.ts";
import type { EditionView } from "../shared/types.ts";

const app = new Hono();
const log = (line: string) => console.log(line);
const toast = (c: HonoContext, text: string, appearance: "success" | "neutral" = "neutral") => c.json({ showToast: { text, appearance } });

// ---------- webview API ----------
app.get("/api/edition", async (c) => {
  const ed = await readEdition(kv);
  // a visitor after closesAt while the edition has not rolled enqueues ONE catch-up close (deduped per edition)
  if (ed.meta?.closesAt && Date.now() > ed.meta.closesAt && !ed.paused) {
    const n = ed.meta.n;
    if (await kv.set(K.catchup(n), "1", { nx: true, expiration: new Date(Date.now() + 600_000) })) {
      await closeDeps(log).jobs.enqueueCatchup(new Date(Date.now() + 1_000), { n, attempt: 0 });
    }
  }
  const username = context.username ?? null;
  const view: EditionView = {
    edition: ed.meta,
    tiles: ed.tiles,
    teaser: ed.teaser,
    credit: ed.meta ? creditLine(ed.meta) : "",
    paused: ed.paused,
    now: Date.now(),
    user: username ? { name: username } : null,
  };
  return c.json(view);
});

app.post("/api/height", async (c) => {
  // P1a spike: the real pixel height of the inline `tall` webview, reported by the client (no user data)
  const body = (await c.req.json().catch(() => ({}))) as { h?: number; w?: number; mode?: string };
  const mode = body.mode === "expanded" ? "expanded" : "inline";
  if (typeof body.h === "number" && typeof body.w === "number" && body.w > 0 && body.w < 4000 && body.h > 0 && body.h < 4000) {
    await kv.hSet("spike:height", { [`${mode}:${Math.round(body.w)}`]: String(Math.round(body.h)) });
    // postData read-back: the custom post's postData as the webview context sees it (shape only)
    if (context.postData !== undefined && context.postData !== null) {
      await kv.hSet("spike:postdata", { [mode]: JSON.stringify(context.postData).slice(0, 200) });
    }
  }
  return c.json({ ok: true });
});

// ---------- scheduler ----------
async function close(source: string, extra: { force?: boolean; attempt?: number } = {}) {
  const r = await runClose(closeDeps(log), { source, ...extra });
  log(`CLOSE ${source} ${JSON.stringify(r)}`);
  return r;
}

app.post("/internal/scheduler/daily-close", async (c) => {
  await close("cron");
  return c.json({ status: "ok" });
});
app.post("/internal/scheduler/close-catchup", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { data?: { attempt?: number; spike?: boolean } };
  if (body.data?.spike) {
    await kv.set("spike:catchup-received", JSON.stringify({ body: body.data, at: Date.now() }).slice(0, 200));
    return c.json({ status: "ok" });
  }
  await close("catchup", { attempt: body.data?.attempt ?? 0 });
  return c.json({ status: "ok" });
});

// ---------- triggers ----------
app.post("/internal/triggers/app-install", async (c) => {
  await close("install");
  // headless evidence: the platform spike runs once on install (no throwaway comments) and logs SPIKE lines for `devvit logs`
  await runSpike(log, { comments: false }).catch((e) => log(`SPIKE install-run failed: ${String(e)}`));
  return c.json({ status: "ok" });
});
app.post("/internal/triggers/app-upgrade", async (c) => {
  // headless re-check on every upgrade: today's post still exists (idempotent, never closes early), the spike re-reads what the
  // previous run left (close-catchup delivery, webview height/postData, delete triggers), and the tray yield is logged
  await close("upgrade").catch((e) => log(`CLOSE upgrade failed: ${String(e)}`));
  await runSpike(log, { comments: false }).catch((e) => log(`SPIKE upgrade-run failed: ${String(e)}`));
  await tileReport().catch((e) => log(`TILE-REPORT upgrade-run failed: ${String(e)}`));
  // the first configured source sub, else r/Devvit (the spike's public source sub): the live A2 bar on real community text
  const probe = (await readSettings()).sourceSubs[0] ?? "Devvit";
  await tileReport(probe).catch((e) => log(`TILE-REPORT probe r/${probe} failed: ${String(e)}`));
  return c.json({ status: "ok" });
});
app.post("/internal/triggers/post-delete", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { postId?: string };
  if (b.postId) await kv.hSet(K.deleted, { [b.postId.startsWith("t3_") ? b.postId : `t3_${b.postId}`]: String(Date.now()) });
  return c.json({ status: "ok" });
});
app.post("/internal/triggers/comment-delete", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { commentId?: string };
  if (b.commentId) await kv.hSet(K.deleted, { [b.commentId.startsWith("t1_") ? b.commentId : `t1_${b.commentId}`]: String(Date.now()) });
  return c.json({ status: "ok" });
});

// ---------- moderator menu ----------
app.post("/internal/menu/open-today", async (c) => {
  const n = Number((await kv.get(K.current)) ?? 0);
  // never closes early: with an edition open and not yet due this only re-checks that today's post exists
  const r = await close("menu");
  if (r.action === "rolled") return toast(c, `No. ${r.opened} is open${r.winner ? ` · “${r.winner.text}” titles it` : ""}`, "success");
  if (r.action === "not-due") return toast(c, `No. ${n} is open; it closes at 13:00 UTC`);
  if (r.action === "paused") return toast(c, "The presses are paused — resume first");
  return toast(c, `Close: ${r.action}`);
});

app.post("/internal/menu/pause", async (c) => {
  if (await kv.get(K.paused)) {
    await kv.del(K.paused);
    return toast(c, "Presses resumed: the next close runs on schedule", "success");
  }
  await kv.set(K.paused, String(Date.now()));
  return toast(c, "Presses paused: today's edition stays open", "success");
});

// the binding A2 evidence: the live sub's real text through the shipped selector, counts only
async function tileReport(probeSub?: string) {
  // probeSub: run the same shipped selector on another public sub, read live through the Devvit API (measurement only —
  // it never touches the edition); logged and stored under its own key so it can't be mistaken for the home sub
  const sub = probeSub ?? context.subredditName!;
  const now = Date.now();
  const r = redditPort();
  const s = await readSettings();
  const deleted = new Set(Object.keys(await kv.hGetAll(K.deleted)));
  const h = await harvest(r, { sub, since: now - 86_400_000, now, appUser: await r.appUsername(), deleted });
  const h7 = await harvest(r, { sub, since: now - WIDEN_MS, now, appUser: await r.appUsername(), deleted });
  const report = (items: typeof h.items, label: string) => {
    const story = pickStory(items, sub, 0, (t) => EDITION_MARKER.test(t), s.modWords);
    const cut = cutTray({ items, subreddit: sub, edition: 0, modWords: s.modWords, story });
    const line = {
      sub: probeSub ? `probe r/${sub} (not the home sub)` : `home r/${sub}`, window: label, postsRead: h.postsRead, items: cut.stats.items, posts: cut.stats.posts, comments: cut.stats.comments,
      tokens: cut.stats.tokens, blocked: cut.stats.blocked, usableWords: cut.stats.usableWords, usableAfterCap: cut.stats.usableAfterCap,
      flavorWords: cut.stats.flavorWords, tilesCut: cut.words.length, houseTiles: cut.houseCount, srcItems: cut.srcItems,
      srcPosts: cut.srcPosts, srcAuthors: cut.srcAuthors, story: cut.story ? `yes (${cut.story.cutWords} words in tray)` : "no",
      a2Bar: cut.srcItems >= 10 && cut.stats.usableAfterCap >= 30 ? "PASS" : "MISS",
    };
    log(`TILE-REPORT ${JSON.stringify(line)}`);
    return line;
  };
  const day = report(h.items, "24h");
  const week = report(h7.items, "7d");
  await kv.hSet(probeSub ? `tile-report:probe:${probeSub}` : "tile-report:last", { at: String(now), day: JSON.stringify(day), week: JSON.stringify(week) });
  return { day, week };
}

app.post("/internal/menu/tile-report", async (c) => {
  const { day } = await tileReport();
  return toast(c, `24h: ${day.srcItems} items · ${day.usableAfterCap} usable words · bar ${day.a2Bar} (full line in the app log)`, day.a2Bar === "PASS" ? "success" : "neutral");
});

app.post("/internal/menu/spike", async (c) => {
  const probes = await runSpike(log);
  const fails = probes.filter((p) => !p.ok).map((p) => p.name);
  return toast(c, `Spike: ${probes.length - fails.length}/${probes.length} ok${fails.length ? ` · fail: ${fails.join(", ").slice(0, 120)}` : ""}`, fails.length ? "neutral" : "success");
});

app.get("/api/whoami", async (c) => c.json({ user: context.username ?? (await reddit.getCurrentUsername()) ?? null }));

// ---------- server ----------
const server = createServer(getRequestListener(app.fetch));
server.on("error", (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());

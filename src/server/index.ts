import { Hono } from "hono";
import type { Context as HonoContext } from "hono";
import { getRequestListener } from "@hono/node-server";
import { context, createServer, getServerPort, reddit } from "@devvit/web/server";
import { closeDeps, kv, playDeps, readSettings, redditPort } from "./devvit.ts";
import { archive, castVote, editionView, fileHeadline, issuePairs, shareLine, spikeHeadline, spikeOptions, type Reply } from "./play/play.ts";
import { readEdition, runClose, sourceSubItems } from "./close/dailyClose.ts";
import { K } from "./state/keys.ts";
import { creditLine, cutTray, pickStory } from "./tiles/cut.ts";
import { harvest, EDITION_MARKER, WIDEN_MS } from "./tiles/harvest.ts";
import { runSpike } from "./spike.ts";
import { runLoopProbe } from "./probe.ts";
import { mountTelemetry } from "./telemetry.ts";

const app = new Hono();
// any uncaught route error answers JSON the webview understands (code "jammed"), never Hono's plain-text 500
app.onError((e, c) => {
  log(`ROUTE ${c.req.method} ${c.req.path} failed: ${String((e as Error).stack ?? e).slice(0, 300)}`);
  return c.json({ error: "The press jammed — try again", code: "jammed" }, 500);
});
const log = (line: string) => console.log(line);
mountTelemetry(app, log);
const toast = (c: HonoContext, text: string, appearance: "success" | "neutral" = "neutral") => c.json({ showToast: { text, appearance } });

// ---------- webview API ----------
const reply = <T>(c: HonoContext, r: Reply<T>) => c.json(r.body as object, r.status);
const username = () => context.username ?? null;
const postEdition = () => {
  const e = Number((context.postData as { edition?: unknown } | undefined)?.edition);
  return Number.isInteger(e) && e > 0 ? e : null;
};

app.get("/api/edition", async (c) => {
  const d = await playDeps(log);
  const ed = await readEdition(kv);
  // a visitor after closesAt while the edition has not rolled enqueues ONE catch-up close (deduped per edition).
  // Best-effort: a scheduler error is logged and never blanks the front page.
  if (ed.meta?.closesAt && Date.now() > ed.meta.closesAt && !ed.paused) {
    const n = ed.meta.n;
    try {
      if (await kv.set(K.catchup(n), "1", { nx: true, expiration: new Date(Date.now() + 600_000) })) {
        try {
          await closeDeps(log).jobs.enqueueCatchup(new Date(Date.now() + 1_000), { n, attempt: 0 });
        } catch (e) {
          await kv.del(K.catchup(n)).catch(() => {}); // the next visitor retries instead of waiting out the 10-minute key
          throw e;
        }
      }
    } catch (e) {
      log(`CATCHUP enqueue from a visit failed (page served anyway): ${String(e)}`);
    }
  }
  return c.json(await editionView(d, username(), postEdition(), ed));
});

app.post("/api/file", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { tileIds?: unknown; edition?: unknown };
  try {
    // the edition the player composed in is required: tile ids repeat every day, so a tray from yesterday must never file today
    return reply(c, await fileHeadline(await playDeps(log), username(), body.tileIds, body.edition ?? null));
  } catch (e) {
    log(`FILE failed (any filing that reached exec is kept; a retry lands on 409 + the result card): ${String(e)}`);
    return c.json({ error: "The press jammed — your tiles are kept, try again", code: "jammed" }, 500);
  }
});

app.get("/api/pairs", async (c) => {
  const want = Math.max(1, Math.min(3, Number(c.req.query("n") ?? 3) || 3));
  return reply(c, await issuePairs(await playDeps(log), username(), want));
});

app.post("/api/vote", async (c) => reply(c, await castVote(await playDeps(log), username(), await c.req.json().catch(() => ({})))));

app.post("/api/share", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { edition?: unknown };
  return reply(c, await shareLine(await playDeps(log), username(), body.edition));
});

app.get("/api/archive", async (c) => c.json(await archive(await playDeps(log), Number(c.req.query("cursor") ?? 0) || 0)));

app.post("/api/height", async (c) => {
  // P1a spike: the real pixel height of the inline `tall` webview, reported by the client (no user data)
  const body = (await c.req.json().catch(() => ({}))) as { h?: number; w?: number; mode?: string };
  const mode = body.mode === "expanded" ? "expanded" : "inline";
  // developer probe: written only in playtest subs, never in a sub players or judges use
  if (isDevSub() && typeof body.h === "number" && typeof body.w === "number" && body.w > 0 && body.w < 4000 && body.h > 0 && body.h < 4000) {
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
  await close("install").catch((e) => log(`CLOSE install failed (the mod menu "open today's edition now" retries): ${String(e)}`));
  // headless evidence: the platform spike runs once on install (no throwaway comments) and logs SPIKE lines for `devvit logs`
  if (isDevSub()) await runSpike(log, { comments: false }).catch((e) => log(`SPIKE install-run failed: ${String(e)}`));
  return c.json({ status: "ok" });
});
app.post("/internal/triggers/app-upgrade", async (c) => {
  // every upgrade: an overdue close runs (idempotent, never closes early; an edition not yet due is left alone) and the tray yield is logged (read-only).
  // Dev subs only: the platform spike (it touches flair and enqueues jobs) and the thin-day ladder simulation.
  await close("upgrade").catch((e) => log(`CLOSE upgrade failed: ${String(e)}`));
  await tileReport().catch((e) => log(`TILE-REPORT upgrade-run failed: ${String(e)}`));
  if (isDevSub()) {
    await runSpike(log, { comments: false }).catch((e) => log(`SPIKE upgrade-run failed: ${String(e)}`));
    // the first configured source sub, else r/Devvit (the spike's public source sub)
    const src = (await readSettings()).sourceSubs[0] ?? "Devvit";
    await ladderReport(src).catch((e) => log(`TILE-REPORT ladder r/${src} failed: ${String(e)}`));
    // the full daily loop on real Devvit Redis under a throwaway prefix (no posts, no comments, no fake users in the edition)
    await runLoopProbe(kv, redditPort(), context.subredditName!, log).catch((e) => log(`LOOP-PROBE failed: ${String(e)}`));
  }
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
  // never closes early: with an edition open and not yet due it changes nothing and says when the edition closes
  let r: Awaited<ReturnType<typeof close>>;
  try {
    r = await close("menu");
  } catch (e) {
    // a mod gets a toast, not app.onError's JSON (the critical path already enqueued its own catch-up)
    return toast(c, `Close failed: ${String((e as Error).message ?? e).slice(0, 80)} — run this again, or the next visit / cron retries it`);
  }
  // the tray yield is in the toast, so a mod sees a HOUSE-heavy edition (a quiet sub, no source sub set) the moment it opens
  if (r.action === "rolled") {
    const yieldNote = ` · ${(r.tiles ?? 0) - (r.houseCount ?? 0)} cut from Reddit, ${r.houseCount ?? 0} HOUSE`;
    return toast(c, `No. ${r.opened} is open${yieldNote}${r.winner ? ` · “${r.winner.text}” titles it` : ""}`, "success");
  }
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

/** Playtest subs by naming convention (`*_dev`, e.g. r/semalam_market_dev): the only places the headless spike + ladder sim run. */
function isDevSub(): boolean {
  return /_dev$/i.test(context.subredditName ?? "");
}

function reportLine(label: string, cut: ReturnType<typeof cutTray>, postsRead: number) {
  return {
    window: label, postsRead, items: cut.stats.items, posts: cut.stats.posts, comments: cut.stats.comments,
    tokens: cut.stats.tokens, blocked: cut.stats.blocked, usableWords: cut.stats.usableWords, usableAfterCap: cut.stats.usableAfterCap,
    flavorWords: cut.stats.flavorWords, tilesCut: cut.words.length, houseTiles: cut.houseCount, srcItems: cut.srcItems,
    srcPosts: cut.srcPosts, srcAuthors: cut.srcAuthors, story: cut.story ? `yes (${cut.story.cutWords} words in tray)` : "no",
    a2Bar: cut.srcItems >= 10 && cut.stats.usableAfterCap >= 30 ? "PASS" : "MISS",
  };
}

// the binding A2 evidence: the live sub's real text through the shipped selector, counts only
async function tileReport() {
  const sub = context.subredditName!;
  const now = Date.now();
  const r = redditPort();
  const s = await readSettings();
  const deleted = new Set(Object.keys(await kv.hGetAll(K.deleted)));
  const appUser = await r.appUsername();
  const h = await harvest(r, { sub, since: now - 86_400_000, now, appUser, deleted });
  const h7 = await harvest(r, { sub, since: now - WIDEN_MS, now, appUser, deleted });
  const report = (items: typeof h.items, label: string, postsRead: number) => {
    const story = pickStory(items, sub, 0, (t) => EDITION_MARKER.test(t), s.modWords);
    const line = { sub: `home r/${sub}`, ...reportLine(label, cutTray({ items, subreddit: sub, edition: 0, modWords: s.modWords, story }), postsRead) };
    log(`TILE-REPORT ${JSON.stringify(line)}`);
    return line;
  };
  const day = report(h.items, "24h", h.postsRead);
  const week = report(h7.items, "7d", h7.postsRead);
  await kv.hSet("tile-report:last", { at: String(now), day: JSON.stringify(day), week: JSON.stringify(week) });
  return { day, week };
}

// what the F1 ladder would cut right now: home 7-day items + ONE source sub's posts, through the same helper the close uses.
// Measurement only: it never writes a tray, meta or credits; stored under its own key, labelled in the log line.
async function ladderReport(src: string) {
  const sub = context.subredditName!;
  const now = Date.now();
  const r = redditPort();
  const s = await readSettings();
  const deleted = new Set(Object.keys(await kv.hGetAll(K.deleted)));
  const base = { sub, now, appUser: await r.appUsername(), deleted };
  const home = await harvest(r, { ...base, since: now - WIDEN_MS });
  const items = home.items.concat(await sourceSubItems(r, { ...base, sub: src }));
  const story = pickStory(items, sub, 0, (t) => EDITION_MARKER.test(t), s.modWords);
  const cut = cutTray({ items, subreddit: sub, edition: 0, modWords: s.modWords, story });
  const configured = s.sourceSubs.includes(src);
  const { postsRead, ...rest } = reportLine("7d+source", cut, home.postsRead);
  const line = {
    sub: `ladder sim: home r/${sub} 7d + source r/${src} posts (no tray written; ${configured ? "setting saved" : "ASSUMES the source-sub setting is saved — unset, the close skips this rung"})`,
    srcSubs: cut.srcSubs, homePostsRead: postsRead, ...rest,
  };
  log(`TILE-REPORT ${JSON.stringify(line)}`);
  await kv.hSet(`tile-report:ladder:${src}`, { at: String(now), line: JSON.stringify(line) });
  return line;
}

app.post("/internal/menu/tile-report", async (c) => {
  const { day } = await tileReport();
  return toast(c, `24h: ${day.srcItems} items · ${day.usableAfterCap} usable words · bar ${day.a2Bar} (full line in the app log)`, day.a2Bar === "PASS" ? "success" : "neutral");
});

// M10 "Spike a headline": a select of today's lines → the form handler removes it from the page, pairs and crown
app.post("/internal/menu/spike-headline", async (c) => {
  const options = await spikeOptions(await playDeps(log));
  if (!options.length) return toast(c, "No headlines filed today");
  return c.json({
    showForm: {
      name: "spikeForm",
      form: {
        title: "Spike a headline",
        description: "It leaves the front page, the pairs and the crown. Nothing is posted.",
        acceptLabel: "Spike it",
        fields: [{ type: "select", name: "hl", label: "Headline", options, required: true }],
      },
    },
  });
});
app.post("/internal/form/spike-submit", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { hl?: string | string[] };
  const id = Array.isArray(body.hl) ? body.hl[0] : body.hl;
  if (!id) return toast(c, "Pick a headline to spike");
  const r = await spikeHeadline(await playDeps(log), id);
  return r.ok ? toast(c, `Spiked: “${r.text}”`, "success") : toast(c, "That headline is gone already");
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

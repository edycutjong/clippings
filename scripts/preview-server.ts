// LOCAL PREVIEW ONLY — not the Devvit runtime. Serves the built webview (dist/client) and answers /api/* with the REAL
// play + close code over the in-memory fakes and the test fixture sub, so the 320 px card can be measured and clicked
// through in a browser without Reddit. Every number it shows comes from the fixture, never from a real subreddit.
//   npm run build && npx tsx scripts/preview-server.ts [--port 5178] [--day2]
// Pick the player with ?as=<name> on the page URL (the API reads the Referer); default "judge".
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { FakeKV, FakeReddit } from "../src/server/__tests__/fakes.ts";
import { APP, COMMENTS, NOW, POSTS } from "../src/server/tiles/__fixtures__/sample.ts";
import { parseSettings, runClose, type CloseDeps } from "../src/server/close/dailyClose.ts";
import { archive, castVote, editionView, fileHeadline, issuePairs, shareLine, type PlayDeps, type Reply } from "../src/server/play/play.ts";
import { K } from "../src/server/state/keys.ts";
import type { Tile } from "../src/shared/types.ts";

const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]) || 5178;
const kv = new FakeKV();
const reddit = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
let t = NOW;
const log = (l: string) => console.log(l);
const cd: CloseDeps = { kv, reddit, jobs: { enqueueCatchup: async () => {} }, sub: "kitchenmishaps", settings: async () => parseSettings({}), now: () => t, log };
const d: PlayDeps = { kv, reddit, sub: "kitchenmishaps", now: () => t, log, modWords: new Set() };

async function fileSome(n: number, who: string[]) {
  const tiles = (JSON.parse((await kv.get(K.tiles(n)))!) as Tile[]).filter((x) => !x.glue && !x.house);
  const glue = (JSON.parse((await kv.get(K.tiles(n)))!) as Tile[]).filter((x) => x.glue);
  const g = (s: string) => glue.find((x) => x.text === s)!.id;
  const plays = [
    [g("MY"), tiles[0]!.id, tiles[1]!.id, g("!")],
    [tiles[2]!.id, g("OF"), tiles[3]!.id],
    [g("WHY"), tiles[4]!.id, tiles[0]!.id, g("?")],
    [tiles[5]!.id, g("IS"), tiles[6]!.id],
  ];
  for (const [i, u] of who.entries()) await fileHeadline(d, u, plays[i % plays.length]!);
}

await runClose(cd, { source: "install" });
await fileSome(1, ["sourdough_sam", "kettle_kate", "panfry_pat"]);
if (args.includes("--day2")) {
  t = Number(await kv.hGet(K.meta(1), "closesAt")) + 1_000;
  await runClose(cd, { source: "cron" });
  await fileSome(2, ["sourdough_sam", "kettle_kate", "panfry_pat", "whisk_wren"]);
}

const user = (ref: string | undefined) => {
  const m = /[?&]as=([A-Za-z0-9_-]+)/.exec(ref ?? "");
  if (m?.[1] === "anon") return null;
  return m?.[1] ?? "judge";
};
const app = new Hono();
const reply = <T>(c: { json: (b: object, s: number) => Response }, r: Reply<T>) => c.json(r.body as object, r.status);
app.get("/api/edition", async (c) => c.json(await editionView(d, user(c.req.header("referer")), null)));
app.post("/api/file", async (c) => {
  // mirrors src/server/index.ts: the edition the tray was composed in is required (null → 409 stale)
  const body = (await c.req.json().catch(() => ({}))) as { tileIds?: unknown; edition?: unknown };
  return reply(c, await fileHeadline(d, user(c.req.header("referer")), body.tileIds, body.edition ?? null));
});
app.get("/api/pairs", async (c) => reply(c, await issuePairs(d, user(c.req.header("referer")), Number(c.req.query("n") ?? 3))));
app.post("/api/vote", async (c) => reply(c, await castVote(d, user(c.req.header("referer")), await c.req.json())));
app.post("/api/share", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { edition?: unknown };
  return reply(c, await shareLine(d, user(c.req.header("referer")), body.edition));
});
app.get("/api/archive", async (c) => c.json(await archive(d, Number(c.req.query("cursor") ?? 0))));
app.post("/api/height", (c) => c.json({ ok: true }));
// Journeys stub: records what the client WOULD send (the real routes are src/server/telemetry.ts); GET /__telemetry reads it back
const telemetryLog: { path: string; body: unknown }[] = [];
app.post("/api/telemetry/journey/:ev", async (c) => {
  telemetryLog.push({ path: c.req.param("ev"), body: await c.req.json().catch(() => ({})) });
  return c.json(c.req.param("ev") === "start" ? { journeyId: "preview-journey" } : { receipt: { status: "JOURNEY_RECEIPT_UNSPECIFIED" } });
});
app.get("/__telemetry", (c) => c.json(telemetryLog));
app.use("/*", serveStatic({ root: "./dist/client" }));
serve({ fetch: app.fetch, port });
console.log(`LOCAL PREVIEW (fixture sub, fakes) http://localhost:${port}/index.html?as=judge`);

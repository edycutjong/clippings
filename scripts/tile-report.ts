// Reproducible tile-yield counts: run the SHIPPED tile pipeline (harvest filters → blocklist → SENSITIVE → selector →
// 3-per-item cap → HOUSE) on a dump and print counts only (no usernames, no text).
//
//   npx tsx scripts/tile-report.ts <dump.json> [--sub name] [--edition n]
//
// Dump formats:
//   1. { "posts": PostLite[], "comments": CommentLite[] }   — what the in-app harvester reads (src/server/ports.ts)
//   2. [{ "id": "t3_…|t1_…", "cand": ["word", …] }, …]    — a pre-tokenised day (authors unknown: srcAuthors not reported)
// The in-app twin is the moderator menu "Clippings: tile report" (same code, live sub, logs a TILE-REPORT line).
import { readFileSync } from "node:fs";
import { harvest } from "../src/server/tiles/harvest.ts";
import { cutTray, pickStory, type SourceItem } from "../src/server/tiles/cut.ts";
import { FakeReddit } from "../src/server/__tests__/fakes.ts";
import type { CommentLite, PostLite } from "../src/server/ports.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : def;
};
if (!file) {
  console.error("usage: tsx scripts/tile-report.ts <dump.json> [--sub name] [--edition n]");
  process.exit(2);
}
const sub = opt("sub", "demo");
const edition = Number(opt("edition", "1"));
const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;

let items: SourceItem[];
let authorsKnown = true;
let read = { posts: 0, comments: 0 };
if (Array.isArray(raw)) {
  authorsKnown = false;
  const rows = raw as { id: string; cand: string[] }[];
  items = rows.map((r) => ({ id: r.id, postId: r.id.startsWith("t3_") ? r.id : `t3_parent_of_${r.id}`, sub, author: r.id, text: r.cand.join(" ") }));
  read = { posts: rows.filter((r) => r.id.startsWith("t3_")).length, comments: rows.filter((r) => r.id.startsWith("t1_")).length };
} else {
  const dump = raw as { posts: PostLite[]; comments: CommentLite[] };
  const r = new FakeReddit(dump.posts, dump.comments, opt("app", "clippings-press"));
  const newest = Math.max(...dump.posts.map((p) => p.createdAt), 0);
  const h = await harvest(r, { sub, since: newest - 86_400_000, now: newest + 1, appUser: opt("app", "clippings-press"), deleted: new Set() });
  items = h.items;
  read = { posts: h.postsRead, comments: h.commentsRead };
}

const story = pickStory(items, sub, edition, (t) => /Clippings No\. \d+/.test(t));
const cut = cutTray({ items, subreddit: sub, edition, story });
const report = {
  file: file.split("/").pop(),
  postsRead: read.posts,
  commentsRead: read.comments,
  items: cut.stats.items,
  tokens: cut.stats.tokens,
  blockedTokens: Object.values(cut.stats.blocked).reduce((a, b) => a + b, 0),
  rejected: cut.stats.rejected,
  usableWords: cut.stats.usableWords,
  usableAfterCap: cut.stats.usableAfterCap,
  flavorWords: cut.stats.flavorWords,
  tilesCut: cut.words.length,
  houseTiles: cut.houseCount,
  srcItems: cut.srcItems,
  srcPosts: cut.srcPosts,
  srcAuthors: authorsKnown ? cut.srcAuthors : "n/a (pre-tokenised dump)",
  story: cut.story ? `yes (${cut.story.cutWords} of its words in the tray)` : "no",
  a2Bar: cut.srcItems >= 10 && cut.stats.usableAfterCap >= 30 ? "PASS (≥ 10 items, ≥ 30 usable words)" : "MISS",
};
console.log(JSON.stringify(report));

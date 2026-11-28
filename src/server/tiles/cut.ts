// The cut: real posts + comments in, today's tray out.
// clean → tokenise → blocklist (+HARD) → selector → flavor-first rank → 3-per-item cap → (thin day) HOUSE top-up to 16 → glue.
// Pure and deterministic (seeded by subreddit + edition), so the same close always cuts the same tiles.
import type { Story, Tile } from "../../shared/types.ts";
import { tokenize } from "./clean.ts";
import { blockReason, textHasObscenity, type BlockReason } from "./blocklist.ts";
import { band } from "./sensitive.ts";
import { checkTitle } from "./combos.ts";
import { isFlavor, shape, type Shape } from "./select.ts";
import { glueTiles } from "./glue.ts";
import { HOUSE_WORDS } from "./house.ts";
import { fnv1a, tieKey } from "./prng.ts";

export const TRAY_SIZE = 24;
export const HOUSE_FLOOR = 16;
export const PER_ITEM_CAP = 3;
export const STORY_WORDS = 3;

/** One post or comment, already filtered for nsfw/spoiler/removed/app-authored by the harvester. */
export type SourceItem = {
  id: string; // t3_… post or t1_… comment
  postId: string; // parent post (t3_…) — what the credit line counts and provenance links to
  sub: string; // subreddit it came from (home or a source sub)
  author: string; // in memory only: distinct-author count; never persisted
  text: string; // title + body for a post, body for a comment
  score?: number;
  isPost?: boolean;
  title?: string;
  createdAt?: number;
};

export type CutInput = {
  items: SourceItem[];
  subreddit: string; // home sub: seeds the PRNG, decides which tiles are "source-sub" tiles
  edition: number;
  recentWords?: ReadonlySet<string>; // cut in the last 3 editions (soft rule)
  yesterdayWords?: ReadonlySet<string>; // for newWords
  modWords?: ReadonlySet<string>;
  story?: { postId: string; title: string } | null;
};

export type CutStats = {
  items: number;
  posts: number;
  comments: number;
  tokens: number;
  blocked: Record<BlockReason, number>;
  rejected: Record<Exclude<Shape, "ok">, number>;
  usableWords: number; // distinct words that passed every filter
  usableAfterCap: number; // distinct usable words placeable under the 3-per-item cap
  flavorWords: number;
  softWords: number;
  recentDropped: number;
  recentRelaxed: boolean;
};

export type CutResult = {
  tiles: Tile[]; // cut + house + glue
  teaser: string[];
  srcPosts: number;
  srcAuthors: number;
  srcItems: number;
  srcSubs: Record<string, number>;
  houseCount: number;
  newWords: number;
  words: string[]; // cut community words (lower-case) → words:recent
  story?: Story;
  stats: CutStats;
};

type WordInfo = { word: string; items: string[]; flavor: boolean; soft: boolean; story: boolean };

export function cutTray(input: CutInput): CutResult {
  const seed = fnv1a(`${input.subreddit.toLowerCase()}#${input.edition}`);
  const modWords = input.modWords ?? new Set<string>();
  const recent = input.recentWords ?? new Set<string>();
  const byId = new Map(input.items.map((it) => [it.id, it]));
  const stats: CutStats = {
    items: input.items.length,
    posts: input.items.filter((i) => i.id.startsWith("t3_")).length,
    comments: input.items.filter((i) => i.id.startsWith("t1_")).length,
    tokens: 0,
    blocked: { obscenity: 0, violence: 0, hard: 0, mod: 0 },
    rejected: { length: 0, dictionary: 0, affix: 0, stop: 0 },
    usableWords: 0,
    usableAfterCap: 0,
    flavorWords: 0,
    softWords: 0,
    recentDropped: 0,
    recentRelaxed: false,
  };

  // story words: up to 3 selector-passing words of today's story title are cut first (exempt from freshness)
  const storyWords = new Set<string>();
  if (input.story) {
    for (const t of tokenize(input.story.title)) {
      if (storyWords.size >= STORY_WORDS) break;
      if (!blockReason(t, modWords) && shape(t) === "ok") storyWords.add(t);
    }
  }

  const info = new Map<string, WordInfo>();
  for (const it of input.items) {
    const seen = new Set<string>();
    for (const tok of tokenize(it.text)) {
      stats.tokens++;
      const reason = blockReason(tok, modWords);
      if (reason) {
        stats.blocked[reason]++;
        continue;
      }
      const s = shape(tok);
      if (s !== "ok") {
        stats.rejected[s]++;
        continue;
      }
      if (seen.has(tok)) continue;
      seen.add(tok);
      let w = info.get(tok);
      if (!w) {
        w = { word: tok, items: [], flavor: isFlavor(tok), soft: band(tok) === "soft", story: storyWords.has(tok) };
        info.set(tok, w);
      }
      w.items.push(it.id);
    }
  }
  stats.usableWords = info.size;
  stats.flavorWords = [...info.values()].filter((w) => w.flavor).length;
  stats.softWords = [...info.values()].filter((w) => w.soft).length;

  // rank: story words → flavor words → generic fill; within a tier by distinct items, then a seeded tie-break
  const tier = (w: WordInfo) => (w.story ? 0 : w.flavor ? 1 : 2);
  const ranked = [...info.values()].sort(
    (a, b) => tier(a) - tier(b) || b.items.length - a.items.length || tieKey(seed, a.word) - tieKey(seed, b.word),
  );

  const place = (pool: WordInfo[], used: Map<string, number>, picked: { w: WordInfo; item: string }[], limit: number) => {
    for (const w of pool) {
      if (picked.length >= limit) break;
      if (picked.some((p) => p.w.word === w.word)) continue;
      // the source item with the fewest tiles so far (seeded tie-break) keeps the credit line wide
      const options = w.items
        .filter((id) => (used.get(id) ?? 0) < PER_ITEM_CAP)
        .sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0) || tieKey(seed, a) - tieKey(seed, b));
      const item = options[0];
      if (!item) continue;
      used.set(item, (used.get(item) ?? 0) + 1);
      picked.push({ w, item });
    }
  };

  // usable after the cap, measured without the freshness rule or the 24 limit (the A2 bar's "≥ 30 usable words")
  {
    const used = new Map<string, number>();
    const all: { w: WordInfo; item: string }[] = [];
    place(ranked, used, all, Number.MAX_SAFE_INTEGER);
    stats.usableAfterCap = all.length;
  }

  const used = new Map<string, number>();
  const picked: { w: WordInfo; item: string }[] = [];
  const fresh = ranked.filter((w) => w.story || !recent.has(w.word));
  stats.recentDropped = ranked.length - fresh.length;
  place(fresh, used, picked, TRAY_SIZE);
  if (picked.length < TRAY_SIZE && stats.recentDropped > 0) {
    // freshness is soft: relaxed before any HOUSE fill
    stats.recentRelaxed = true;
    place(ranked, used, picked, TRAY_SIZE);
  }

  const tiles: Tile[] = picked.map(({ w, item }, i) => {
    const src = byId.get(item)!;
    return { id: `c${i}`, text: w.word.toUpperCase(), stock: fnv1a(src.postId) % 5, src: src.postId, item, ...(w.soft ? { soft: true } : {}) };
  });

  // thin day: HOUSE tops the tray up to 16 and never beyond
  let houseCount = 0;
  if (tiles.length < HOUSE_FLOOR) {
    const have = new Set(tiles.map((t) => t.text.toLowerCase()));
    // the mods' extra words bind HOUSE tiles too (a HOUSE word a mod has blocked must not reach the tray)
    const house = HOUSE_WORDS.filter((w) => !have.has(w) && !recent.has(w) && !blockReason(w, modWords)).sort(
      (a, b) => tieKey(seed, a) - tieKey(seed, b),
    );
    for (const w of house) {
      if (tiles.length >= HOUSE_FLOOR) break;
      tiles.push({ id: `h${houseCount}`, text: w.toUpperCase(), house: true, stock: fnv1a(w) % 5 });
      houseCount++;
    }
  }

  const community = tiles.filter((t) => !t.house);
  const srcItems = new Set(community.map((t) => t.item!));
  const srcPosts = new Set(community.map((t) => t.src!));
  const authors = new Set(
    [...srcItems].map((id) => byId.get(id)!.author.toLowerCase()).filter((a) => a && a !== "[deleted]"),
  );
  const srcSubs: Record<string, number> = {};
  for (const t of community) {
    const sub = byId.get(t.item!)!.sub;
    if (sub.toLowerCase() !== input.subreddit.toLowerCase()) srcSubs[sub] = (srcSubs[sub] ?? 0) + 1;
  }
  const words = community.map((t) => t.text.toLowerCase());
  const yesterday = input.yesterdayWords ?? new Set<string>();

  // teaser: 4 community, non-SOFT tiles, top-ranked first; HOUSE only when no community tile exists at all
  const teaserPool = community.filter((t) => !t.soft);
  const teaser = (teaserPool.length ? teaserPool : community.length ? [] : tiles).slice(0, 4).map((t) => t.id);

  let story: Story | undefined;
  if (input.story) {
    const cutWords = community.filter((t) => storyWords.has(t.text.toLowerCase())).length;
    story = { postId: input.story.postId, title: input.story.title, cutWords };
  }

  return {
    tiles: [...tiles, ...glueTiles()],
    teaser,
    srcPosts: srcPosts.size,
    srcAuthors: authors.size,
    srcItems: srcItems.size,
    srcSubs,
    houseCount,
    newWords: words.filter((w) => !yesterday.has(w)).length,
    words,
    story,
    stats,
  };
}

/** Today's story: the highest-scoring eligible home-sub post whose cleaned title passes HARD + combos. */
export function pickStory(
  items: SourceItem[],
  subreddit: string,
  edition: number,
  isEditionPost: (title: string) => boolean,
  modWords: ReadonlySet<string> = new Set(),
) {
  const seed = fnv1a(`${subreddit.toLowerCase()}#${edition}#story`);
  const posts = items
    .filter((i) => i.isPost && i.title && i.sub.toLowerCase() === subreddit.toLowerCase() && !isEditionPost(i.title))
    .map((i) => ({ ...i, clean: cleanTitle(i.title!) }))
    .filter((i) => i.clean.length >= 8 && checkTitle(i.clean).ok && !textHasObscenity(i.clean) && !tokenize(i.clean).some((w) => modWords.has(w)))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || tieKey(seed, a.id) - tieKey(seed, b.id));
  const p = posts[0];
  return p ? { postId: p.postId, title: p.clean } : null;
}

export function cleanTitle(title: string): string {
  return title
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/(?:^|\s)\/?u\/[A-Za-z0-9_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** "Tiles cut from 9 threads by 6 redditors" (a thread = a post and its comments; commenters count as redditors) (+ "· 4 HOUSE" / "· 3 from r/x"). Counts only, never names. */
export function creditLine(m: { srcPosts: number; srcAuthors: number; houseCount: number; srcSubs: Record<string, number> }): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (m.srcPosts === 0) return m.houseCount ? `A quiet day: ${m.houseCount} HOUSE tiles from the newsroom` : "The presses are waiting for posts";
  let s = `Tiles cut from ${plural(m.srcPosts, "thread", "threads")} by ${plural(m.srcAuthors, "redditor", "redditors")}`;
  const subs = Object.entries(m.srcSubs);
  if (subs.length) s += ` · ${subs.map(([sub, n]) => `${n} from r/${sub}`).join(" · ")}`;
  if (m.houseCount) s += ` · ${m.houseCount} HOUSE`;
  return s;
}

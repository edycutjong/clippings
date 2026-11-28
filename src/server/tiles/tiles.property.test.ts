// Property-based verification of the tile pipeline (fast-check). The tray is the one decision that must never be wrong:
// whatever a subreddit posts, a blocked word must not reach a player's hands.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { cutTray, HOUSE_FLOOR, PER_ITEM_CAP, TRAY_SIZE, type SourceItem } from "./cut.ts";
import { blockReason, VIOLENCE } from "./blocklist.ts";
import { HARD, SOFT } from "./sensitive.ts";
import { HOUSE_WORDS } from "./house.ts";
import { COMMON } from "./dictionary.ts";

export const RUNS = 1000; // per property; the total case count is reported in the README and JUDGE.md

const BLOCKED = [...VIOLENCE, ...HARD, "fuck", "fucking", "shit", "sh1t", "f4ck", "bitch", "cunt", "asshole"];
const PLAIN = [...HOUSE_WORDS.slice(0, 60), ...[...COMMON].filter((w) => w.length >= 4 && w.length <= 9).slice(0, 200), ...SOFT];
const casing = (w: string) => fc.constantFrom(w, w.toUpperCase(), w[0]!.toUpperCase() + w.slice(1));
const word = fc.oneof(fc.constantFrom(...BLOCKED), fc.constantFrom(...PLAIN)).chain(casing);
const punct = fc.constantFrom(" ", " ", ", ", "! ", "? ", "... ", " - ", "\n", " (", ") ", " \"", "\" ");
const text = fc.array(fc.tuple(word, punct), { minLength: 0, maxLength: 40 }).map((ps) => ps.map(([w, p]) => w + p).join(""));
const items = fc.array(fc.tuple(text, fc.boolean(), fc.integer({ min: 0, max: 5 })), { minLength: 0, maxLength: 25 }).map((rows) =>
  rows.map(([t, isPost, p], i): SourceItem => ({
    id: isPost ? `t3_p${i}` : `t1_c${i}`,
    postId: isPost ? `t3_p${i}` : `t3_p${p}`,
    sub: "home",
    author: `user_${i % 4}`,
    text: t,
  })),
);
// mods may add ANY word to their blocklist, including words the HOUSE pool or the community would otherwise supply
const modWords = fc.uniqueArray(fc.constantFrom(...BLOCKED, ...PLAIN, ...HOUSE_WORDS), { maxLength: 30 }).map((ws) => new Set(ws.map((w) => w.toLowerCase())));
const recent = fc.uniqueArray(fc.constantFrom(...PLAIN), { maxLength: 30 }).map((ws) => new Set(ws.map((w) => w.toLowerCase())));
const input = fc.record({ items, modWords, recentWords: recent, edition: fc.integer({ min: 1, max: 10_000 }) });

describe("tile pipeline properties (fast-check)", () => {
  it("no blocked or mod-listed word ever becomes a cut or HOUSE tile, whatever the sub posts", () => {
    fc.assert(
      fc.property(input, ({ items, modWords, recentWords, edition }) => {
        const c = cutTray({ items, subreddit: "home", edition, modWords, recentWords });
        for (const t of c.tiles.filter((x) => !x.glue)) expect(blockReason(t.text, modWords)).toBeNull();
      }),
      { numRuns: RUNS },
    );
  }, 60_000);

  it("the tray holds between the HOUSE floor and the tray size, and no source item supplies more than its cap", () => {
    fc.assert(
      fc.property(input, ({ items, modWords, recentWords, edition }) => {
        const c = cutTray({ items, subreddit: "home", edition, modWords, recentWords });
        const nonGlue = c.tiles.filter((x) => !x.glue);
        expect(nonGlue.length).toBeLessThanOrEqual(TRAY_SIZE);
        expect(nonGlue.length).toBeGreaterThanOrEqual(HOUSE_FLOOR);
        expect(new Set(nonGlue.map((t) => t.text)).size).toBe(nonGlue.length);
        const perItem = new Map<string, number>();
        for (const t of nonGlue) if (t.item) perItem.set(t.item, (perItem.get(t.item) ?? 0) + 1);
        for (const n of perItem.values()) expect(n).toBeLessThanOrEqual(PER_ITEM_CAP);
      }),
      { numRuns: RUNS },
    );
  }, 60_000);

  it("the same sub, edition and posts always cut the same tray (every player gets one paper)", () => {
    fc.assert(
      fc.property(input, ({ items, modWords, recentWords, edition }) => {
        const a = cutTray({ items, subreddit: "home", edition, modWords, recentWords });
        const b = cutTray({ items: structuredClone(items), subreddit: "home", edition, modWords: new Set(modWords), recentWords: new Set(recentWords) });
        expect(b.tiles).toEqual(a.tiles);
      }),
      { numRuns: RUNS },
    );
  }, 60_000);
});

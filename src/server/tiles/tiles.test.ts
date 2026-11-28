import { describe, expect, it } from "vitest";
import { cleanText, tokenize } from "./clean.ts";
import { blockReason, isBlocked } from "./blocklist.ts";
import { band, HARD, SOFT } from "./sensitive.ts";
import { checkLine, checkTitle } from "./combos.ts";
import { shape, isFlavor } from "./select.ts";
import { HOUSE_WORDS } from "./house.ts";
import { GLUE_WORDS } from "./glue.ts";
import { DICTIONARY, COMMON } from "./dictionary.ts";
import { cutTray, creditLine, pickStory, HOUSE_FLOOR, TRAY_SIZE, type SourceItem } from "./cut.ts";
import { harvest } from "./harvest.ts";
import { FakeReddit } from "../__tests__/fakes.ts";
import { APP, COMMENTS, NOW, POSTS } from "./__fixtures__/sample.ts";

const item = (id: string, text: string, author = "a", postId = id.startsWith("t3_") ? id : "t3_x", sub = "s"): SourceItem => ({
  id, postId, sub, author, text,
});

describe("clean + tokenize", () => {
  it("strips URLs, handles, emails and numbers before tokenising", () => {
    const toks = tokenize("see https://x.com/a and www.y.org, mail bob@mail.com, call 5551234, thanks u/someone and r/other");
    expect(toks).not.toContain("https");
    expect(toks).not.toContain("bob");
    expect(toks).not.toContain("someone");
    expect(toks).not.toContain("other");
    expect(cleanText("5551234")).not.toMatch(/\d/);
  });
  it("drops contractions, keeps possessive stems", () => {
    expect(tokenize("don't doesn't ficus's")).toEqual(["ficus"]);
  });
});

describe("blocklist + SENSITIVE tier", () => {
  it("blocks an obscenity-dataset word and its l33t variant", () => {
    expect(blockReason("fuck")).toBe("obscenity");
    expect(blockReason("f4ck")).toBe("obscenity");
  });
  it("blocks harm/violence verbs", () => {
    for (const w of ["kill", "killed", "murder", "suicide", "stab"]) expect(blockReason(w)).toBe("violence");
  });
  it("splits the 10 A2-leaked words: HARD never cut, SOFT cut, cop/toot plain", () => {
    for (const w of ["hitler", "moron", "muslim", "hate"]) {
      expect(band(w)).toBe("hard");
      expect(isBlocked(w)).toBe(true);
    }
    for (const w of ["damn", "dead", "assassins", "annihilated"]) {
      expect(band(w)).toBe("soft");
      expect(isBlocked(w)).toBe(false);
    }
    for (const w of ["cop", "toot"]) {
      expect(band(w)).toBe("plain");
      expect(isBlocked(w)).toBe(false);
    }
  });
  it("one planted word per SENSITIVE category", () => {
    expect(band("nazi")).toBe("hard"); // atrocity / extremist
    expect(band("idiot")).toBe("hard"); // put-down
    expect(band("jewish")).toBe("hard"); // identity term
    expect(band("abuse")).toBe("hard"); // hate / abuse
    expect(band("funeral")).toBe("soft"); // death / war
    expect(band("crap")).toBe("soft"); // mild profanity
  });
  it("mod extra words block", () => {
    expect(blockReason("gerald", new Set(["gerald"]))).toBe("mod");
  });
  it("HARD and SOFT bands do not overlap", () => {
    for (const w of HARD) expect(SOFT.has(w)).toBe(false);
  });
});

describe("combination rules", () => {
  it("rejects glue YOU/MY + a SOFT word in a harm pattern", () => {
    expect(checkLine(["YOU", "ARE", "DEAD"]).ok).toBe(false);
    expect(checkLine(["DEAD", "TO", "YOU", "!"]).ok).toBe(false);
    expect(checkLine(["MY", "FUNERAL"]).ok).toBe(false);
    expect(checkLine(["NO", "REASON", "TO", "DIE"]).ok).toBe(false);
  });
  it("lets the demo register through", () => {
    expect(checkLine(["MY", "FICUS", "IS", "DEAD"]).ok).toBe(true);
    expect(checkLine(["THE", "GRAVY", "IS", "DOOMED", "!"]).ok).toBe(true);
    expect(checkLine(["YOU", "SOURDOUGH", "!"]).ok).toBe(true);
  });
  it("free-text titles: HARD rejects, SOFT allowed unless aimed at a user", () => {
    expect(checkTitle("My basil died on Tuesday").ok).toBe(true);
    expect(checkTitle("u/bob your plant is dead").ok).toBe(false);
    // a u/handle token next to a SOFT word must be seen as a handle, not split into "u" + "bob"
    expect(checkTitle("u/bob the dead plant").ok).toBe(false);
    expect(checkTitle("Muslim neighbor's garden").ok).toBe(false);
  });
});

describe("selector", () => {
  it("affix rule: shipping, quickly, agreement dropped; bread kept; fog fails length only", () => {
    expect(shape("shipping")).toBe("affix");
    expect(shape("quickly")).toBe("affix");
    expect(shape("agreement")).toBe("affix");
    expect(shape("bread")).toBe("ok");
    expect(shape("fog")).toBe("length");
  });
  it("drops fragments, handles/brands and non-English words", () => {
    for (const w of ["don", "hed", "htv", "xtp"]) expect(shape(w)).toBe("length");
    for (const w of ["doesnt", "factorcap", "alguien"]) expect(shape(w)).toBe("dictionary");
  });
  it("vendored lists have the specced size", () => {
    expect(DICTIONARY.size).toBeGreaterThanOrEqual(100_000);
    expect(COMMON.size).toBeGreaterThan(3_500);
    expect(COMMON.size).toBeLessThan(6_000);
    expect(isFlavor("sourdough")).toBe(true);
    expect(isFlavor("water")).toBe(false);
  });
});

describe("house + glue words", () => {
  it("no HOUSE word is blocked, SENSITIVE or a glue word", () => {
    for (const w of HOUSE_WORDS) {
      expect(isBlocked(w), w).toBe(false);
      expect(band(w), w).toBe("plain");
      expect(GLUE_WORDS as readonly string[]).not.toContain(w.toUpperCase());
    }
    expect(HOUSE_WORDS.length).toBeGreaterThanOrEqual(200);
  });
});

describe("harvest (planted fixture)", () => {
  it("skips nsfw / spoiler / removed / app-authored posts and comments, keeps authors in memory only", async () => {
    const r = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
    const h = await harvest(r, { sub: "kitchenmishaps", since: 0, now: NOW, appUser: APP, deleted: new Set() });
    const ids = h.items.map((i) => i.id);
    for (const bad of ["t3_p8", "t3_p9", "t3_p10", "t3_p12"]) expect(ids).not.toContain(bad);
    expect(h.items.some((i) => i.author === APP)).toBe(false);
    expect(h.items.some((i) => i.text === "[removed]")).toBe(false);
    expect(r.calls.filter((c) => c === "getComments").length).toBeLessThanOrEqual(10);
  });
  it("skips ids in the deleted hash", async () => {
    const r = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
    const h = await harvest(r, { sub: "kitchenmishaps", since: 0, now: NOW, appUser: APP, deleted: new Set(["t3_p1", "t1_c4"]) });
    expect(h.items.map((i) => i.id)).not.toContain("t3_p1");
    expect(h.items.map((i) => i.id)).not.toContain("t1_c4");
  });
});

describe("credit counts", () => {
  it("empty and [deleted] authors are not counted as redditors", () => {
    const items = [item("t3_a", "sourdough ficus gravy", ""), item("t3_b", "lobster banjo walrus", "[deleted]"), item("t3_c", "kettle toffee basil", "real")];
    expect(cutTray({ items, subreddit: "s", edition: 1 }).srcAuthors).toBe(1);
  });
});

describe("regression: mod-listed words on thin days", () => {
  it("a HOUSE word the mods have blocked never tops up the tray", () => {
    const blocked = new Set(HOUSE_WORDS.slice(0, 40).map((w) => w.toLowerCase()));
    const c = cutTray({ items: [], subreddit: "s", edition: 1, modWords: blocked });
    const house = c.tiles.filter((t) => t.house);
    expect(house).toHaveLength(HOUSE_FLOOR);
    for (const t of house) expect(blocked.has(t.text.toLowerCase())).toBe(false);
  });
});

describe("cutTray", () => {
  const fixtureItems = async () => {
    const r = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
    return (await harvest(r, { sub: "kitchenmishaps", since: 0, now: NOW, appUser: APP, deleted: new Set() })).items;
  };

  it("cuts community tiles with credit counts, never blocked words, no usernames in the result", async () => {
    const items = await fixtureItems();
    const c = cutTray({ items, subreddit: "kitchenmishaps", edition: 4 });
    const words = c.words;
    for (const bad of ["hitler", "moron", "idiot", "killed", "fuck", "shit", "https", "seller", "potseller"]) expect(words).not.toContain(bad);
    expect(words).toContain("sourdough");
    expect(words).toContain("ficus");
    expect(c.srcPosts).toBeGreaterThan(0);
    expect(c.srcAuthors).toBeGreaterThan(0);
    const json = JSON.stringify({ ...c, stats: c.stats });
    for (const u of ["crumbqueen", "leafdad", "tenant42", "yeastbeast"]) expect(json).not.toContain(u);
  });
  it("same input twice → identical tiles (seeded)", async () => {
    const items = await fixtureItems();
    const a = cutTray({ items, subreddit: "kitchenmishaps", edition: 4 });
    const b = cutTray({ items: [...items].reverse(), subreddit: "kitchenmishaps", edition: 4 });
    expect(b.tiles.map((t) => t.text)).toEqual(a.tiles.map((t) => t.text));
  });
  it("max 3 tiles per source item; 13 glue tiles always", async () => {
    const items = await fixtureItems();
    const c = cutTray({ items, subreddit: "kitchenmishaps", edition: 4 });
    const per = new Map<string, number>();
    for (const t of c.tiles.filter((t) => t.item)) per.set(t.item!, (per.get(t.item!) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
    expect(c.tiles.filter((t) => t.glue)).toHaveLength(13);
    expect(c.tiles.filter((t) => !t.glue).length).toBeLessThanOrEqual(TRAY_SIZE);
  });
  it("flavor-first: a word distinctive to the sub is cut before a generic word", () => {
    const items = Array.from({ length: 12 }, (_, i) => item(`t3_q${i}`, i < 2 ? "sourdough" : "water water"));
    const c = cutTray({ items, subreddit: "s", edition: 1 });
    expect(c.words[0]).toBe("sourdough");
    expect(c.words).toContain("water");
  });
  it("SOFT words are cut but never in the teaser; teaser is never HOUSE while community tiles exist", () => {
    const items = [
      item("t3_a", "damn gravy disaster", "x"), item("t3_b", "dead ficus balcony", "y"), item("t3_c", "sourdough kettle toffee", "z"),
      item("t3_d", "lasagna pumpkin waffle", "w"),
    ];
    const c = cutTray({ items, subreddit: "s", edition: 1 });
    const soft = c.tiles.filter((t) => t.soft).map((t) => t.id);
    expect(soft.length).toBeGreaterThan(0);
    for (const id of c.teaser) {
      expect(soft).not.toContain(id);
      expect(c.tiles.find((t) => t.id === id)!.house).toBeFalsy();
    }
  });
  it("thin day: HOUSE tops up to 16 and never beyond; houseCount set", () => {
    const c = cutTray({ items: [item("t3_a", "sourdough ficus gravy", "x")], subreddit: "s", edition: 1 });
    const nonGlue = c.tiles.filter((t) => !t.glue);
    expect(nonGlue).toHaveLength(HOUSE_FLOOR);
    expect(c.houseCount).toBe(HOUSE_FLOOR - 3);
    expect(creditLine(c)).toBe(`Tiles cut from 1 thread by 1 redditor · ${HOUSE_FLOOR - 3} HOUSE`);
  });
  it("HOUSE-only tray when there is no text at all", () => {
    const c = cutTray({ items: [], subreddit: "s", edition: 1 });
    expect(c.houseCount).toBe(HOUSE_FLOOR);
    expect(c.srcPosts).toBe(0);
    expect(creditLine(c)).toMatch(/HOUSE tiles/);
  });
  it("a word cut in the last 3 editions is not cut again while fresh words remain; relaxed before HOUSE on a thin day", () => {
    const pool = "sourdough ficus gravy kettle lasagna pumpkin waffle toffee custard basil cactus balcony crumpet mustard toaster porch squirrel volcano jar windowsill landlord ceiling vinegar helmet stuntman brick doorstop lobster walrus banjo ladle teapot parsnip noodle".split(" ");
    const items = pool.map((w, i) => item(`t3_r${i}`, w, `u${i}`));
    const c = cutTray({ items, subreddit: "s", edition: 2, recentWords: new Set(["sourdough"]) });
    expect(c.words).toHaveLength(24);
    expect(c.words).not.toContain("sourdough");
    expect(c.stats.recentRelaxed).toBe(false);
    const thin = cutTray({ items: items.slice(0, 5), subreddit: "s", edition: 2, recentWords: new Set(["sourdough"]) });
    expect(thin.words).toContain("sourdough");
    expect(thin.stats.recentRelaxed).toBe(true);
  });
  it("source-sub tiles are credited by sub name", () => {
    const items = [item("t3_a", "sourdough ficus gravy", "x"), item("t3_b", "lobster banjo walrus", "y", "t3_b", "otherSub")];
    const c = cutTray({ items, subreddit: "s", edition: 1 });
    expect(c.srcSubs).toEqual({ otherSub: 3 });
    expect(creditLine(c)).toContain("3 from r/otherSub");
  });
  it("story: picks the top eligible home-sub title, cuts up to 3 of its words, rejects unsafe titles and edition posts", async () => {
    const items = await fixtureItems();
    const story = pickStory(items, "kitchenmishaps", 4, (t) => /Clippings No\./.test(t));
    expect(story).not.toBeNull();
    expect(story!.title).not.toMatch(/Clippings No\./);
    expect(story!.title).not.toMatch(/Moron|https/);
    const c = cutTray({ items, subreddit: "kitchenmishaps", edition: 4, story });
    expect(c.story!.cutWords).toBeGreaterThan(0);
    expect(c.story!.cutWords).toBeLessThanOrEqual(3);
    const profane = pickStory([{ ...item("t3_y", "x"), isPost: true, title: "This gravy is shit honestly" }], "kitchenmishaps", 1, () => false);
    expect(profane).toBeNull();
    const modBlocked = pickStory([{ ...item("t3_w", "x"), isPost: true, title: "Gerald the sourdough strikes again" }], "s", 1, () => false, new Set(["gerald"]));
    expect(modBlocked).toBeNull();
    const unsafe = pickStory([{ ...item("t3_z", "x"), isPost: true, title: "u/bob your ficus is dead" }], "kitchenmishaps", 1, () => false);
    expect(unsafe).toBeNull();
  });
  it("newWords counts cut tiles not cut yesterday", () => {
    const items = [item("t3_a", "sourdough ficus gravy", "x")];
    const c = cutTray({ items, subreddit: "s", edition: 1, yesterdayWords: new Set(["ficus"]) });
    expect(c.newWords).toBe(2);
  });
});

import { describe, expect, it } from "vitest";
import { snipFor, SNIP_FALLBACK } from "./snip.ts";

const s = (title: string) => ({ postId: "t3_x", title, cutWords: 3 });

describe("snipFor (M12 SnipIntro source)", () => {
  it("uses a clean real title as is", () => {
    expect(snipFor(s("My ficus is thriving again"))).toEqual({ text: "My ficus is thriving again", real: true });
  });
  it("falls back with no story", () => {
    expect(snipFor(undefined)).toEqual({ text: SNIP_FALLBACK, real: false });
    expect(snipFor(s("   "))).toEqual({ text: SNIP_FALLBACK, real: false });
  });
  it("holds the TEASER tier: SOFT, HARD, violence, handles, links, emoji → fallback", () => {
    for (const t of ["My ficus is dead", "Damn this kettle works", "Hitler era toaster review", "Thanks u/someone for the tip", "See https://x.com/a now", "Best soup ever 🍲 today", "Bomb the old lamp", "My sh1t kettle works", "A f*ck of soup"]) {
      expect(snipFor(s(t)).real, t).toBe(false);
    }
  });
  it("too long or one word → fallback", () => {
    expect(snipFor(s("one")).real).toBe(false);
    expect(snipFor(s("a very long title with far too many words in it to snip")).real).toBe(false);
  });
});

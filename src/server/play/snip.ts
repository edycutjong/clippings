// SnipIntro source (M12): the first-visit 1.2 s "snip" cuts a real, cleaned post title into tiles. The title is held to the
// TEASER tier — no HARD, no SOFT, no violence word, no u/ token, combos clean — and anything that fails (or no story) falls
// back to a house phrase of our own, so the intro can never show a risky word to a first-time visitor.
import { checkTitle } from "../tiles/combos.ts";
import { HARD, SOFT } from "../tiles/sensitive.ts";
import { VIOLENCE } from "../tiles/blocklist.ts";
import type { Story } from "../../shared/types.ts";

export const SNIP_FALLBACK = "Local goose demands a recount";
export const SNIP_MAX_WORDS = 7;
export const SNIP_MAX_CHARS = 48;

export type Snip = { text: string; real: boolean };

const wordsOf = (s: string) => s.toLowerCase().match(/u\/[a-z0-9_-]+|[a-z]+/g) ?? [];

export function snipFor(story: Story | undefined | null): Snip {
  const raw = (story?.title ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return { text: SNIP_FALLBACK, real: false };
  const tokens = raw.split(" ");
  const w = wordsOf(raw);
  const risky =
    w.some((x) => HARD.has(x) || SOFT.has(x) || VIOLENCE.has(x) || x.startsWith("u/")) ||
    !checkTitle(raw).ok ||
    /[^\x20-\x7E’‘“”–—…]/.test(raw) || // no emoji / odd glyphs: the tiles are a Latin display face
    /https?:|www\.|\/r\//i.test(raw) ||
    /[0-9*@$#_]/.test(raw); // digits/symbols inside words can hide a masked word ("sh1t", "f*ck") that the tokenizer would split
  if (risky || tokens.length > SNIP_MAX_WORDS || raw.length > SNIP_MAX_CHARS || tokens.length < 2) return { text: SNIP_FALLBACK, real: false };
  return { text: raw, real: true };
}

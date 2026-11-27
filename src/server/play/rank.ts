// Formulas shared by filing, voting, the front page and the crown (architecture.md §Formulas). Pure, unit-tested.
import type { Tile } from "../../shared/types.ts";

export const COLUMN_MAX = 36;
export const MIN_TILES = 2;
export const MAX_TILES = 8;
export const PAIR_CAP = 6;
export const STREAK_LOOKBACK = 30;

const ATTACH = new Set(["!", "?"]);

/** Typeset a line: words joined by one space, `!` and `?` attach to the word before them. */
export function renderLine(texts: string[]): string {
  let out = "";
  for (const t of texts) out += out && !ATTACH.has(t) ? ` ${t}` : t;
  return out;
}

/** Column width w = Σ len(text) + (word tiles − 1); punctuation attaches without a space. */
export function columnWidth(texts: string[]): number {
  return renderLine(texts).length;
}

/** Wilson score lower bound, z = 1.96; n = 0 → 0. */
export function wilson(w: number, n: number, z = 1.96): number {
  if (n <= 0) return 0;
  const p = w / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

/**
 * Composite rank score — the zset score, so reverse zRange order IS the full tie-break order:
 * round(W·10⁴)·10⁹ + min(wins, 999)·10⁶ + scoop·10⁴ + (9999 − min(order, 9999)). Max ≈ 10¹³, exact in a double.
 */
export function compositeScore(w: number, n: number, scoop: number, order: number): number {
  return Math.round(wilson(w, n) * 1e4) * 1e9 + Math.min(w, 999) * 1e6 + Math.min(scoop, 99) * 1e4 + (9999 - Math.min(order, 9999));
}

/** A tile counts toward scoop only when it is a community cut tile (not glue, not HOUSE). */
export const scoopEligible = (t: Tile | undefined): boolean => !!t && !t.glue && !t.house;

/** Consecutive set bits going back from N, or from N−1 when bit N is unset (today not filed yet). */
export function streakFrom(bits: number[], n: number): number {
  // bits[i] = bit (n − i)
  let i = bits[0] ? 0 : 1;
  let s = 0;
  for (; i < bits.length && n - i >= 1; i++) {
    if (!bits[i]) break;
    s++;
  }
  return s;
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

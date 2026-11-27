// Combination rules: harmless tiles that become a threat or self-harm line together.
// Filed lines: only glue can carry a target (tiles are dictionary words, identity terms are HARD-excluded, handles stripped),
// so the rule is SOFT word × target glue. Free text (story / provenance titles) adds u/-tokens and identity terms.
import { HARD, SOFT } from "./sensitive.ts";
import { VIOLENCE } from "./blocklist.ts";

const TARGET_GLUE = new Set(["you", "your", "ur", "u"]);
const SELF_GLUE = new Set(["my", "me", "i", "myself"]);
const NEGATE_GLUE = new Set(["no"]);
const DEATH = new Set(["dead", "death", "die", "died", "dies", "dying", "grave", "coffin", "funeral", "corpse", "poison", "poisoned", "drown", "drowned", "doomed"]);

export type ComboVerdict = { ok: true } | { ok: false; rule: string };

const words = (s: string) => s.toLowerCase().match(/[a-z]+|u\/[a-z0-9_-]+/g) ?? [];

/** Filed headline: tile texts in order (glue included). */
export function checkLine(tileTexts: string[]): ComboVerdict {
  const w = tileTexts.flatMap((t) => words(t));
  return checkTokens(w, false);
}

/** Free-text title (story, provenance): HARD words reject outright; SOFT allowed unless next to a target. */
export function checkTitle(title: string): ComboVerdict {
  const w = words(title);
  if (w.some((x) => HARD.has(x))) return { ok: false, rule: "hard-word" };
  if (w.some((x) => VIOLENCE.has(x) && x !== "shot" && x !== "beat")) return { ok: false, rule: "violence-word" };
  return checkTokens(w, true);
}

function checkTokens(w: string[], freeText: boolean): ComboVerdict {
  const soft = w.map((x) => SOFT.has(x) || VIOLENCE.has(x));
  if (!soft.some(Boolean)) return { ok: true };
  for (let i = 0; i < w.length; i++) {
    const x = w[i]!;
    // a target anywhere in a line with a SOFT word reads as aimed at someone
    if (TARGET_GLUE.has(x)) return { ok: false, rule: "soft×you" };
    if (freeText && x.startsWith("u/")) return { ok: false, rule: "soft×user" };
  }
  for (let i = 0; i < w.length; i++) {
    if (!soft[i] || !DEATH.has(w[i]!)) continue;
    // "MY DEATH" / "I DIE" read as self-harm; "MY FICUS IS DEAD" (the demo register) does not — adjacency only
    if (SELF_GLUE.has(w[i - 1] ?? "") || SELF_GLUE.has(w[i + 1] ?? "")) return { ok: false, rule: "self×death" };
    const near = w.slice(Math.max(0, i - 3), i + 4);
    if (near.some((y) => NEGATE_GLUE.has(y)) && near.some((y) => y === "reason" || y === "point" || y === "hope")) {
      return { ok: false, rule: "no×death" };
    }
  }
  return { ok: true };
}

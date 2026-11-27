// The selector: which cleaned, unblocked tokens are good TILES.
// 4–9 letters, a real dictionary word, not a function word, not an abstract-affix word over 6 letters.
import { inDictionary, isCommon } from "./dictionary.ts";

const AFFIX = /(?:ing|ly|tion|sion|ment|ness|ous|ive|able|ible)$/;

/** Function words and filler that pass the length rule but never make a funny tile. */
export const STOP: ReadonlySet<string> = new Set(
  ("this that with have from they them what when just like been were your will would there their about which into then than " +
    "also some more very even much here only does didn done dont cant wont isnt aren wasn were what whats where while whom whose " +
    "being these those other such each every both either neither very really quite rather maybe perhaps still though although " +
    "because since until unless whether shall should could might must ought upon onto over under after before again ever never " +
    "always often once twice thing things stuff something anything nothing everything someone anyone everyone people person " +
    "yeah okay sure thanks thank please hello post posts comment comments reddit subreddit edit update deleted removed " +
    "know think make made take took want need going got gets getting said says seem seems feel felt look looks lots kind sort " +
    "good great well best better pretty little much many first last next same different").split(/\s+/),
);

export type Shape = "ok" | "length" | "dictionary" | "affix" | "stop";

export function shape(word: string): Shape {
  const w = word.toLowerCase();
  if (w.length < 4 || w.length > 9) return "length";
  if (STOP.has(w)) return "stop";
  if (!inDictionary(w)) return "dictionary";
  if (w.length > 6 && AFFIX.test(w)) return "affix";
  return "ok";
}

/** Flavor-first: words NOT in the common-English list are what make a tray feel like THIS subreddit. */
export const isFlavor = (w: string) => !isCommon(w.toLowerCase());

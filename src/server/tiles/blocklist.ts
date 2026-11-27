// Word-level blocklist applied BEFORE a word can become a tile:
// obscenity's English dataset (incl. l33t variants) + our violence / self-harm lexicon + the mods' extra words + the HARD tier.
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import { HARD } from "./sensitive.ts";

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

/** Harm verbs and self-harm vocabulary: never a tile (SOFT death/war words are a separate, gentler band). */
export const VIOLENCE: ReadonlySet<string> = new Set([
  "kill", "kills", "killed", "killing", "killer", "killers", "murder", "murders", "murdered", "murderer", "suicide", "suicidal",
  "rape", "raped", "rapist", "stab", "stabbed", "stabbing", "shoot", "shooting", "shooter", "shot", "behead", "beheaded",
  "strangle", "strangled", "choke", "choked", "hang", "hanged", "hanging", "slit", "overdose", "selfharm", "noose", "gore",
  "maim", "mutilate", "dismember", "assault", "assaulted", "kidnap", "kidnapped", "hostage", "massacred", "slay", "slain",
  "bleed", "bleeding", "wrists", "starve", "starved", "beat", "beaten", "abduct",
]);

export function parseModWords(setting: string | undefined): Set<string> {
  return new Set(
    (setting ?? "")
      .split(",")
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
  );
}

export type BlockReason = "obscenity" | "violence" | "hard" | "mod";

/** Why a single word is blocked, or null when it may become a tile. */
export function blockReason(word: string, modWords: ReadonlySet<string> = new Set()): BlockReason | null {
  const w = word.toLowerCase();
  if (modWords.has(w)) return "mod";
  if (HARD.has(w)) return "hard";
  if (VIOLENCE.has(w)) return "violence";
  if (matcher.hasMatch(w)) return "obscenity";
  return null;
}

export const isBlocked = (word: string, modWords?: ReadonlySet<string>) => blockReason(word, modWords) !== null;

/** Phrase-level check for free text (story titles, provenance titles): any obscenity anywhere in the string. */
export const textHasObscenity = (text: string) => matcher.hasMatch(text);

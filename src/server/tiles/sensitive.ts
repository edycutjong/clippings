// The SENSITIVE tier — a human-prunable starting set (the A3 session prunes it with real trays in front of it).
// HARD: never cut as a tile, never in a story title. SOFT: may be cut, never in the teaser row, combo-checked at filing.

/** Atrocity / extremist names, put-downs aimed at people, identity terms, hate/abuse words. */
export const HARD: ReadonlySet<string> = new Set([
  // atrocity + extremist
  "hitler", "nazi", "nazis", "holocaust", "genocide", "isis", "jihad", "jihadi", "kkk", "terrorist", "terrorists", "terrorism", "fascist",
  "massacre", "lynch", "lynching", "slavery", "slave", "slaves", "ethnic",
  // put-downs aimed at people
  "moron", "morons", "idiot", "idiots", "imbecile", "cretin", "retard", "retarded", "loser", "losers", "stupid", "dumb", "dumbass",
  "ugly", "fatso", "freak", "freaks", "trash", "scum", "vermin", "pathetic", "worthless", "creep", "creepy", "pervert", "psycho",
  "lunatic", "maniac", "crazy", "insane", "lame", "cripple", "midget", "spaz", "skank", "slut", "whore", "bimbo", "hag",
  // identity terms (religion / ethnicity / nationality-as-insult risk / sexuality / gender)
  "muslim", "muslims", "islam", "islamic", "jew", "jews", "jewish", "christian", "christians", "catholic", "hindu", "sikh",
  "buddhist", "atheist", "mormon", "arab", "arabs", "african", "asian", "asians", "mexican", "mexicans", "chinese", "black",
  "blacks", "white", "whites", "latino", "latina", "immigrant", "immigrants", "refugee", "refugees", "gay", "gays", "lesbian",
  "lesbians", "queer", "trans", "transgender", "bisexual", "homosexual", "straight", "female", "females", "male", "males",
  "woman", "women", "girl", "girls", "race", "racial", "racist", "racism", "gypsy", "gypsies",
  // hate / abuse
  "hate", "hates", "hated", "hatred", "abuse", "abused", "abuser", "molest", "pedophile", "pedo", "incest", "torture", "tortured",
  "bully", "bullied", "harass", "harassed", "stalker", "victim", "victims",
]);

/** Death / violence / war words and mild profanity: funny in a collage, risky next to a target. */
export const SOFT: ReadonlySet<string> = new Set([
  "dead", "death", "deaths", "die", "died", "dies", "dying", "corpse", "corpses", "grave", "graves", "coffin", "funeral", "doom",
  "doomed", "assassin", "assassins", "assassinate", "annihilate", "annihilated", "destroy", "destroyed", "war", "wars", "warfare",
  "bomb", "bombs", "bombed", "explode", "exploded", "explosion", "battle", "weapon", "weapons", "gun", "guns", "sword", "blade",
  "poison", "poisoned", "blood", "bloody", "wound", "wounded", "attack", "attacked", "punch", "punched", "slaughter", "execute",
  "executed", "burn", "burned", "burnt", "drown", "drowned", "crash", "crashed",
  "damn", "damned", "hell", "crap", "crappy", "sucks", "freaking", "frick", "heck", "bloody", "arse", "butt",
]);

export type Band = "hard" | "soft" | "plain";
export function band(word: string): Band {
  const w = word.toLowerCase();
  if (HARD.has(w)) return "hard";
  if (SOFT.has(w)) return "soft";
  return "plain";
}

import type { Tile } from "../../shared/types.ts";

/** The 13 fixed glue tiles — always in the type case, never scored. */
export const GLUE_WORDS = ["THE", "A", "OF", "TO", "IN", "IS", "MY", "AND", "NO", "WHY", "YOU", "!", "?"] as const;

export const glueTiles = (): Tile[] => GLUE_WORDS.map((text, i) => ({ id: `g${i}`, text, glue: true }));

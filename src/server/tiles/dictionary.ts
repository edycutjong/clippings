// Word lists (SCOWL via wordlist-english, MIT/permissive — see its Copyright file).
// DICTIONARY: English + American size 10–70 (≈ 111k words) — "is this a real word".
// COMMON: size 10 only (≈ 4k most common words) — "is this generic background English" (flavor-first rule).
import e10 from "wordlist-english/english-words-10.json";
import e20 from "wordlist-english/english-words-20.json";
import e35 from "wordlist-english/english-words-35.json";
import e40 from "wordlist-english/english-words-40.json";
import e50 from "wordlist-english/english-words-50.json";
import e55 from "wordlist-english/english-words-55.json";
import e60 from "wordlist-english/english-words-60.json";
import e70 from "wordlist-english/english-words-70.json";
import a10 from "wordlist-english/american-words-10.json";
import a20 from "wordlist-english/american-words-20.json";
import a35 from "wordlist-english/american-words-35.json";
import a40 from "wordlist-english/american-words-40.json";
import a50 from "wordlist-english/american-words-50.json";
import a55 from "wordlist-english/american-words-55.json";
import a60 from "wordlist-english/american-words-60.json";
import a70 from "wordlist-english/american-words-70.json";

const lower = (xs: string[]) => xs.filter((w) => /^[a-z]+$/.test(w));

export const DICTIONARY: ReadonlySet<string> = new Set(
  lower([...e10, ...e20, ...e35, ...e40, ...e50, ...e55, ...e60, ...e70, ...a10, ...a20, ...a35, ...a40, ...a50, ...a55, ...a60, ...a70]),
);
export const COMMON: ReadonlySet<string> = new Set(lower([...e10, ...a10]));

export const inDictionary = (w: string) => DICTIONARY.has(w);
export const isCommon = (w: string) => COMMON.has(w);

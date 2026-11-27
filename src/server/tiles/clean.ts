// Clean raw post/comment text before tokenising: strip links, handles, emails, numbers and markdown,
// then split into lower-case word tokens. Pure; unit-tested on planted cases.

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const HANDLE_RE = /(?:^|[^\w])\/?[ur]\/[A-Za-z0-9_-]+/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const NUMBER_RE = /\b\d[\d,.:/-]*\b/g;
const MARKDOWN_RE = /[*_~`>#|[\]()]/g;

export function cleanText(raw: string): string {
  return (raw ?? "")
    .replace(URL_RE, " ")
    .replace(EMAIL_RE, " ")
    .replace(HANDLE_RE, " ")
    .replace(NUMBER_RE, " ")
    .replace(MARKDOWN_RE, " ")
    .replace(/&(?:amp|lt|gt|quot|#x200B|nbsp);/gi, " ");
}

/** Lower-case alphabetic tokens. Apostrophe words are split so fragments ("don", "doesn") are visible to the selector. */
export function tokenize(raw: string): string[] {
  const out: string[] = [];
  for (const m of cleanText(raw).toLowerCase().matchAll(/[a-z]+(?:['’][a-z]+)*/g)) {
    const w = m[0];
    if (/['’]/.test(w)) {
      // contractions and possessives never become tiles: keep the stem only for "word's" possessives
      const [stem, tail] = w.split(/['’]/);
      if (tail === "s" && stem) out.push(stem);
      continue;
    }
    out.push(w);
  }
  return out;
}

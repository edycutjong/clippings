// Post titles. Both carry the reconcile marker "Clippings No. {n}" so a retried publish adopts the existing post.
export const MARKER = (n: number) => `Clippings No. ${n}`;
export const markerRe = (n: number) => new RegExp(`Clippings No\\. ${n}(?!\\d)`);

export function winnerTitle(headline: string, user: string, n: number): string {
  const tail = ` — headline by u/${user} · ${MARKER(n)}`;
  const head = headline.length + tail.length + 2 > 300 ? headline.slice(0, 300 - tail.length - 3) + "…" : headline;
  return `“${head}”${tail}`;
}

export const waitingTitle = (n: number) => `${MARKER(n)} — the presses are waiting`;

export const flairText = (n: number, filed: number) => `EDITION ${n} · ${filed} FILED`;

export const DESK_PREFIX = "Copy desk — Clippings app.";
export const deskText = () =>
  `${DESK_PREFIX} Filed headlines shared from the game land as replies here. Today's tiles are cut from this subreddit's own posts and comments.`;

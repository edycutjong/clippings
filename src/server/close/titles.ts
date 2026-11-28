// Post titles. Both carry the reconcile marker "Clippings No. {n}" so a retried publish adopts the existing post.
import { MARKER } from "../../shared/titles.ts";
export { MARKER, winnerTitle } from "../../shared/titles.ts";
export const markerRe = (n: number) => new RegExp(`Clippings No\\. ${n}(?!\\d)`);


export const waitingTitle = (n: number) => `${MARKER(n)} — the presses are waiting`;

export const flairText = (n: number, filed: number) => `EDITION ${n} · ${filed} FILED`;

export const DESK_PREFIX = "Copy desk — Clippings app.";
export const deskText = () =>
  `${DESK_PREFIX} Filed headlines shared from the game land as replies here. Today's tiles are cut from this subreddit's own posts and comments.`;

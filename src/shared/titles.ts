// Shared by the server (daily close, share text) and the webview (result card preview, stamp), so the title a player is
// shown as "tomorrow's post" is built by the same function the close posts with.
export const MARKER = (n: number) => `Clippings No. ${n}`;

export function winnerTitle(headline: string, user: string, n: number): string {
  const tail = ` — headline by u/${user} · ${MARKER(n)}`;
  const head = headline.length + tail.length + 2 > 300 ? headline.slice(0, 300 - tail.length - 3) + "…" : headline;
  return `“${head}”${tail}`;
}

/** Filing order as a word, never as "No." (that is the edition): 1 → FIRST, 6 → 6TH, 22 → 22ND. */
export function ordinal(n: number): string {
  if (n === 1) return "FIRST";
  const t = n % 100;
  const suf = t >= 11 && t <= 13 ? "TH" : ({ 1: "ST", 2: "ND", 3: "RD" } as Record<number, string>)[n % 10] ?? "TH";
  return `${n}${suf}`;
}

/** The stamp on a line that scored no scoop: its place in today's filing order. */
export const onThePage = (order: number) => `${ordinal(order)} ON THE PAGE`;

// The daily close: 13:00 UTC (08:00 ET, 20:00 WIB), matching the devvit.json cron "0 13 * * *".
export const CLOSE_HOUR_UTC = 13;

/** The first 13:00 UTC strictly after `now`. */
export function nextCloseAt(now: number): number {
  const d = new Date(now);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), CLOSE_HOUR_UTC, 0, 0);
  return t > now ? t : t + 86_400_000;
}

/** Edition dateline date (UTC date of the open). */
export const datelineDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

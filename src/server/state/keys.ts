// Redis keys — one installation = one subreddit, so keys are not prefixed by sub.
export const K = {
  current: "ed:current",
  meta: (n: number) => `ed:${n}:meta`,
  closed: (n: number) => `ed:${n}:closed`,
  tiles: (n: number) => `ed:${n}:tiles`,
  use: (n: number) => `ed:${n}:use`,
  hl: (n: number) => `ed:${n}:hl`,
  rank: (n: number) => `ed:${n}:rank`,
  spiked: (n: number) => `ed:${n}:spiked`,
  held: (n: number) => `ed:${n}:held`,
  winner: (n: number) => `ed:${n}:winner`,
  close: (n: number) => `close:${n}`,
  closing: (n: number) => `closing:${n}`,
  catchup: (n: number) => `catchup:${n}`,
  catchupSelf: (n: number) => `catchup-self:${n}`,
  recent: "words:recent",
  morgue: "morgue",
  harvestLast: "harvest:last",
  deleted: "deleted",
  paused: "settings:paused",
  user: (u: string) => `user:${u.toLowerCase()}`,
} as const;

export const RETENTION_S = 30 * 86_400;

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
  seq: (n: number) => `ed:${n}:seq`,
  byUser: (n: number) => `ed:${n}:byUser`,
  filed: (n: number, u: string) => `ed:${n}:filed:${u}`,
  votes: (n: number) => `ed:${n}:votes`,
  issued: (n: number, u: string) => `ed:${n}:issued:${u}`,
  voted: (n: number, u: string) => `ed:${n}:voted:${u}`,
  shared: (n: number) => `ed:${n}:shared`,
  sharing: (n: number, u: string) => `ed:${n}:sharing:${u}`,
  deskLock: (n: number) => `ed:${n}:desk-lock`,
  streak: (u: string) => `streak:${u.toLowerCase()}`,
} as const;

export const RETENTION_S = 30 * 86_400;

/** The closed edition's shared keys that expire at the roll (per-user keys expire where they are written). */
export const editionKeys = (n: number): string[] => [
  K.tiles(n), K.hl(n), K.rank(n), K.use(n), K.byUser(n), K.votes(n), K.seq(n), K.shared(n), K.spiked(n), K.held(n), K.closed(n),
];

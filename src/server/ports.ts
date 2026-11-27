// The two ports the game logic talks to. Devvit adapters live in devvit.ts; tests use in-memory fakes.

export type PostLite = {
  id: string;
  title: string;
  body: string;
  authorName: string;
  createdAt: number; // ms
  score: number;
  nsfw: boolean;
  spoiler: boolean;
  removed: boolean;
  spam: boolean;
  quarantined: boolean;
  stickied: boolean;
};

export type CommentLite = {
  id: string;
  postId: string;
  body: string;
  authorName: string;
  createdAt: number;
  removed: boolean;
  spam: boolean;
};

export interface RedditPort {
  appUsername(): Promise<string>;
  getNewPosts(sub: string, limit: number): Promise<PostLite[]>;
  getComments(postId: string, limit: number): Promise<CommentLite[]>;
  submitCustomPost(sub: string, title: string, postData: Record<string, unknown>, fallbackText: string): Promise<{ id: string }>;
  /** Newest app-authored posts in the home sub (publish reconcile). */
  findAppPosts(sub: string, limit: number): Promise<{ id: string; title: string }[]>;
  setPostFlair(sub: string, postId: string, text: string): Promise<void>;
  submitComment(parentId: string, text: string): Promise<{ id: string }>;
  distinguishComment(commentId: string, sticky: boolean): Promise<void>;
  editComment(commentId: string, text: string): Promise<void>;
  /** App comments on a post (desk reconcile). */
  findAppComments(postId: string): Promise<{ id: string; body: string }[]>;
  /** The user's current flair text in the sub ("" when none). */
  getUserFlair(sub: string, username: string): Promise<string>;
  setUserFlair(sub: string, username: string, text: string): Promise<void>;
}

/** The Redis subset the game uses (Devvit Redis is structurally compatible). */
export interface TxLike {
  multi(): Promise<void>;
  exec(): Promise<unknown[] | null>;
  unwatch(): Promise<unknown>;
  discard(): Promise<void>;
  set(key: string, value: string): Promise<unknown>;
  hSet(key: string, fv: Record<string, string>): Promise<unknown>;
  hIncrBy(key: string, field: string, by: number): Promise<unknown>;
  zAdd(key: string, ...m: { member: string; score: number }[]): Promise<unknown>;
}

export interface KV {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, opts?: { nx?: boolean; expiration?: Date }): Promise<string | null | undefined>;
  del(...keys: string[]): Promise<void>;
  incrBy(key: string, by: number): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fv: Record<string, string>): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hIncrBy(key: string, field: string, by: number): Promise<number>;
  hLen(key: string): Promise<number>;
  zAdd(key: string, ...m: { member: string; score: number }[]): Promise<number>;
  zRange(key: string, start: number, stop: number, opts?: { by: "rank" | "score"; reverse?: boolean }): Promise<{ member: string; score: number }[]>;
  zRem(key: string, members: string[]): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  /** Variadic BITFIELD (Devvit has bitfield, not setBit): ("get"|"set", "u1", offset[, value]) groups. */
  bitfield(key: string, ...cmds: (string | number)[]): Promise<number[]>;
  watch(...keys: string[]): Promise<TxLike>;
}

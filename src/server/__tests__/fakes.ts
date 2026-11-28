// In-memory fakes for the two ports. FakeKV implements optimistic transactions (watch → multi → exec, null on conflict).
import type { CommentLite, KV, PostLite, RedditPort, TxLike } from "../ports.ts";

type Val = string | Map<string, string> | Map<string, number>;

export class FakeKV implements KV {
  data = new Map<string, Val>();
  version = new Map<string, number>();
  failOn?: (op: string, key: string) => boolean;

  private bump(key: string) {
    this.version.set(key, (this.version.get(key) ?? 0) + 1);
  }
  private check(op: string, key: string) {
    if (this.failOn?.(op, key)) throw new Error(`injected failure: ${op} ${key}`);
  }
  private hash(key: string): Map<string, string> {
    let h = this.data.get(key);
    if (!(h instanceof Map)) {
      h = new Map<string, string>();
      this.data.set(key, h);
    }
    return h as Map<string, string>;
  }
  private zset(key: string): Map<string, number> {
    let z = this.data.get(key);
    if (!(z instanceof Map)) {
      z = new Map<string, number>();
      this.data.set(key, z);
    }
    return z as Map<string, number>;
  }

  async get(key: string) {
    const v = this.data.get(key);
    return typeof v === "string" ? v : undefined;
  }
  async set(key: string, value: string, opts?: { nx?: boolean; expiration?: Date }) {
    this.check("set", key);
    if (opts?.nx && this.data.has(key)) return null;
    this.data.set(key, value);
    this.bump(key);
    return "OK";
  }
  async del(...keys: string[]) {
    for (const k of keys) {
      this.check("del", k);
      this.data.delete(k);
      this.bump(k);
    }
  }
  async incrBy(key: string, by: number) {
    this.check("incrBy", key);
    const v = Number((await this.get(key)) ?? 0) + by;
    this.data.set(key, String(v));
    this.bump(key);
    return v;
  }
  async hGet(key: string, field: string) {
    this.check("hGet", key);
    const h = this.data.get(key);
    return h instanceof Map ? (h.get(field) as string | undefined) : undefined;
  }
  async hGetAll(key: string) {
    const h = this.data.get(key);
    return h instanceof Map ? Object.fromEntries(h as Map<string, string>) : {};
  }
  async hSet(key: string, fv: Record<string, string>) {
    this.check("hSet", key);
    const h = this.hash(key);
    let added = 0;
    for (const [f, v] of Object.entries(fv)) {
      if (!h.has(f)) added++;
      h.set(f, v);
    }
    this.bump(key);
    return added;
  }
  async hSetNX(key: string, field: string, value: string) {
    const h = this.hash(key);
    if (h.has(field)) return 0;
    h.set(field, value);
    this.bump(key);
    return 1;
  }
  async hIncrBy(key: string, field: string, by: number) {
    this.check("hIncrBy", key);
    const h = this.hash(key);
    const v = Number(h.get(field) ?? 0) + by;
    h.set(field, String(v));
    this.bump(key);
    return v;
  }
  async hLen(key: string) {
    const h = this.data.get(key);
    return h instanceof Map ? h.size : 0;
  }
  async zAdd(key: string, ...m: { member: string; score: number }[]) {
    this.check("zAdd", key);
    const z = this.zset(key);
    let added = 0;
    for (const { member, score } of m) {
      if (!z.has(member)) added++;
      z.set(member, score);
    }
    this.bump(key);
    return added;
  }
  async zRange(key: string, start: number, stop: number, opts?: { by: "rank" | "score"; reverse?: boolean }) {
    const z = this.data.get(key);
    if (!(z instanceof Map)) return [];
    const arr = [...(z as Map<string, number>)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score);
    if (opts?.reverse) arr.reverse();
    const end = stop < 0 ? arr.length + stop : stop;
    return arr.slice(start, end + 1);
  }
  async zRem(key: string, members: string[]) {
    const z = this.zset(key);
    let n = 0;
    for (const m of members) if (z.delete(m)) n++;
    this.bump(key);
    return n;
  }
  /** TTLs are recorded (seconds), not enforced — enough to assert that a key is set to expire. */
  ttl = new Map<string, number>();
  async expire(key: string, seconds: number) {
    this.ttl.set(key, seconds);
  }
  /** BITFIELD with u1 get/set groups only (all the game uses); string bits kept as a Set of offsets. */
  async bitfield(key: string, ...cmds: (string | number)[]) {
    this.check("bitfield", key);
    const bits = new Set(String(this.data.get(key) ?? "").split(",").filter(Boolean).map(Number));
    const out: number[] = [];
    for (let i = 0; i < cmds.length; ) {
      const op = cmds[i];
      if (cmds[i + 1] !== "u1") throw new Error("fake bitfield: u1 only");
      const off = Number(cmds[i + 2]);
      if (op === "get") {
        out.push(bits.has(off) ? 1 : 0);
        i += 3;
      } else if (op === "set") {
        out.push(bits.has(off) ? 1 : 0);
        if (Number(cmds[i + 3])) bits.add(off);
        else bits.delete(off);
        i += 4;
      } else throw new Error(`fake bitfield: ${String(op)}`);
    }
    this.data.set(key, [...bits].join(","));
    this.bump(key);
    return out;
  }
  async watch(...keys: string[]): Promise<TxLike> {
    const snap = new Map(keys.map((k) => [k, this.version.get(k) ?? 0]));
    const queue: (() => Promise<unknown>)[] = [];
    let open = false;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the tx object's methods need the fake KV, not the tx
    const self = this;
    const tx: TxLike = {
      async multi() {
        open = true;
      },
      async exec() {
        if ([...snap].some(([k, v]) => (self.version.get(k) ?? 0) !== v)) return null;
        // all-or-nothing like a MULTI that the server rejects: an injected failure mid-queue restores the snapshot
        const backup = new Map([...self.data].map(([k, v]) => [k, v instanceof Map ? new Map(v as Map<string, string>) : v] as [string, Val]));
        const vers = new Map(self.version);
        const out: unknown[] = [];
        try {
          for (const q of queue) out.push(await q());
        } catch (e) {
          self.data = backup;
          self.version = vers;
          throw e;
        }
        return out;
      },
      async unwatch() {
        return "OK";
      },
      async discard() {
        queue.length = 0;
      },
      async set(k, v) {
        if (!open) throw new Error("set outside multi");
        queue.push(() => self.set(k, v));
      },
      async hSet(k, fv) {
        queue.push(() => self.hSet(k, fv));
      },
      async hIncrBy(k, f, by) {
        queue.push(() => self.hIncrBy(k, f, by));
      },
      async zAdd(k, ...m) {
        queue.push(() => self.zAdd(k, ...m));
      },
    };
    return tx;
  }
}

export class FakeReddit implements RedditPort {
  posts: PostLite[];
  comments: CommentLite[];
  submitted: { id: string; title: string; postData: Record<string, unknown> }[] = [];
  flairs: { postId: string; text: string }[] = [];
  appComments: { id: string; parent: string; body: string; sticky?: boolean }[] = [];
  userFlairs = new Map<string, string>();
  calls: string[] = [];
  fail = new Set<string>();
  constructor(posts: PostLite[], comments: CommentLite[], public app = "clippings-press") {
    this.posts = posts;
    this.comments = comments;
  }
  private hit(name: string) {
    this.calls.push(name);
    if (this.fail.has(name)) throw new Error(`injected reddit failure: ${name}`);
  }
  async appUsername() {
    return this.app;
  }
  async getNewPosts(_sub: string, limit: number) {
    this.hit("getNewPosts");
    return [...this.posts].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }
  async getComments(postId: string, limit: number) {
    this.hit("getComments");
    return this.comments.filter((c) => c.postId === postId).slice(0, limit);
  }
  async submitCustomPost(_sub: string, title: string, postData: Record<string, unknown>) {
    this.hit("submitCustomPost");
    const id = `t3_new${this.submitted.length + 1}`;
    this.submitted.push({ id, title, postData });
    this.posts.push({ id, title, body: "", authorName: this.app, createdAt: Date.now(), score: 1, nsfw: false, spoiler: false, removed: false, spam: false, quarantined: false, stickied: false });
    return { id };
  }
  async findAppPosts(_sub: string, limit: number) {
    this.hit("findAppPosts");
    return this.posts.filter((p) => p.authorName === this.app).slice(-limit).reverse().map((p) => ({ id: p.id, title: p.title }));
  }
  async setPostFlair(_sub: string, postId: string, text: string) {
    this.hit("setPostFlair");
    this.flairs.push({ postId, text });
  }
  async submitComment(parent: string, body: string) {
    this.hit("submitComment");
    const id = `t1_app${this.appComments.length + 1}`;
    this.appComments.push({ id, parent, body });
    return { id };
  }
  async distinguishComment(id: string, sticky: boolean) {
    this.hit("distinguishComment");
    const c = this.appComments.find((x) => x.id === id);
    if (c) c.sticky = sticky;
  }
  async editComment(id: string, body: string) {
    this.hit("editComment");
    const c = this.appComments.find((x) => x.id === id);
    if (c) c.body = body;
  }
  async findAppComments(postId: string) {
    this.hit("findAppComments");
    return this.appComments.filter((c) => c.parent === postId).map((c) => ({ id: c.id, body: c.body }));
  }
  async getUserFlair(_sub: string, username: string) {
    return this.userFlairs.get(username) ?? "";
  }
  async setUserFlair(_sub: string, username: string, text: string) {
    this.calls.push(`userFlair ${username} ${text}`);
    this.userFlairs.set(username, text);
  }
}

import { describe, expect, it } from "vitest";
import { FakeKV } from "../__tests__/fakes.ts";
import type { TxLike } from "../ports.ts";
import { withConflictAsNull } from "./tx.ts";

/** FakeKV whose exec throws the way Devvit Redis does on a conflict (message copied from the live spike log). */
class ThrowingKV extends FakeKV {
  throwNext: string[] = [];
  override async watch(...keys: string[]): Promise<TxLike> {
    const tx = await super.watch(...keys);
    const exec = tx.exec.bind(tx);
    tx.exec = async () => {
      const m = this.throwNext.shift();
      if (m) throw new Error(m);
      return exec();
    };
    return tx;
  }
}

describe("withConflictAsNull (Devvit throws on watch conflict)", () => {
  it("turns the live 'transaction failed' throw into null so retry loops retry", async () => {
    const base = new ThrowingKV();
    base.throwNext.push("2 UNKNOWN: redis: transaction failed");
    const kv = withConflictAsNull(base);
    let landed = false;
    let tries = 0;
    for (let i = 0; i < 3 && !landed; i++) {
      tries++;
      const tx = await kv.watch("w");
      await tx.multi();
      await tx.hIncrBy("u", "wins", 1);
      landed = !!(await tx.exec());
    }
    expect(landed).toBe(true);
    expect(tries).toBe(2);
    expect(await kv.hGet("u", "wins")).toBe("1");
  });

  it("still throws any other error", async () => {
    const base = new ThrowingKV();
    base.throwNext.push("redis: connection reset");
    const kv = withConflictAsNull(base);
    const tx = await kv.watch("w");
    await tx.multi();
    await expect(tx.exec()).rejects.toThrow("connection reset");
  });

  it("passes plain commands through unchanged", async () => {
    const kv = withConflictAsNull(new FakeKV());
    await kv.set("a", "1");
    expect(await kv.get("a")).toBe("1");
  });
});

/** Shaped like Devvit's RedisClient/TxClient: class instances with #private state, which break if `this` is the Proxy. */
class PrivateTx {
  #queue: string[] = [];
  #conflict: boolean;
  constructor(conflict: boolean) {
    this.#conflict = conflict;
  }
  async multi() {}
  async hSet(k: string) {
    this.#queue.push(k);
    return this;
  }
  async exec() {
    if (this.#conflict) throw new Error("2 UNKNOWN: redis: transaction failed");
    return this.#queue.map(() => 1);
  }
  async unwatch() {
    return "OK";
  }
  async discard() {}
}
class PrivateRedis {
  #store = new Map<string, string>();
  #conflicts: boolean[];
  constructor(conflicts: boolean[]) {
    this.#conflicts = conflicts;
  }
  async get(k: string) {
    return this.#store.get(k);
  }
  async set(k: string, v: string) {
    this.#store.set(k, v);
    return "OK";
  }
  async watch() {
    return new PrivateTx(this.#conflicts.shift() ?? false);
  }
}

describe("withConflictAsNull on classes with #private fields", () => {
  it("keeps `this` as the real instance for plain calls, watch, and tx methods", async () => {
    const kv = withConflictAsNull(new PrivateRedis([true, false]) as unknown as import("../ports.ts").KV);
    await kv.set("a", "1");
    expect(await kv.get("a")).toBe("1");
    const t1 = await kv.watch("a");
    await t1.multi();
    await t1.hSet("h", { f: "1" });
    expect(await t1.exec()).toBeNull();
    const t2 = await kv.watch("a");
    await t2.multi();
    await t2.hSet("h", { f: "1" });
    expect(await t2.exec()).toEqual([1]);
  });
});

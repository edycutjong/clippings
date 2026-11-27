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

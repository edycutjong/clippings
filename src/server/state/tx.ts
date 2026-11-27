import type { KV, TxLike } from "../ports.ts";

/**
 * Devvit Redis THROWS on a watch conflict ("2 UNKNOWN: redis: transaction failed", seen live in the P1a spike on
 * 2026-11-28) where the game's port contract — and node-redis — return null. Normalise at the adapter boundary so every
 * `landed = !!(await tx.exec())` retry loop retries instead of failing on the first conflict. Any other error still throws.
 */
export const TX_CONFLICT = /transaction failed/i;

function bindAll<T extends object>(target: T, override: Partial<Record<PropertyKey, unknown>>): T {
  return new Proxy(target, {
    get(t, p) {
      if (p in override) return override[p];
      const v = Reflect.get(t, p, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

export function withConflictAsNull(base: KV): KV {
  const watch = async (...keys: string[]): Promise<TxLike> => {
    const tx = await base.watch(...keys);
    const exec = async () => {
      try {
        return await tx.exec();
      } catch (e) {
        if (TX_CONFLICT.test(String(e))) return null;
        throw e;
      }
    };
    return bindAll(tx, { exec });
  };
  return bindAll(base, { watch });
}

import type { KV } from "../ports.ts";
import { K } from "../state/keys.ts";

// User flair on a win (C2). Never overwrites a flair the user chose: only an empty flair or our own last text is replaced.
export async function winnerFlair(
  kv: KV,
  flair: { get(user: string): Promise<string | undefined>; set(user: string, text: string): Promise<void> },
  user: string,
): Promise<"set" | "kept-user-flair"> {
  const s = await kv.hGetAll(K.user(user));
  const wins = Number(s.wins ?? 0);
  const current = (await flair.get(user)) ?? "";
  if (current && current !== (s.appFlair ?? "")) return "kept-user-flair";
  const text = wins > 1 ? `Front-page byline ×${wins}` : "Front-page byline";
  await flair.set(user, text);
  await kv.hSet(K.user(user), { appFlair: text });
  return "set";
}

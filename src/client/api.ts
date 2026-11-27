// Thin fetch layer: every call returns { status, body } so the UI can branch on 401/409/422 without exceptions.
import type { ArchiveRow, EditionView, FiledLine, PairView } from "../shared/types.ts";

export type Res<T> = { status: number; body: T & { error?: string; code?: string } };

async function call<T>(path: string, init?: RequestInit): Promise<Res<T>> {
  try {
    const r = await fetch(path, init);
    const body = (await r.json().catch(() => ({}))) as T & { error?: string; code?: string };
    return { status: r.status, body };
  } catch {
    return { status: 0, body: { error: "The press jammed — your tiles are kept, try again", code: "network" } as T & { error: string; code: string } };
  }
}

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  edition: () => call<EditionView>("/api/edition"),
  file: (tileIds: string[], edition: number) => call<{ headline: FiledLine; filedCount: number }>("/api/file", post({ tileIds, edition })),
  pairs: (n = 3) => call<{ pairs: PairView[]; issued: number; cap: number; available: number }>(`/api/pairs?n=${n}`),
  vote: (a: string, b: string, winner: string) => call<{ topId: string | null; topChanged: boolean; rank: number | null; votedCount: number }>("/api/vote", post({ a, b, winner })),
  share: (edition: number) => call<{ commentId: string }>("/api/share", post({ edition })),
  archive: (cursor = 0) => call<{ rows: ArchiveRow[]; next: number | null }>(`/api/archive?cursor=${cursor}`),
  height: (h: number, w: number, mode: string) => call<{ ok: boolean }>("/api/height", post({ h, w, mode })),
};

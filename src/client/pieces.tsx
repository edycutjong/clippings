// The cut-paper vocabulary: one Tile, one CutLine renderer (front page, top line, vote, result, morgue), one Stamp.
import type { ReactNode } from "react";
import type { EditionView, FiledLine, Tile } from "../shared/types.ts";
import { stampLabel } from "../shared/titles.ts";

const GLUE = new Set(["THE", "A", "OF", "TO", "IN", "IS", "MY", "AND", "NO", "WHY", "YOU", "!", "?"]);

export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A small, stable tilt per tile so the column reads as hand-glued, never re-shuffled between renders. */
const tilt = (seed: string) => `${(((hash(seed) % 7) - 3) * 0.55).toFixed(2)}deg`;

export type Part = { key: string; text: string; stock?: number; glue?: boolean; house?: boolean };

export const partsFromTiles = (ids: string[], byId: Map<string, Tile>): Part[] =>
  ids.map((id, i) => {
    const t = byId.get(id);
    return { key: `${id}-${i}`, text: t?.text ?? "…", stock: t?.stock, glue: t?.glue, house: t?.house };
  });

/** Lines from another edition only have text: re-cut them with a stable stock per word so they still read as clippings. */
export function partsFromText(text: string, seed: string): Part[] {
  const tokens = text.match(/[^\s!?]+|[!?]/g) ?? [];
  return tokens.map((w, i) => ({ key: `${seed}-${i}`, text: w, glue: GLUE.has(w), stock: hash(`${seed}:${w}`) % 5 }));
}

export function Scrap({ p, size = "sm", className = "" }: { p: Part; size?: "sm" | "md"; className?: string }) {
  const cls = p.glue ? "glue" : `s${p.stock ?? 0}`;
  return (
    <span className={`tile ${size} ${cls} ${p.house ? "house" : ""} ${className}`} style={{ ["--r" as string]: tilt(p.key) }}>
      <span className="paper">{p.text}</span>
    </span>
  );
}

/** The signature: a filed headline as cut paper. `one` keeps it to a single row (front-page top line). */
export function CutLine({ parts, one, size = "sm", label }: { parts: Part[]; one?: boolean; size?: "sm" | "md"; label: string }) {
  return (
    <div className={`cutline ${one ? "one" : ""}`} role="img" aria-label={`headline: ${label}`}>
      {bindPunct(parts, (p) => p.text).map((g) =>
        g.length === 1 ? (
          <Scrap key={g[0]!.key} p={g[0]!} size={size} />
        ) : (
          <span key={g[0]!.key} className="bind">
            {g.map((p) => (
              <Scrap key={p.key} p={p} size={size} />
            ))}
          </span>
        ),
      )}
    </div>
  );
}

/** "!" and "?" are glued to the tile before them, so a wrapped line never strands the punctuation on a row of its own. */
export function bindPunct<T>(items: T[], text: (t: T) => string): T[][] {
  const out: T[][] = [];
  for (const it of items) {
    const tx = text(it);
    if ((tx === "!" || tx === "?") && out.length) out[out.length - 1]!.push(it);
    else out.push([it]);
  }
  return out;
}

export function TileButton({
  t,
  count,
  used,
  size = "md",
  onTap,
  pasted,
  placed,
}: {
  t: Tile;
  count?: number;
  /** on the rail (the player's own line): the label names it, never a tray freshness it was not given */
  placed?: boolean;
  used?: boolean;
  size?: "sm" | "md";
  onTap: (el: HTMLElement) => void;
  pasted?: boolean;
}) {
  const cls = t.glue ? "glue" : `s${t.stock ?? 0}`;
  const label = placed ? `in your headline: ${t.text}, tap to take it out` : t.glue ? `glue tile: ${t.text}` : t.house ? `house tile: ${t.text}` : `tile: ${t.text}, cut from a post${count ? `, filed ${count === 1 ? "once" : `${count} times`} today` : ", fresh"}`;
  return (
    <button
      type="button"
      className={`tile ${size} ${cls} ${t.house ? "house" : ""} ${used ? "used" : ""} ${pasted ? "paste" : ""}`}
      style={{ ["--r" as string]: tilt(t.id) }}
      aria-label={label}
      aria-disabled={used || undefined}
      onClick={used ? undefined : (e) => onTap(e.currentTarget)}
    >
      <span className="paper">{t.text}</span>
      {count && !used && !t.house && !t.glue ? <span className="count">×{count}</span> : null}
    </button>
  );
}

/** The only component allowed to use --after. Red is earned (a scoop, the winner's FRONT PAGE); a line that scored nothing
 *  is still stamped, in press-black ink (`ink`), so the colour never congratulates a non-achievement. */
export function Stamp({ children, on, ink, className = "" }: { children: ReactNode; on: boolean; ink?: boolean; className?: string }) {
  return <span className={`stamp ${on ? "on" : "set"} ${ink ? "ink" : ""} ${className}`}>{children}</span>;
}

export function countdown(ms: number): string {
  if (ms <= 0) return "closing now";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export const dateLabel = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Rendered width: words joined by a space, ! and ? attach (same rule as the server's column check). */
export function lineText(texts: string[]): string {
  let out = "";
  for (const t of texts) out += out && t !== "!" && t !== "?" ? ` ${t}` : t;
  return out;
}

export const MAX_TILES = 8;
export const postUrl = (id: string) => `https://www.reddit.com/comments/${id.replace(/^t3_/, "")}`;
export const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** "The Clippings" as outlined blackletter: the launch plate in index.html carries the path (#np-glyphs, pre-generated from
 *  UnifrakturMaguntia glyph outlines, OFL) and this draws it again with <use>, so it ships once and costs no font request.
 *  The viewBox is 100 units tall, so `height: 1em` sets it at the nameplate's font size. */
const NP_VIEWBOX = "0 -76.8 564 100";
export function Nameplate({ small }: { small?: boolean }) {
  return (
    <h1 className={`nameplate ${small ? "small" : ""}`} aria-label="The Clippings">
      <svg className="np" viewBox={NP_VIEWBOX} aria-hidden="true" focusable="false">
        <use href="#np-glyphs" />
      </svg>
    </h1>
  );
}

/** "1 pair" / "2 pairs" — every count a player reads goes through this. */
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const stampText = (f: FiledLine): string => stampLabel(f.scoop, f.order);
export function stampNote(f: FiledLine, view: EditionView): string {
  // the first filer of a day has nothing to judge yet (your own line is never dealt): no promise of judging then
  if (f.scoop <= 0) return view.me?.pairsLeft ? "The desk has your line — judging is open" : "The desk has your line";
  const byId = new Map(view.tiles.map((t) => [t.id, t]));
  const k = new Set(f.tiles.filter((id) => { const t = byId.get(id); return t && !t.glue && !t.house; })).size;
  return `you were first to use ${f.scoop} of ${plural(k, "community word", "community words")} today`;
}

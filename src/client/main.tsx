import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { EditionView, Tile } from "../shared/types.ts";
import "./fonts.css";
import "./styles.css";

function countdown(ms: number): string {
  if (ms <= 0) return "closing now";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `closes in ${h}h ${String(m).padStart(2, "0")}m`;
}

function TileChip({ t }: { t: Tile }) {
  const cls = t.glue ? "tile glue" : `tile s${t.stock ?? 0}${t.house ? " house" : ""}`;
  return <span className={cls} title={t.house ? "HOUSE tile: from our newsroom list on a quiet day" : undefined}>{t.text}</span>;
}

function App() {
  const [view, setView] = useState<EditionView | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    fetch("/api/edition")
      .then((r) => r.json() as Promise<EditionView>)
      .then(setView)
      .catch(() => setError(true));
    // spike: report the real inline height once (dimensions only, no user data)
    const mode = window.innerHeight > 700 ? "expanded" : "inline";
    void fetch("/api/height", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ h: window.innerHeight, w: window.innerWidth, mode }) }).catch(() => {});
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  if (error) return <div className="page"><p className="empty">The press jammed. Pull to refresh.</p></div>;
  if (!view) return <div className="page"><p className="empty">Setting type…</p></div>;
  const ed = view.edition;
  if (!ed) return <div className="page"><h1 className="nameplate">Clippings</h1><p className="empty">The first edition is being set. A moderator can open it from the subreddit menu.</p></div>;

  const cut = view.tiles.filter((t) => !t.glue);
  const glue = view.tiles.filter((t) => t.glue);
  const date = new Date(ed.openedAt ?? view.now).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return (
    <main className="page">
      <header className="masthead">
        <h1 className="nameplate">Clippings</h1>
      </header>
      <div className="dateline">
        <span>No. {ed.n} · {date}</span>
        <span className={view.paused ? "paused" : undefined}>{view.paused ? "PAUSED BY THE MODS" : countdown((ed.closesAt ?? 0) - now)}</span>
      </div>
      <div className="kicker">
        <span className="story">{ed.story ? `Today's story · “${ed.story.title}”` : "Today's cuttings"}</span>
        <small>{ed.newWords} new words</small>
      </div>
      <div className="tray" aria-label="Today's tiles">
        {cut.map((t) => <TileChip key={t.id} t={t} />)}
      </div>
      <div className="section">Type case</div>
      <div className="tray" aria-label="Glue tiles">
        {glue.map((t) => <TileChip key={t.id} t={t} />)}
      </div>
      <p className="credit"><b>{view.credit}</b> · the best headline titles tomorrow's post</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

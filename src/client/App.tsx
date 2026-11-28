// One route, card states, not pages: front → compose → filed (stamp) → vote → result; the morgue in expanded mode.
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { getWebViewMode, requestExpandedMode } from "@devvit/web/client";
import type { EditionView, FiledLine, Tile } from "../shared/types.ts";
import { api } from "./api.ts";
import { appReady, journeyProgress, journeyStart } from "./journey.ts";
import { CutLine, MAX_TILES, Nameplate, Scrap, Stamp, TileButton, countdown, dateLabel, partsFromText, partsFromTiles, reducedMotion, plural, stampNote, stampText } from "./pieces.tsx";

// everything after the front page is one lazy chunk; it is fetched right after the first paint (see App), so taps don't wait
const loadScreens = () => import("./screens.tsx");
const Composer = lazy(() => loadScreens().then((m) => ({ default: m.Composer })));
const Vote = lazy(() => loadScreens().then((m) => ({ default: m.Vote })));
const Result = lazy(() => loadScreens().then((m) => ({ default: m.Result })));
const Morgue = lazy(() => loadScreens().then((m) => ({ default: m.Morgue })));
const How = lazy(() => loadScreens().then((m) => ({ default: m.How })));

type Screen = "front" | "compose" | "vote" | "result" | "morgue" | "how";

function webMode(): "inline" | "expanded" {
  try {
    return getWebViewMode();
  } catch {
    return window.innerHeight > 700 ? "expanded" : "inline";
  }
}
let seenThisSession = false;
const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* private mode: drafts just don't persist */
    }
  },
};

export function App() {
  const [view, setView] = useState<EditionView | null>(null);
  const [failed, setFailed] = useState(false);
  const [screen, setScreen] = useState<Screen>("front");
  const [now, setNow] = useState(Date.now());
  const [placed, setPlaced] = useState<string[]>([]);
  const [justFiled, setJustFiled] = useState(false);
  const [movedTop, setMovedTop] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const mode = useMemo(webMode, []);

  // the launch plate in index.html (outlined nameplate + "setting TYPE…" scraps) covers the card until there is something
  // real to show: today's paper or the jam message. It fades out once and is never shown again in this session.
  useEffect(() => {
    if (view || failed) document.body.classList.add("ready");
  }, [view, failed]);

  // a refresh that fails while a good paper is on screen keeps it (a blip after filing must not hide the stamp);
  // only a first load with nothing to show falls back to the "press jammed" card
  const shown = useRef<EditionView | null>(null);
  const load = useCallback(async () => {
    const r = await api.edition();
    if (r.status !== 200) {
      if (!shown.current) setFailed(true);
      return null;
    }
    setFailed(false);
    shown.current = r.body;
    setView(r.body);
    return r.body;
  }, []);

  useEffect(() => {
    void load().then((v) => {
      if (!v?.edition) return;
      appReady();
      // a logged-out draft survives the login round trip — only for this post AND this edition (tile ids repeat daily)
      const raw = store.get(draftKey(v));
      if (raw) {
        const d = JSON.parse(raw) as { ids: string[]; texts: string[] };
        const byId = new Map(v.tiles.map((t) => [t.id, t]));
        if (d.ids.every((id, i) => byId.get(id)?.text === d.texts[i]) && !v.me?.filed) {
          setPlaced(d.ids);
          if (v.user) setScreen("compose");
        } else store.set(draftKey(v), null);
      }
      if (mode === "expanded" && store.get("clip:intent") === "morgue") setScreen("morgue");
      store.set("clip:intent", null);
    });
    void api.height(window.innerHeight, window.innerWidth, mode);
    // prefetch the screens chunk once the front page has painted (two frames), so "Cut today's headline" opens at once
    requestAnimationFrame(() => requestAnimationFrame(() => void loadScreens().catch(() => {})));
    const id = setInterval(() => setNow(Date.now()), 30_000);
    // coming back to the tab ticks the clock at once, so a post left open across the close refreshes without waiting 30 s
    const onVisible = () => document.visibilityState === "visible" && setNow(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, mode]);

  // the close can land while the post is open: once the edition is frozen or past due (plus a minute and a half for the close
  // itself), re-fetch at most once a minute until the next edition arrives (its closesAt is a day out, which stops this), and give
  // up 30 minutes after due. Front page only — never under a player mid-compose or mid-vote.
  const lastReload = useRef(0);
  useEffect(() => {
    const due = view?.edition?.closesAt;
    if (!due || view?.paused || screen !== "front") return;
    const overdue = now >= due + 90_000 || (view?.closed && now >= due);
    if (!overdue || now > due + 30 * 60_000 || Date.now() - lastReload.current < 60_000) return;
    lastReload.current = Date.now();
    void load();
  }, [now, view, screen, load]);

  // a new edition arrived (the close rolled while the post was open): the old tray's ids mean other words today, so it is dropped
  const prevView = useRef<EditionView | null>(null);
  useEffect(() => {
    const pv = prevView.current;
    if (pv?.edition && view?.edition && pv.edition.n !== view.edition.n) {
      store.set(draftKey(pv), null);
      setPlaced([]);
      setJustFiled(false);
    }
    prevView.current = view;
  }, [view]);

  if (failed) return <Shell><p className="empty">The press jammed, so today’s front page could not load. Nothing you filed is lost. <button className="link" onClick={() => void load()}>Try again</button></p></Shell>;
  if (!view) return <Shell><p className="empty">Setting type…</p></Shell>;
  if (!view.edition) return <Shell><Nameplate /><p className="empty">The first edition is at the printer. A moderator can open it from the subreddit menu.</p></Shell>;

  const ed = view.edition;
  const filed = view.me?.filed ?? null;
  const closesIn = view.paused ? "PAUSED BY THE MODS" : view.closed ? "at the press · next edition in a moment" : `closes ${countdown((ed.closesAt ?? 0) - now)}`;
  const openMorgue = (e: ReactMouseEvent) => {
    if (mode === "expanded") return setScreen("morgue");
    store.set("clip:intent", "morgue");
    try {
      requestExpandedMode(e.nativeEvent, "expanded");
    } catch {
      setScreen("morgue");
    }
  };
  const startCompose = (first?: string) => {
    setNote(null);
    if (first) journeyStart(); // first committed tile tap (never on view)
    if (first && !placed.includes(first)) setPlaced((p) => [...p, first].slice(0, MAX_TILES));
    setScreen("compose");
  };
  const onFiled = (line: FiledLine) => {
    journeyStart(); // a restored draft can be filed without a fresh tile tap: the journey still begins at an explicit action
    journeyProgress(0.5, "filed");
    store.set(draftKey(view), null);
    setPlaced([]);
    setJustFiled(true);
    setScreen("front");
    void load();
    setView((v) => (v && v.me ? { ...v, me: { ...v.me, filed: line, streak: line.streak } } : v));
  };

  return (
    <Shell wide={mode === "expanded"}>
      <Suspense fallback={<p className="empty">Setting type…</p>}>
      {screen === "front" && (
        <Front
          view={view}
          closesIn={closesIn}
          filed={filed}
          justFiled={justFiled}
          movedTop={movedTop}
          onTeaser={(id) => startCompose(id)}
          onCut={() => startCompose()}
          onJudge={() => setScreen("vote")}
          onResult={() => setScreen("result")}
          onMorgue={openMorgue}
          onHow={() => setScreen("how")}
        />
      )}
      {screen === "compose" && (
        <Composer
          view={view}
          closesIn={closesIn}
          placed={placed}
          setPlaced={(p) => {
            setPlaced(p);
            store.set(draftKey(view), p.length ? JSON.stringify({ ids: p, texts: p.map((id) => view.tiles.find((t) => t.id === id)?.text ?? "") }) : null);
          }}
          note={note}
          setNote={setNote}
          onBack={() => setScreen("front")}
          onFiled={onFiled}
          onPressed={() => void load()}
        />
      )}
      {screen === "vote" && (
        <Vote
          view={view}
          onDone={async (moved) => {
            setMovedTop(moved);
            setJustFiled(false);
            await load();
            setScreen("result");
          }}
        />
      )}
      {screen === "result" && filed && (
        <Result view={view} filed={filed} closesIn={closesIn} onMorgue={openMorgue} onJudge={() => setScreen("vote")} onFront={() => setScreen("front")} reload={load} />
      )}
      {screen === "result" && !filed && <Front view={view} closesIn={closesIn} filed={null} justFiled={false} movedTop={false} onTeaser={startCompose} onCut={() => startCompose()} onJudge={() => {}} onResult={() => {}} onMorgue={openMorgue} onHow={() => setScreen("how")} />}
      {screen === "morgue" && <Morgue onFront={() => setScreen("front")} />}
      {screen === "how" && <How onBack={() => setScreen("front")} />}
      </Suspense>
    </Shell>
  );
}

const draftKey = (v: EditionView) => `clip:draft:${v.edition?.postId ?? "?"}:${v.edition?.n ?? 0}`;


/** SnipIntro: first visit only, 1.2 s, inside the fold: a real (cleaned) post title is cut into tiles. Tap anywhere to skip. Off under reduced motion. */
function SnipIntro({ text, real, sub, onDone }: { text: string; real: boolean; sub: string; onDone: () => void }) {
  const parts = useMemo(() => partsFromText(text, "snip"), [text]);
  useEffect(() => {
    const t = setTimeout(onDone, 1200);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <button className="snip" onClick={onDone} aria-label="Skip the intro">
      <span className="snipcap">{real ? `from a post in r/${sub}` : "how a headline gets cut"}</span>
      <span className="sniptitle">{text}</span>
      <span className="snipblade" aria-hidden="true">✂</span>
      <span className="snipcut" aria-hidden="true">
        {parts.map((pt, i) => (
          <span key={pt.key} className="snipbit" style={{ animationDelay: `${0.42 + i * 0.07}s` }}>
            <Scrap p={pt} />
          </span>
        ))}
      </span>
    </button>
  );
}

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return <main className={`card ${wide ? "wide" : ""}`}>{children}</main>;
}


// ------------------------------------------------------------------ front page
function Front(p: {
  view: EditionView;
  closesIn: string;
  filed: FiledLine | null;
  justFiled: boolean;
  movedTop: boolean;
  onTeaser: (id: string) => void;
  onCut: () => void;
  onJudge: () => void;
  onResult: () => void;
  onMorgue: (e: ReactMouseEvent) => void;
  onHow: () => void;
}) {
  const { view, filed } = p;
  const ed = view.edition!;
  const byId = useMemo(() => new Map(view.tiles.map((t) => [t.id, t])), [view.tiles]);
  const ref = useRef<HTMLDivElement>(null);
  const teaserRef = useRef<HTMLDivElement>(null);
  const [teaserN, setTeaserN] = useState(6);
  const [showTop, setShowTop] = useState(true);
  const firstVisit = useMemo(() => !seenThisSession && !store.get("clip:seen"), []);
  useEffect(() => {
    seenThisSession = true; // storage may be blocked in the webview: the session flag keeps the intro to once per load
    store.set("clip:seen", "1");
  }, []);
  const [snipping, setSnipping] = useState(() => firstVisit && !filed && !reducedMotion());
  const endSnip = useCallback(() => setSnipping(false), []);

  // the measured card decides (teaser ladder): 6 teasers → … → 2 → collapse the top-line row. Never clip, never scroll,
  // and never strand one tile alone on a second row
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const kids = teaserRef.current ? (Array.from(teaserRef.current.children) as HTMLElement[]) : [];
    const orphan = kids.length > 2 && kids[kids.length - 1]!.offsetTop > kids[kids.length - 2]!.offsetTop + 4;
    const over = el.scrollHeight > el.clientHeight + 1;
    if ((over || orphan) && teaserN > 2) setTeaserN(teaserN - 1);
    else if (over && showTop) setShowTop(false);
  }, [teaserN, showTop, view, filed]);

  const teasers = view.teaser.map((id) => byId.get(id)).filter((t): t is Tile => !!t);
  const fresh = teasers.filter((t) => !view.use[t.id]).concat(teasers.filter((t) => view.use[t.id]));
  const y = view.yesterday;
  const top = view.top[0];
  const pairsLeft = view.me?.pairsLeft ?? 0;

  return (
    <div className={`state front ${p.justFiled ? "jolt" : ""}`} ref={ref}>
      <header className="mast">
        <Nameplate />
        <div className="dbl" />
        <div className="dateline">
          <span>No. {ed.n} · {dateLabel(ed.openedAt ?? view.now)}</span>
          <span>r/{view.sub}</span>
        </div>
      </header>
      {view.post && (
        <p className="poststrip">
          {view.post.ranLine ? <>No. {view.post.n} ran as “{view.post.ranLine.text}”</> : <>No. {view.post.n}’s post</>} · today’s paper is No. {ed.n}
        </p>
      )}
      <div className="kicker">
        <span>Above the fold</span>
        <small className={view.paused ? "paused" : ""}>{p.closesIn}</small>
      </div>
      <section className="fold">
        {snipping && <SnipIntro text={view.snip.text} real={view.snip.real} sub={view.sub} onDone={endSnip} />}
        {y ? (
          <>
            <CutLine parts={partsFromText(y.text, `y${y.n}`)} label={y.text} size="md" />
            <p className="byline winby">
              <Stamp on={false} className="fp">FRONT PAGE</Stamp>
              <span>by <b>u/{y.user}</b> · {y.chosenBy === "votes" ? "won on votes" : y.scoop > 0 ? "won on scoop" : "first filed, no votes"}</span>
            </p>
            {y.srcPosts > 0 && <p className="byline">Cut from {plural(y.srcPosts, "thread", "threads")} by {plural(y.srcAuthors, "redditor", "redditors")}</p>}
          </>
        ) : (
          <p className="waiting">No. {ed.n}: cut a headline from this sub’s own words. Today’s best line becomes the title of tomorrow’s post.</p>
        )}
      </section>
      {showTop && (
        <>
          <div className="kicker">
            <span>{filed && !(p.movedTop && top) ? "Your line, filed" : "Today’s top line"}</span>
            <small>{view.filedCount} filed</small>
          </div>
          {p.movedTop && top ? (
            <CutLine parts={partsFromTiles(top.tiles, byId)} one label={top.text} />
          ) : filed ? (
            <CutLine parts={partsFromTiles(filed.tiles, byId)} one label={filed.text} />
          ) : top ? (
            <CutLine parts={partsFromTiles(top.tiles, byId)} one label={top.text} />
          ) : (
            <p className="hint">Be the first headline today.</p>
          )}
          {p.movedTop && top && <p className="pencil">your votes moved this line to the top</p>}
        </>
      )}
      {!filed && (
        <>
          <div className="kicker">
            <span className="story">Today’s cuttings</span>
            <small>{ed.n > 1 ? `${ed.newWords} new since yesterday` : `${plural(ed.newWords, "word", "words")}, all new`}</small>
          </div>
          <div className="teaser" ref={teaserRef} aria-label="Today's tiles — tap one to start">
            {fresh.slice(0, teaserN).map((t) => (
              <TileButton key={t.id} t={t} count={view.use[t.id]} onTap={() => p.onTeaser(t.id)} />
            ))}
          </div>
          <button className="stampbtn wide" onClick={p.onCut}>Cut today’s headline</button>
        </>
      )}
      {filed && (
        <div className="filedrow">
          <Stamp on={p.justFiled} ink={filed.scoop <= 0}>{stampText(filed)}</Stamp>
          <p className="stampnote">{stampNote(filed, view)}</p>
          {pairsLeft > 0 ? (
            <button className="stampbtn wide" onClick={p.onJudge}>Judge today’s headlines</button>
          ) : (
            <button className="stampbtn wide" onClick={p.onResult}>Your result</button>
          )}
        </div>
      )}
      <p className="credit">{view.credit.startsWith("Tiles ") ? `Today’s tiles: ${view.credit.slice(6)}` : view.credit}</p>
      <footer className="foot">
        <button className="link" onClick={p.onMorgue}>Past front pages</button>
        <button className="link" onClick={p.onHow}>How it works</button>
      </footer>
    </div>
  );
}

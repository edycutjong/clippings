// One route, card states, not pages: front → compose → filed (stamp) → vote → result; the morgue in expanded mode.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { getWebViewMode, navigateTo, requestExpandedMode, showLoginPrompt } from "@devvit/web/client";
import type { ArchiveRow, EditionView, FiledLine, PairView, Tile } from "../shared/types.ts";
import { api } from "./api.ts";
import { appReady, journeyEnd, journeyProgress, journeyStart } from "./journey.ts";
import { CutLine, Scrap, Stamp, TileButton, countdown, dateLabel, lineText, partsFromText, partsFromTiles } from "./pieces.tsx";

type Screen = "front" | "compose" | "vote" | "result" | "morgue" | "how";
const QUICK_GLUE = ["THE", "OF", "TO", "IS", "MY", "!"];
const MAX_TILES = 8;
const PAGE_H = 147;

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
const postUrl = (id: string) => `https://www.reddit.com/comments/${id.replace(/^t3_/, "")}`;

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
    </Shell>
  );
}

const draftKey = (v: EditionView) => `clip:draft:${v.edition?.postId ?? "?"}:${v.edition?.n ?? 0}`;

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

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

function Nameplate({ small }: { small?: boolean }) {
  return <h1 className={`nameplate ${small ? "small" : ""}`}>The Clippings</h1>;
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
  const [teaserN, setTeaserN] = useState(4);
  const [showTop, setShowTop] = useState(true);
  const firstVisit = useMemo(() => !seenThisSession && !store.get("clip:seen"), []);
  useEffect(() => {
    seenThisSession = true; // storage may be blocked in the webview: the session flag keeps the intro to once per load
    store.set("clip:seen", "1");
  }, []);
  const [snipping, setSnipping] = useState(() => firstVisit && !filed && !reducedMotion());
  const endSnip = useCallback(() => setSnipping(false), []);

  // the measured card decides (teaser ladder): 4 teasers → 2 → collapse the top-line row. Never clip, never scroll.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight + 1) {
      if (teaserN > 2) setTeaserN(2);
      else if (showTop) setShowTop(false);
    }
  }, [teaserN, showTop, view, filed]);

  const teasers = view.teaser.map((id) => byId.get(id)).filter((t): t is Tile => !!t);
  const fresh = teasers.filter((t) => !view.use[t.id]).concat(teasers.filter((t) => view.use[t.id]));
  const y = view.yesterday;
  const top = view.top[0];
  const pairsLeft = view.me?.pairsLeft ?? 0;
  const story = ed.story;

  return (
    <div className="state front" ref={ref}>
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
            <CutLine parts={partsFromText(y.text, `y${y.n}`)} label={y.text} />
            <p className="byline">
              headline by <b>u/{y.user}</b> · No. {y.n} · {y.chosenBy === "votes" ? "chosen by votes" : "chosen by scoop — no votes cast"}
            </p>
            <p className="byline">cut from {y.srcPosts} posts by {y.srcAuthors} redditors</p>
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
            <span className="story">{story ? <>Today’s story · “{story.title}”</> : "Today’s cuttings"}</span>
            <small>{ed.newWords} new words</small>
          </div>
          <div className="teaser" aria-label="Today's tiles — tap one to start">
            {fresh.slice(0, teaserN).map((t) => (
              <TileButton key={t.id} t={t} count={view.use[t.id]} onTap={() => p.onTeaser(t.id)} />
            ))}
          </div>
          <button className="stampbtn wide" onClick={p.onCut}>Cut today’s headline</button>
        </>
      )}
      {filed && (
        <div className="filedrow">
          <Stamp on={p.justFiled}>{stampText(filed)}</Stamp>
          <p className="stampnote">{stampNote(filed, view)}</p>
          {pairsLeft > 0 ? (
            <button className="stampbtn wide" onClick={p.onJudge}>Judge today’s headlines</button>
          ) : (
            <button className="stampbtn wide" onClick={p.onResult}>Your result</button>
          )}
        </div>
      )}
      <p className="credit">{view.credit}</p>
      <footer className="foot">
        {firstVisit && !filed ? (
          <span className="hintline">Tap a cutting to start a headline</span>
        ) : (
          <button className="link" onClick={p.onMorgue}>Past front pages</button>
        )}
        <button className="link" onClick={p.onHow}>How it works</button>
      </footer>
    </div>
  );
}

function stampText(f: FiledLine): string {
  if (f.scoop <= 0) return `ON THE PAGE · No. ${f.order}`;
  return f.order === 1 ? `FIRST ON THE PAGE · SCOOP ${f.scoop}` : `SCOOP · ${f.scoop}`;
}
function stampNote(f: FiledLine, view: EditionView): string {
  if (f.scoop <= 0) return "The desk has your line — judging opens now";
  const byId = new Map(view.tiles.map((t) => [t.id, t]));
  const k = new Set(f.tiles.filter((id) => { const t = byId.get(id); return t && !t.glue && !t.house; })).size;
  return `you were first to use ${f.scoop} of ${k} community ${k === 1 ? "word" : "words"} today`;
}

// ------------------------------------------------------------------ composer
function Composer(p: {
  view: EditionView;
  closesIn: string;
  placed: string[];
  setPlaced: (ids: string[]) => void;
  note: string | null;
  setNote: (s: string | null) => void;
  onBack: () => void;
  onFiled: (l: FiledLine) => void;
  onPressed: () => void;
}) {
  const { view, placed, setPlaced } = p;
  const ed = view.edition!;
  const byId = useMemo(() => new Map(view.tiles.map((t) => [t.id, t])), [view.tiles]);
  const cut = view.tiles.filter((t) => !t.glue);
  const glue = view.tiles.filter((t) => t.glue);
  const [perPage, setPerPage] = useState(8);
  const [tab, setTab] = useState(0);
  const [swapAt, setSwapAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastAdded, setLastAdded] = useState<number | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(false);
  const pages = Math.max(1, Math.ceil(cut.length / perPage));
  const tabs = [...Array.from({ length: pages }, (_, i) => ["I", "II", "III", "IV", "V"][i] ?? String(i + 1)), "Type"];
  const isCase = tab === pages;
  const pageTiles = isCase ? glue : cut.slice(tab * perPage, tab * perPage + perPage);

  // the worst-case page (8 long words in the widest stocks) must fit the fixed 147 px area, else 6 per page
  useLayoutEffect(() => {
    const el = pageRef.current;
    if (el && !isCase && perPage === 8 && el.scrollHeight > PAGE_H + 1) setPerPage(6);
    // a card shorter than the measured composer: two tray rows (4 per page), consent line folds into the meter row
    const root = rootRef.current;
    if (root && !short && root.scrollHeight > root.clientHeight + 1) {
      setShort(true);
      setPerPage(4);
    }
  }, [tab, perPage, isCase, short, placed.length]);

  const texts = placed.map((id) => byId.get(id)?.text ?? "");
  const width = lineText(texts).length;
  const max = view.columnMax;
  const over = width > max;
  const hasCut = placed.some((id) => !byId.get(id)?.glue);
  const canFile = placed.length >= 2 && hasCut && !over && !busy;

  const tapTray = (id: string) => {
    p.setNote(null);
    const t = byId.get(id);
    if (!t || (!t.glue && placed.includes(id))) return;
    if (swapAt !== null && swapAt <= placed.length) {
      const next = [...placed];
      next.splice(swapAt, 0, id);
      setPlaced(next.slice(0, MAX_TILES));
      setLastAdded(swapAt);
      setSwapAt(null);
      return;
    }
    if (placed.length >= MAX_TILES) return p.setNote("Eight tiles is a full column");
    journeyStart();
    setPlaced([...placed, id]);
    setLastAdded(placed.length);
  };
  const tapPlaced = (i: number) => {
    // tap a placed tile → back to the tray; the next tray tile lands in its slot (swap)
    setPlaced(placed.filter((_, j) => j !== i));
    setSwapAt(i);
    setLastAdded(null);
  };
  const file = async () => {
    if (!view.user) {
      p.setNote("Log in to file — your tiles are kept");
      try {
        showLoginPrompt();
      } catch {
        /* outside Reddit */
      }
      return;
    }
    setBusy(true);
    const r = await api.file(placed, ed.n);
    setBusy(false);
    if (r.status === 200) return p.onFiled(r.body.headline);
    if (r.status === 409 && r.body.code === "filed" && r.body.headline) return p.onFiled(r.body.headline);
    if (r.status === 409 && r.body.code === "stale") {
      // the tray belongs to an edition that already went to press: fetch today's paper (the edition change drops the old tray)
      p.setNote("That edition went to press, so here is today’s paper. Start a fresh line.");
      return p.onPressed();
    }
    if (r.body.code === "stale") {
      // 400: a tile id is not in today's tray (same edition) — the line can't be repaired, so it is cleared
      setPlaced([]);
      return p.setNote("Those tiles aren’t in today’s tray. Start a fresh line.");
    }
    if (r.status === 409 && r.body.code === "closed") {
      // frozen but not yet rolled: same edition, same tiles — keep the line; the fetch marks the paper closed, and the front
      // page then re-fetches each minute until the next edition lands
      p.setNote("The presses are running. The next edition opens in a moment.");
      return p.onPressed();
    }
    if (r.status === 401) {
      try {
        showLoginPrompt();
      } catch {
        /* outside Reddit */
      }
    }
    p.setNote(r.body.error ?? "The press jammed — your tiles are kept, try again");
  };
  const quick = QUICK_GLUE.map((txt) => glue.find((g) => g.text === txt)).filter((t): t is Tile => !!t);
  const story = ed.story;
  const storyInTray = story && story.cutWords > 0;

  return (
    <div className={`state compose ${short ? "short" : ""}`} ref={rootRef}>
      <div className="strip">
        <button className="back" onClick={p.onBack} aria-label="Back to the front page">‹</button>
        <Nameplate small />
        <span className="meta">No. {ed.n} · {p.closesIn.replace("closes ", "")}</span>
      </div>
      <p className="storyline">
        {story ? (
          <a href={postUrl(story.postId)} onClick={(e) => { e.preventDefault(); try { navigateTo(postUrl(story.postId)); } catch { window.open(postUrl(story.postId)); } }}>
            {storyInTray ? "Headline this" : "Today’s story"}: “{story.title}” ↗
          </a>
        ) : (
          "Headline anything"
        )}
      </p>
      <ol className={`rail ${placed.length ? "" : "empty"} ${over ? "tight" : ""}`} aria-label={`headline: ${lineText(texts) || "empty"}`}>
        {placed.map((id, i) => {
          const t = byId.get(id);
          if (!t) return null;
          return (
            <li key={`${id}-${i}`}>
              {swapAt === i && <span className="caret" aria-hidden="true" />}
              <TileButton t={t} size="sm" onTap={() => tapPlaced(i)} pasted={lastAdded === i} />
            </li>
          );
        })}
        {swapAt !== null && swapAt >= placed.length && placed.length > 0 && <li><span className="caret" aria-hidden="true" /></li>}
      </ol>
      <div className="meterrow">
        <span className={`meter ${over ? "over" : ""}`} aria-live="polite">{over ? `RUNS OVER +${width - max}` : `${width}/${max} col.`}</span>
        <button className="stampbtn file" disabled={!canFile} onClick={() => void file()}>{busy ? "Filing…" : "File"}</button>
      </div>
      <p className="consent">{p.note ?? "Filed lines may appear under your username."}</p>
      <div className="tabs" role="tablist">
        {tabs.map((label, i) => (
          <button key={label} role="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{label}</button>
        ))}
      </div>
      <div className="pagearea" ref={pageRef} role="tabpanel">
        {pageTiles.map((t) => (
          <TileButton key={t.id} t={t} count={view.use[t.id]} used={!t.glue && placed.includes(t.id)} onTap={() => tapTray(t.id)} />
        ))}
      </div>
      <div className="quick" aria-label="Quick glue">
        {quick.map((t) => (
          <TileButton key={t.id} t={t} size="sm" onTap={() => tapTray(t.id)} />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ vote
function Vote({ view, onDone }: { view: EditionView; onDone: (moved: boolean) => void }) {
  const [pairs, setPairs] = useState<PairView[] | null>(null);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [roundDone, setRoundDone] = useState(false);
  const [left, setLeft] = useState(view.me?.pairsLeft ?? 0);
  const startTop = useRef(view.top[0]?.id ?? null);

  const [judged, setJudged] = useState(0);
  const votedOn = useRef(new Set<string>());
  // a ref, not state: two taps in one frame both read `picked === null`, so the guard must be synchronous
  const inFlight = useRef(false);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(advanceTimer.current), []);
  const done = useRef(onDone);
  done.current = onDone;
  const ownId = view.me?.filed?.id ?? null;

  // one fetch per round, never on a parent re-render (the 30 s clock re-renders App; QA r2)
  const fetchRound = useCallback(async () => {
    setPairs(null); // no stale pair stays clickable while the next round loads (QA r3)
    setRoundDone(false);
    setI(0);
    setErr(null);
    const r = await api.pairs(3);
    if (r.status !== 200) {
      setErr(r.body.error ?? "The desk is closed for judging");
      setPairs([]);
      setRoundDone(true);
      return;
    }
    setPairs(r.body.pairs);
    setLeft(r.body.available);
    if (!r.body.pairs.length) done.current(false);
  }, []);
  useEffect(() => void fetchRound(), [fetchRound]);

  if (!pairs) return <div className="state vote"><p className="empty">Fetching the proofs…</p></div>;
  const pair = pairs[i];
  if (roundDone || !pair) {
    return (
      <div className="state vote">
        <div className="kicker"><span>{err && judged === 0 ? "The desk is closed to you" : "Round filed"}</span><small>{judged} judged</small></div>
        {err && <p className="consent">{err}</p>}
        {moved && <p className="pencil big">your votes moved a new line to the top</p>}
        <div className="voteend">
          {left > 0 && !err && <button className="stampbtn wide" onClick={() => void fetchRound()}>Judge 3 more</button>}
          <button className="stampbtn wide" onClick={() => onDone(moved)}>See your result</button>
        </div>
      </div>
    );
  }
  const advance = () => {
    inFlight.current = false;
    setPicked(null);
    if (i + 1 >= pairs.length) setRoundDone(true);
    else setI(i + 1);
  };
  const choose = async (winner: string) => {
    if (picked || inFlight.current) return;
    inFlight.current = true;
    setPicked(winner);
    setErr(null);
    const r = await api.vote(pair.a.id, pair.b.id, winner);
    if (r.status === 200) {
      setErr(null);
      if (winner !== "skip") {
        if (judged === 0) journeyProgress(0.9, "judged");
        setJudged((j) => j + 1);
        votedOn.current.add(pair.a.id).add(pair.b.id);
      }
      // claim "your votes moved…" only when the new #1 is a line THIS player voted on (never their own) and it changed
      const top = r.body.topId;
      // the server compares against the board just before THIS vote, so others' votes never count as yours
      if (r.body.topChanged && top === winner && top !== ownId && top !== startTop.current) setMoved(true);
    } else if (r.body.code !== "voted") {
      // any failure ends the round on the screen that always has "See your result" — never a pair that can't be judged
      setErr(r.body.error ?? "That vote didn't land");
      setPicked(null);
      inFlight.current = false;
      setRoundDone(true);
      return;
    }
    advanceTimer.current = setTimeout(advance, winner === "skip" ? 0 : 260);
  };
  const byId = new Map(view.tiles.map((t) => [t.id, t]));
  const side = (s: { id: string; text: string; tiles?: string[] }) => (
    <button
      key={s.id}
      className={`proof ${picked === s.id ? "won" : picked && picked !== "skip" ? "lost" : ""}`}
      onClick={() => void choose(s.id)}
      aria-label={`Run this: ${s.text}`}
    >
      <CutLine parts={s.tiles ? partsFromTiles(s.tiles, byId) : partsFromText(s.text, s.id)} label={s.text} size="md" />
      {picked === s.id && <span className="tick" aria-hidden="true">✓</span>}
    </button>
  );
  return (
    <div className="state vote">
      <div className="strip">
        <Nameplate small />
        <span className="meta">No. {view.edition!.n} · judging</span>
      </div>
      <div className="kicker">
        <span>Which one runs?</span>
        <small className="dots" aria-label={`pair ${i + 1} of ${pairs.length}`}>{pairs.map((_, j) => (j < i ? "●" : j === i ? "◉" : "○")).join(" ")}</small>
      </div>
      {pair.finalists && <p className="finalists">Yesterday’s finalists · for fun — no effect on any rank</p>}
      <div className="pair">
        {side(pair.a)}
        <span className="or">or</span>
        {side(pair.b)}
      </div>
      {err && <p className="consent">{err}</p>}
      <button className="link skip" disabled={!!picked} onClick={() => void choose("skip")}>
        Skip this pair
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ result card (the only end screen)
function Result(p: { view: EditionView; filed: FiledLine; closesIn: string; onMorgue: (e: ReactMouseEvent) => void; onJudge: () => void; onFront: () => void; reload: () => Promise<unknown> }) {
  const { view, filed } = p;
  const byId = useMemo(() => new Map(view.tiles.map((t) => [t.id, t])), [view.tiles]);
  const [shareState, setShareState] = useState<"idle" | "busy" | "done" | string>(view.me?.shared ? "done" : "idle");
  const rootRef = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(0);
  useEffect(() => journeyEnd(), []); // the result card is the End of the journey
  // shorter cards: drop the footer credit, then the "judged" row and the fold padding — never clip the actions
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (el && tight < 2 && el.scrollHeight > el.clientHeight + 1) setTight(tight + 1);
  }, [tight, shareState]);
  const streak = view.me?.streak ?? filed.streak;
  const rankText =
    filed.shown === 0
      ? "Not judged yet — the next readers see your line first"
      : filed.rank
        ? `#${filed.rank} of ${view.filedCount} filed`
        : "Off the page today";
  const share = async () => {
    setShareState("busy");
    const r = await api.share(view.edition!.n); // the edition this card's line was filed in, even if the close rolled since
    if (r.status === 200 || r.body.code === "shared") {
      setShareState("done");
      void p.reload();
    } else setShareState(r.body.error ?? "Couldn't reach the thread");
  };
  return (
    <div className={`state result tight${tight}`} ref={rootRef}>
      <div className="strip">
        <button className="back" onClick={p.onFront} aria-label="Back to the front page">‹</button>
        <Nameplate small />
        <span className="meta">No. {view.edition!.n}</span>
      </div>
      <div className="kicker"><span>Your line</span><small>{p.closesIn}</small></div>
      <section className="fold">
        <CutLine parts={partsFromTiles(filed.tiles, byId)} label={filed.text} size="md" />
      </section>
      <div className="resultstamp"><Stamp on={false}>{stampText(filed)}</Stamp></div>
      <dl className="facts">
        <div><dt>Streak</dt><dd>{streak > 1 ? `Filed ${streak} days running` : "First day on the desk"}</dd></div>
        <div><dt>Rank</dt><dd>{rankText}</dd></div>
        <div><dt>Judged</dt><dd>{view.me?.votedCount ?? 0} pairs today</dd></div>
      </dl>
      <div className={`actions ${(view.me?.pairsLeft ?? 0) > 0 ? "row" : ""}`}>
        <button className="stampbtn wide" disabled={shareState === "busy" || shareState === "done"} onClick={() => void share()}>
          {shareState === "done" ? "Posted to the thread ✓" : shareState === "busy" ? "Posting…" : "Post to the thread"}
        </button>
        {shareState !== "idle" && shareState !== "busy" && shareState !== "done" && <p className="consent">{shareState}</p>}
        {(view.me?.pairsLeft ?? 0) > 0 && <button className="stampbtn wide ghost" onClick={p.onJudge}>Judge more</button>}
      </div>
      <p className="credit">The winner titles tomorrow’s post · {view.paused ? "the presses are paused by the mods" : `next close ${p.closesIn.replace("closes ", "in ")}`}</p>
      <footer className="foot">
        <button className="link" onClick={p.onMorgue}>Past front pages</button>
        <span className="hintline">shares post as a labelled app reply</span>
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ the morgue
function Morgue({ onFront }: { onFront: () => void }) {
  const [rows, setRows] = useState<ArchiveRow[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  useEffect(() => {
    void api.archive(0).then((r) => {
      setRows(r.status === 200 ? r.body.rows : []);
      setNext(r.status === 200 ? r.body.next : null);
    });
  }, []);
  const more = async () => {
    if (next === null) return;
    const r = await api.archive(next);
    if (r.status === 200) {
      setRows((x) => [...(x ?? []), ...r.body.rows]);
      setNext(r.body.next);
    }
  };
  return (
    <div className="state morgue">
      <div className="strip">
        <button className="back" onClick={onFront} aria-label="Today's paper">‹</button>
        <Nameplate small />
        <span className="meta">The morgue</span>
      </div>
      <div className="kicker"><span>Past front pages</span><small>{rows ? `${rows.length} editions` : ""}</small></div>
      {!rows ? (
        <p className="empty">Pulling the files…</p>
      ) : rows.length ? (
        <ol className="morguelist">
          {rows.map((r) => (
            <li key={r.n}>
              <div className="mrow">
                <span className="mno">No. {r.n}{r.date ? ` · ${dateLabel(Date.parse(`${r.date}T13:00:00Z`))}` : ""}</span>
                {r.titled && (
                  <button className="link" onClick={() => { try { navigateTo(postUrl(r.titled)); } catch { window.open(postUrl(r.titled)); } }}>the post it titled ↗</button>
                )}
              </div>
              <CutLine parts={partsFromText(r.text, `m${r.n}`)} label={r.text} />
              <p className="byline">
                headline by <b>u/{r.user}</b> · {r.chosenBy === "votes" ? "chosen by votes" : "chosen by scoop — no votes cast"}
                {r.srcPosts ? ` · cut from ${r.srcPosts} posts by ${r.srcAuthors} redditors` : ""}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">No edition has closed yet. The first winner lands here at 13:00 UTC.</p>
      )}
      {next !== null && <button className="stampbtn wide ghost" onClick={() => void more()}>Older editions</button>}
    </div>
  );
}

function How({ onBack }: { onBack: () => void }) {
  return (
    <div className="state how">
      <div className="strip">
        <button className="back" onClick={onBack} aria-label="Back">‹</button>
        <Nameplate small />
        <span className="meta">How it works</span>
      </div>
      <ol className="howlist">
        <li><b>Today’s tiles are cut from this subreddit.</b> Every day at 13:00 UTC the press cuts 24 words from the sub’s own recent posts and comments, after a blocklist.</li>
        <li><b>Set one headline.</b> Tap tiles into the column, add glue words, file it. The meter (24/36 col.) is how wide your line may run. One line per person per edition.</li>
        <li><b>Scoop.</b> Each community tile nobody filed before you today scores 1. The small ×3 marks show what’s already been used.</li>
        <li><b>Judge.</b> Pick which of two lines runs. The top line at the close becomes the title of tomorrow’s post, with a byline.</li>
        <li><b>House tiles</b> fill thin days and don’t score.</li>
      </ol>
    </div>
  );
}

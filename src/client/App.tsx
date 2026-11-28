// One route, card states, not pages: front → compose → filed (stamp) → vote → result; the morgue in expanded mode.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { getWebViewMode, navigateTo, requestExpandedMode, showLoginPrompt } from "@devvit/web/client";
import type { ArchiveRow, EditionView, FiledLine, PairSide, PairView, Tile } from "../shared/types.ts";
import { onThePage, winnerTitle } from "../shared/titles.ts";
import { api } from "./api.ts";
import { appReady, journeyEnd, journeyProgress, journeyStart } from "./journey.ts";
import { CutLine, Scrap, Stamp, TileButton, bindPunct, countdown, dateLabel, lineText, partsFromText, partsFromTiles } from "./pieces.tsx";

type Screen = "front" | "compose" | "vote" | "result" | "morgue" | "how";
const QUICK_GLUE = ["THE", "OF", "TO", "IS", "MY", "!"];
const MAX_TILES = 8;
/** tray page sizes, largest first: the measured page area takes the first that fits (all 24 in the expanded view) */
const PER_PAGE = [24, 12, 10, 8, 6, 4, 3, 2];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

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
              <span>by <b>u/{y.user}</b> · {y.chosenBy === "votes" ? "won on votes" : "won on scoop"}</span>
            </p>
            <p className="byline">No. {y.n} · cut from {y.srcPosts} posts by {y.srcAuthors} redditors</p>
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
            <small>{y ? `${ed.newWords} new since yesterday` : `${view.tiles.filter((t) => !t.glue).length} words, all new`}</small>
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
      <p className="credit">{view.credit}</p>
      <footer className="foot">
        <button className="link" onClick={p.onMorgue}>Past front pages</button>
        <button className="link" onClick={p.onHow}>How it works</button>
      </footer>
    </div>
  );
}

function stampText(f: FiledLine): string {
  if (f.scoop <= 0) return onThePage(f.order);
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
  const [perPage, setPerPage] = useState(PER_PAGE[0]!);
  const [tab, setTab] = useState(0);
  const [swapAt, setSwapAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastAdded, setLastAdded] = useState<number | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLOListElement>(null);
  const flyFrom = useRef<DOMRect | null>(null);
  const [short, setShort] = useState(false);
  const pages = Math.max(1, Math.ceil(cut.length / perPage));
  const tabs = [...Array.from({ length: pages }, (_, i) => ROMAN[i] ?? String(i + 1)), "Type"];
  const isCase = tab === pages;
  const pageTiles = isCase ? glue : cut.slice(tab * perPage, tab * perPage + perPage);

  // the page area takes whatever height the card has left; the tray shows the largest page size whose tiles fit it
  // (all 24 on one page in the expanded view, 10–12 on a phone card), never clipped and never scrolled
  useLayoutEffect(() => {
    const el = pageRef.current;
    // (+3 px: a tilted tile's corner may poke past the box without anything being hidden)
    if (el && !isCase && el.scrollHeight > el.clientHeight + 3) {
      const next = PER_PAGE.find((n) => n < perPage);
      if (next) setPerPage(next);
    }
    // a card too short for even two tray rows: the consent line goes (it is repeated on the result card's disclosure)
    const root = rootRef.current;
    if (root && !short && (root.scrollHeight > root.clientHeight + 1 || (el && el.clientHeight < 90))) setShort(true);
  }, [tab, perPage, isCase, short, placed.length]);

  // a tapped tile travels from where it was tapped to its slot in the column (FLIP, 260 ms); off under reduced motion
  useLayoutEffect(() => {
    const from = flyFrom.current;
    flyFrom.current = null;
    if (!from || lastAdded === null || reducedMotion()) return;
    const el = railRef.current?.querySelectorAll<HTMLElement>("button.tile")[lastAdded];
    if (!el || typeof el.animate !== "function") return;
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const k = Math.min(1.5, Math.max(1, from.height / Math.max(1, to.height)));
    const r = getComputedStyle(el).getPropertyValue("--r").trim() || "0deg";
    el.style.zIndex = "6";
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(${r}) scale(${k})`, filter: "drop-shadow(0 7px 7px rgba(28,26,22,.3))" },
        { transform: `translate(${dx * 0.06}px, ${dy * 0.06}px) rotate(${r}) scale(1.07)`, filter: "drop-shadow(0 3px 3px rgba(28,26,22,.22))", offset: 0.72 },
        { transform: `rotate(${r}) scale(1, 0.94)`, filter: "drop-shadow(0 0 0 rgba(28,26,22,0))", offset: 0.88 },
        { transform: `rotate(${r})`, filter: "drop-shadow(0 0 0 rgba(28,26,22,0))" },
      ],
      { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
    const done = () => (el.style.zIndex = "");
    anim.onfinish = done;
    anim.oncancel = done;
  }, [placed, lastAdded]);

  const texts = placed.map((id) => byId.get(id)?.text ?? "");
  const width = lineText(texts).length;
  const max = view.columnMax;
  const over = width > max;
  const hasCut = placed.some((id) => !byId.get(id)?.glue);
  const canFile = placed.length >= 2 && hasCut && !over && !busy;

  const tapTray = (id: string, el?: HTMLElement) => {
    p.setNote(null);
    const t = byId.get(id);
    if (!t || (!t.glue && placed.includes(id))) return;
    if (placed.length < MAX_TILES || swapAt !== null) flyFrom.current = el?.getBoundingClientRect() ?? null;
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
      <ol ref={railRef} className={`rail ${placed.length ? "" : "blank"} ${over ? "tight" : ""}`} aria-label={`headline: ${lineText(texts) || "empty"}`}>
        {bindPunct(placed.map((id, i) => ({ id, i, t: byId.get(id) })).filter((x): x is { id: string; i: number; t: Tile } => !!x.t), (x) => x.t.text).map((g) => (
          <li key={`${g[0]!.id}-${g[0]!.i}`}>
            {g.map(({ id, i, t }) => (
              <Fragment key={`${id}-${i}`}>
                {swapAt === i && <span className="caret" aria-hidden="true" />}
                <TileButton t={t} size="sm" onTap={() => tapPlaced(i)} pasted={lastAdded === i} />
              </Fragment>
            ))}
          </li>
        ))}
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
          <TileButton key={t.id} t={t} count={view.use[t.id]} used={!t.glue && placed.includes(t.id)} onTap={(el) => tapTray(t.id, el)} />
        ))}
      </div>
      <div className="quick" aria-label="Quick glue">
        {quick.map((t) => (
          <TileButton key={t.id} t={t} size="sm" onTap={(el) => tapTray(t.id, el)} />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ vote
/** The copy editor's blue-pencil check, drawn as a stroke (one hand-drawn mark, not a font glyph). */
function PencilTick({ big }: { big?: boolean }) {
  return (
    <svg className={`tick ${big ? "big" : ""}`} viewBox="0 0 30 24" aria-hidden="true">
      <path d="M3 13.5c2.4 1.6 4.6 4 6.4 6.8C13 13.6 19.2 7 27 2.6" />
    </svg>
  );
}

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
  // this round's picks, for the recap ("proofs read") at the round's end
  const [picks, setPicks] = useState<{ a: PairSide; b: PairSide; winner: string }[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const [endTight, setEndTight] = useState(0);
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
    setPicks([]);
    setEndTight(0);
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
  // the recap never clips: first the passed-over lines go, then only the last two picks stay
  useLayoutEffect(() => {
    const el = endRef.current;
    if (el && endTight < 2 && el.scrollHeight > el.clientHeight + 1) setEndTight(endTight + 1);
  }, [endTight, roundDone, picks.length, moved]);

  const strip = (label: string) => (
    <div className="strip">
      <Nameplate small />
      <span className="meta">No. {view.edition!.n} · {label}</span>
    </div>
  );
  const byIdV = new Map(view.tiles.map((t) => [t.id, t]));
  const partsOf = (s: PairSide) => (s.tiles ? partsFromTiles(s.tiles, byIdV) : partsFromText(s.text, s.id));
  if (!pairs) return <div className="state vote">{strip("judging")}<p className="empty">Fetching the proofs…</p></div>;
  const pair = pairs[i];
  if (roundDone || !pair) {
    const shown = endTight >= 2 ? picks.slice(-2) : picks;
    return (
      <div className={`state vote roundend tight${endTight}`} ref={endRef}>
        {strip("judging")}
        <div className="kicker"><span>{err && judged === 0 ? "The desk is closed to you" : "Proofs read"}</span><small>{judged} judged</small></div>
        {err && <p className="consent">{err}</p>}
        {shown.length > 0 && (
          <ol className="recap" aria-label="Your picks this round">
            {shown.map((pk, j) => {
              const won = pk.winner === pk.a.id ? pk.a : pk.winner === pk.b.id ? pk.b : null;
              const lost = won === pk.a ? pk.b : won === pk.b ? pk.a : null;
              return (
                <li key={`${pk.a.id}-${pk.b.id}`} style={{ animationDelay: `${j * 50}ms` }}>
                  {won ? (
                    <>
                      <div className="recapline">
                        <PencilTick />
                        <CutLine parts={partsOf(won)} one label={won.text} />
                      </div>
                      {lost && <p className="passed">over <s>{lost.text}</s></p>}
                    </>
                  ) : (
                    <p className="passed">skipped <s>{pk.a.text}</s> / <s>{pk.b.text}</s></p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {moved && <p className="pencil big">your votes moved a new line to the top</p>}
        <div className="voteend">
          {left > 0 && !err && <button className="stampbtn wide ghost" onClick={() => void fetchRound()}>Judge 3 more</button>}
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
      setPicks((x) => [...x, { a: pair.a, b: pair.b, winner }]);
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
    advanceTimer.current = setTimeout(advance, winner === "skip" ? 0 : 340);
  };
  const side = (s: PairSide) => (
    <button
      key={s.id}
      className={`proof ${picked === s.id ? "won" : picked && picked !== "skip" ? "lost" : ""}`}
      onClick={() => void choose(s.id)}
      aria-label={`Run this: ${s.text}`}
    >
      <CutLine parts={partsOf(s)} label={s.text} size="md" />
      {picked === s.id && <PencilTick big />}
    </button>
  );
  return (
    <div className="state vote">
      {strip("judging")}
      <div className="kicker">
        <span>Which one runs?</span>
        <small className="dots" role="img" aria-label={`pair ${i + 1} of ${pairs.length}`}>
          {pairs.map((_, j) => <i key={j} className={j < i ? "done" : j === i ? "now" : ""} />)}
        </small>
      </div>
      {pair.finalists && <p className="finalists">Yesterday’s finalists · for fun — no effect on any rank</p>}
      <div className="pair">
        {side(pair.a)}
        <span className="or">or</span>
        {side(pair.b)}
      </div>
      {err && <p className="consent">{err}</p>}
      <div className="votefoot">
        <span className="disclosure">the top line at the close titles tomorrow’s post</span>
        <button className="link skip" disabled={!!picked} onClick={() => void choose("skip")}>
          Skip this pair
        </button>
      </div>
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
  // shorter cards shed, in order: the "judged" row, the streak row, the preview's caption — never the actions or the title
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (el && tight < 3 && el.scrollHeight > el.clientHeight + 1) setTight(tight + 1);
  }, [tight, shareState]);
  const streak = view.me?.streak ?? filed.streak;
  const rankText =
    filed.shown === 0
      ? "Not judged yet · shown next"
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
        <Stamp on={false} ink={filed.scoop <= 0} className="onfold">{stampText(filed)}</Stamp>
      </section>
      <section className="nextpost" aria-label="If this line wins">
        <p className="npcap">If it wins at the close, tomorrow’s post in r/{view.sub} is titled</p>
        <p className="nptitle">{winnerTitle(filed.text, view.user?.name ?? "you", view.edition!.n + 1)}</p>
      </section>
      <dl className="facts">
        <div><dt>Streak</dt><dd>{streak > 1 ? `Filed ${streak} days running` : "First day on the desk"}</dd></div>
        <div><dt>Rank</dt><dd>{rankText}</dd></div>
        <div><dt>Judged</dt><dd>{view.me?.votedCount ?? 0} pairs today</dd></div>
      </dl>
      <div className={`actions ${(view.me?.pairsLeft ?? 0) > 0 ? "row" : ""}`}>
        <button className="stampbtn wide" disabled={shareState === "busy" || shareState === "done"} onClick={() => void share()}>
          {shareState === "done" ? "Shared in the comments" : shareState === "busy" ? "Sharing…" : "Share as a comment"}
        </button>
        {shareState !== "idle" && shareState !== "busy" && shareState !== "done" && <p className="consent">{shareState}</p>}
        {(view.me?.pairsLeft ?? 0) > 0 && <button className="stampbtn wide ghost" onClick={p.onJudge}>Judge more</button>}
      </div>
      <footer className="foot">
        <button className="link" onClick={p.onMorgue}>Past front pages</button>
        <span className="disclosure">shares post as a labelled app reply</span>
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
  // the example line is the first thing to go on a card too short for it (never clip the rules themselves)
  const ref = useRef<HTMLDivElement>(null);
  const [fig, setFig] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && fig && el.scrollHeight > el.clientHeight + 1) setFig(false);
  }, [fig]);
  return (
    <div className="state how" ref={ref}>
      <div className="strip">
        <button className="back" onClick={onBack} aria-label="Back">‹</button>
        <Nameplate small />
        <span className="meta">How it works</span>
      </div>
      {fig && <figure className="howfig">
        <CutLine parts={partsFromText("THE TOASTER JOINED A UNION !", "how")} label="THE TOASTER JOINED A UNION!" size="md" />
        <figcaption>an example line: cut words, glue words, one column</figcaption>
      </figure>}
      <ol className="howlist">
        <li><b>Today’s tiles are cut from this subreddit.</b> Every day at 13:00 UTC the press cuts up to 24 words from the sub’s own recent posts and comments, after a blocklist.</li>
        <li><b>Set one headline.</b> Tap tiles into the column, add glue words, file it. The meter (24/36 col.) is how wide your line may run. One line per person per edition.</li>
        <li><b>Scoop.</b> Each community tile nobody filed before you today scores 1. The small ×3 marks show what’s already been used.</li>
        <li><b>Judge.</b> Pick which of two lines runs. The top line at the close becomes the title of tomorrow’s post, with a byline.</li>
        <li><b>House tiles</b> fill thin days and don’t score.</li>
      </ol>
    </div>
  );
}

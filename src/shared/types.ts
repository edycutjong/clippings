// Shared shapes between the Devvit server and the webview.

/** One tile in an edition's tray. Cut tiles come from the community; glue tiles are fixed. */
export type Tile = {
  id: string; // c0..c23 cut, h0.. house, g0..g12 glue
  text: string; // upper-case display text
  stock?: number; // 0..4 paper stock, keyed by hash(src)
  src?: string; // parent post id (t3_…) — credit count + provenance link
  item?: string; // the post or comment the word came from (3-per-source cap)
  house?: boolean; // HOUSE tile (thin day), labelled in the UI
  soft?: boolean; // SOFT sensitive band: never a teaser, combo-checked at filing
  glue?: boolean;
};

export type Story = { postId: string; title: string; cutWords: number };

export type EditionMeta = {
  n: number;
  postId?: string;
  openedAt?: number;
  closesAt?: number;
  srcPosts: number; // distinct parent posts that supplied cut tiles
  srcAuthors: number; // distinct authors of those source items (integer only, never names)
  srcSubs: Record<string, number>; // source-sub name → tiles (thin days only)
  houseCount: number;
  newWords: number;
  story?: Story;
  deskId?: string;
};

/** A filed headline as its filer sees it (result card). scoop 0 renders "{ordinal} ON THE PAGE" (shared/titles.ts onThePage), never a 0. */
export type FiledLine = { id: string; text: string; tiles: string[]; scoop: number; order: number; rank: number | null; streak: number; shown: number };

export type TopLine = { id: string; text: string; user: string; scoop: number; tiles: string[] };

/** A crowned line from a closed edition, with that edition's credit counts. */
export type PastWinner = { n: number; text: string; user: string; scoop: number; chosenBy: "votes" | "scoop"; srcPosts: number; srcAuthors: number };

export type UserState = { filed: FiledLine | null; streak: number; votedCount: number; pairsLeft: number; wins: number; shared: boolean };

export type PairSide = { id: string; text: string; tiles?: string[] };
export type PairView = { a: PairSide; b: PairSide; finalists: boolean };

export type ArchiveRow = { n: number; date?: string; text: string; user: string; postId: string; titled: string; chosenBy: "votes" | "scoop"; srcPosts?: number; srcAuthors?: number };

export type EditionView = {
  edition: EditionMeta | null;
  tiles: Tile[];
  teaser: string[]; // up to 4 tile ids for the front-page teaser row
  credit: string; // "Tiles cut from 9 threads by 6 redditors"
  paused: boolean;
  /** the edition is frozen for the close (crowned, not yet rolled): filing and judging are refused until the next edition */
  closed: boolean;
  now: number;
  user: { name: string } | null;
  use: Record<string, number>; // cut tile id → times filed today (scarcity marks; never HOUSE/glue)
  top: TopLine[]; // top 3 eligible (inline shows #1)
  filedCount: number;
  snip: { text: string; real: boolean }; // SnipIntro: a real cleaned post title held to the teaser tier, else a house phrase
  yesterday: PastWinner | null; // the line that titled today's paper
  post: { n: number; ranLine: PastWinner | null; crowned: PastWinner | null } | null; // set when this post is an older edition
  me: UserState | null;
  columnMax: number;
  sub: string;
};

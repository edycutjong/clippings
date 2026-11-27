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

export type EditionView = {
  edition: EditionMeta | null;
  tiles: Tile[];
  teaser: string[]; // up to 4 tile ids for the front-page teaser row
  credit: string; // "Tiles cut from 9 posts by 6 redditors"
  paused: boolean;
  now: number;
  user: { name: string } | null;
};

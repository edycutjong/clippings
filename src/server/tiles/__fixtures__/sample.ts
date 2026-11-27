// Deterministic fixture: posts + comments WRITTEN BY US in the demo sub's style (everyday kitchen / houseplant disasters).
// Tests only — never on the judged path. Planted cases are marked.
import type { CommentLite, PostLite } from "../../ports.ts";

const T0 = Date.UTC(2026, 10, 27, 12, 0, 0);
const H = 3_600_000;
let n = 0;
const post = (title: string, body: string, author: string, extra: Partial<PostLite> = {}): PostLite => ({
  id: `t3_p${++n}`, title, body, authorName: author, createdAt: T0 - n * H, score: 40 - n,
  nsfw: false, spoiler: false, removed: false, spam: false, quarantined: false, stickied: false, ...extra,
});

export const NOW = T0 + H;
export const APP = "clippings-press";

export const POSTS: PostLite[] = [
  post("My sourdough starter has achieved sentience", "It burped at the landlord. The jar now hums at night and the gravy boat is afraid.", "crumbqueen"),
  post("The ficus fell off the balcony again", "Third time this month. The ficus survives; the neighbor's lasagna did not. Mustard everywhere.", "leafdad"),
  post("Accidentally caramelised the kettle", "Tried to boil custard in the kettle. The kettle is now a toffee volcano and smells like regret.", "burntoffee"),
  post("Is it normal for basil to scream", "My windowsill basil wilts dramatically every time the cat walks past. Drama queen basil.", "herbgirl"),
  post("Gravy disaster at the potluck", "The gravy turned into a brick. Grandma used it as a doorstop. Lasagna was fine though.", "crumbqueen"),
  post("Ficus update: it has a girlfriend", "The ficus is leaning toward the cactus. The cactus is not interested. Soap opera on the windowsill.", "leafdad"),
  post("Visit https://example.com/spam for cheap pots", "email me at seller@mail.com or call 5551234, ask for u/potseller", "potspammer"), // planted: URL, email, number, handle
  post("NSFW: compost situation", "the compost is doing things", "leafdad", { nsfw: true }), // planted: nsfw
  post("Removed rant", "removed content here", "angry", { removed: true }), // planted: removed
  post("“Mystery Lasagna” — headline by u/crumbqueen · Clippings No. 3", "edition post", APP), // planted: app-authored edition post
  post("The pumpkin collapsed into soup", "Left the carved pumpkin on the porch. It slumped into a pumpkin puddle. Squirrels threw a party.", "gourdon"),
  post("Spoiler: the cake was a lie", "cake", "baker", { spoiler: true }), // planted: spoiler
  post("Toaster launched a waffle into orbit", "The waffle hit the ceiling fan. The cat filed a complaint. Shipping quickly arranged a new agreement.", "burntoffee"),
  post("Moron landlord painted over the mould", "That idiot hitler-tier landlord. Damn. The mould came back by Tuesday.", "tenant42"), // planted: HARD + SOFT words
];

let m = 0;
const comment = (postId: string, body: string, author: string, extra: Partial<CommentLite> = {}): CommentLite => ({
  id: `t1_c${++m}`, postId, body, authorName: author, createdAt: T0 - m * 60_000, removed: false, spam: false, ...extra,
});

export const COMMENTS: CommentLite[] = [
  comment("t3_p1", "Name the starter Gerald. Every sourdough deserves a Gerald.", "yeastbeast"),
  comment("t3_p1", "Mine escaped the jar and ate a crumpet. Sourdough is undefeated.", "crumbqueen"),
  comment("t3_p1", "Don't feed it after midnight. Doesnt end well.", "gremlinfan"), // planted: contraction fragments
  comment("t3_p2", "The ficus is a stuntman now. Give it a helmet.", "potsandpans"),
  comment("t3_p2", "Lasagna casualties are the saddest casualties.", "gourdon"),
  comment("t3_p3", "Toffee volcano is my new band name.", "basslinebasil"),
  comment("t3_p3", "Descale with vinegar and a prayer. The kettle may never recover.", "herbgirl"),
  comment("t3_p4", "Basil is the theatre kid of herbs.", "leafdad"),
  comment("t3_p5", "Brick gravy is a delicacy in some villages.", "yeastbeast"),
  comment("t3_p5", "[removed]", "someone", { removed: true }), // planted: removed comment
  comment("t3_p5", "this comment is from the app", APP), // planted: app-authored comment
  comment("t3_p6", "Cactus romance arc when", "potsandpans"),
  comment("t3_p11", "Pumpkin puddle soup, served chilled.", "basslinebasil"),
  comment("t3_p13", "The waffle deserves a medal. Toaster olympics.", "gremlinfan"),
  comment("t3_p14", "f4ck that landlord. Sh1t move.", "tenant42"), // planted: l33t obscenity
  comment("t3_p14", "He should be killed for this, honestly. Assassins annihilated the mould.", "angry"), // planted: violence + SOFT
];

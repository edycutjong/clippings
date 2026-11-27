// Harvest: read the home sub's posts + comments through the Reddit port and turn them into SourceItems.
// Skips nsfw / spoiler / removed / spam / quarantined / stickied, app-authored items and deleted ids.
// Comments come from the top 10 posts (by score) of the last 7 days — quiet-sub comments land on older threads.
import type { CommentLite, PostLite, RedditPort } from "../ports.ts";
import type { SourceItem } from "./cut.ts";

export const DAY_MS = 86_400_000;
export const WIDEN_MS = 7 * DAY_MS;
export const COMMENT_POSTS = 10;
export const EDITION_MARKER = /Clippings No\. \d+/;

export type HarvestOpts = {
  sub: string;
  since: number; // keep items created after this (last harvest; widened to 7 days on a thin day)
  now: number;
  appUser: string;
  deleted: ReadonlySet<string>;
  postLimit?: number;
  commentLimit?: number;
  commentPosts?: number; // posts whose comments are crawled (0 for source subs)
};

export type HarvestOut = { items: SourceItem[]; postsRead: number; commentsRead: number; skipped: number };

const keepPost = (p: PostLite, o: HarvestOpts) =>
  !p.nsfw && !p.spoiler && !p.removed && !p.spam && !p.quarantined && !p.stickied &&
  p.authorName.toLowerCase() !== o.appUser.toLowerCase() && !o.deleted.has(p.id) && !EDITION_MARKER.test(p.title);

const keepComment = (c: CommentLite, o: HarvestOpts) =>
  !c.removed && !c.spam && c.authorName.toLowerCase() !== o.appUser.toLowerCase() && !o.deleted.has(c.id) &&
  !/^\[(?:deleted|removed)\]$/.test(c.body.trim());

export async function harvest(reddit: RedditPort, o: HarvestOpts): Promise<HarvestOut> {
  const posts = await reddit.getNewPosts(o.sub, o.postLimit ?? 100);
  let skipped = 0;
  const items: SourceItem[] = [];
  const week = posts.filter((p) => p.createdAt > o.now - WIDEN_MS && keepPost(p, o));
  for (const p of posts) {
    if (!keepPost(p, o)) {
      skipped++;
      continue;
    }
    if (p.createdAt <= o.since) continue;
    items.push({ id: p.id, postId: p.id, sub: o.sub, author: p.authorName, text: `${p.title}\n${p.body}`, score: p.score, isPost: true, title: p.title, createdAt: p.createdAt });
  }
  let commentsRead = 0;
  const top = [...week].sort((a, b) => b.score - a.score).slice(0, o.commentPosts ?? COMMENT_POSTS);
  for (const p of top) {
    const comments = await reddit.getComments(p.id, o.commentLimit ?? 50);
    commentsRead += comments.length;
    for (const c of comments) {
      if (!keepComment(c, o)) {
        skipped++;
        continue;
      }
      if (c.createdAt <= o.since) continue;
      items.push({ id: c.id, postId: p.id, sub: o.sub, author: c.authorName, text: c.body, createdAt: c.createdAt });
    }
  }
  return { items, postsRead: posts.length, commentsRead, skipped };
}

// Devvit adapters for the two ports. Kept thin: all logic lives in tiles/ and close/ (tested with fakes).
import { context, reddit, redis, scheduler, settings } from "@devvit/web/server";
import { withConflictAsNull } from "./state/tx.ts";
import type { KV, RedditPort } from "./ports.ts";
import { parseSettings, type CloseDeps, type Jobs } from "./close/dailyClose.ts";
import type { PlayDeps } from "./play/play.ts";

export const kv: KV = withConflictAsNull(redis as unknown as KV);

type T3 = `t3_${string}`;
type T1 = `t1_${string}`;
const t3 = (id: string) => (id.startsWith("t3_") ? id : `t3_${id}`) as T3;
const t1 = (id: string) => (id.startsWith("t1_") ? id : `t1_${id}`) as T1;
const ms = (d: Date | number | undefined) => (d instanceof Date ? d.getTime() : Number(d ?? 0));

let appName: string | undefined;

export function redditPort(): RedditPort {
  return {
    async appUsername() {
      if (!appName) appName = (await reddit.getAppUser())?.username ?? context.appName ?? "clippings-press";
      return appName;
    },
    async getNewPosts(sub, limit) {
      const posts = await reddit.getNewPosts({ subredditName: sub, limit, pageSize: Math.min(limit, 100) }).all();
      return posts.map((p) => ({
        id: p.id, title: p.title, body: p.body ?? "", authorName: p.authorName ?? "", createdAt: ms(p.createdAt), score: p.score ?? 0,
        nsfw: !!p.nsfw, spoiler: !!p.spoiler, removed: !!p.removed, spam: !!p.spam, quarantined: !!p.quarantined, stickied: !!p.stickied,
      }));
    },
    async getComments(postId, limit) {
      const comments = await reddit.getComments({ postId: t3(postId), limit, pageSize: Math.min(limit, 100), sort: "new" }).all();
      return comments.map((c) => ({
        id: c.id, postId: c.postId, body: c.body ?? "", authorName: c.authorName ?? "", createdAt: ms(c.createdAt), removed: !!c.removed, spam: !!c.spam,
      }));
    },
    async submitCustomPost(sub, title, postData, fallbackText) {
      const post = await reddit.submitCustomPost({ subredditName: sub, title, entry: "default", postData: postData as never, textFallback: { text: fallbackText } });
      return { id: post.id };
    },
    async findAppPosts(sub, limit) {
      const me = (await this.appUsername()).toLowerCase();
      const posts = await reddit.getNewPosts({ subredditName: sub, limit, pageSize: Math.min(limit, 100) }).all();
      return posts.filter((p) => (p.authorName ?? "").toLowerCase() === me).map((p) => ({ id: p.id, title: p.title }));
    },
    // No custom colours: shreddit drew textColor "light" as dark text on the #1C1A16 pill (seen live 2026-12-06).
    // Reddit's default flair colours stay readable in every view, as in semalam-market.
    async setPostFlair(sub, postId, text) {
      await reddit.setPostFlair({ subredditName: sub, postId: t3(postId), text });
    },
    async submitComment(parentId, text) {
      const id = parentId.startsWith("t1_") ? t1(parentId) : t3(parentId);
      const c = await reddit.submitComment({ id, text, runAs: "APP" });
      return { id: c.id };
    },
    async distinguishComment(commentId, sticky) {
      const c = await reddit.getCommentById(t1(commentId));
      await c.distinguish(sticky);
    },
    async editComment(commentId, text) {
      const c = await reddit.getCommentById(t1(commentId));
      await c.edit({ text });
    },
    async findAppComments(postId) {
      const me = (await this.appUsername()).toLowerCase();
      const comments = await reddit.getComments({ postId: t3(postId), limit: 100, pageSize: 100 }).all();
      return comments.filter((c) => (c.authorName ?? "").toLowerCase() === me).map((c) => ({ id: c.id, body: c.body ?? "" }));
    },
    async getUserFlair(sub, username) {
      const user = await reddit.getUserByUsername(username);
      const f = await user?.getUserFlairBySubreddit(sub);
      return f?.flairText ?? "";
    },
    async setUserFlair(sub, username, text) {
      await reddit.setUserFlair({ subredditName: sub, username, text });
    },
  };
}

export const jobs: Jobs = {
  async enqueueCatchup(runAt, data) {
    await scheduler.runJob({ name: "close-catchup", runAt, data: data as never });
  },
};

export async function readSettings() {
  const [sourceSubs, modWords] = await Promise.all([settings.get<string>("sourceSubs"), settings.get<string>("modWords")]);
  return parseSettings({ sourceSubs: sourceSubs ?? "", modWords: modWords ?? "" });
}

export function closeDeps(log: (l: string) => void): CloseDeps {
  return { kv, reddit: redditPort(), jobs, sub: context.subredditName!, settings: readSettings, now: () => Date.now(), log };
}

export async function playDeps(log: (l: string) => void): Promise<PlayDeps> {
  const s = await readSettings();
  return { kv, reddit: redditPort(), sub: context.subredditName!, now: () => Date.now(), log, modWords: s.modWords };
}

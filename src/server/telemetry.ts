// Journeys, server half. The analytics package ships an Express router for the client's /api/telemetry/* calls; this app is
// Hono, so the same five routes are mounted here over the package's PUBLIC server client, with the same paths and the same
// validation rules as its router (400 on malformed fields, 500 on a start without an id).
// Known difference: the package router calls two internal helpers (journeyProgressForClient / endJourneyForClient) that also tell
// the client to show the platform's "user progress" effect; they are not exported, so this adapter returns the receipt only.
// Also differs: the package accepts a JSON array body on interaction/end where this adapter answers 400, and it merges no error text.
// Telemetry is fire-and-forget on the client and must never affect play.
import type { Context, Hono } from "hono";
import { telemetry } from "@devvit/analytics/server/reddit";

const BASE = "/api/telemetry/journey";
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const INVALID = { status: "JOURNEY_RECEIPT_INVALID", message: "Invalid: Event payload was not recorded." };
const bad = (c: Context, error: string) => c.json({ error, receipt: INVALID }, 400);
const body = async (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

export function mountTelemetry(app: Hono, log: (l: string) => void): void {
  const run = async (c: Context, name: string, fn: () => Promise<unknown>) => {
    try {
      return c.json((await fn()) as object);
    } catch (e) {
      log(`TELEMETRY ${name} failed: ${String(e).slice(0, 120)}`);
      return c.json({ error: "Internal server error", receipt: { status: "JOURNEY_RECEIPT_UNSPECIFIED" } }, 500);
    }
  };

  app.post(`${BASE}/start`, (c) =>
    run(c, "start", async () => {
      const r = await telemetry.startJourney();
      if (!isStr(r.journeyId)) throw new Error("journey id missing");
      return r;
    }),
  );
  app.post(`${BASE}/app-ready`, (c) => run(c, "app-ready", () => telemetry.appReady()));

  app.post(`${BASE}/progress`, async (c) => {
    const b = await body(c);
    if (!isRec(b)) return bad(c, "Expected a JSON object body.");
    if (!isStr(b.journeyId)) return bad(c, "journeyId is required.");
    if (typeof b.progress !== "number" || !Number.isFinite(b.progress) || b.progress < 0 || b.progress > 1) return bad(c, "progress must be between 0 and 1.");
    if (b.action !== undefined && !isStr(b.action)) return bad(c, "action must be a non-empty string.");
    if (b.actionDetails !== undefined && !isStr(b.actionDetails)) return bad(c, "actionDetails must be a non-empty string.");
    const req = { journeyId: b.journeyId, progress: b.progress, ...(b.action !== undefined ? { action: b.action } : {}), ...(b.actionDetails !== undefined ? { actionDetails: b.actionDetails } : {}) };
    return run(c, "progress", () => telemetry.journeyProgress(req));
  });

  app.post(`${BASE}/interaction`, async (c) => {
    const b = await body(c);
    if (!isRec(b)) return bad(c, "Expected a JSON object body.");
    if (b.journeyId !== undefined && typeof b.journeyId !== "string") return bad(c, "journeyId must be a string.");
    if (!isStr(b.action)) return bad(c, "action is required.");
    if (b.actionDetails !== undefined && !isStr(b.actionDetails)) return bad(c, "actionDetails must be a non-empty string.");
    const req = { journeyId: isStr(b.journeyId) ? b.journeyId : "", action: b.action, actionDetails: b.actionDetails ?? "" };
    return run(c, "interaction", () => telemetry.journeyInteraction(req));
  });

  app.post(`${BASE}/end`, async (c) => {
    const b = await body(c);
    if (!isRec(b)) return bad(c, "Expected a JSON object body.");
    if (!isStr(b.journeyId)) return bad(c, "journeyId is required.");
    if (b.complete !== undefined && typeof b.complete !== "boolean") return bad(c, "complete must be a boolean.");
    let game: { win: boolean; score: number } | undefined;
    if (b.game !== undefined) {
      if (!isRec(b.game)) return bad(c, "game must be an object.");
      if (b.game.win !== undefined && typeof b.game.win !== "boolean") return bad(c, "game.win must be a boolean.");
      if (b.game.score !== undefined && (typeof b.game.score !== "number" || !Number.isFinite(b.game.score))) return bad(c, "game.score must be a number.");
      game = { win: b.game.win === true, score: typeof b.game.score === "number" ? b.game.score : 0 };
    }
    const req = { journeyId: b.journeyId, complete: b.complete === true, ...(game ? { game } : {}) };
    return run(c, "end", () => telemetry.endJourney(req));
  });
}

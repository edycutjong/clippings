// C1 Journeys, server half. The analytics package ships an Express router for the client's /api/telemetry/* calls; this app is
// Hono, so the same five routes are mounted here over the package's server client (same paths, same validation rules as its
// router). The client never sends PII: `action` is one of two fixed labels, no actionDetails.
import type { Hono } from "hono";
import { telemetry } from "@devvit/analytics/server/reddit";

const BASE = "/api/telemetry/journey";
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const bad = (error: string) => ({ error, receipt: { status: "JOURNEY_RECEIPT_INVALID", message: "Invalid: Event payload was not recorded." } });

export function mountTelemetry(app: Hono, log: (l: string) => void): void {
  const guard = (name: string, fn: (body: Record<string, unknown>) => Promise<unknown>) =>
    async (c: import("hono").Context) => {
      try {
        const raw = await c.req.json().catch(() => ({}));
        const body = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
        return c.json((await fn(body)) as object);
      } catch (e) {
        log(`TELEMETRY ${name} failed: ${String(e).slice(0, 120)}`); // never breaks play: the client ignores the response
        return c.json({ error: "telemetry unavailable" }, 500);
      }
    };

  app.post(`${BASE}/start`, guard("start", () => telemetry.startJourney()));
  app.post(`${BASE}/app-ready`, guard("app-ready", () => telemetry.appReady()));
  app.post(`${BASE}/progress`, async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isStr(b.journeyId)) return c.json(bad("journeyId is required."), 400);
    if (typeof b.progress !== "number" || !(b.progress >= 0 && b.progress <= 1)) return c.json(bad("progress must be between 0 and 1."), 400);
    return guard("progress", () =>
      telemetry.journeyProgress({ journeyId: b.journeyId as string, progress: b.progress as number, ...(isStr(b.action) ? { action: b.action } : {}), ...(isStr(b.actionDetails) ? { actionDetails: b.actionDetails } : {}) }),
    )(c);
  });
  app.post(`${BASE}/interaction`, async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isStr(b.action)) return c.json(bad("action is required."), 400);
    return guard("interaction", () => telemetry.journeyInteraction({ journeyId: isStr(b.journeyId) ? b.journeyId : "", action: b.action as string, actionDetails: isStr(b.actionDetails) ? b.actionDetails : "" }))(c);
  });
  app.post(`${BASE}/end`, async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isStr(b.journeyId)) return c.json(bad("journeyId is required."), 400);
    return guard("end", () => telemetry.endJourney({ journeyId: b.journeyId as string, complete: b.complete === true }))(c);
  });
}

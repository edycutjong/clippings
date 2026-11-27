import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

const calls: { fn: string; arg?: unknown }[] = [];
let startId = "j-1";
vi.mock("@devvit/analytics/server/reddit", () => ({
  telemetry: {
    startJourney: async () => (calls.push({ fn: "start" }), { journeyId: startId }),
    appReady: async () => (calls.push({ fn: "appReady" }), { receipt: { status: "ok" } }),
    journeyProgress: async (a: unknown) => (calls.push({ fn: "progress", arg: a }), { receipt: { status: "ok" } }),
    journeyInteraction: async (a: unknown) => (calls.push({ fn: "interaction", arg: a }), { receipt: { status: "ok" } }),
    endJourney: async (a: unknown) => (calls.push({ fn: "end", arg: a }), { receipt: { status: "ok" } }),
  },
}));
const { mountTelemetry } = await import("./telemetry.ts");

const app = new Hono();
const logs: string[] = [];
mountTelemetry(app, (l) => logs.push(l));
const post = (path: string, body?: unknown) =>
  app.request(`/api/telemetry/journey/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => {
  calls.length = 0;
  startId = "j-1";
});

describe("telemetry routes (Hono adapter for the Devvit journeys client)", () => {
  it("start returns the journey id; an empty id is a 500", async () => {
    const r = await post("start");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ journeyId: "j-1" });
    startId = "";
    expect((await post("start")).status).toBe(500);
  });
  it("app-ready forwards", async () => {
    expect((await post("app-ready")).status).toBe(200);
    expect(calls.map((c) => c.fn)).toEqual(["appReady"]);
  });
  it("progress validates and forwards only the fixed fields", async () => {
    expect((await post("progress", { journeyId: "j", progress: 0.5, action: "filed" })).status).toBe(200);
    expect(calls[0]).toEqual({ fn: "progress", arg: { journeyId: "j", progress: 0.5, action: "filed" } });
    for (const b of [{}, { journeyId: "j" }, { journeyId: "j", progress: 2 }, { journeyId: "j", progress: 0.1, action: "" }, { journeyId: "j", progress: 0.1, actionDetails: 3 }]) {
      expect((await post("progress", b)).status, JSON.stringify(b)).toBe(400);
    }
    expect(calls.length).toBe(1);
  });
  it("interaction needs an action; end needs a journey id and boolean complete", async () => {
    expect((await post("interaction", { action: "x" })).status).toBe(200);
    expect((await post("interaction", {})).status).toBe(400);
    expect((await post("end", { journeyId: "j", complete: true })).status).toBe(200);
    expect(calls.at(-1)).toEqual({ fn: "end", arg: { journeyId: "j", complete: true } });
    expect((await post("end", { complete: true })).status).toBe(400);
    expect((await post("end", { journeyId: "j", complete: "yes" })).status).toBe(400);
    expect((await post("end", { journeyId: "j", game: { win: "x" } })).status).toBe(400);
    expect((await post("end", { journeyId: "j", complete: false, game: { win: true, score: 7 } })).status).toBe(200);
    expect(calls.at(-1)).toEqual({ fn: "end", arg: { journeyId: "j", complete: false, game: { win: true, score: 7 } } });
    expect((await post("progress", { journeyId: "j", progress: 1.5 })).status).toBe(400);
  });
  it("a non-JSON body is a 400, never a crash", async () => {
    const r = await app.request("/api/telemetry/journey/progress", { method: "POST", body: "nope" });
    expect(r.status).toBe(400);
  });
});

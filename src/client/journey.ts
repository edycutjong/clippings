// Journeys (Devvit analytics). Fire-and-forget: telemetry must never throw into the game, and events are dropped by the
// platform until the app is allowlisted in review (devvit-journeys docs) — so nothing here is allowed to affect play.
// Rules from the docs: Start only on an explicit action (first tile tap, never on view), no PII in action/actionDetails.
// The analytics client (+ its protobuf code, ~10 KB) is a lazy chunk: it is only needed after the first paint, so it stays off the
// front page's critical path (P4 LCP). Calls chain on one import promise, so they still reach the platform in call order.
let mod: Promise<typeof import("@devvit/analytics/client/reddit")> | null = null;
const tel = () => (mod ??= import("@devvit/analytics/client/reddit")).then((m) => m.telemetry);

let started = false;
let ready = false;

const safe = (p: Promise<unknown>) => void p.catch(() => {});

/** Game loaded and interactive. Once per webview. */
export function appReady(): void {
  if (ready) return;
  ready = true;
  try { safe(tel().then((t) => t.appReady())); } catch { /* telemetry off */ }
}

/** The user's first committed tile tap (teaser or tray). Once per journey. */
export function journeyStart(): void {
  if (started) return;
  started = true;
  try { safe(tel().then((t) => t.startJourney())); } catch { /* telemetry off */ }
}

/** Milestones: 0.5 = headline filed, 0.9 = a pair judged. `action` is a fixed label, never user text. */
export function journeyProgress(progress: number, action: "filed" | "judged"): void {
  // the package auto-starts a journey on progress(); only ever report inside one the player started with a tap
  if (!started) return;
  try { safe(tel().then((t) => t.progress({ progress, action }))); } catch { /* telemetry off */ }
}

/** The result card was shown: the journey is complete. */
export function journeyEnd(): void {
  if (!started) return;
  started = false;
  try { safe(tel().then((t) => t.endJourney({ complete: true }))); } catch { /* telemetry off */ }
}

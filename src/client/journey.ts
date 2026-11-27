// C1 Journeys (Devvit analytics). Fire-and-forget: telemetry must never throw into the game, and events are dropped by the
// platform until the app is allowlisted in review (devvit-journeys docs) — so nothing here is allowed to affect play.
// Rules from the docs: Start only on an explicit action (first tile tap, never on view), no PII in action/actionDetails.
import { telemetry } from "@devvit/analytics/client/reddit";

let started = false;
let ready = false;

const safe = (p: Promise<unknown>) => void p.catch(() => {});

/** Game loaded and interactive. Once per webview. */
export function appReady(): void {
  if (ready) return;
  ready = true;
  try { safe(telemetry.appReady()); } catch { /* telemetry off */ }
}

/** The user's first committed tile tap (teaser or tray). Once per journey. */
export function journeyStart(): void {
  if (started) return;
  started = true;
  try { safe(telemetry.startJourney()); } catch { /* telemetry off */ }
}

/** Milestones: 0.5 = headline filed, 0.9 = a pair judged. `action` is a fixed label, never user text. */
export function journeyProgress(progress: number, action: "filed" | "judged"): void {
  // the package auto-starts a journey on progress(); only ever report inside one the player started with a tap
  if (!started) return;
  try { safe(telemetry.progress({ progress, action })); } catch { /* telemetry off */ }
}

/** The result card was shown: the journey is complete. */
export function journeyEnd(): void {
  if (!started) return;
  started = false;
  try { safe(telemetry.endJourney({ complete: true })); } catch { /* telemetry off */ }
}

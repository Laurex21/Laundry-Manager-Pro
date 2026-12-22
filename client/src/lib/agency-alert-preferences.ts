import { alertKinds, alertOccurrence, type AgencyAlert, type AlertKind } from "@shared/agency-alerts";

export type AlertMode = "sound" | "count" | "off";
export interface AlertPreferences {
  muted: boolean;
  modes: Record<AlertKind, AlertMode>;
}
export function parsePreferences(value: string | null): AlertPreferences {
  const defaults: AlertPreferences = { muted: false, modes: Object.fromEntries(alertKinds.map(k=>[k,"count"])) as AlertPreferences["modes"] };
  try {
    const stored = JSON.parse(value ?? "{}");
    defaults.muted = stored?.muted === true;
    for (const kind of alertKinds) {
      const mode = stored?.modes?.[kind];
      if (["sound", "count", "off"].includes(mode)) defaults.modes[kind] = mode;
    }
  } catch { /* Use the defaults for a corrupted value. */ }
  return defaults;
}
export function visibleAlerts(items: AgencyAlert[], prefs: AlertPreferences) {
  return items.filter(item => prefs.modes[item.kind] !== "off");
}
export function nextAlertSound(items: AgencyAlert[], previous: Set<string> | undefined, prefs: AlertPreferences) {
  if (!previous || prefs.muted) return;
  let sound: "request" | "standard" | undefined;
  for (const item of items) {
    if (previous.has(alertOccurrence(item)) || prefs.modes[item.kind] !== "sound") continue;
    if (item.kind === "request") return "request";
    sound = "standard";
  }
  return sound;
}

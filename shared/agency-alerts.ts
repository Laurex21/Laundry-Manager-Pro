export const alertKinds = [
  "request",
  "quote",
  "pickup",
  "late",
  "cancel",
  "rework",
  "reminder",
  "ready",
  "balance",
  "renew",
  "available",
  "welcome",
  "review",
  "sleep",
  "stock",
  "machine",
  "cash",
  "expense",
  "load",
] as const;
export type AlertKind = (typeof alertKinds)[number];
export type AlertReason = "ready" | "balance" | "renew" | "follow";
export interface AgencyAlert {
  kind: AlertKind;
  key: string;
  automation?: {
    name: string;
    mode: import("./automations").Rule["mode"];
    template?: string;
    fields?: import("./automations").DraftFields;
  };
  triggeredAt?: string;
  reference: string;
  legacyOrderNumber?: number;
  href: string;
  due?: string;
  urgent?: boolean;
  actor?: string;
  reason?: AlertReason;
  contact?: "allowed" | "invalid";
  canManage?: boolean;
  revision?: number;
  handled?: boolean;
  snoozedUntil?: string;
}
export interface AgencyFeed {
  siteId: number;
  storefront: boolean;
  items: AgencyAlert[];
  unavailable?: boolean;
  allowedKinds?: AlertKind[];
}
export function pendingAlert(a: AgencyAlert, now: number) {
  return !a.handled && !(a.snoozedUntil && Date.parse(a.snoozedUntil) > now);
}
export function alertOccurrence(a: AgencyAlert) {
  return a.snoozedUntil ? a.key + "@" + a.snoozedUntil : a.key;
}

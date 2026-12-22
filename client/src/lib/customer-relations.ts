import type { FollowUpCustomer, FollowUpEvent } from "@shared/customer-follow-up";
import { orderIdentity } from "@shared/order-identifiers";
import { formatBusinessDateTime } from "./date-time";

export type Client = FollowUpCustomer;
export type Text = (fr: string, en: string) => string;
export type Reason = "ready" | "balance" | "renew" | "inactive" | "risk" | "follow";
export const categories = ["ready", "balance", "renew", "inactive"] as const;
export const base = "/customer-follow-ups";
export const localDay = (d: Date) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join(
    "-",
  );
export const price = (n: number, symbol: string, fr: boolean) =>
  n.toLocaleString(fr ? "fr-FR" : "en-GB", { maximumFractionDigits: 6 }) + " " + symbol;
export const dateLabel = (day: string) => day.split("-").reverse().join("/");
type Reminder = Pick<FollowUpEvent, "nextReminderDate" | "nextReminderAt">;
export const reminderLabel = (e: Reminder) =>
  e.nextReminderAt
    ? formatBusinessDateTime(e.nextReminderAt)
    : e.nextReminderDate
      ? dateLabel(e.nextReminderDate)
      : "";
export function reminderInstant(day: string, time: string) {
  if (!day || !time) return null;
  const d = new Date(day + "T" + time + ":00"),
    off = -d.getTimezoneOffset();
  const pad = (n: number) => String(n).padStart(2, "0");
  if (localDay(d) !== day || pad(d.getHours()) + ":" + pad(d.getMinutes()) !== time) return null;
  return (
    day +
    "T" +
    time +
    ":00" +
    (off < 0 ? "-" : "+") +
    pad(Math.floor(Math.abs(off) / 60)) +
    ":" +
    pad(Math.abs(off) % 60)
  );
}
export function labels(t: Text) {
  return {
    ready: t("Retrait", "Pickup"),
    balance: t("Solde", "Balance"),
    renew: t("Renouvellement", "Renewal"),
    inactive: t("Inactivité", "Inactive"),
    risk: t("Visite en retard", "Overdue visit"),
    follow: t("Suivi", "Follow-up"),
  };
}
export const refused = (c: Client) => c.lastOutcome === "declined" || c.status === "declined";
export function classify(c: Client, now: Date) {
  const today = localDay(now),
    o = c.relations?.orders,
    m = c.relations?.membership;
  const kinds: Reason[] = [];
  if (o?.ready) kinds.push("ready");
  if (o?.balance) kinds.push("balance");
  if (
    m &&
    m.status === "active" &&
    m.start <= today &&
    m.expiry >= today &&
    Date.parse(m.expiry) - Date.parse(today) <= Math.max(0, m.days) * 86400000
  )
    kinds.push("renew");
  if ((c.daysSinceLastVisit ?? 0) >= 30) kinds.push("inactive");
  else if (c.atRisk) kinds.push("risk");
  const done = !!c.lastContactAt && localDay(new Date(c.lastContactAt)) === today;
  const scheduled = !!c.nextReminderDate && !refused(c) && !(c.returnedAt && !kinds.length);
  const later =
    scheduled &&
    (c.nextReminderAt ? Date.parse(c.nextReminderAt) > now.getTime() : c.nextReminderDate! > today);
  const late =
    scheduled &&
    (c.nextReminderAt ? Date.parse(c.nextReminderAt) < now.getTime() : c.nextReminderDate! < today);
  const due = scheduled && !later;
  const todo =
    !refused(c) &&
    !later &&
    (due || (!done && (kinds.length > 0 || (c.status === "to_contact" && !!c.contactCount))));
  const sort = c.nextReminderAt
    ? Date.parse(c.nextReminderAt)
    : c.nextReminderDate
      ? new Date(c.nextReminderDate + "T00:00").getTime()
      : Infinity;
  return { c, kinds, late, later, done, todo, scheduled, sort };
}
export function pickupDelay(c: Client, now: Date, t: Text) {
  const ready = c.relations?.orders?.firstReady?.readyAt;
  if (!ready) return "";
  const age = Math.floor((now.getTime() - Date.parse(ready)) / 86400000);
  if (!Number.isFinite(age) || age < 0) return "";
  return age === 0
    ? t("Prête depuis moins de 24 h", "Ready for less than 24h")
    : t("Prête depuis ", "Ready for ") + age + t(" j", "d");
}

export function searchClient(c: Client, q: string) {
  if (!q.trim()) return true;
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f\s().+-]/g, "");
  const o = c.relations?.orders;
  const needle = norm(q.replace(/^(n°|no\.|#)\s*/i, ""));
  return [
    c.name,
    c.phone,
    c.email,
    ...[...(o?.recent ?? []), o?.firstReady, o?.firstDue].flatMap((x) => [
      x?.legacyOrderNumber,
      x?.orderReference,
    ]),
  ].some((v) => v != null && norm(String(v)).includes(needle));
}
export function messageFor(c: Client, reason: Reason, t: Text, money: (n: number) => string) {
  const o = c.relations?.orders,
    m = c.relations?.membership;
  const name = c.name.trim().split(/\s+/)[0];
  const intro = t("Bonjour", "Hello") + " " + name + ", ";
  const sign = c.relations?.siteName ? " — " + c.relations.siteName : "";
  let msg = t("pouvons-nous vous aider pour votre prochaine visite ?", "can we help with your next visit?");
  if (reason === "ready" && o?.firstReady) {
    const label = orderIdentity(o.firstReady, t("fr", "en")).primary;
    msg =
      o.ready === 1
        ? t("votre commande " + label + " est prête.", "your order " + label + " is ready.")
        : t("vous avez " + o.ready + " commandes prêtes.", "you have " + o.ready + " orders ready.");
    if (o.ready === 1 && o.firstReady.balance)
      msg += t(" Solde au retrait de ", " Remaining balance of ") + money(o.firstReady.balance) + ".";
    msg += t(" Quand pourrez-vous passer ?", " When could you collect it?");
  } else if (reason === "balance" && o?.balance) {
    msg =
      t("le solde de vos commandes est de ", "the outstanding balance on your orders is ") +
      money(o.balance) +
      t(". Pourriez-vous nous indiquer la date prévue de règlement ?", ". When do you expect to settle it?");
  } else if (reason === "renew" && m) {
    msg =
      t("votre formule ", "your plan ") +
      m.name +
      t(" arrive à échéance le ", " expires on ") +
      dateLabel(m.expiry) +
      t(". Souhaitez-vous la renouveler ?", ". Would you like to renew it?");
  } else if (reason === "inactive" || reason === "risk") {
    msg = t(
      "avez-vous du linge à nous confier cette semaine ? Nous serons ravis de vous revoir.",
      "do you have laundry for us this week? We look forward to seeing you.",
    );
  }
  return intro + msg + sign;
}

import { orderWhatsAppPhone } from "../../shared/order-whatsapp";
import { type AgencyAlert } from "../../shared/agency-alerts";
import { newRule, type RuleKind, type Rule } from "../../shared/automations";
import { reportingDateString, shiftReportingDate } from "./reporting-date";
import { due, localClock, type Policy } from "./automation-rules";
import type { Db, Scope } from "./notification-centre";

// Explicit reminders take precedence. Keep the original event keys for historical
// manual actions, and distinguish the optional second and third pickup reminders.
export async function clientAlerts(db: Db, s: Scope, p?: Policy) {
  const { site, org, zone, now, rights: r } = s;
  if (!r.follow) return [];
  const day = reportingDateString(now, zone),
    clock = localClock(now, zone);
  // A pause keeps existing drafts, not a snapshot of names, balances or phone
  // numbers. Recheck live eligibility below before showing any retained key.
  const paused =
    p && !p.missing && r.contact
      ? Object.values(p.rules)
          .filter((rule) => rule.revision && !rule.active && rule.mode === "validate")
          .map((rule) => rule.kind)
      : [];
  const retained = new Set<string>();
  const retainedKinds = new Set<RuleKind>();
  const deferred = new Set<string>();
  if (paused.length || p?.rules.ready?.repeat) {
    const { rows } = await db.query(
      `SELECT h.event_key,h.kind,a.snoozed_until FROM agency_automation_runs h
      LEFT JOIN agency_notification_actions a USING(site_id,event_key)
      WHERE h.site_id=$1 AND NOT coalesce(a.handled,false)
      AND ((h.kind=ANY($2::text[]) AND h.mode='validate' AND h.result IN ('pending','blocked'))
           OR (h.kind='ready' AND a.snoozed_until>$3))`,
      [site, paused, now],
    );
    for (const row of rows) {
      if (paused.includes(row.kind)) {
        retained.add(row.event_key);
        retainedKinds.add(row.kind);
      }
      if (row.snoozed_until && new Date(row.snoozed_until) > now) deferred.add(row.event_key);
    }
  }
  const get = (k: RuleKind) => {
    const rule = p ? p.rules[k] : ["ready", "balance", "renew"].includes(k) ? newRule(k) : undefined;
    return rule && retainedKinds.has(k) ? { ...rule, active: true } : rule;
  };
  const pickup = get("ready"),
    balance = get("balance"),
    renew = get("renew"),
    available = get("available"),
    review = get("review"),
    welcome = get("welcome"),
    sleep = get("sleep");
  const canOrder = r.customers && r.orders;
  const needsReady = canOrder && (pickup?.active || available?.active);
  const financial = r.balance && balance?.active;
  const membership = r.renew && renew?.active;
  const orders = needsReady || financial || (canOrder && (review?.active || sleep?.active));
  const number =
    orders &&
    [pickup, available, balance, review].some(
      (k) => k?.active && k.revision && k.message.includes("{commande}"),
    );
  const { rows } = await db.query(
    `WITH last_event AS (
 SELECT DISTINCT ON (customer_id) customer_id,id,created_at,outcome,next_reminder_date,
 (to_jsonb(e)->>'next_reminder_at')::timestamptz AS reminder FROM customer_follow_up_events e
 WHERE site_id=$1 ORDER BY customer_id,created_at DESC,id DESC
 )${
   orders
     ? `, ranked AS (
 SELECT o.id,o.status,o.ready_at,o.delivered_at,o.customer_id,o.total_amount,o.payment_status,o.created_at,
 ${number ? "row_number() OVER(ORDER BY o.created_at,o.id)::int" : "NULL::integer"} AS classic FROM orders o WHERE o.site_id=$1),
 eligible AS (SELECT * FROM ranked o WHERE o.status IN ('ready','delivered')
 AND NOT EXISTS(SELECT 1 FROM garment_items g WHERE g.order_id=o.id AND g.returned_for_treatment AND g.resolved_at IS NULL))
 `
     : ""
 }
 SELECT c.id,c.name,s.name AS agency,${r.contact ? "c.phone" : "NULL"} AS phone,
 c.created_at AT TIME ZONE 'UTC' AS joined,e.id AS event,e.created_at,e.next_reminder_date::text AS day,e.reminder,
 ${needsReady ? "a.id AS ready,a.ready_at AT TIME ZONE 'UTC' AS ready_at,a.classic AS ready_number," : ""}
 ${financial ? "b.id AS balance,b.delivered_at AT TIME ZONE 'UTC' AS balance_at,b.classic AS balance_number,b.due," : ""}
 ${membership ? "m.id AS renew,m.expiry_date::text AS expiry,m.renewal_reminder_days," : ""}
 ${canOrder && review?.active ? "v.id AS review,v.delivered_at AT TIME ZONE 'UTC' AS review_at,v.classic AS review_number," : ""}
 ${canOrder && sleep?.active ? "l.latest AT TIME ZONE 'UTC' AS latest," : ""}
 (e.next_reminder_date IS NOT NULL AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.site_id=$1 AND o.customer_id=c.id AND o.status NOT IN ('cancelled','canceled','cancellation_requested')
 AND o.created_at AT TIME ZONE 'UTC'>e.created_at AND o.created_at AT TIME ZONE 'UTC'<=$3::timestamptz)) AS scheduled
 FROM customers c JOIN sites s ON s.id=c.site_id LEFT JOIN last_event e ON e.customer_id=c.id
 ${needsReady ? `LEFT JOIN (SELECT DISTINCT ON(customer_id) * FROM eligible WHERE status='ready' AND ready_at IS NOT NULL ORDER BY customer_id,ready_at,id) a ON a.customer_id=c.id` : ""}
 ${
   financial
     ? `LEFT JOIN (SELECT DISTINCT ON(customer_id) * FROM (
 SELECT o.*,o.total_amount-coalesce((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id),CASE WHEN o.payment_status='partial' THEN o.total_amount ELSE 0 END) AS due
 FROM eligible o WHERE o.status='delivered' AND o.delivered_at IS NOT NULL AND o.payment_status<>'paid' AND o.total_amount>0) q
 WHERE due>0 ORDER BY customer_id,delivered_at,id) b ON b.customer_id=c.id`
     : ""
 }
 ${
   membership
     ? `LEFT JOIN (SELECT DISTINCT ON(a.customer_id) a.id,a.customer_id,a.expiry_date,a.status,a.start_date,p.renewal_reminder_days
 FROM customer_subscriptions a JOIN subscription_plans p ON p.id=a.subscription_plan_id AND p.organisation_id=$2 WHERE a.organisation_id=$2 ORDER BY a.customer_id,a.created_at DESC,a.id DESC) m ON m.customer_id=c.id AND m.status='active' AND m.start_date<=$4::date AND m.expiry_date>=$4::date`
     : ""
 }
 ${canOrder && review?.active ? `LEFT JOIN (SELECT DISTINCT ON(customer_id) * FROM eligible WHERE status='delivered' AND delivered_at IS NOT NULL ORDER BY customer_id,delivered_at DESC,id DESC) v ON v.customer_id=c.id` : ""}
 ${canOrder && sleep?.active ? `LEFT JOIN (SELECT customer_id,max(created_at) AS latest FROM ranked WHERE status NOT IN ('cancelled','canceled','cancellation_requested') GROUP BY customer_id) l ON l.customer_id=c.id` : ""}
 WHERE c.site_id=$1 AND s.organisation_id=$2 AND s.is_active AND e.outcome IS DISTINCT FROM 'declined'
 AND (CASE WHEN e.reminder IS NOT NULL THEN e.reminder<=$3::timestamptz
 WHEN e.next_reminder_date IS NOT NULL THEN e.next_reminder_date<=$4::date ELSE true END)
 AND (e.next_reminder_date IS NOT NULL ${needsReady ? "OR a.id IS NOT NULL" : ""} ${financial ? "OR b.id IS NOT NULL" : ""} ${membership ? "OR m.id IS NOT NULL" : ""}
 ${canOrder && review?.active ? "OR v.id IS NOT NULL" : ""} ${canOrder && sleep?.active ? "OR l.latest IS NOT NULL" : ""} ${welcome?.active && r.customers ? "OR c.created_at IS NOT NULL" : ""})
 ORDER BY e.next_reminder_date,e.reminder,c.id`,
    [site, org, now, day],
  );
  const items: AgencyAlert[] = [];
  for (const x of rows) {
    const contact = r.contact
      ? orderWhatsAppPhone(x.phone)
        ? ("allowed" as const)
        : ("invalid" as const)
      : undefined;
    const base = { reference: x.name, href: "/customer-follow-ups/" + x.id, canManage: r.manageFollow };
    if (!x.scheduled && x.created_at && reportingDateString(new Date(x.created_at), zone) === day) continue;
    function eventKey(kind: RuleKind, step = 0): string {
      const source =
        kind === "renew"
          ? x.renew + "/" + x.expiry
          : kind === "available"
            ? x.ready
            : kind === "sleep"
              ? x.latest.getTime()
              : kind === "welcome"
                ? x.id
                : x[kind];
      const standard = ["ready", "balance", "renew"].includes(kind);
      return (
        kind +
        "/" +
        x.id +
        "/" +
        source +
        "/" +
        (standard ? x.event || "new" : "once") +
        (step ? "/day" + step : "")
      );
    }
    const allowed = (rule: Rule, step = 0) =>
      !retainedKinds.has(rule.kind) || retained.has(eventKey(rule.kind, step));
    const recent = (rule: Rule | undefined, at: Date | undefined) =>
      !!(
        rule?.active &&
        at &&
        at >= (p?.started[rule.kind] ?? now) &&
        (!x.created_at || at > new Date(x.created_at)) &&
        due(rule, at, s) &&
        allowed(rule)
      );
    let rule: Rule | undefined;
    let step = 0;
    if (x.ready && pickup?.active && due(pickup, x.ready_at, s)) {
      const steps = pickup.repeat ? [14, 7, 0].filter((n) => !n || due(pickup, x.ready_at, s, n)) : [0];
      // A J+7 or J+14 reminder cannot override a later manual deferral.
      const selected =
        steps.find((n) => deferred.has(eventKey("ready", n)) && allowed(pickup, n)) ??
        steps.find((n) => allowed(pickup, n));
      if (selected !== undefined) {
        rule = pickup;
        step = selected;
      }
    }
    if (!rule) {
      if (x.balance && balance?.active && due(balance, x.balance_at, s) && allowed(balance)) rule = balance;
      else if (
        x.renew &&
        renew?.active &&
        allowed(renew) &&
        shiftReportingDate(
          x.expiry,
          -(renew.usePlan ? Math.max(0, x.renewal_reminder_days ?? 7) : renew.days),
        ) +
          "T" +
          (renew.at || "00:00") <=
          day + "T" + clock
      )
        rule = renew;
      else if (recent(available, x.ready_at)) rule = available;
      else if (recent(review, x.review_at)) rule = review;
      else if (r.customers && recent(welcome, x.joined)) rule = welcome;
      else if (
        x.latest &&
        sleep?.active &&
        due(sleep, x.latest, s) &&
        allowed(sleep) &&
        (!x.created_at || new Date(x.created_at) < x.latest)
      )
        rule = sleep;
    }
    const reason =
      rule?.kind === "ready" || rule?.kind === "balance" || rule?.kind === "renew" ? rule.kind : "follow";
    if (x.scheduled) {
      const date = x.reminder ? new Date(x.reminder).toISOString() : x.day;
      items.push({
        ...base,
        key: "follow/" + x.event,
        kind: "reminder",
        reason,
        due: date,
        contact,
        urgent: x.reminder ? Date.parse(date) < now.getTime() : date < day,
      });
      continue;
    }
    if (!rule) continue;
    const kind = rule.kind;
    // After a logged contact, wait for the next configured milestone. Original
    // (unconfigured) rules keep the legacy CRM behaviour and action keys.
    if (rule.revision && x.created_at) {
      const last = new Date(x.created_at);
      if (
        (kind === "ready" || kind === "balance") &&
        due(rule, x[kind + "_at"], { ...s, now: last }, step || rule.days)
      )
        continue;
      if (
        kind === "renew" &&
        shiftReportingDate(
          x.expiry,
          -(rule.usePlan ? Math.max(0, x.renewal_reminder_days ?? 7) : rule.days),
        ) +
          "T" +
          (rule.at || "00:00") <=
          reportingDateString(last, zone) + "T" + localClock(last, zone)
      )
        continue;
    }
    const key = eventKey(kind, step);
    const custom = rule.revision > 0 && rule.mode === "validate" && contact === "allowed";
    const fields = custom
      ? {
          name: x.name,
          site: x.agency,
          number: kind === "available" ? x.ready_number : x[kind + "_number"],
          amount: kind === "balance" ? Number(x.due) : undefined,
          expiry: kind === "renew" ? x.expiry : undefined,
        }
      : undefined;
    items.push({
      ...base,
      key,
      kind,
      reason,
      contact: rule.mode === "validate" ? contact : undefined,
      automation: { name: rule.name, mode: rule.mode, template: custom ? rule.message : undefined, fields },
    });
  }
  return items;
}

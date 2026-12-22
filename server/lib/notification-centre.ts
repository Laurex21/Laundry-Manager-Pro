import { z } from "zod";
import { reportingDateString } from "./reporting-date";
import { permits, orderActions, type TeamProfile } from "../../shared/team-access";
import { alertKinds, type AgencyAlert, type AgencyFeed, type AlertReason } from "../../shared/agency-alerts";
import { orderWhatsAppPhone } from "../../shared/order-whatsapp";
type Db = { query(sql: string, args: any[]): Promise<{ rows: any[] }> };
export function notificationRights(
  role: string,
  profile: TeamProfile | null | undefined,
  plan: string,
  managed: boolean,
  active: boolean,
) {
  const custom = role === "custom";
  const orders = !custom || permits(profile, "orders");
  const follow =
    active &&
    ["pro", "business", "enterprise"].includes(plan) &&
    (!custom || permits(profile, "customerFollowUps"));
  const customers = follow && (!custom || permits(profile, "customers"));
  const manageFollow = follow && (!custom || permits(profile, "customerFollowUps", true));
  return {
    orders,
    follow,
    manageFollow,
    customers,
    manageOrders: active && orders && (!custom || permits(profile, "orders", true)),
    manage: active && managed && !custom && (role === "owner" || role === "manager"),
    quality: orders && (!custom || permits(profile, "qualityOperations")),
    manageQuality:
      active &&
      orders &&
      (!custom || (permits(profile, "qualityOperations", true) && permits(profile, "orders", true))),
    balance: customers && orders && (!custom || permits(profile, "payments")),
    renew: customers && (!custom || permits(profile, "memberships")),
    contact: manageFollow && customers && (!custom || orderActions(profile).contactCustomer),
  };
}
type Rights = ReturnType<typeof notificationRights>;
export function allowedKinds(r: Rights, storefront: boolean) {
  return alertKinds.filter((k) => {
    switch (k) {
      case "request":
      case "quote":
        return storefront;
      case "pickup":
      case "late":
        return r.orders;
      case "cancel":
        return r.manage;
      case "rework":
        return r.quality;
      case "reminder":
        return r.follow;
      case "ready":
        return r.customers && r.orders;
      case "balance":
        return r.balance;
      case "renew":
        return r.renew;
    }
  });
}
type Scope = { site: number; org: number; zone: string; now: Date; rights: Rights };
type ActorLookup = (
  orders: { siteId: number; cancellationRequestedBy: string | null }[],
  managed: number[],
) => Promise<{ siteId: number; cancellationRequesterName?: string | null }[]>;

// Order numbering must include completed and cancelled orders. Use the scheduled day
// for old date-only records; midnight UTC was never an explicit pickup time.
export async function operationalAlerts(
  db: Db,
  { site, org, zone, now, rights: r }: Scope,
  actors: ActorLookup,
) {
  if (!r.orders) return [];
  const today = reportingDateString(now, zone);
  const { rows } = await db.query(
    `WITH ranked AS (
 SELECT o.id,o.status,o.intake->>'pickupTime' AS hh,o.pickup_date::date AS day,o.order_reference,
 row_number() OVER (ORDER BY o.created_at,o.id)::int AS classic,
 ${r.manage ? "o.cancellation_requested_by,o.cancellation_requested_at" : "null as cancellation_requested_by,null as cancellation_requested_at"}
 FROM orders o JOIN sites s ON s.id=o.site_id WHERE o.site_id=$1 AND s.organisation_id=$2 AND s.is_active
 ), work AS (
 SELECT ranked.*, ${r.quality ? "g.rework" : "NULL::int"} AS rework
 FROM ranked ${r.quality ? `LEFT JOIN (SELECT order_id,max(id) AS rework FROM garment_items WHERE returned_for_treatment AND resolved_at IS NULL GROUP BY order_id) g ON g.order_id=ranked.id` : ""}
 WHERE status NOT IN ('delivered','cancelled','canceled') AND
 (status <> 'cancellation_requested' OR $3::boolean)
 )
 SELECT *,day::text AS due_day FROM work WHERE status='cancellation_requested' OR rework IS NOT NULL OR (status<>'ready' AND day<=$4::date)
 ORDER BY day,id`,
    [site, org, r.manage, today],
  );
  const current = now.toLocaleTimeString("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const requests = rows.filter((x) => x.status === "cancellation_requested");
  const names = requests.length
    ? await actors(
        requests.map((x) => ({ siteId: site, cancellationRequestedBy: x.cancellation_requested_by })),
        [site],
      )
    : [];
  const byId = new Map(requests.map((q, i) => [q.id, names[i]?.cancellationRequesterName]));
  const items: AgencyAlert[] = [];
  for (const row of rows) {
    const base = {
      href: "/orders/" + row.id,
      reference: row.order_reference || String(row.classic),
      legacyOrderNumber: row.classic,
    };
    if (row.status === "cancellation_requested") {
      if (r.manage)
        items.push({
          ...base,
          href: base.href + "?panel=review",
          kind: "cancel",
          key:
            "cancel/" +
            row.id +
            "/" +
            (row.cancellation_requested_at ? new Date(row.cancellation_requested_at).getTime() : 0),
          actor: byId.get(row.id) ?? undefined,
          urgent: true,
          canManage: true,
        });
      continue;
    }
    if (row.rework) {
      items.push({
        ...base,
        href: base.href + "?panel=garments",
        kind: "rework",
        key: "rework/" + row.id + "/" + row.rework,
        urgent: true,
        canManage: r.manageQuality,
      });
      continue;
    }
    const clock = /^([01]\d|2[0-3]):[0-5]\d$/.test(row.hh) ? row.hh : "";
    const late = row.due_day < today || (!!clock && clock < current);
    const due = row.due_day + (clock ? "T" + clock : "");
    items.push({
      ...base,
      kind: late ? "late" : "pickup",
      key: "pickup/" + row.id + "/" + due,
      urgent: late,
      due,
      canManage: r.manageOrders,
    });
  }
  return items;
}

// One reminder per customer. Prefer an explicit reminder over the default
// thresholds; a newer exchange supersedes previous dates, including deferred ones.
export async function clientAlerts(db: Db, { site, org, zone, now, rights: r }: Scope) {
  if (!r.follow) return [];
  const day = reportingDateString(now, zone);
  const ready = r.customers && r.orders;
  const { rows } = await db.query(
    `WITH last_event AS (
 SELECT DISTINCT ON (customer_id) customer_id,id,created_at,outcome,next_reminder_date,
 (to_jsonb(e)->>'next_reminder_at')::timestamptz as reminder FROM customer_follow_up_events e
 WHERE site_id=$1 ORDER BY customer_id,created_at DESC,id DESC
 ), signals AS (
 SELECT c.id,c.name,${r.contact ? "c.phone" : "NULL"} AS phone,e.id AS event,e.created_at,e.next_reminder_date::text AS day,e.reminder,
 ${ready ? "pickup.id" : "NULL"} AS ready,
 ${r.balance ? "debt.id" : "NULL"} AS balance,
 ${r.renew ? "plan.renew" : "NULL"} AS renew
 FROM customers c JOIN sites s ON s.id=c.site_id LEFT JOIN last_event e ON e.customer_id=c.id
 ${
   ready
     ? `LEFT JOIN (
 SELECT DISTINCT ON(o.customer_id) o.customer_id,o.id FROM orders o WHERE o.site_id=$1 AND o.status='ready'
 AND o.ready_at AT TIME ZONE 'UTC' <= $3::timestamptz-interval '72 hours'
 AND NOT EXISTS(SELECT 1 FROM garment_items g WHERE g.order_id=o.id AND g.returned_for_treatment AND g.resolved_at IS NULL)
 ORDER BY o.customer_id,o.ready_at,o.id) pickup ON pickup.customer_id=c.id`
     : ""
 }
 ${
   r.balance
     ? `LEFT JOIN (
 SELECT DISTINCT ON(o.customer_id) o.customer_id,o.id FROM orders o LEFT JOIN payments p ON p.order_id=o.id
 WHERE o.site_id=$1 AND o.status='delivered' AND o.delivered_at AT TIME ZONE 'UTC' <= $3::timestamptz-interval '168 hours'
 AND o.payment_status <> 'paid' AND o.total_amount>0
 AND NOT EXISTS(SELECT 1 FROM garment_items g WHERE g.order_id=o.id AND g.returned_for_treatment AND g.resolved_at IS NULL)
 GROUP BY o.id HAVING o.total_amount>coalesce(sum(p.amount),CASE WHEN o.payment_status='partial' THEN o.total_amount ELSE 0 END)
 ORDER BY o.customer_id,o.delivered_at,o.id) debt ON debt.customer_id=c.id`
     : ""
 }
 ${
   r.renew
     ? `LEFT JOIN (
 SELECT DISTINCT ON(a.customer_id) a.customer_id,CASE WHEN a.status='active' AND a.start_date<=$4::date AND a.expiry_date BETWEEN $4::date AND $4::date+greatest(0,coalesce(p.renewal_reminder_days,7))
 THEN a.id::text||'/'||a.expiry_date::text END AS renew FROM customer_subscriptions a JOIN subscription_plans p ON p.id=a.subscription_plan_id AND p.organisation_id=$2
 WHERE a.organisation_id=$2 ORDER BY a.customer_id,a.created_at DESC,a.id DESC) plan ON plan.customer_id=c.id`
     : ""
 }

 WHERE c.site_id=$1 AND s.organisation_id=$2 AND s.is_active AND e.outcome IS DISTINCT FROM 'declined'
 AND (CASE WHEN e.reminder IS NOT NULL THEN e.reminder<=$3::timestamptz
 WHEN e.next_reminder_date IS NOT NULL THEN e.next_reminder_date<=$4::date ELSE true END)
 )
 SELECT * FROM signals q WHERE (day IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM orders o WHERE o.site_id=$1 AND o.customer_id=q.id AND o.status NOT IN ('cancelled','canceled','cancellation_requested')
 AND o.created_at AT TIME ZONE 'UTC'>q.created_at AND o.created_at AT TIME ZONE 'UTC'<=$3::timestamptz))
 OR ready IS NOT NULL OR balance IS NOT NULL OR renew IS NOT NULL
 ORDER BY day,reminder,id`,
    [site, org, now, day],
  );
  const items: AgencyAlert[] = [];
  for (const x of rows) {
    const reason: AlertReason = x.ready ? "ready" : x.balance ? "balance" : x.renew ? "renew" : "follow";
    const due = x.reminder ? new Date(x.reminder).toISOString() : x.day;
    if (!due && x.created_at && reportingDateString(new Date(x.created_at), zone) === day) continue;
    const kind = due ? ("reminder" as const) : reason;
    if (kind === "follow") continue;
    const key = due ? "follow/" + x.event : reason + "/" + x.id + "/" + x[reason] + "/" + (x.event || "new");
    items.push({
      key,
      kind,
      due: due || undefined,
      reason,
      reference: x.name,
      href: "/customer-follow-ups/" + x.id,
      urgent: !!due && (x.reminder ? Date.parse(due) < now.getTime() : due < day),
      canManage: r.manageFollow,
      contact: r.contact ? (orderWhatsAppPhone(x.phone) ? "allowed" : "invalid") : undefined,
    });
  }
  return items;
}
export const actionInput = z
  .object({
    key: z.string().min(1).max(190),
    revision: z.number().int().nonnegative(),
    action: z.enum(["handle", "restore", "defer"]),
    until: z.iso.datetime().optional(),
  })
  .strict();
export async function applyAction(
  db: Db,
  site: number,
  user: string,
  items: AgencyAlert[],
  input: unknown,
  now = new Date(),
) {
  const parsed = actionInput.safeParse(input);
  if (!parsed.success) return 400;
  const { key, revision, action, until } = parsed.data;
  const item = items.find((x) => x.key === key);
  if (!item?.canManage) return 403;
  if ((item.revision ?? 0) !== revision) return 409;
  if (action === "defer" ? !until || Date.parse(until) <= now.getTime() : until !== undefined) return 400;
  const args = [site, key, action === "handle", until || null, user, revision];
  const { rows } = await db.query(
    `INSERT INTO agency_notification_actions(site_id,event_key,handled,snoozed_until,actor_user_id)
 VALUES ($1,$2,$3,$4,$5) ON CONFLICT(site_id,event_key) DO UPDATE
 SET revision=agency_notification_actions.revision+1,handled=excluded.handled,snoozed_until=excluded.snoozed_until,
 actor_user_id=excluded.actor_user_id,updated_at=now() WHERE agency_notification_actions.revision=$6 RETURNING revision`,
    args,
  );
  return rows.length ? 200 : 409;
}
export async function withActions(db: Db, feed: AgencyFeed): Promise<AgencyFeed> {
  if (!feed.items.length) return feed;
  try {
    const { rows } = await db.query(
      "SELECT event_key,revision,handled,snoozed_until FROM agency_notification_actions WHERE site_id=$1 AND event_key=ANY($2::text[])",
      [feed.siteId, feed.items.map((a) => a.key)],
    );
    const map = new Map(rows.map((x) => [x.event_key, x]));
    return {
      ...feed,
      items: feed.items.map((a) => {
        const row = map.get(a.key);
        return {
          ...a,
          revision: row?.revision ?? 0,
          handled: !!row?.handled,
          snoozedUntil: row?.snoozed_until ? new Date(row.snoozed_until).toISOString() : undefined,
        };
      }),
    };
  } catch (e: any) {
    if (e?.code !== "42P01") throw e;
    return { ...feed, unavailable: true, items: feed.items.map((a) => ({ ...a, canManage: false })) };
  }
}

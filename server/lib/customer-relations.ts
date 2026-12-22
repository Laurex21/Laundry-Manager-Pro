import { permits, type TeamProfile } from "../../shared/team-access";
import type { RelationSummary } from "../../shared/customer-follow-up";

type Db = { query(sql: string, args: unknown[]): Promise<{ rows: any[] }> };

// The caller has already checked the module and subscription. Do not derive
// the extra modules or the agency scope from query-string parameters.
export function relationAccess(profile?: TeamProfile | null) {
  const can = (key: "customers" | "payments" | "orders" | "memberships") =>
    profile === undefined || permits(profile, key);
  const orders = can("customers") && can("orders");
  return {
    directory: can("customers"),
    orders,
    payments: orders && can("payments"),
    memberships: can("customers") && can("memberships"),
  };
}

export type RelationAccess = ReturnType<typeof relationAccess>;

// Assign classic numbers before filtering, just as on the orders page.
// Keep the list bounded per client, even for years of order history.
const orderSql = (finance: boolean, detail: boolean) => `
WITH numbered AS (
  SELECT o.id, o.site_id, o.customer_id, o.status, o.ready_at, o.created_at,
    o.order_reference, o.payment_status, o.total_amount,
    row_number() OVER (PARTITION BY o.site_id ORDER BY o.created_at,o.id)::int AS classic
  FROM orders o WHERE site_id=ANY($1::int[])
), eligible AS (
  SELECT * FROM numbered
  WHERE status NOT IN ('cancelled','canceled','cancellation_requested')
    AND created_at AT TIME ZONE 'UTC' <= $2 AND customer_id=ANY($3::int[])
), rework AS (
  SELECT DISTINCT g.order_id FROM garment_items g JOIN eligible o ON o.id=g.order_id
  WHERE g.returned_for_treatment AND g.resolved_at IS NULL
), ${
  finance
    ? `paid AS (
  SELECT p.order_id,sum(p.amount) AS amount FROM payments p
  JOIN eligible o ON o.id=p.order_id GROUP BY p.order_id
),`
    : ""
}
totals AS (
  SELECT o.*,r.order_id IS NOT NULL AS blocked,
    ${
      finance
        ? `coalesce(p.amount,0) AS paid,
    CASE WHEN o.payment_status='paid' OR r.order_id IS NOT NULL
      THEN 0 WHEN o.payment_status='partial' AND p.amount IS NULL THEN NULL
      ELSE greatest(0,o.total_amount-coalesce(p.amount,0)) END`
        : "NULL::numeric"
    } AS due,
    row_number() OVER (PARTITION BY o.site_id,o.customer_id ORDER BY o.created_at DESC,o.id DESC) AS pos
  FROM eligible o LEFT JOIN rework r ON r.order_id=o.id
  ${finance ? "LEFT JOIN paid p ON p.order_id=o.id" : ""}
), entries AS (
  SELECT *,jsonb_build_object('id',id,'legacyOrderNumber',classic,
    'orderReference',order_reference,'status',status,'readyAt',ready_at AT TIME ZONE 'UTC',
    'blocked',blocked,'balance',CASE WHEN NOT blocked THEN due END) AS item
  FROM totals
)
SELECT site_id,customer_id,jsonb_build_object(
  'count',count(*),
  'recent',jsonb_agg(item ORDER BY pos) FILTER(WHERE pos<=${detail ? 5 : 1}),
  'ready',count(*) FILTER(WHERE status='ready' AND NOT blocked),
  'firstReady',(array_agg(item ORDER BY ready_at, id) FILTER(WHERE status='ready' AND NOT blocked))[1]
  ${
    finance
      ? `,'paid',sum(paid),'balance',coalesce(sum(due),0),
    'firstDue',(array_agg(item ORDER BY created_at,id) FILTER(WHERE due>0))[1]`
      : ""
  }
) AS summary FROM entries GROUP BY site_id,customer_id`;

const membershipSql = `
  SELECT DISTINCT ON (c.id) c.id AS customer_id,c.site_id,
    jsonb_build_object('name',p.name,'status',s.status,'start',s.start_date,'expiry',s.expiry_date,
      'renewal',s.renewal_date,'days',p.renewal_reminder_days,'kg',s.remaining_kg::text,
      'pieces',s.remaining_pieces,'orders',s.remaining_orders) AS summary
  FROM customers c JOIN sites a ON a.id=c.site_id
  JOIN customer_subscriptions s ON s.customer_id=c.id AND s.organisation_id=a.organisation_id
  JOIN subscription_plans p ON p.id=s.subscription_plan_id AND p.organisation_id=a.organisation_id
  WHERE c.site_id=ANY($1::int[]) AND c.id=ANY($2::int[])
  ORDER BY c.id,s.created_at DESC,s.id DESC`;

export async function relationsFor(
  db: Db,
  sites: number[],
  clients: { id: number; siteId: number }[],
  access: RelationAccess,
  now: Date,
  detail: boolean,
) {
  const result = new Map<number, RelationSummary>();
  if (!clients.length) return result;
  const ids = clients.map((c) => c.id);
  const [names, orders, plans] = await Promise.all([
    db.query("SELECT id,name FROM sites WHERE id=ANY($1::int[])", [sites]),
    access.orders ? db.query(orderSql(access.payments, detail), [sites, now, ids]) : null,
    access.memberships ? db.query(membershipSql, [sites, ids]) : null,
  ]);
  const bySite = new Map(names.rows.map((a) => [a.id, a.name]));
  const orderMap = new Map(orders?.rows.map((o) => [o.site_id + ":" + o.customer_id, o.summary]));
  const planMap = new Map(plans?.rows.map((p) => [p.site_id + ":" + p.customer_id, p.summary]));
  for (const c of clients) {
    const key = c.siteId + ":" + c.id;
    result.set(c.id, {
      siteName: bySite.get(c.siteId) ?? "",
      orders: access.orders
        ? (orderMap.get(key) ?? {
            count: 0,
            recent: [],
            ready: 0,
            firstReady: null,
            ...(access.payments ? { paid: 0, balance: 0, firstDue: null } : {}),
          })
        : undefined,
      membership: access.memberships ? (planMap.get(key) ?? null) : undefined,
    });
  }
  return result;
}

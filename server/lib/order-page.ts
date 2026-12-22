import type { Pool } from "pg";
import { z } from "zod";
import { permits, type TeamProfile } from "../../shared/team-access";
import { projectTeamOrder } from "./team-access-policy";

const instant = z.string().datetime().optional();
export const pageFilters = z.object({
  q: z.string().trim().max(512).default(""),
  status: z.enum(["all", "active", "unpaid", "late", "rework", "complaints", "cancelled",
    "cancellation_requested", "received", "sorting", "washing", "drying", "ironing",
    "packaging", "ready", "delivered"]).default("all"),
  member: z.enum(["yes", "no"]).optional(),
  kind: z.enum(["kg", "piece", "mixed"]).optional(),
  discount: z.literal("1").optional(),
  review: z.literal("1").optional(),
  lateBefore: z.string().datetime(),
  pickupFrom: instant, pickupUntil: instant, from: instant, through: instant,
  after: z.coerce.number().int().positive().max(2147483647).optional(),
});
type Filters = z.infer<typeof pageFilters>;
const pageSize = 40;

// Only parameter placeholders and fixed SQL fragments are interpolated. Scope and
// permissions always come from the authenticated session, including on subsequent pages.
export async function readOrderPage(pool: Pick<Pool, "query">, sites: number[], managed: number[],
  filters: Filters, profile?: TeamProfile) {
  const args: unknown[] = [sites, filters.lateBefore];
  const bind = (value: unknown) => "$" + args.push(value);
  const allowed = (module: "customers" | "memberships" | "qualityOperations" | "payments") =>
    !profile || permits(profile, module);
  const membership = `(o.intake @> '{"member":true}' OR EXISTS (
    SELECT 1 FROM subscription_transactions t WHERE t.order_id=o.id)) IS TRUE`;
  const complaint = "EXISTS (SELECT 1 FROM garment_return_cases c WHERE c.order_id=o.id)";
  const rework = "o.id IN (SELECT g.order_id FROM garment_items g WHERE g.returned_for_treatment AND g.resolved_at IS NULL)";
  const conditions = ["true"];
  const status = filters.status;
  if (status === "active" || status === "late" || status === "unpaid") {
    conditions.push("b." + status);
  } else if (status === "cancelled") conditions.push("o.status IN ('cancelled','canceled')");
  else if (status === "received") conditions.push("o.status IN ('received','pending','processing','')");
  else if (status === "sorting") conditions.push("o.status IN ('sorting','stain_treatment')");
  else if (status === "rework") conditions.push("o.status NOT IN ('cancelled','cancellation_requested','delivered')", rework);
  else if (status === "complaints") conditions.push(allowed("qualityOperations") ? complaint : "false");
  else if (status !== "all") conditions.push("o.status=" + bind(status));
  if (status === "cancellation_requested" && filters.review) {
    conditions.push(`o.site_id=ANY(${bind(managed)}::int[])`);
  }
  if (filters.member) {
    conditions.push(allowed("memberships") ? `(${membership})=${bind(filters.member === "yes")}` : "false");
  }
  if (filters.discount) conditions.push("coalesce(o.discount_amount,o.discount,0)>0");
  if (filters.from) {
    if (status !== "cancelled") conditions.push("o.status<>'cancelled'");
    conditions.push(`coalesce(o.entry_date,o.created_at)>=${bind(filters.from)}::timestamp`);
  }
  if (filters.through) conditions.push(`coalesce(o.entry_date,o.created_at)<=${bind(filters.through)}::timestamp`);
  if (filters.pickupFrom) conditions.push(`o.pickup_date>=${bind(filters.pickupFrom)}::timestamp`);
  if (filters.pickupUntil) conditions.push(`o.pickup_date<${bind(filters.pickupUntil)}::timestamp`);
  if (filters.q) {
    const q = bind(filters.q.toLowerCase());
    const digits = filters.q.replace(/\D/g, "").replace(/^(?:00)?237/, "");
    const parts = [`strpos(o.id::text,${q})>0`, `strpos(lower(c.name),${q})>0`,
      `strpos(lower(o.order_reference),${q})>0`, `strpos(b.classic::text,${q})>0`];
    if (digits && allowed("customers")) parts.push(`strpos(regexp_replace(c.phone,'[^0-9]','','g'),${bind(digits)})>0`);
    const short = /^(?:#|n°|n\.º|no\.)\s*(\d+)$/i.exec(filters.q);
    if (short) parts.push(`strpos(b.classic::text,${bind(short[1])})>0`);
    conditions.push("(" + parts.join(" OR ") + ")");
  }
  // A mixed intake keeps its original units even if the service catalogue changes.
  const units = `CASE WHEN jsonb_typeof(o.intake->'lines')='array' AND jsonb_array_length(o.intake->'lines')>0
    THEN jsonb_build_array(o.intake->'lines' @> '[{"unit":"kg"}]', jsonb_path_exists(o.intake, '$.lines[*] ? (@.unit != "kg")'))
    ELSE jsonb_build_array(coalesce(u.kg,0)>0,coalesce(u.pieces,0)>0) END`;
  if (filters.kind) conditions.push(`(${units})=${bind(JSON.stringify([filters.kind !== "piece", filters.kind !== "kg"]))}::jsonb`);
  const quantities = `units AS (
      SELECT i.order_id, sum(i.quantity) FILTER (WHERE s.unit='kg') kg,
        sum(i.quantity) FILTER (WHERE s.unit IS DISTINCT FROM 'kg') pieces
      FROM order_items i JOIN ${filters.kind ? "branch" : "page"} p ON p.id=i.order_id
      LEFT JOIN services s ON s.id=i.service_id GROUP BY i.order_id
    ),`;
  const after = filters.after ? `WHERE m.pos > (SELECT pos FROM branch WHERE id=${bind(filters.after)})` : "";
  // Rank before filtering. A position is recomputed from the last seen id, so
  // new deposits at the top do not duplicate rows on “Show more”.
  const { rows } = await pool.query(`
    WITH branch AS (
      SELECT id, status, row_number() OVER (PARTITION BY site_id ORDER BY created_at,id)::int classic,
        row_number() OVER (ORDER BY created_at DESC,id DESC) pos,
        status IN ('processing','pending','received','sorting','washing','drying','ironing','packaging','stain_treatment') active,
        status NOT IN ('cancelled','cancellation_requested') AND payment_status IN ('partial','unpaid') unpaid,
        status NOT IN ('cancelled','cancellation_requested','delivered') AND pickup_date < $2::timestamp late
      FROM orders WHERE site_id=ANY($1::int[])
    ), ${filters.kind ? quantities : ""}
    matches AS (
      SELECT b.id,b.classic,b.pos FROM branch b
      ${conditions.length > 1 ? "JOIN orders o ON o.id=b.id" : ""}
      ${filters.q ? "LEFT JOIN customers c ON c.id=o.customer_id" : ""}
      ${filters.kind ? "LEFT JOIN units u ON u.order_id=b.id" : ""}
      WHERE ${conditions.join(" AND ")}
    ), page AS (
      SELECT m.* FROM matches m ${after} ORDER BY m.pos LIMIT ${pageSize + 1}
    ), ${filters.kind ? "" : quantities}
    counts AS (
      SELECT count(*)::int total, count(*) FILTER (WHERE active)::int active,
        count(*) FILTER (WHERE status='ready')::int ready, count(*) FILTER (WHERE unpaid)::int unpaid,
        count(*) FILTER (WHERE late)::int late, (SELECT count(*)::int FROM matches) matched FROM branch
    ), paid AS (
      SELECT t.order_id,sum(t.amount)::text amount FROM payments t JOIN page p ON p.id=t.order_id GROUP BY t.order_id
    )
    SELECT counts.*,p.id,p.classic AS "legacyOrderNumber",o.order_reference AS "orderReference",
      CASE WHEN o.status='cancellation_requested' AND o.site_id=ANY(${bind(managed)}::int[])
        THEN o.cancellation_requested_by END AS "cancellationRequestedBy",
      o.site_id AS "siteId",o.status,o.created_at AS "createdAt",o.entry_date AS "entryDate",
      o.pickup_date AS "pickupDate",o.total_amount::text AS "totalAmount",o.payment_status AS "paymentStatus",
      c.id AS "customerId",c.name,${allowed("customers") ? "c.phone" : "NULL"} AS phone,
      o.intake->>'pickupTime' AS "pickupTime", o.intake->>'entryDayOnly' AS "entryDayOnly",
      o.intake->>'timeZone' AS "timeZone", o.intake->'lines' AS lines, o.intake->'trips' @> '[{"kind":"delivery"}]' AS delivery,
      coalesce(u.kg,0)::text AS kg,coalesce(u.pieces,0)::text AS pieces,
      ${allowed("payments") ? "coalesce(paid.amount,'0')" : "NULL"} AS "paidToDate",
      ${allowed("memberships") ? membership : "false"} AS "hasMembership",
      ${allowed("qualityOperations") ? complaint : "false"} AS "hasComplaint",
      ${rework} AS "hasReturnedItems"
    FROM counts LEFT JOIN page p ON true LEFT JOIN orders o ON o.id=p.id
    LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN units u ON u.order_id=p.id
    LEFT JOIN paid ON paid.order_id=p.id ORDER BY p.pos
  `, args);
  const { total, matched, ready, unpaid, late, active } = rows[0];
  const items = rows.slice(0, pageSize).filter(row => row.id).map(row => {
    const { total, matched, ready, unpaid, late, active, name, phone, kg, pieces, lines, delivery, pickupTime, entryDayOnly, timeZone, ...data } = row;
    const order = {
      ...data, orderNumber: data.orderReference ?? data.legacyOrderNumber,
      customer: data.customerId ? { id: data.customerId, name, phone } : null,
      serviceQuantities: { kg, pieces },
      intake: lines || delivery ? {
        pickupTime, entryDayOnly, timeZone,
        lines: (lines ?? []).map(({ unit, quantity }: {unit:string; quantity:string}) => ({unit, quantity})),
        trips: delivery ? [{ kind: "delivery" }] : [],
      } : null,
    };
    return profile ? projectTeamOrder(order, profile) : order;
  });
  return { items, total: matched, summary: { total, active, ready, unpaid, late },
    next: rows.length > pageSize ? items[pageSize - 1].id : null };
}

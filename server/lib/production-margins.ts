import type { Express, Request, RequestHandler } from "express";
import { z } from "zod";
import type { TreasuryTransaction } from "./site-treasury";
import { reportingDateString } from "./reporting-date";
import type { MarginReport } from "@shared/production-margins";
import {
  cycleShares,
  membershipShares,
  orderMargin,
  type OrderRow,
  type CycleRow,
  type Payment,
  type Use,
} from "./margin-allocation";

const filters = z
  .object({
    month: z
      .string()
      .regex(/^20\d\d-(0[1-9]|1[0-2])$/)
      .optional(),
    cycle: z.coerce.number().int().positive().max(2147483647).optional(),
  })
  .strict()
  .refine((v) => !v.month || !v.cycle);

// One accounting day per order, even when washing and drying span different months.
// Rank the full site's history before filtering to preserve the ticket number.
const salesSql = `WITH numbered AS (
 SELECT o.id,o.order_reference AS reference,o.status,o.total_amount::text AS total,
 o.pickup_cost::text AS transport,o.discount_amount::text AS discount,o.intake,
 row_number() OVER (ORDER BY o.created_at,o.id)::int AS number,
 coalesce(to_char((pc.finished AT TIME ZONE 'UTC') AT TIME ZONE $2,'YYYY-MM-DD'),
 nullif(o.intake->>'entryDayOnly',''),
 CASE WHEN o.intake->>'timeZone' IS NULL AND o.entry_date::time=time '00:00' THEN to_char(o.entry_date,'YYYY-MM-DD') END,
 to_char((coalesce(o.entry_date,o.created_at) AT TIME ZONE 'UTC') AT TIME ZONE $2,'YYYY-MM-DD')) AS day
 FROM orders o LEFT JOIN (
 SELECT co.order_id,max(c.completed_at) AS finished FROM production_cycle_orders co
 JOIN production_cycles c ON c.id=co.cycle_id WHERE c.site_id=$1 AND c.status='completed' GROUP BY co.order_id
 ) pc ON pc.order_id=o.id WHERE o.site_id=$1
), selected AS (
 SELECT * FROM numbered n WHERE CASE WHEN $4::int IS NULL THEN left(day,7)=$3 ELSE EXISTS(
 SELECT 1 FROM production_cycle_orders co JOIN production_cycles c ON c.id=co.cycle_id
 WHERE c.site_id=$1 AND c.id=$4 AND co.order_id=n.id) END
), historical AS (
 SELECT i.order_id, jsonb_agg(jsonb_build_object('name',s.name,'unit',s.unit,'serviceId',s.id,'price',i.price_at_order::text,
 'quantity',i.quantity::text) ORDER BY i.id) AS lines FROM order_items i JOIN services s ON s.id=i.service_id AND s.site_id=$1
 JOIN selected n ON i.order_id=n.id GROUP BY i.order_id
)
SELECT id,reference,status,total,transport,discount,number,day AS date,
 CASE WHEN intake IS NOT NULL THEN jsonb_build_object('member',intake->'member','lines',intake->'lines') END AS intake,
 coalesce(h.lines,'[]'::jsonb) AS items
 FROM selected n LEFT JOIN historical h ON h.order_id=n.id ORDER BY day DESC,number DESC`;

// Include every peer in a cycle, even if it belongs to a different reporting month.
const cyclesSql = `WITH batches AS (
 SELECT c.id,c.status,c.stage,c.total_weight_kg::text AS weight,c.completed_at IS NOT NULL AS finished,
 last.snapshot AS sheet,EXISTS(SELECT 1 FROM cycle_dose_events e WHERE e.cycle_id=c.id AND e.site_id=c.site_id AND e.kind='approve') AS approved,
 EXISTS(SELECT 1 FROM inventory_movements m WHERE m.production_cycle_id=c.id AND m.site_id=c.site_id
 AND m.movement_type='consumption' AND m.unit_cost<=0 AND m.quantity<>0) AS unpriced
 FROM production_cycles c LEFT JOIN LATERAL (
 SELECT snapshot FROM cycle_dose_events WHERE site_id=c.site_id AND cycle_id=c.id ORDER BY revision DESC LIMIT 1
 ) last ON true WHERE c.site_id=$1 AND EXISTS (
 SELECT 1 FROM production_cycle_orders pick WHERE pick.cycle_id=c.id AND pick.order_id=ANY($2::int[]))
)
SELECT b.*,co.order_id AS "orderId",co.weight_kg::text AS kg FROM batches b
 JOIN production_cycle_orders co ON co.cycle_id=b.id JOIN orders o ON o.id=co.order_id AND o.site_id=$1
 ORDER BY b.id,o.created_at,o.id`;

// Only transaction quantities are needed outside the requested month. Never send
// another order, its customer, or the payment ledger to the browser.
const usesSql = `SELECT t.id,t.order_id AS "orderId",cs.id AS subscription,cs.status,sp.name,
 extract(epoch from t.transaction_date)::float8 AS at, o.status AS "orderStatus", t.kg_consumed AS kg,
 t.pieces_consumed AS pieces,t.amount_covered AS covered,sp.included_weight_kg AS "kgLimit",
 sp.included_pieces AS "pieceLimit",sp.max_orders AS "orderLimit",sp.activation_fee AS activation,cs.expiry_date::text AS expires
 FROM subscription_transactions t JOIN customer_subscriptions cs ON cs.id=t.customer_subscription_id
 JOIN subscription_plans sp ON sp.id=cs.subscription_plan_id AND sp.organisation_id=cs.organisation_id
 JOIN orders o ON o.id=t.order_id AND o.customer_id=cs.customer_id JOIN sites s ON s.id=o.site_id AND s.organisation_id=$1
 WHERE cs.organisation_id=$1 AND cs.id IN (SELECT customer_subscription_id FROM subscription_transactions WHERE order_id=ANY($2::int[]))
 ORDER BY t.transaction_date,t.id`;

const paymentsSql = `SELECT subscription_id AS subscription, amount::text AS amount,status,extract(epoch FROM created_at)::float8 AS at
 FROM membership_subscription_payments WHERE organisation_id=$1 AND subscription_id=ANY($2::int[]) ORDER BY created_at,id`;

export function registerProductionMargins(
  app: Express,
  opt: {
    auth: RequestHandler;
    transaction: TreasuryTransaction;
    role: (req: Request, site: number) => Promise<string | null>;
    zone: (req: Request, sites: number[]) => Promise<string>;
  },
) {
  app.get("/api/reports/production-margins", opt.auth, async (req: any, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const site = req.siteId,
        org = Number(req.organisationId);
      if (
        !Number.isInteger(site) ||
        !org ||
        !req.siteScope?.includes(site) ||
        !req.managedSiteIds?.includes(site) ||
        req.customTeamSite ||
        (req.saas && (req.saas.plan === "starter" || !req.saas.activeSiteIds?.includes(site))) ||
        !["owner", "manager"].includes((await opt.role(req, site)) ?? "")
      )
        return res.sendStatus(403);
      const parsed = filters.safeParse(req.query);
      if (!parsed.success) return res.sendStatus(400);
      const zone = await opt.zone(req, [site]),
        today = reportingDateString(new Date(), zone);
      const currentMonth = today.slice(0, 7),
        month = parsed.data.month ?? currentMonth;
      const report = await opt.transaction<MarginReport | null>(async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", []);
        if (!(await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2", [site, org])).rows.length)
          return null;
        const rows = (await db.query(salesSql, [site, zone, month, parsed.data.cycle ?? null])).rows as OrderRow[];
        const ids = rows.map((r) => r.id);
        if (!ids.length) return { month, currentMonth, site, orders: [] };
        const cycles = cycleShares((await db.query(cyclesSql, [site, ids])).rows as CycleRow[]);
        const uses = (await db.query(usesSql, [org, ids])).rows as Use[];
        const subs = Array.from(new Set(uses.map((u) => u.subscription)));
        const payments = subs.length ? ((await db.query(paymentsSql, [org, subs])).rows as Payment[]) : [];
        const shares = membershipShares(uses, payments, today);
        return {
          month,
          currentMonth,
          site,
          orders: rows.map((r) => orderMargin(r, cycles.get(r.id) ?? [], shares.get(r.id))),
        };
      });
      if (!report) return res.sendStatus(403);
      res.json(report);
    } catch (error) {
      console.error("Production margins unavailable", (error as { code?: string }).code);
      res.sendStatus(500);
    }
  });
}

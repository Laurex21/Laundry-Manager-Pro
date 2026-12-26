import type { Express, Request, RequestHandler } from "express";
import { z } from "zod";
import type { TreasuryDb, TreasuryTransaction } from "./site-treasury";
import { personalReviews } from "./financial-reviews";
import { financialPlanRequest } from "./financial-plan";
import { reportingDateString } from "./reporting-date";
import {
  marginBasis,
  marginPoint,
  totals,
  serviceKey,
  type MarginContext,
  type MarginReport,
} from "@shared/production-margins";
import { estimateMonth, type SavedCost } from "./margin-estimates";
import {
  cycleShares,
  membershipShares,
  orderMargin,
  type OrderRow,
  type CycleRow,
  type Payment,
  type Use,
} from "./margin-allocation";

const monthKey = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const filters = z
  .object({
    month: monthKey.optional(),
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
 SELECT * FROM numbered n WHERE CASE WHEN $4::int IS NULL THEN left(day,7)=ANY($3::text[]) ELSE EXISTS(
 SELECT 1 FROM production_cycle_orders co JOIN production_cycles c ON c.id=co.cycle_id
 WHERE c.site_id=$1 AND c.id=$4 AND co.order_id=n.id) END
), historical AS (
 -- Recover only the service named on a local order, even when its catalogue
 -- belongs to a sibling site. A broken or foreign line invalidates the entire
 -- fallback instead of assigning its revenue to the remaining services.
 SELECT i.order_id, CASE WHEN count(*)=count(branch.id) THEN jsonb_agg(jsonb_build_object('name',s.name,'unit',s.unit,'serviceId',s.id,'price',i.price_at_order::text,
 'quantity',i.quantity::text) ORDER BY i.id) END AS lines FROM order_items i
 LEFT JOIN services s ON s.id=i.service_id
 LEFT JOIN sites branch ON branch.id=s.site_id AND branch.organisation_id=$5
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

const writeSchema = z
  .object({
    site: z.number().int().positive(),
    month: monthKey,
    changes: z
      .array(
        z
          .object({
            serviceId: z.number().int().positive().max(2147483647),
            unit: z.enum(["piece", "kg"]),
            revision: z.number().int().nonnegative().max(2147483646),
            manual: z
              .number()
              .finite()
              .positive()
              .max(999999999)
              .refine((v) => Number(v.toFixed(2)) === v)
              .nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict()
  .refine((v) => new Set(v.changes.map(serviceKey)).size === v.changes.length);
class RateConflict extends Error {}

// A single history scan shares the same allocation rules as the detailed report.
// Membership periods include all their transactions, but monthly cost averages
// must never use orders from other months or other branches.
async function readOrders(
  db: TreasuryDb,
  site: number,
  org: number,
  zone: string,
  months: string[],
  includeCosts: boolean,
  cycle?: number,
) {
  const rows = (await db.query(salesSql, [site, zone, months, cycle ?? null, org])).rows as OrderRow[];
  const ids = rows.map((o) => o.id);
  if (!ids.length) return [];
  const cycles = includeCosts ? cycleShares((await db.query(cyclesSql, [site, ids])).rows as CycleRow[]) : null;
  const uses = (await db.query(usesSql, [org, ids])).rows as Use[];
  const subs = Array.from(new Set(uses.map((u) => u.subscription)));
  const payments = subs.length ? ((await db.query(paymentsSql, [org, subs])).rows as Payment[]) : [];
  const today = reportingDateString(new Date(), zone);
  const shares = membershipShares(uses, payments, today);
  return rows.map((r) => orderMargin(r, cycles?.get(r.id) ?? [], shares.get(r.id)));
}
async function readMonths(db: TreasuryDb, site: number, org: number, zone: string, months: string[], cycle?: number) {
  const orders = await readOrders(db, site, org, zone, months, true, cycle);
  const result = new Map<string, ReturnType<typeof estimateMonth>>();
  for (const month of months) result.set(month, { orders: [], rates: [] });
  if (!orders.length) return result;
  const today = reportingDateString(new Date(), zone);
  if (cycle) {
    result.set(months[0], { orders, rates: [] });
    return result;
  }
  const saved = (
    await db.query(
      `SELECT DISTINCT ON (month_key,service_id,unit)
 month_key AS month,service_id AS "serviceId",unit,revision,unit_cost::float8 AS manual
 FROM margin_unit_cost_events WHERE site_id=$1 AND month_key=ANY($2::text[])
 ORDER BY month_key,service_id,unit,revision DESC`,
      [site, months],
    )
  ).rows as (SavedCost & { month: string })[];
  for (const month of months)
    result.set(
      month,
      estimateMonth(
        orders.filter((o) => o.date?.startsWith(month)),
        saved.filter((x) => x.month === month),
        today,
      ),
    );
  return result;
}

async function contextData(
  db: TreasuryDb,
  site: number,
  org: number,
  month: string,
  zone: string,
  peers: Map<number, string>,
): Promise<MarginContext> {
  const start = new Date(month + "-01T00:00:00Z");
  const previous = Array.from({ length: 5 }, (_, i) =>
    new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7),
  ).filter((m) => m >= "2000-01");
  const reports = await readMonths(db, site, org, zone, previous);
  const history = previous.map((m) => marginPoint(m, reports.get(m)!.orders));
  const branches: MarginContext["branches"] = [];
  if (peers.size) {
    const allowed = await db.query(
      "SELECT id,name FROM sites WHERE organisation_id=$1 AND id=ANY($2::int[]) AND is_active=true ORDER BY id",
      [org, [...peers.keys()]],
    );
    for (const { id, name } of allowed.rows) {
      const report = (await readMonths(db, id, org, peers.get(id)!, [month])).get(month)!;
      const actual = report.orders.filter((o) => marginBasis(o) === "actual");
      branches.push({
        id,
        name,
        count: actual.length,
        value: actual.length ? totals(actual.flatMap((o) => o.lines)) : null,
      });
    }
  }
  return { site, month, history, branches };
}

export function registerProductionMargins(
  app: Express,
  opt: {
    auth: RequestHandler;
    transaction: TreasuryTransaction;
    role: (req: Request, site: number) => Promise<string | null>;
    zone: (req: Request, sites: number[]) => Promise<string>;
  },
) {
  const handle =
    (mode: "margins" | "context" | "plan" | "reviews" = "margins"): RequestHandler =>
    async (req: any, res) => {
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
          !req.session?.userId
        )
          return res.sendStatus(403);
        const role = await opt.role(req, site);
        const writing = req.method === "POST";
        if (role !== "owner" && role !== "manager") return res.sendStatus(403);
        if (mode === "reviews") {
          const data = await personalReviews(
            opt.transaction,
            site,
            org,
            req.session.userId,
            req.query,
            writing,
            req.body,
          );
          if (data === null) return res.sendStatus(400);
          if (data === false) return res.sendStatus(403);
          return void res.json(data);
        }
        if (writing && role !== "owner") return res.sendStatus(403);
        const context = mode === "context";
        if (mode === "plan") {
          const zone = await opt.zone(req, [site]);
          const result = await financialPlanRequest({
            transaction: opt.transaction,
            site,
            org,
            zone,
            actor: req.session.userId,
            canEdit: role === "owner",
            query: req.query,
            write: writing,
            body: req.body,
            orders: async (db, month) => (await readMonths(db, site, org, zone, [month])).get(month)!.orders,
          });
          if (result.error) return res.sendStatus(result.error);
          res.json(result.data);
          return;
        }
        const change = writing ? writeSchema.safeParse(req.body) : null;
        if (change && (!change.success || Object.keys(req.query).length)) return res.sendStatus(400);
        const update = change?.success ? change.data : null;
        if (update && update.site !== site) return res.sendStatus(403);
        const parsed = filters.safeParse(update ? { month: update.month } : req.query);
        if (!parsed.success) return res.sendStatus(400);
        const zone = await opt.zone(req, [site]),
          today = reportingDateString(new Date(), zone);
        const currentMonth = today.slice(0, 7),
          month = parsed.data.month ?? currentMonth;
        if (context && parsed.data.cycle) return res.sendStatus(400);
        // Only an organisation owner may compare other authorised active branches.
        // The request never accepts branch ids from the browser.
        const peers = new Map<number, string>();
        if (context && role === "owner" && req.isOrganisationOwner === true) {
          for (const id of req.authorizedSiteIds ?? []) {
            if (id !== site && req.managedSiteIds.includes(id) && (!req.saas || req.saas.activeSiteIds?.includes(id)))
              peers.set(id, await opt.zone(req, [id]));
          }
        }
        const report = await opt.transaction<MarginReport | MarginContext | null>(async (db) => {
          await db.query(
            update
              ? "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
              : "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
            [],
          );
          if (!(await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2", [site, org])).rows.length)
            return null;
          if (context) return contextData(db, site, org, month, zone, peers);
          const canEdit = role === "owner" && !parsed.data.cycle;
          const estimates = (await readMonths(db, site, org, zone, [month], parsed.data.cycle)).get(month)!;
          if (update) {
            const active = new Map(estimates.rates.map((r) => [serviceKey(r), r]));
            for (const row of update.changes.sort((a, b) => serviceKey(a).localeCompare(serviceKey(b)))) {
              const existing = active.get(serviceKey(row));
              if (!existing || existing.revision !== row.revision) throw new RateConflict();
              if (existing.manual === row.manual) continue;
              await db.query(
                `INSERT INTO margin_unit_cost_events
              (site_id,month_key,service_id,unit,revision,unit_cost,actor)
              VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                [site, month, row.serviceId, row.unit, row.revision + 1, row.manual, req.session.userId],
              );
            }
          }
          return { month, currentMonth, site, canEdit, ...estimates };
        });
        if (!report) return res.sendStatus(403);
        res.json(update ? { ok: true } : report);
      } catch (error) {
        if (error instanceof RateConflict || ["23505", "40001"].includes((error as { code?: string }).code ?? ""))
          return res.sendStatus(409);
        console.error("Production margins unavailable", (error as { code?: string }).code);
        res.sendStatus(500);
      }
    };
  app.get("/api/reports/financial-plan/reviews", opt.auth, handle("reviews"));
  app.post("/api/reports/financial-plan/reviews", opt.auth, handle("reviews"));
  app.get("/api/reports/financial-plan", opt.auth, handle("plan"));
  app.post("/api/reports/financial-plan", opt.auth, handle("plan"));
  app.get("/api/reports/production-margins", opt.auth, handle());
  app.get("/api/reports/production-margins/context", opt.auth, handle("context"));
  app.post("/api/reports/production-margins/estimates", opt.auth, handle());
}

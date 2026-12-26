import { purchasePlanning } from "./inventory-purchases";
import { correctLegacyUnit } from "./inventory-correction";
import { permits } from "../../shared/team-access";
import type { Express } from "express";
import { z } from "zod";
import { decisionRange } from "./decision-support";
import { reportingDateRange, reportingDateString, shiftReportingDate, validReportingTimeZone } from "./reporting-date";
import { db, pool } from "../db";
import { isAuthenticated } from "../replit_integrations/auth";
import { and, eq } from "drizzle-orm";
import { organisations, siteMembers } from "@shared/schema";
import { convertStockQuantity, stockBalance, units } from "../../shared/inventory-units";

const stockNumber = z.coerce.number().min(0).max(99_999_999.999999).multipleOf(0.000001);
const productSchema = z.object({
  category: z.string().trim().max(80).nullish(),
  name: z.string().trim().min(2).max(255),
  unit: z.enum(units),
  currentQuantity: stockNumber.default(0),
  reorderLevel: stockNumber.default(0),
  unitCost: stockNumber.default(0),
});

const movementType = z.enum(["receipt", "consumption", "adjustment", "loss"]);
const movementSchema = z.object({
  movementType,
  // Older clients send quantities in the product's fixed stock unit.
  unit: z.enum(units).optional(),
  quantity: z.union([
    z.number(),
    z.string().trim().regex(/^[+-]?(?:\d+(?:[.,]\d{0,6})?|[.,]\d{1,6})$/).transform(v => Number(v.replace(",", "."))),
  ]).refine((value) => value !== 0 && Number.isFinite(value), "Quantity must be non-zero"),
  productionCycleId: z.coerce.number().int().positive().nullish(),
  notes: z.string().trim().max(1000).optional().default(""),
});

const productUpdateSchema = productSchema.omit({ currentQuantity: true }).extend({ unitCost: stockNumber, reorderLevel: stockNumber });
const historyFilters = z.object({
  period: z.enum(["day", "week", "month", "all"]).optional(),
  product: z.coerce.number().int().positive().max(2147483647).optional(),
  cycle: z.coerce.number().int().nonnegative().max(2147483647).optional(),
  type: movementType.optional(),
  review: z.enum(["unknown", "corrected"]).optional(),
  before: z.coerce.number().int().positive().max(2147483647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

function mayUseCycles(req: any) {
  return req.saas?.plan !== "starter" && (!req.customTeamSite || permits(req.teamProfile, "machines"));
}

function siteScope(req: any): number[] { return Array.isArray(req.siteScope) ? req.siteScope.filter(Number.isInteger) : []; }

function writeSiteId(req: any): number | null {
  return typeof req.siteId === "number" && siteScope(req).includes(req.siteId) ? req.siteId : null;
}

async function siteRole(req: any, siteId: number): Promise<"owner" | "manager" | "operator" | null> {
  if (req.customTeamSite) return req.customTeamSite === siteId && permits(req.teamProfile, "inventory", true) ? "manager" : null;
  const [organisation] = await db.select({ ownerId: organisations.ownerId }).from(organisations)
    .where(eq(organisations.id, Number(req.organisationId))).limit(1);
  if (organisation?.ownerId === req.userId) return "owner";
  const [membership] = await db.select({ role: siteMembers.role }).from(siteMembers)
    .where(and(eq(siteMembers.siteId, siteId), eq(siteMembers.userId, req.userId))).limit(1);
  return membership?.role === "manager" || membership?.role === "operator" ? membership.role : null;
}

async function requireManager(req: any, res: any, siteId: number): Promise<boolean> {
  const role = await siteRole(req, siteId);
  if (role === "owner" || role === "manager") return true;
  res.status(403).json({ message: "Insufficient permissions" });
  return false;
}

export function registerInventoryRoutes(app: Express) {
  app.get("/api/inventory/products", isAuthenticated, async (req: any, res) => {
    const sites = siteScope(req);
    if (!sites.length) return res.json([]);
    const result = await pool.query(
      `SELECT p.*, (p.current_quantity <= p.reorder_level) AS "lowStock",
         (p.current_quantity * p.unit_cost)::text AS "stockValue"
       FROM inventory_products p WHERE p.site_id = ANY($1::int[])
       ORDER BY p.is_active DESC, (p.current_quantity <= p.reorder_level) DESC, p.name`, [sites],
    );
    res.json(result.rows);
  });

  app.patch("/api/inventory/products/:id", isAuthenticated, async (req: any, res) => {
    const productId = Number(req.params.id);
    const parsed = productUpdateSchema.safeParse(req.body);
    if (!Number.isInteger(productId) || !parsed.success) return res.status(400).json({ message: "Invalid product" });
    const productResult = await pool.query(`SELECT * FROM inventory_products WHERE id=$1 AND site_id=ANY($2::int[])`, [productId, siteScope(req)]);
    const product = productResult.rows[0];
    if (!product) return res.status(404).json({ message: "Product not found" });
    if (!(await requireManager(req, res, product.site_id))) return;
    // Keep units stable for all historical quantities.
    if (parsed.data.unit !== product.unit) return res.status(400).json({ message: "Unit cannot change" });
    const result = await pool.query(
      `UPDATE inventory_products SET name=$2, unit=$3, reorder_level=$4, unit_cost=$5,
         category=CASE WHEN $6::boolean THEN $7 ELSE category END, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [productId, parsed.data.name, parsed.data.unit, parsed.data.reorderLevel, parsed.data.unitCost, parsed.data.category !== undefined, parsed.data.category || null],
    );
    res.json(result.rows[0]);
  });

  app.post("/api/inventory/products/:id/status", isAuthenticated, async (req: any, res) => {
    const productId = Number(req.params.id);
    const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
    if (!Number.isInteger(productId) || !parsed.success) return res.status(400).json({ message: "Invalid product status" });
    const productResult = await pool.query(`SELECT * FROM inventory_products WHERE id=$1 AND site_id=ANY($2::int[])`, [productId, siteScope(req)]);
    const product = productResult.rows[0];
    if (!product) return res.status(404).json({ message: "Product not found" });
    if (!(await requireManager(req, res, product.site_id))) return;
    const result = await pool.query(`UPDATE inventory_products SET is_active=$2, updated_at=NOW() WHERE id=$1 RETURNING *`, [productId, parsed.data.isActive]);
    res.json(result.rows[0]);
  });

  app.post("/api/inventory/products", isAuthenticated, async (req: any, res) => {
    const parsed = productSchema.safeParse(req.body);
    const siteId = writeSiteId(req);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Invalid product" });
    if (parsed.data.unit === "piece" && !Number.isInteger(parsed.data.currentQuantity)) {
      return res.status(400).json({ message: "Whole pieces required" });
    }
    if (siteId === null) return res.status(400).json({ message: "Select a specific site before saving" });
    if (!(await requireManager(req, res, siteId))) return;
    const organisationId = Number(req.organisationId);
    if (!Number.isInteger(organisationId)) return res.status(403).json({ message: "Organisation context required" });
    const result = await pool.query(
      `INSERT INTO inventory_products (organisation_id, site_id, name, unit, current_quantity, reorder_level, unit_cost, category)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [organisationId, siteId, parsed.data.name, parsed.data.unit, parsed.data.currentQuantity, parsed.data.reorderLevel, parsed.data.unitCost, parsed.data.category || null],
    );
    res.status(201).json(result.rows[0]);
  });

  app.post("/api/inventory/products/:id/movements", isAuthenticated, async (req: any, res) => {
    const productId = Number(req.params.id);
    const parsed = movementSchema.safeParse(req.body);
    if (!Number.isInteger(productId) || !parsed.success) return res.status(400).json({ message: parsed.success ? "Invalid product" : parsed.error.issues[0]?.message });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize direct usage with a dosage approval, always before the product lock.
      if (parsed.data.productionCycleId && parsed.data.movementType === "consumption") {
        if (!mayUseCycles(req)) { await client.query("ROLLBACK"); return res.sendStatus(403); }
        const args = [parsed.data.productionCycleId, siteScope(req)];
        await client.query("SELECT id FROM production_cycles WHERE id=$1 AND site_id=ANY($2::int[]) FOR UPDATE", args);
        const approval = await client.query("SELECT 1 FROM cycle_dose_events WHERE cycle_id=$1 AND site_id=ANY($2::int[]) AND kind='approve'", args);
        if (approval.rows.length) { await client.query("ROLLBACK"); return res.status(409).json({code:"CYCLE_APPROVED", message:"Cycle already approved"}); }
      }
      const productResult = await client.query(`SELECT * FROM inventory_products WHERE id=$1 AND site_id=ANY($2::int[]) FOR UPDATE`, [productId, siteScope(req)]);
      const product = productResult.rows[0];
      if (!product) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Product not found" }); }
      const role = await siteRole(req, product.site_id);
      if (!role || (parsed.data.movementType !== "consumption" && role === "operator")) {
        await client.query("ROLLBACK"); return res.status(403).json({ message: "Insufficient permissions" });
      }
      if (!product.is_active) { await client.query("ROLLBACK"); return res.status(409).json({ message: "Product is inactive" }); }
      const loss = parsed.data.movementType === "loss";
      if ((loss || parsed.data.movementType === "adjustment") && parsed.data.notes.trim().length < 8) {
        await client.query("ROLLBACK"); return res.status(400).json({ message: "Adjustment reason must contain at least 8 characters" });
      }
      if (parsed.data.productionCycleId) {
        if (!mayUseCycles(req)) { await client.query("ROLLBACK"); return res.sendStatus(403); }
        const cycle = await client.query(`SELECT id FROM production_cycles WHERE id=$1 AND site_id=$2`, [parsed.data.productionCycleId, product.site_id]);
        if (!cycle.rowCount) { await client.query("ROLLBACK"); return res.status(400).json({ message: "Cycle does not belong to this site" }); }
      }
      if (parsed.data.movementType === "receipt" && parsed.data.quantity < 0) {
        await client.query("ROLLBACK"); return res.status(400).json({ message: "Receipt quantity must be positive" });
      }
      const inputUnit = parsed.data.unit ?? product.unit;
      const entered = loss || parsed.data.movementType === "consumption" ? -Math.abs(parsed.data.quantity) : parsed.data.quantity;
      const signedQuantity = convertStockQuantity(entered, inputUnit, product.unit);
      if (signedQuantity === null) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Incompatible unit or invalid quantity precision" });
      }
      const nextQuantity = stockBalance(product.current_quantity, signedQuantity);
      if (nextQuantity >= 1e8) { await client.query("ROLLBACK"); return res.status(400).json({ message: "Stock limit exceeded" }); }
      if (nextQuantity < 0) { await client.query("ROLLBACK"); return res.status(409).json({ message: "Insufficient stock" }); }
      await client.query(`UPDATE inventory_products SET current_quantity=$2, updated_at=NOW() WHERE id=$1`, [productId, nextQuantity]);
      const movement = await client.query(
        `INSERT INTO inventory_movements (product_id, organisation_id, site_id, production_cycle_id, movement_type, quantity, unit_cost, notes, created_by_user_id, is_loss, stock_unit, input_unit, input_quantity, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW() AT TIME ZONE 'UTC') RETURNING *`,
        [productId, product.organisation_id, product.site_id, parsed.data.productionCycleId || null, loss ? "adjustment" : parsed.data.movementType, signedQuantity, product.unit_cost, parsed.data.notes || null, req.userId, loss, product.unit, inputUnit, parsed.data.quantity],
      );
      await client.query("COMMIT");
      res.status(201).json({ movement: movement.rows[0], currentQuantity: String(nextQuantity) });
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });

  app.post("/api/inventory/movements/:id/unit-correction", isAuthenticated, async (req: any, res) => {
    const site = writeSiteId(req);
    if (site === null) return res.status(400).json({ message: "Select a specific site" });
    if (req.customTeamSite) return res.status(403).json({ message: "Owner approval required" });
    const { status, ...body } = await correctLegacyUnit(req, site);
    res.status(status).json(body);
  });

  app.get("/api/inventory/planning", isAuthenticated, async (req: any, res) => {
    const now = new Date();
    const timeZone = validReportingTimeZone(req.get("X-Client-Timezone"));
    const today = reportingDateString(now, timeZone);
    const { start } = reportingDateRange(shiftReportingDate(today, -29), today, timeZone);
    const result = await pool.query(`SELECT p.id,p.name,p.unit,p.current_quantity,
      CASE WHEN COUNT(*) FILTER (WHERE im.movement_type='consumption' AND im.created_at >= $2
                                  AND COALESCE(uc.stock_unit,im.stock_unit) IS DISTINCT FROM p.unit) > 0 THEN NULL
           ELSE COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity))) FILTER(WHERE im.movement_type='consumption' AND im.created_at >= $2),0)::float8
      END AS consumed,
      LEAST(30, GREATEST(0, EXTRACT(EPOCH FROM ($3::timestamp - MIN(im.created_at)))/86400))::float8 AS "historyDays"
      FROM inventory_products p LEFT JOIN inventory_movements im ON im.product_id=p.id AND im.site_id=p.site_id AND im.created_at<=$3
      LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
      WHERE p.site_id=ANY($1::int[]) AND p.is_active=true GROUP BY p.id ORDER BY p.name`, [siteScope(req),start.toISOString(),now.toISOString()]);
    const site = writeSiteId(req);
    const canPlan = site && (req.customTeamSite
      ? req.customTeamSite === site && permits(req.teamProfile,"purchases")
      : ["owner","manager"].includes((await siteRole(req,site)) ?? ""));
    const purchase = site && canPlan ? await purchasePlanning(pool,site) : null;
    res.json({range:{start,end:now,timeZone},categories:purchase?.categories ?? [],
      rows:result.rows.map(p=>({...p,pending:purchase?.pending.get(p.id) ?? 0}))});
  });

  app.get("/api/inventory/summary", isAuthenticated, async (req: any, res) => {
    const now = new Date();
    const { start } = decisionRange("month", now, validReportingTimeZone(req.get("X-Client-Timezone")));
    const result = await pool.query(
      `SELECT COUNT(*)::int AS "productCount",
         COUNT(*) FILTER (WHERE current_quantity <= reorder_level)::int AS "lowStockCount",
         COALESCE(SUM(current_quantity * unit_cost),0)::text AS "stockValue",
         COALESCE((SELECT SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost)
           FROM inventory_movements im
           LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
           WHERE im.site_id=ANY($1::int[]) AND im.movement_type='consumption'
             AND im.created_at BETWEEN $2 AND $3),0)::text AS "consumptionCostThisMonth"
       FROM inventory_products WHERE site_id=ANY($1::int[]) AND is_active=true`, [siteScope(req), start?.toISOString() ?? null, now.toISOString()],
    );
    res.json(result.rows[0]);
  });

  app.get("/api/inventory/movements", isAuthenticated, async (req: any, res) => {
    const parsed = historyFilters.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ message: "Invalid filters" });
    const { limit, period, product, cycle, type, before, review } = parsed.data;
    const start = period && period !== "all"
      ? decisionRange(period, new Date(), validReportingTimeZone(req.get("X-Client-Timezone"))).start : null;
    // Seek by (time, id) so new receipts do not shift older pages.
    const result = await pool.query(
      `SELECT im.id, im.product_id AS "productId", im.site_id AS "siteId",
         CASE WHEN im.is_loss THEN 'loss' ELSE im.movement_type END AS "movementType",
         COALESCE(uc.corrected_quantity,im.quantity) AS quantity, im.unit_cost AS "unitCost", im.production_cycle_id AS "productionCycleId",
         im.notes, im.created_at AT TIME ZONE 'UTC' AS "createdAt", p.name AS "productName",
         COALESCE(uc.stock_unit,im.stock_unit,p.unit) AS unit, COALESCE(uc.stock_unit,im.stock_unit) IS NULL AS "unknownUnit",
         COALESCE(uc.input_unit,im.input_unit) AS "inputUnit",
         CASE WHEN uc.movement_id IS NULL THEN im.input_quantity ELSE im.quantity END AS "inputQuantity",
         CASE WHEN uc.movement_id IS NOT NULL THEN json_build_object(
           'originalQuantity', im.quantity::text, 'stockBefore', uc.stock_before::text, 'stockAfter', uc.stock_after::text,
           'applyDelta', uc.apply_delta, 'approvedAt', uc.approved_at, 'approverName', uc.approver_name,
           'reason', uc.reason) END AS correction,
         COALESCE(NULLIF(trim(e.name),''),NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),'')) AS "authorName",
         m.name AS "machineName"
       FROM inventory_movements im
       LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
       JOIN inventory_products p ON p.id=im.product_id AND p.site_id=im.site_id
       LEFT JOIN users u ON u.id=im.created_by_user_id
       LEFT JOIN LATERAL (SELECT name FROM employees WHERE site_id=im.site_id
          AND auth_user_id=im.created_by_user_id ORDER BY id DESC LIMIT 1) e ON TRUE
       LEFT JOIN production_cycles pc ON $8::boolean AND pc.id=im.production_cycle_id AND pc.site_id=im.site_id
       LEFT JOIN machines m ON m.id=pc.machine_id AND m.site_id=im.site_id
       WHERE im.site_id=ANY($1::int[])
         AND ($3::timestamp IS NULL OR im.created_at >= $3)
         AND ($4::int IS NULL OR im.product_id=$4)
         AND ($5::int IS NULL OR COALESCE(im.production_cycle_id,0)=$5)
         AND ($6::text IS NULL OR CASE WHEN im.is_loss THEN 'loss' ELSE im.movement_type END=$6)
         AND ($9::text IS NULL OR ($9='unknown' AND im.stock_unit IS NULL AND uc.movement_id IS NULL)
              OR ($9='corrected' AND uc.movement_id IS NOT NULL))
         AND ($7::int IS NULL OR (im.created_at,im.id) < (SELECT b.created_at,b.id FROM inventory_movements b
           WHERE b.id=$7 AND b.site_id=ANY($1::int[])))
       ORDER BY im.created_at DESC, im.id DESC LIMIT $2`,
      [siteScope(req), limit, start?.toISOString() ?? null, product ?? null, cycle ?? null, type ?? null, before ?? null, mayUseCycles(req), review ?? null],
    );
    res.json(result.rows);
  });

  app.get("/api/inventory/consumption-breakdown", isAuthenticated, async (req: any, res) => {
    const now = new Date();
    const period = z.enum(["day", "week", "month", "all"]).default("month").safeParse(req.query.period);
    if (!period.success) return res.status(400).json({ message: "Invalid period" });
    const start = period.data === "all" ? null : decisionRange(period.data, now, validReportingTimeZone(req.get("X-Client-Timezone"))).start;
    const result = await pool.query(
      `SELECT im.product_id AS "productId", p.name AS "productName",
         COALESCE(uc.stock_unit,im.stock_unit,p.unit) AS unit, COALESCE(uc.stock_unit,im.stock_unit) IS NULL AS "unknownUnit",
         im.production_cycle_id AS "productionCycleId",
         CASE WHEN im.production_cycle_id IS NULL THEN 'unassigned'
              WHEN pc.status = 'completed' THEN 'completed'
              ELSE 'in_progress' END AS "cycleCostStatus",
         COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity))),0)::text AS quantity,
         COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost),0)::text AS cost
       FROM inventory_movements im
       LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
       JOIN inventory_products p ON p.id=im.product_id AND p.site_id=im.site_id
       LEFT JOIN production_cycles pc ON pc.id=im.production_cycle_id AND pc.site_id=im.site_id
       WHERE im.site_id=ANY($1::int[]) AND im.movement_type='consumption'
         AND ($2::timestamp IS NULL OR im.created_at >= $2) AND im.created_at <= $3
       GROUP BY im.product_id, p.name, COALESCE(uc.stock_unit,im.stock_unit,p.unit), COALESCE(uc.stock_unit,im.stock_unit) IS NULL, im.production_cycle_id, pc.status
       ORDER BY SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost) DESC`,
      [siteScope(req), start?.toISOString() ?? null, now.toISOString()],
    );
    res.json(result.rows);
  });
}

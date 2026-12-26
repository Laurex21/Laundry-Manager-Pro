import type { Express, Request, RequestHandler } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { permits } from "@shared/team-access";
import { convertStockQuantity } from "@shared/inventory-units";
import {
  doseAction,
  fromRecipe,
  reviewDoses,
  fullCost,
  type DoseAction,
  type Sheet,
  type CycleItem,
  type Ingredient,
  type DosingRights,
  type Consumed,
  type Dose,
} from "@shared/cycle-dosing";
import type { TreasuryDb, TreasuryTransaction } from "./site-treasury";

type Options = {
  auth: RequestHandler;
  transaction: TreasuryTransaction;
  role: (req: Request, site: number) => Promise<string | null>;
};
type Scope = { org: number; site: number; actor: string; rights: DosingRights };
class Conflict extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
function check(ok: unknown, status = 409, code = "STALE_CYCLE"): asserts ok {
  if (!ok) throw new Conflict(status, code);
}
async function access(req: any, opt: Options): Promise<Scope> {
  const site = Number(req.params.id),
    org = Number(req.organisationId),
    actor = req.session?.userId;
  check(
    actor &&
      Number.isSafeInteger(org) &&
      org > 0 &&
      Number.isSafeInteger(site) &&
      site > 0 &&
      site === req.siteId &&
      req.siteScope?.includes(site) &&
      (!req.saas || (req.saas.plan !== "starter" && req.saas.activeSiteIds?.includes(site))),
    403,
    "DENIED",
  );
  const custom = req.customTeamSite === site;
  const role = custom ? "custom" : await opt.role(req, site);
  const owner = role === "owner" && req.isOrganisationOwner !== false;
  const finance = owner || role === "manager";
  check(
    finance ||
      role === "operator" ||
      (custom && permits(req.teamProfile, "inventory") && permits(req.teamProfile, "machines")),
    403,
    "DENIED",
  );
  return {
    site,
    org,
    actor,
    rights: {
      owner,
      finance,
      approve: finance,
      submit: finance || role === "operator" || (custom && permits(req.teamProfile, "inventory", true)),
    },
  };
}
const cycleSql = `SELECT pc.id,pc.machine_id AS "machineId",m.name AS machine,pc.stage,pc.status,pc.total_weight_kg::text AS weight,
 coalesce(pc.completed_at,pc.started_at,pc.created_at) AS date,
 EXISTS(SELECT 1 FROM cycle_dose_events e WHERE e.site_id=pc.site_id AND e.cycle_id=pc.id AND e.kind='approve') AS approved,
 EXISTS(SELECT 1 FROM cycle_dose_events e WHERE e.site_id=pc.site_id AND e.cycle_id=pc.id AND e.kind='submit') AS submitted
 FROM production_cycles pc JOIN machines m ON m.id=pc.machine_id AND m.site_id=pc.site_id
 WHERE pc.site_id=$1 AND pc.status IN ('preparing','running','completed')`;
async function readCycle(db: TreasuryDb, s: Scope, id: number, action?: DoseAction) {
  const { site, org, rights } = s;
  // Lock in the same order as manual stock usage: cycle, then products in ID order.
  if (action) {
    const locked = await db.query("SELECT id FROM production_cycles WHERE site_id=$1 AND id=$2 FOR UPDATE", [site, id]);
    check(locked.rows.length, 404, "NOT_FOUND");
  }
  const cycle = (await db.query(cycleSql + " AND pc.id=$2", [site, id])).rows[0] as CycleItem;
  check(cycle, 404, "NOT_FOUND");
  if (action) {
    await db.query("SELECT id FROM machines WHERE id=$1 AND site_id=$2 FOR UPDATE", [cycle.machineId, site]);
  }
  const recipeRow = (
    await db.query(
      `SELECT revision,lines FROM machine_dose_recipes WHERE site_id=$1 AND machine_id=$2 AND stage=$3 ORDER BY revision DESC LIMIT 1`,
      [site, cycle.machineId, cycle.stage],
    )
  ).rows[0];
  const last = (
    await db.query(
      "SELECT revision,snapshot FROM cycle_dose_events WHERE site_id=$1 AND cycle_id=$2 ORDER BY revision DESC LIMIT 1",
      [site, id],
    )
  ).rows[0];
  const sheet: Sheet = last?.snapshot ?? { lines: null };
  const revision = last?.revision ?? 0,
    recipeRevision = recipeRow?.revision ?? 0,
    recipe: Dose[] = recipeRow?.lines ?? [];
  if (action) {
    check(action.revision === revision && action.recipeRevision === recipeRevision);
    if ("lines" in action && action.lines.length) {
      const ids = action.lines.map((l) => l.productId);
      const locked = await db.query(
        "SELECT id FROM inventory_products WHERE site_id=$1 AND organisation_id=$2 AND id=ANY($3::int[]) ORDER BY id FOR UPDATE",
        [site, org, ids],
      );
      check(locked.rows.length === ids.length, 400, "INVALID_PRODUCT");
    }
  }
  const products = (
    await db.query(
      `SELECT id,name,unit,current_quantity::text AS available,is_active AS active
 ${rights.finance ? ",unit_cost::text AS price" : ""} FROM inventory_products WHERE site_id=$1 AND organisation_id=$2 ORDER BY name,id`,
      [site, org],
    )
  ).rows as Ingredient[];
  const existing = (
    await db.query(
      `SELECT im.product_id AS "productId",p.name,p.unit,
 sum(abs(coalesce(uc.corrected_quantity,im.quantity)))::text AS quantity,
 bool_or(coalesce(uc.stock_unit,im.stock_unit) IS NULL OR coalesce(uc.stock_unit,im.stock_unit)<>p.unit) AS unknown
 ${rights.finance ? ",sum(abs(coalesce(uc.corrected_quantity,im.quantity))*im.unit_cost)::text AS cost" : ""}
 FROM inventory_movements im JOIN inventory_products p ON p.id=im.product_id AND p.site_id=im.site_id
 LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
 WHERE im.site_id=$1 AND im.production_cycle_id=$2 AND im.organisation_id=$3 AND im.movement_type='consumption'
 GROUP BY im.product_id,p.name,p.unit ORDER BY im.product_id`,
      [site, id, org],
    )
  ).rows as Consumed[];
  const stockVersion = createHash("sha256")
    .update(JSON.stringify([cycle.weight, cycle.status, existing.map((x) => [x.productId, x.quantity, x.unknown])]))
    .digest("hex");
  return { cycle, sheet, products, revision, recipe, recipeRevision, existing, stockVersion };
}
async function write(db: TreasuryDb, s: Scope, a: DoseAction) {
  const { site, org, actor, rights } = s;
  check(a.kind === "submit" ? rights.submit : a.kind === "approve" ? rights.approve : rights.owner, 403, "DENIED");
  const info = await readCycle(db, s, a.cycleId, a);
  const { cycle, products, existing, recipe, recipeRevision, revision, sheet } = info;
  if (a.kind === "recipe") {
    check(
      a.lines.every((l) => {
        const p = products.find((p) => p.id === l.productId);
        return p?.active && l.amount > 0 && convertStockQuantity(l.amount, l.unit, p.unit) !== null;
      }),
      400,
      "INVALID_RECIPE",
    );
    await db.query(
      "INSERT INTO machine_dose_recipes(site_id,machine_id,stage,revision,lines,actor) VALUES($1,$2,$3,$4,$5,$6)",
      [site, cycle.machineId, cycle.stage, recipeRevision + 1, JSON.stringify(a.lines), actor],
    );
    return;
  }
  check(cycle.status !== "preparing" && Number(cycle.weight) > 0);
  const data: Sheet = { ...sheet };
  if (a.kind === "charges") {
    check(!cycle.approved || !sheet.costs);
    data.costs = a.costs;
    if (sheet.productCost) data.total = fullCost(sheet.productCost, a.costs);
  } else {
    check(!cycle.approved && a.stockVersion === info.stockVersion);
    const review = reviewDoses(a.lines, products, existing);
    check(!existing.some((x) => x.unknown), 409, "UNKNOWN_UNITS");
    check(review.valid, 409, "CHECK_STOCK");
    check(
      a.lines.some((l) => l.amount > 0) || existing.length || (a.kind === "approve" && sheet.costs),
      400,
      "EMPTY_SHEET",
    );
    data.lines = a.lines;
    data.planned = sheet.planned ?? fromRecipe(recipe, cycle.weight, products);
    data.recipeRevision = sheet.recipeRevision ?? recipeRevision;
    if (a.kind === "approve") {
      check(a.expectedCost === review.cost);
      data.productCost = review.cost;
      data.total = fullCost(review.cost, sheet.costs);
      for (const { line, product, delta, remaining } of review.rows) {
        if (delta === 0 || !product) continue;
        const entered = convertStockQuantity(delta, product.unit, line.unit);
        check(entered !== null, 400, "INVALID_PRECISION");
        await db.query(
          "UPDATE inventory_products SET current_quantity=$1,updated_at=now() WHERE id=$2 AND site_id=$3 AND organisation_id=$4",
          [remaining, product.id, site, org],
        );
        await db.query(
          `INSERT INTO inventory_movements
 (product_id,organisation_id,site_id,production_cycle_id,movement_type,quantity,unit_cost,notes,created_by_user_id,is_loss,stock_unit,input_unit,input_quantity,created_at)
 VALUES($1,$2,$3,$4,'consumption',$5,$6,$7,$8,false,$9,$10,$11,now() AT TIME ZONE 'UTC')`,
          [
            product.id,
            org,
            site,
            cycle.id,
            -delta,
            product.price,
            "Dosage · #" + cycle.id,
            actor,
            product.unit,
            line.unit,
            entered,
          ],
        );
      }
    }
  }
  await db.query(
    "INSERT INTO cycle_dose_events(site_id,cycle_id,revision,kind,actor,snapshot) VALUES($1,$2,$3,$4,$5,$6)",
    [site, cycle.id, revision + 1, a.kind, actor, JSON.stringify(data)],
  );
}
const query = z.object({
  cycle: z.coerce.number().int().positive().max(2147483647).optional(),
  page: z.coerce.number().int().min(0).max(100000).default(0),
});
export function registerCycleDosing(app: Express, opt: Options) {
  const path = "/api/production-cycles/:id/dosing";
  async function route(req: Request, res: import("express").Response) {
    try {
      const s = await access(req, opt);
      const params = query.safeParse(req.query);
      check(params.success, 400, "INVALID_QUERY");
      const result = await opt.transaction(async (db) => {
        if (req.method !== "POST") await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", []);
        const boundary = await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2", [s.site, s.org]);
        check(boundary.rows.length, 403, "DENIED");
        if (req.method === "POST") {
          const parsed = doseAction.safeParse(req.body);
          check(parsed.success, 400, "INVALID_INPUT");
          await write(db, s, parsed.data);
          return { ok: true };
        }
        const list = (
          await db.query(
            cycleSql +
              ` ORDER BY CASE pc.status WHEN 'running' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END, pc.id DESC LIMIT 21 OFFSET $2`,
            [s.site, params.data.page * 20],
          )
        ).rows;
        const cycles = list.slice(0, 20);
        const id = params.data.cycle ?? cycles[0]?.id;
        const rights = s.rights;
        if (!id) return { rights, cycles, products: [], detail: null, more: false };
        const { products, ...detail } = await readCycle(db, s, id);
        if (!rights.finance) detail.sheet = { lines: detail.sheet.lines, planned: detail.sheet.planned };
        const orders = rights.finance
          ? (
              await db.query(
                `SELECT o.classic::int AS number,o.order_reference AS reference,c.weight_kg::text AS weight
 FROM production_cycle_orders c JOIN (SELECT id,order_reference,row_number() OVER(ORDER BY created_at,id) AS classic FROM orders WHERE site_id=$1) o ON o.id=c.order_id
 WHERE c.cycle_id=$2 ORDER BY o.classic`,
                [s.site, id],
              )
            ).rows
          : [];
        const events = (
          await db.query(
            `SELECT e.kind,e.created_at AS at,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),'—') AS name
 FROM cycle_dose_events e LEFT JOIN users u ON u.id=e.actor WHERE e.site_id=$1 AND e.cycle_id=$2
 AND ($3::boolean OR e.kind<>'charges') ORDER BY e.revision DESC LIMIT 20`,
            [s.site, id, rights.finance],
          )
        ).rows;
        return { rights, cycles, products, detail: { ...detail, orders, events }, more: list.length > 20 };
      });
      res.set("Cache-Control", "private, no-store").json(result);
    } catch (error) {
      if (error instanceof Conflict) {
        res.status(error.status).json({ code: error.code });
        return;
      }
      console.error("Cycle dosing failed", (error as { code?: string }).code);
      res.status(500).json({ code: "DOSING_ERROR" });
    }
  }
  app.get(path, opt.auth, route);
  app.post(path, opt.auth, route);
}

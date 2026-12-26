import { createHash } from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { permits } from "@shared/team-access";
import { convertStockQuantity, stockBalance } from "@shared/inventory-units";
import {
  awaiting,
  debt,
  purchaseAction,
  purchaseTotal,
  receiptValue,
  reference,
  remaining,
  type Purchase,
  type PurchaseAction,
  type ReceivedLine,
  type OrderLine,
} from "@shared/inventory-purchases";
import { treasuryHistoryQuery } from "@shared/site-treasury";
import { readTreasury, type TreasuryDb, type TreasuryTransaction } from "./site-treasury";

type Access = { site: number; org: number; actor: string; owner: boolean; manage: boolean; treasury: boolean };
type Options = {
  db: TreasuryDb;
  transaction: TreasuryTransaction;
  auth: RequestHandler;
  role: (req: Request, site: number) => Promise<string | null>;
  reports: (req: Request) => Promise<boolean>;
};
class PurchaseError extends Error {
  constructor(
    readonly code: string,
    readonly status = 409,
  ) {
    super(code);
  }
}
function check(valid: unknown, code = "PURCHASE_CONFLICT", status = 409): asserts valid {
  if (!valid) throw new PurchaseError(code, status);
}
async function scope(req: any, opt: Options): Promise<Access> {
  const site = Number(req.params.site),
    org = Number(req.organisationId),
    actor = req.session?.userId;
  check(
    actor &&
      Number.isSafeInteger(org) &&
      org > 0 &&
      Number.isSafeInteger(site) &&
      site > 0 &&
      site === req.siteId &&
      req.siteScope?.includes(site),
    "PURCHASE_FORBIDDEN",
    403,
  );
  const custom = req.customTeamSite === site;
  const role = custom ? "custom" : await opt.role(req, site);
  const owner = role === "owner" && req.isOrganisationOwner !== false,
    manager = role === "manager";
  check(
    owner || manager || (custom && permits(req.teamProfile, "inventory") && permits(req.teamProfile, "purchases")),
    "PURCHASE_FORBIDDEN",
    403,
  );
  const active = !req.saas || req.saas.activeSiteIds.includes(site);
  const manage =
    active &&
    (owner ||
      manager ||
      (custom && permits(req.teamProfile, "inventory", true) && permits(req.teamProfile, "purchases", true)));
  return { site, org, actor, manage, owner: owner && active, treasury: owner && active && (await opt.reports(req)) };
}
async function readOrders(db: TreasuryDb, site: number, id?: number) {
  const result = await db.query(
    `SELECT o.id,o.revision,o.supplier_id AS "supplierId",o.supplier_name AS "supplierName",o.currency,
 o.due_on::text AS "dueOn",o.credit_days AS "creditDays",o.state,o.lines,
 jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'actor',coalesce(nullif(trim(emp.name),''),nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),'—'),
 'createdAt',e.created_at,'reason',e.reason,'amount',e.amount,'paid',e.paid,'lines',e.lines,
 'expenditureId',e.expenditure_id,'account',a.account) ORDER BY e.id) AS events
 FROM inventory_orders o JOIN inventory_order_events e ON e.site_id=o.site_id AND e.order_id=o.id
 LEFT JOIN users u ON u.id=e.actor
 LEFT JOIN LATERAL (SELECT name FROM employees WHERE auth_user_id=e.actor AND site_id=o.site_id ORDER BY id DESC LIMIT 1) emp ON TRUE
 LEFT JOIN site_treasury_allocations a ON a.site_id=o.site_id AND a.source='expense' AND a.source_id=e.expenditure_id
 WHERE o.site_id=$1 AND ($2::int IS NULL OR o.id=$2) GROUP BY o.id ORDER BY o.id DESC`,
    [site, id ?? null],
  );
  return result.rows as Purchase[];
}
async function workspace(db: TreasuryDb, s: Access) {
  const [orders, suppliers, categories, photos] = await Promise.all([
    readOrders(db, s.site),
    db.query("SELECT id,name,address,phone,rates,revision FROM inventory_suppliers WHERE site_id=$1 ORDER BY name", [
      s.site,
    ]),
    db.query(
      "SELECT name FROM inventory_categories WHERE site_id=$1 UNION SELECT category FROM inventory_products WHERE site_id=$1 AND category IS NOT NULL AND category<>'' ORDER BY 1",
      [s.site],
    ),
    db.query(
      "SELECT p.id FROM inventory_product_photos f JOIN inventory_products p ON p.id=f.product_id WHERE p.site_id=$1",
      [s.site],
    ),
  ]);
  if (!s.treasury)
    for (const order of orders)
      for (const event of order.events) {
        delete event.account;
        delete event.expenditureId;
      }
  return {
    orders,
    suppliers: suppliers.rows,
    categories: categories.rows.map((r) => r.name),
    photos: photos.rows.map((r) => r.id),
    owner: s.owner,
    manage: s.manage,
    treasury: s.treasury,
  };
}
async function catalogue(db: TreasuryDb, s: Access, ids: number[]) {
  check(new Set(ids).size === ids.length, "DUPLICATE_PRODUCT", 400);
  const products = await db.query(
    "SELECT * FROM inventory_products WHERE site_id=$1 AND organisation_id=$2 AND id=ANY($3::int[]) AND is_active ORDER BY id FOR UPDATE",
    [s.site, s.org, ids],
  );
  check(products.rows.length === ids.length, "PRODUCT_UNAVAILABLE");
  return new Map(products.rows.map((p) => [p.id, p]));
}
async function supplier(db: TreasuryDb, site: number, id: number) {
  const p = (await db.query("SELECT * FROM inventory_suppliers WHERE site_id=$1 AND id=$2 FOR UPDATE", [site, id]))
    .rows[0];
  check(p, "SUPPLIER_UNAVAILABLE", 404);
  return p;
}
async function settle(
  db: TreasuryDb,
  s: Access,
  o: Purchase,
  payment: Extract<PurchaseAction, { kind: "pay" }>["payment"],
) {
  const { account, amount } = payment;
  check(s.owner && (!account || s.treasury), "PURCHASE_FORBIDDEN", 403);
  if (s.treasury) {
    const book = await db.query("SELECT currency FROM site_treasury_books WHERE site_id=$1 FOR UPDATE", [s.site]);
    if (book.rows.length) {
      check(account && book.rows[0].currency === o.currency, "TREASURY_REQUIRED");
      const report = await readTreasury(db, s.site, s.org, treasuryHistoryQuery.parse({}));
      check(report && new Decimal(report.accounts[account].balance).gte(amount), "INSUFFICIENT_FUNDS");
    } else check(!account, "TREASURY_REQUIRED");
  }
  const expense = (
    await db.query(
      `INSERT INTO expenditures(site_id,category,amount,description,date)
 VALUES($1,'supplies',$2,$3,now() AT TIME ZONE 'UTC') RETURNING id`,
      [s.site, amount, reference(o.id) + " · " + o.supplierName],
    )
  ).rows[0].id;
  if (account)
    await db.query(
      `INSERT INTO site_treasury_allocations(site_id,source,source_id,account,updated_by)
 VALUES($1,'expense',$2,$3,$4)`,
      [s.site, expense, account, s.actor],
    );
  return expense;
}
async function deliver(db: TreasuryDb, s: Access, o: Purchase, action: Extract<PurchaseAction, { kind: "receive" }>) {
  check(awaiting(o));
  const products = await catalogue(
    db,
    s,
    action.lines.map((l) => l.productId),
  );
  const rows: ReceivedLine[] = [];
  for (const entry of action.lines) {
    const p = products.get(entry.productId)!;
    const ordered = o.lines.find((l) => l.productId === p.id);
    const quantity = convertStockQuantity(entry.quantity, entry.unit, p.unit);
    check(quantity !== null && quantity > 0, "INVALID_UNIT", 400);
    check(
      ordered
        ? entry.extraPrice === undefined && ordered.unit === p.unit && quantity <= remaining(o, ordered)
        : entry.extraPrice !== undefined,
      "INVALID_DELIVERY",
    );
    const price = ordered?.price ?? entry.extraPrice!;
    check(ordered || new Decimal(price).mul(quantity).toDP(2).gt(0), "INVALID_AMOUNT");
    const next = stockBalance(p.current_quantity, quantity);
    check(next < 1e8, "STOCK_LIMIT");
    // Weighted average for future consumption only. Never reprice old movements.
    await db.query(
      `UPDATE inventory_products SET current_quantity=$3,
 unit_cost=round((current_quantity*unit_cost+$4::numeric*$5::numeric)/$3::numeric,6),updated_at=now()
 WHERE site_id=$1 AND id=$2`,
      [s.site, p.id, next, quantity, price],
    );
    const movement = await db.query(
      `INSERT INTO inventory_movements
 (site_id,organisation_id,product_id,movement_type,quantity,unit_cost,notes,created_by_user_id,stock_unit,input_unit,input_quantity,created_at)
 VALUES($1,$2,$3,'receipt',$4,$5,$6,$7,$8,$9,$10,now() AT TIME ZONE 'UTC') RETURNING id`,
      [
        s.site,
        s.org,
        p.id,
        quantity,
        price,
        reference(o.id) + (ordered ? "" : " · Hors bon") + " · " + o.supplierName,
        s.actor,
        p.unit,
        entry.unit,
        entry.quantity,
      ],
    );
    rows.push({
      productId: p.id,
      name: p.name,
      unit: p.unit,
      price,
      quantity,
      extra: !ordered,
      inputUnit: entry.unit,
      inputQuantity: entry.quantity,
      movementId: movement.rows[0].id,
    });
  }
  return rows;
}
export async function applyPurchase(
  db: TreasuryDb,
  s: Access,
  requestId: string,
  a: PurchaseAction,
): Promise<{ id: number }> {
  check(s.manage, "PURCHASE_FORBIDDEN", 403);
  if (a.kind === "approve" || a.kind === "reject" || a.kind === "pay" || (a.kind === "receive" && a.payment))
    check(s.owner, "OWNER_REQUIRED", 403);
  // Serialize competing deliveries and payments across all orders of one agency.
  const site = await db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2 FOR NO KEY UPDATE", [
    s.site,
    s.org,
  ]);
  check(site.rows.length, "PURCHASE_FORBIDDEN", 403);
  const digest = createHash("sha256").update(JSON.stringify(a)).digest("hex");
  const previous = (
    await db.query("SELECT actor,digest,result FROM inventory_purchase_requests WHERE site_id=$1 AND request_id=$2", [
      s.site,
      requestId,
    ])
  ).rows[0];
  if (previous) {
    check(previous.actor === s.actor && previous.digest === digest);
    return previous.result;
  }
  const result = await mutate(db, s, a);
  await db.query(
    "INSERT INTO inventory_purchase_requests(site_id,request_id,actor,digest,result) VALUES($1,$2,$3,$4,$5)",
    [s.site, requestId, s.actor, digest, JSON.stringify(result)],
  );
  return result;
}
async function mutate(db: TreasuryDb, s: Access, a: PurchaseAction) {
  const site = s.site;
  if (a.kind === "category") {
    if (a.previous) {
      const current = await db.query(
        "SELECT name FROM inventory_categories WHERE site_id=$1 AND name=$2 UNION SELECT category FROM inventory_products WHERE site_id=$1 AND category=$2",
        [site, a.previous],
      );
      check(current.rows.length);
      await db.query("DELETE FROM inventory_categories WHERE site_id=$1 AND name=$2", [site, a.previous]);
      await db.query("UPDATE inventory_products SET category=$3,updated_at=now() WHERE site_id=$1 AND category=$2", [
        site,
        a.previous,
        a.name,
      ]);
    }
    await db.query("INSERT INTO inventory_categories(site_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING", [
      site,
      a.name,
    ]);
    return { id: site };
  }
  if (a.kind === "product") {
    check(convertStockQuantity(a.threshold, a.unit, a.unit) !== null, "INVALID_UNIT", 400);
    const duplicate = await db.query(
      "SELECT id FROM inventory_products WHERE site_id=$1 AND lower(trim(name))=lower($2)",
      [site, a.name],
    );
    check(!duplicate.rows.length, "DUPLICATE_PRODUCT");
    const id = (
      await db.query(
        `INSERT INTO inventory_products(site_id,organisation_id,name,category,unit,current_quantity,unit_cost,reorder_level)
 VALUES($1,$2,$3,$4,$5,0,$6,$7) RETURNING id`,
        [site, s.org, a.name, a.category || null, a.unit, a.price, a.threshold],
      )
    ).rows[0].id;
    if (a.photo) await db.query("INSERT INTO inventory_product_photos(product_id,jpeg) VALUES($1,$2)", [id, a.photo]);
    if (a.category)
      await db.query("INSERT INTO inventory_categories(site_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING", [
        site,
        a.category,
      ]);
    if (a.supplierId) {
      await supplier(db, site, a.supplierId);
      await db.query(
        "UPDATE inventory_suppliers SET rates=rates||$3::jsonb,revision=revision+1 WHERE site_id=$1 AND id=$2",
        [site, a.supplierId, JSON.stringify({ [id]: a.price })],
      );
    }
    return { id };
  }
  if (a.kind === "supplier") {
    await catalogue(
      db,
      s,
      a.rates.map((r) => r.productId),
    );
    const rates = JSON.stringify(Object.fromEntries(a.rates.map((r) => [r.productId, r.price])));
    const values = [site, a.name, a.address, a.phone, rates];
    const row = (
      await (a.id
        ? db.query(
            `UPDATE inventory_suppliers SET name=$2,address=$3,phone=$4,rates=$5,revision=revision+1 WHERE site_id=$1 AND id=$6 AND revision=$7 RETURNING id`,
            [...values, a.id, a.revision],
          )
        : db.query(
            "INSERT INTO inventory_suppliers(site_id,name,address,phone,rates) VALUES($1,$2,$3,$4,$5) RETURNING id",
            values,
          ))
    ).rows[0];
    check(row);
    return { id: row.id };
  }
  let id: number,
    lines: ReceivedLine[] = [],
    amount = 0,
    paid = 0,
    expense: number | null = null;
  if (a.kind === "submit") {
    const vendor = await supplier(db, site, a.supplierId);
    const products = await catalogue(
      db,
      s,
      a.lines.map((l) => l.productId),
    );
    const snapshot: OrderLine[] = a.lines.map((l) => {
      const p = products.get(l.productId)!;
      check(
        l.unit === p.unit &&
          convertStockQuantity(l.quantity, l.unit, p.unit) !== null &&
          purchaseTotal([{ ...l, name: p.name }]) > 0,
        "INVALID_LINE",
        400,
      );
      return { ...l, name: p.name };
    });
    check(purchaseTotal(snapshot) < 1e8, "INVALID_AMOUNT", 400);
    id = (
      await db.query(
        `INSERT INTO inventory_orders(site_id,supplier_id,supplier_name,lines,due_on,credit_days,currency)
 VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [site, vendor.id, vendor.name, JSON.stringify(snapshot), a.dueOn, a.creditDays, a.currency],
      )
    ).rows[0].id;
  } else {
    id = a.id;
    const [o] = await readOrders(db, site, id);
    check(o && o.revision === a.revision);
    let state = o.state;
    if (a.kind === "approve" || a.kind === "reject") {
      check(o.state === "pending");
      state = a.kind === "approve" ? "approved" : "rejected";
    } else {
      check(o.state === "approved");
      if (a.kind === "receive") {
        lines = await deliver(db, s, o, a);
        amount = receiptValue(o, lines);
        check(amount < 1e8, "INVALID_AMOUNT");
      }
      if (a.payment) {
        paid = a.payment.amount;
        check(new Decimal(debt(o)).plus(amount).gte(paid) && (a.kind === "pay" || paid <= amount), "INVALID_AMOUNT");
        expense = await settle(db, s, o, a.payment);
      }
    }
    await db.query("UPDATE inventory_orders SET state=$3,revision=revision+1 WHERE site_id=$1 AND id=$2", [
      site,
      id,
      state,
    ]);
  }
  await db.query(
    `INSERT INTO inventory_order_events(site_id,order_id,actor,kind,reason,lines,amount,paid,expenditure_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [site, id, s.actor, a.kind, a.kind === "reject" ? a.reason : null, JSON.stringify(lines), amount, paid, expense],
  );
  return { id };
}
const path = "/api/inventory/purchases/:site";
export function registerPurchaseRoutes(app: Express, opt: Options) {
  const handle: RequestHandler = async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const s = await scope(req, opt);
      const site = await opt.db.query("SELECT id FROM sites WHERE id=$1 AND organisation_id=$2", [s.site, s.org]);
      check(site.rows.length, "PURCHASE_FORBIDDEN", 403);
      if (req.method === "POST") {
        const input = z.strictObject({ requestId: z.uuid(), action: purchaseAction }).parse(req.body);
        res.json(await opt.transaction((tx) => applyPurchase(tx, s, input.requestId, input.action)));
      } else if (req.params.photo) {
        const photo = await opt.db.query(
          "SELECT f.jpeg FROM inventory_product_photos f JOIN inventory_products p ON p.id=f.product_id WHERE p.site_id=$1 AND p.id=$2",
          [s.site, z.coerce.number().int().positive().parse(req.params.photo)],
        );
        check(photo.rows.length, "NOT_FOUND", 404);
        res.type("jpeg").send(Buffer.from(photo.rows[0].jpeg, "base64"));
      } else res.json(await workspace(opt.db, s));
    } catch (error) {
      if (error instanceof PurchaseError) {
        res.status(error.status).json({ code: error.code });
        return;
      }
      if (error instanceof z.ZodError) {
        res.status(400).json({ code: "INVALID_PURCHASE" });
        return;
      }
      const code = (error as { code?: string }).code;
      if (code === "23505") {
        res.status(409).json({ code: "DUPLICATE_SUPPLIER" });
        return;
      }
      console.error("[purchases]", code ?? "error");
      res.status(503).json({ code: "PURCHASE_UNAVAILABLE" });
    }
  };
  app.get(path, opt.auth, handle);
  app.get(path + "/photos/:photo", opt.auth, handle);
  app.post(path, opt.auth, handle);
}

// During a staged rollout, ordinary expenses must still work before the migration exists.
export async function linkedPurchaseExpenses(db: TreasuryDb, ids: number[]) {
  if (!ids.length) return new Set<number>();
  try {
    const r = await db.query("SELECT expenditure_id FROM inventory_order_events WHERE expenditure_id=ANY($1::int[])", [
      ids,
    ]);
    return new Set<number>(r.rows.map((row) => row.expenditure_id));
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return new Set<number>();
    throw e;
  }
}

// Return quantities only. Avoid fetching supplier history on the stock dashboard.
export async function purchasePlanning(db: TreasuryDb, site: number) {
  try {
    const [lines, groups] = await Promise.all([
      db.query(
        `WITH outstanding AS (
 SELECT (line->>'productId')::int AS product, (line->>'quantity')::numeric AS qty
 FROM inventory_orders o CROSS JOIN LATERAL jsonb_array_elements(o.lines) line
 WHERE o.site_id=$1 AND o.state IN ('pending','approved')
 UNION ALL
 SELECT (line->>'productId')::int, -(line->>'quantity')::numeric
 FROM inventory_order_events e CROSS JOIN LATERAL jsonb_array_elements(e.lines) line
 WHERE e.site_id=$1 AND e.kind='receive' AND NOT (line->>'extra')::boolean
 ) SELECT product,sum(qty)::float8 AS pending FROM outstanding GROUP BY product HAVING SUM(qty)>0`,
        [site],
      ),
      db.query("SELECT name FROM inventory_categories WHERE site_id=$1 ORDER BY name", [site]),
    ]);
    return {
      pending: new Map<number, number>(lines.rows.map((r) => [r.product, r.pending])),
      categories: groups.rows.map((r) => String(r.name)),
    };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return null;
    throw e;
  }
}

import { checkCycleDosing } from "./cycle-dosing-checks";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";

type Call = (
  actor: string,
  path: string,
  expected: number,
  body?: object,
  site?: number | null,
  query?: object,
) => Promise<any>;

// Run after workshop fixtures, using registered Express handlers and the real access middleware.
export async function testInventory(call: Call, pg: PGlite, pool: Pool) {
  const original = pool.connect;
  const sql = readFileSync("migrations/20261223_stock_workspace.sql", "utf8");
  const unitsSql = readFileSync("migrations/20261225_inventory_units.sql", "utf8");
  const query = async (sql: string, params: unknown[] = []) => {
    const r = await pg.query(sql, params);
    return { ...r, rowCount: r.rows.length || r.affectedRows };
  };
  Object.assign(pool, { connect: async () => ({ query, release() {} }) });
  try {
    await pg.exec(
      "ALTER TABLE inventory_products DROP COLUMN category; ALTER TABLE inventory_movements DROP COLUMN is_loss, DROP COLUMN stock_unit, DROP COLUMN input_quantity, DROP COLUMN input_unit;",
    );
    await pg.exec(`INSERT INTO inventory_products(id,name,unit,organisation_id,site_id,is_active)
      VALUES(9001,'Ancien produit','kg',100,11,false);
    INSERT INTO inventory_movements(product_id,organisation_id,site_id,movement_type,quantity,unit_cost,created_by_user_id)
      VALUES(9001,100,11,'adjustment',1,500,'owner')`);
    await pg.exec(readFileSync("migrations/20261228_cycle_dosing.sql","utf8"));
    const marginsSql = readFileSync("migrations/20261229_margin_estimates.sql", "utf8");
    await pg.exec(marginsSql);
    await pg.exec(marginsSql);
    await pg.exec(sql);
    await pg.exec(sql);
    await pg.exec(unitsSql);
    await pg.exec(unitsSql);
    assert.deepEqual(
      (
        await pg.query(
          "SELECT category, is_loss, stock_unit, input_unit, input_quantity, im.quantity::int AS quantity FROM inventory_products p JOIN inventory_movements im ON p.id=im.product_id WHERE p.id=9001",
        )
      ).rows,
      [{ category: null, is_loss: false, stock_unit: null, input_unit: null, input_quantity: null, quantity: 1 }],
    );
    const root = "/api/inventory",
      catalog = root + "/products",
      journal = root + "/movements";
    const product = { name: "Lessive", unit: "l", currentQuantity: 10, reorderLevel: 2, unitCost: 1500 };
    const rights = async (permissions: object) =>
      pg.query("UPDATE site_members SET access_profile=$1 WHERE user_id='custom' AND site_id=10", [
        JSON.stringify({ title: "Stocks", permissions }),
      ]);
    await call("operator", catalog, 403, product);
    await call("custom", catalog, 403);
    const other = await call("owner", catalog, 201, product, 11);
    const p = await call("manager", catalog, 201, product);
    assert.equal(p.category, null);
    const url = catalog + "/" + p.id,
      mov = url + "/movements";
    await call("manager", catalog + "/" + other.id + "/movements", 404, { movementType: "receipt", quantity: 2 });
    await call("operator", url, 403, product);
    await call("owner", url, 400, { name: "Test", unit: "l" });
    await call("owner", journal, 400, undefined, 10, { period: "bad" });
    await call("owner", catalog, 400, product, null);
    await call("manager", url, 400, { ...product, unit: "kg" });
    await call("owner", url, 200, { ...product, category: "Lavage" });
    assert.equal((await call("owner", url, 200, product)).category, "Lavage");
    for (const movementType of ["receipt", "adjustment", "loss"])
      await call("operator", mov, 403, { movementType, quantity: 1, notes: "Stock compté" });
    const cycle = Number(
      (
        await pg.query<{ id: number }>(
          "SELECT id FROM production_cycles WHERE site_id=10 AND status='completed' LIMIT 1",
        )
      ).rows[0].id,
    );
    const use = { movementType: "consumption", quantity: 1.1, productionCycleId: cycle };
    await call("operator", mov, 400, { ...use, productionCycleId: 9999 });
    await call("operator", mov, 201, use);
    const loss = { movementType: "loss", quantity: 0.9, notes: "Flacon renversé" };
    await call("manager", mov, 400, { ...loss, notes: "Court" });
    await call("manager", mov, 409, { ...loss, quantity: 10 });
    await call("manager", mov, 201, loss);
    await call("manager", mov, 400, { movementType: "receipt", quantity: -3 });
    await call("manager", mov, 201, { movementType: "adjustment", notes: "Contrôle des bidons", quantity: -0.5 });
    assert.equal(Number((await call("owner", catalog, 200))[0].current_quantity), 7.5);
    const page = (q: object, actor = "owner") => call(actor, journal, 200, undefined, 10, q);
    const first = await page({ limit: 1, period: "month" });
    const next = await page({ before: first[0].id, limit: 1 });
    assert.equal(first[0].movementType, "adjustment");
    assert.equal(next[0].movementType, "loss");
    assert.equal((await page({ type: "adjustment" })).length, 1);
    assert.equal((await page({ type: "loss", cycle: 0 }))[0].notes, loss.notes);
    const used = await page({ cycle, product: p.id, type: "consumption" });
    assert.equal(used.length, 1);
    assert.equal(used[0].authorName, "Alice Test");
    assert.equal(used[0].machineName, "L1");
    assert.equal((await page({ product: other.id })).length, 0);
    const costs = await call("owner", root + "/consumption-breakdown", 200);
    assert.equal(Number(costs[0].cost), 1650);
    assert.equal(Number((await call("owner", root + "/summary", 200)).consumptionCostThisMonth), 1650);
    await rights({ inventory: "read" });
    await call("custom", catalog, 200);
    await call("custom", mov, 403, loss);
    assert.equal((await page({ cycle }, "custom"))[0].machineName, null);
    await call("custom", "/api/production-cycles", 403);
    await rights({ inventory: "write" });
    await call("custom", mov, 403, use);
    await call("custom", mov, 201, { movementType: "receipt", quantity: 2 });
    await rights({ inventory: "write", machines: "read" });
    await call("custom", mov, 201, use);
    await call("custom", "/api/production-cycles", 200, undefined, 10, { view: "inventory" });
    await call("custom", url + "/status", 200, { isActive: false });
    await call("owner", mov, 409, use);
    await call("manager", url + "/status", 200, { isActive: true });
    assert.equal((await page({})).length, 5);
    await pg.exec(
      "UPDATE inventory_movements SET created_at=TIMESTAMP '2020-03-31 23:01:00' WHERE site_id=10 AND is_loss=true",
    );
    assert.equal((await page({ period: "month" })).length, 4);
    assert.equal((await page({ period: "all" })).length, 5);
    // A reference litre remains a litre for thresholds, balances, forecasts and cost calculations.
    const detergent = await call("owner", catalog, 201, { ...product, unitCost: 10000, name: "Détergent", currentQuantity: 1 });
    const dose = catalog + "/" + detergent.id + "/movements";
    const fifty = { ...use, unit: "ml", quantity: 50 };
    for (const unit of ["kg", "g", "piece", "oz", "", null]) await call("operator", dose, 400, { ...fifty, unit });
    for (const quantity of [0.0001, 0.1234, 0, true]) await call("owner", dose, 400, { ...fifty, quantity });
    await call("operator", dose, 409, { ...fifty, quantity: 1001 });
    const result = await call("operator", dose, 201, fifty);
    assert.equal(Number(result.currentQuantity), 0.95);
    const [row] = await page({ product: detergent.id });
    assert.equal(row.unknownUnit, false);
    assert.equal(row.unit, "l");
    assert.equal(row.inputUnit, "ml");
    assert.equal(+row.inputQuantity, 50);
    assert.equal(+row.quantity, -0.05);
    assert.equal(+row.unitCost, 10000);
    const cycleCosts = async () => (await call("owner", root + "/consumption-breakdown", 200, undefined, 10, { period: "all" }))
      .filter((c: any) => c.productId === detergent.id);
    assert.equal(+(await cycleCosts())[0].cost, 500);
    const forecast = await call("owner", root + "/planning", 200);
    assert.equal(forecast.rows.find((r: any) => r.id === detergent.id).consumed, 0.05);
    await call("owner", catalog + "/" + detergent.id, 400, { ...product, unit: "ml" });
    await call("owner", catalog + "/" + detergent.id, 200, { ...product, unitCost: 10 });
    assert.equal(+(await cycleCosts())[0].cost, 500);
    await pg.query(`INSERT INTO inventory_movements(product_id,organisation_id,site_id,production_cycle_id,
      movement_type,quantity,unit_cost,notes,created_by_user_id,created_at)
      VALUES($1,100,10,$2,'consumption',-50,10000,'50ML','owner',now() AT TIME ZONE 'UTC')`, [detergent.id,cycle]);
    await pg.exec(unitsSql);
    const legacy = (await page({ product: detergent.id })).find((m: any) => m.unknownUnit);
    assert.equal(legacy.inputUnit, null);
    assert.equal(legacy.notes, "50ML");
    assert.equal(+legacy.quantity, -50);
    assert.equal(+legacy.unitCost, 10000);
    const revisedPlan = await call("owner", root + "/planning", 200);
    assert.equal(revisedPlan.rows.find((r: any) => r.id === detergent.id).consumed, null);
    const groups = await cycleCosts();
    assert.equal(groups.length, 2);
    assert.equal(+groups.find((c: any) => c.unknownUnit).cost, 500000);
    assert.equal(+groups.find((c: any) => !c.unknownUnit).quantity, 0.05);

    // Reviewed conversion must not mutate the legacy ledger or reprice at today's 10 / L.
    const correctionsSql = readFileSync("migrations/20261226_inventory_unit_corrections.sql", "utf8");
    await pg.exec("DROP TABLE inventory_unit_corrections");
    await pg.exec(correctionsSql);
    await pg.exec(correctionsSql);
    const raw = async () => (await pg.query("SELECT * FROM inventory_movements WHERE id=$1", [legacy.id])).rows;
    const originalRow = await raw();
    const approve = (id: number) => journal + "/" + id + "/unit-correction";
    const endpoint = approve(legacy.id);
    const approval = {
      confirm: true, applyDelta: true, unit: "ml", reason: "Dose confirmée sur le bon de lavage",
      expectedStock: "0.95", expectedUnit: "l", expectedCost: "10000", expectedQuantity: "-50",
    };
    for (const actor of ["manager","operator","custom"]) await call(actor, endpoint, 403, approval);
    await call("owner", endpoint, 404, approval, 11);
    await call("owner", endpoint, 400, approval, null);
    await call("owner", approve(row.id), 409, { ...approval, expectedQuantity: row.quantity });
    await call("owner", journal, 400, undefined, 10, { review: "invalid" });
    for (const invalid of [{ confirm: false }, { applyDelta: "true" }, { unit: "g" }, { reason: " " }, { approvedBy: "other" }])
      await call("owner", endpoint, 400, { ...approval, ...invalid });
    for (const stale of [{ expectedStock: "1" }, { expectedCost: "10" }, { expectedQuantity: "50" }, { expectedUnit: "ml" }])
      await call("owner", endpoint, 409, { ...approval, ...stale });
    assert.equal((await page({ review: "unknown" })).length, 1);
    assert.equal((await page({ review: "corrected" })).length, 0);
    const stock = async () => +(await call("owner", catalog, 200)).find((v: any) => v.id===detergent.id).current_quantity;
    assert.equal(await stock(), 0.95);
    const summary = async () => +(await call("owner", root+"/summary", 200)).consumptionCostThisMonth;
    const prevCost = await summary();
    // Run the real dashboard aggregation too. A correction stays in the old cycle,
    // and it must not increase the number or weight of costed cycles.
    const routes = readFileSync("server/routes.ts", "utf8");
    const dashboardSql = routes.split("`").find(sql => sql.includes(" AS completed_cycle_weight"));
    assert.ok(dashboardSql);
    const dashboard = async () => (await pg.query<Record<string, string>>(dashboardSql, [
      [10], "2000-01-01", "2100-01-01",
    ])).rows[0];
    const beforeApproval = await dashboard();
    const corrected = await call("owner", endpoint, 201, approval);
    assert.equal(+corrected.currentQuantity, 50.9);
    await call("owner", endpoint, 409, { ...approval, expectedStock: "50.9" });
    assert.equal(await stock(), 50.9);
    await pg.exec(correctionsSql);
    assert.deepEqual(await raw(), originalRow);
    assert.equal((await page({ review: "unknown" })).length, 0);
    const [reviewed] = await page({ review: "corrected" }, "manager");
    assert.equal(reviewed.id, legacy.id);
    assert.equal(reviewed.unknownUnit, false);
    assert.equal(reviewed.inputUnit, "ml");
    assert.equal(+reviewed.quantity, -0.05);
    assert.equal(reviewed.notes, legacy.notes);
    assert.equal(reviewed.createdAt.toISOString(), legacy.createdAt.toISOString());
    assert.equal(reviewed.correction.reason, approval.reason);
    assert.equal(reviewed.correction.approverName, "owner prénom");
    assert.ok(Date.parse(reviewed.correction.approvedAt));
    assert.equal(+reviewed.correction.originalQuantity, -50);
    assert.equal(+reviewed.correction.stockBefore, 0.95);
    assert.equal(+reviewed.correction.stockAfter, 50.9);
    assert.equal((await cycleCosts()).length, 1);
    assert.equal(+(await cycleCosts())[0].cost, 1000);
    assert.equal((await call("owner", root+"/planning", 200)).rows.find((r:any) => r.id===detergent.id).consumed, 0.1);
    assert.equal(await summary(), prevCost - 499500);
    const afterApproval = await dashboard();
    assert.equal(+afterApproval.product_cost, +beforeApproval.product_cost - 499500);
    assert.equal(+afterApproval.completed_product_cost, +beforeApproval.completed_product_cost - 499500);
    assert.equal(afterApproval.costed_cycles, beforeApproval.costed_cycles);
    assert.equal(afterApproval.completed_cycle_weight, beforeApproval.completed_cycle_weight);
    // A reconciled receipt must not reduce stock again. Reject a negative balance otherwise.
    const powder = await call("owner", catalog, 201, { ...product, unit:"kg", currentQuantity: 1 });
    const { rows: [receipt] } = await pg.query<{ id: number }>(`INSERT INTO inventory_movements
      (product_id,organisation_id,site_id,movement_type,quantity,unit_cost,created_by_user_id)
      VALUES($1,100,10,'receipt',250,1500,'operator') RETURNING id`, [powder.id]);
    const confirmGrams = { ...approval, expectedStock:"1", expectedQuantity:"250", expectedCost:"1500",
      expectedUnit:"kg", unit:"g", reason:"Stock déjà ajusté après inventaire" };
    await call("owner", approve(receipt.id), 409, confirmGrams);
    await call("owner", approve(receipt.id), 201, { ...confirmGrams, applyDelta:false });
    const [reconciled] = await page({ product:powder.id, review:"corrected" });
    assert.equal(+reconciled.quantity, 0.25);
    assert.equal(reconciled.authorName, "Alice Test");
    assert.equal(reconciled.correction.applyDelta, false);
    assert.equal(+reconciled.correction.stockAfter, 1);
    assert.equal(+(await call("owner", catalog, 200)).find((v:any)=> v.id===powder.id).current_quantity, 1);
    console.log("Stocks: approved unit corrections, preserved records, owner-only access, stale/duplicate protection and reconciled balances passed");

    for (const [unit, input, amount, expected] of [
      ["l", "ml", 0.001, 0.000001], ["ml", "l", 1.5, 1500],
      ["kg", "g", 250, 0.25], ["g", "kg", 0.125, 125],
    ] as const) {
      const item = await call("owner", catalog, 201, { ...product, unit, currentQuantity: 0 });
      const endpoint = catalog + "/" + item.id + "/movements";
      const put = { movementType: "receipt", unit: input, quantity: amount };
      if (unit === "ml" || unit === "g") {
        await call("owner", endpoint, 400, { ...put, quantity: 99999999.999999 });
      }
      assert.equal(+(await call("custom", endpoint, 201, put)).currentQuantity, expected);
      assert.equal(+(await call("manager", endpoint, 201, { ...loss, unit: input, quantity: amount })).currentQuantity, 0);
      await call("manager", endpoint, 201, put);
      assert.equal(+(await call("owner", endpoint, 201, { ...put, movementType: "adjustment", quantity: -amount, notes: "Écart constaté" })).currentQuantity, 0);
    }
    await call("owner", catalog, 400, { ...product, unit: "piece", currentQuantity: 1.1 });
    const piece = await call("owner", catalog, 201, { ...product, unit: "piece" });
    const pieces = catalog + "/" + piece.id + "/movements";
    await call("owner", pieces, 400, { ...use, unit: "g" });
    await call("owner", pieces, 400, { ...use, unit: "piece" });
    assert.equal(+(await call("owner", pieces, 201, { ...use, quantity: 2 })).currentQuantity, 8);
    console.log("Stocks: exact liquid and mass conversion, historical units and cycle costs passed");
    for (const name of ["20261216_site_treasury","20261217_site_treasury_loans","20261227_inventory_purchases"]) {
      await pg.exec(readFileSync("migrations/"+name+".sql","utf8"));
    }
    const purchases = root + "/purchases/10";
    const request = (action:object) => ({requestId:crypto.randomUUID(), action});
    const vendor = request({kind:"supplier",name:"Appro Test",address:"",phone:"",rates:[]});
    await call("operator", purchases, 403);
    await call("manager", root+"/purchases/11",403,undefined,11);
    await call("owner", purchases,403,undefined,11);
    await rights({inventory:"write"});
    await call("custom",purchases,403);
    await rights({inventory:"read",purchases:"read"});
    assert.equal((await call("custom",purchases,200)).manage,false);
    await call("custom",purchases,403,vendor);
    await rights({inventory:"write",purchases:"write"});
    const supplier = await call("custom",purchases,200,vendor);
    const order = await call("manager",purchases,200,request({kind:"submit",supplierId:supplier.id,
      currency:"XAF",dueOn:"2027-01-10",creditDays:7,lines:[{productId:piece.id,unit:"piece",price:125,quantity:2}]}));
    const approvalOfOrder = request({kind:"approve",id:order.id,revision:1});
    for(const actor of ["custom","manager","operator"]) await call(actor,purchases,403,approvalOfOrder);
    await call("owner",purchases,200,approvalOfOrder);
    const delivery = request({kind:"receive",id:order.id,revision:2,lines:[{productId:piece.id,unit:"piece",quantity:1}]});
    await call("custom",purchases,200,delivery);
    await call("custom",purchases,200,delivery);
    assert.equal(+(await call("owner",catalog,200)).find((r:any)=>r.id===piece.id).current_quantity,9);
    assert.equal((await call("manager",root+"/planning",200)).rows.find((r:any)=>r.id===piece.id).pending,1);
    assert.equal((await call("owner",purchases,200)).orders[0].events.length,3);
    assert.equal((await call("owner",root+"/purchases/11",200,undefined,11)).orders.length,0);
    await checkCycleDosing(call,pg,rights);
    console.log("Purchases: real auth middleware, scoped planning, role checks and idempotent stock passed");
    console.log("Stocks: migration, permissions, cycles, losses, pagination and isolation passed");
  } finally {
    pool.connect = original;
  }
}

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
      VALUES($1,100,10,$2,'consumption',-50,10000,'50ML','owner',(now() AT TIME ZONE 'UTC') - interval '1 day')`, [detergent.id,cycle]);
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
    console.log("Stocks: migration, permissions, cycles, losses, pagination and isolation passed");
  } finally {
    pool.connect = original;
  }
}

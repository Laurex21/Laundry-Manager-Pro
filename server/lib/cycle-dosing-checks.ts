import { checkMargins } from "./margin-checks";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import type { DoseBoard } from "@shared/cycle-dosing";
import { allocateCycleCost, fromRecipe } from "@shared/cycle-dosing";

type Call = (
  actor: string,
  path: string,
  expected: number,
  body?: object,
  site?: number | null,
  query?: object,
) => Promise<any>;
export async function checkCycleDosing(call: Call, pg: PGlite, rights: (p: object) => Promise<unknown>) {
  const weights = ["1", "1", "1"].map((weight, number) => ({ weight, number, reference: String(number) }));
  assert.deepEqual(allocateCycleCost("100", "3", weights), [33.33, 33.34, 33.33]);
  assert.equal(allocateCycleCost("100", "4", weights), null);
  assert.equal(allocateCycleCost("100", "0", []), null);
  const path = "/api/production-cycles/10/dosing",
    catalog = "/api/inventory/products";
  const product = { name: "Liquide", unit: "l", currentQuantity: 10, unitCost: 2000, reorderLevel: 1 };
  const liquid = await call("owner", catalog, 201, product);
  const powder = await call("owner", catalog, 201, { ...product, name: "Poudre", unit: "kg", unitCost: 4000 });
  const foreign = await call("owner", catalog, 201, product, 11);
  const {
    rows: [{ id: cycleId }],
  } = await pg.query<{ id: number }>(
    "INSERT INTO production_cycles(site_id,machine_id,stage,status,capacity_kg,total_weight_kg) VALUES (10,201,'washing','completed',10,10) RETURNING id",
  );
  const get = (actor = "owner"): Promise<DoseBoard> => call(actor, path, 200, undefined, 10, { cycle: cycleId });
  const read = async (actor = "owner") => (await get(actor)).detail!;
  const recipe = {
    kind: "recipe",
    cycleId,
    revision: 0,
    recipeRevision: 0,
    lines: [
      { productId: liquid.id, amount: 50, unit: "ml" },
      { productId: powder.id, amount: 5, unit: "g" },
    ],
  };
  await call("owner", path, 403, undefined, 11);
  await call("owner", path, 403, undefined, null);
  await rights({ inventory: "write" });
  await call("custom", path, 403);
  await rights({ inventory: "read", machines: "read" });
  assert.equal((await get("custom")).rights.submit, false);
  await call("custom", path, 403, recipe);
  await call("manager", path, 403, recipe);
  await call("operator", path, 403, recipe);
  await call("owner", path, 400, { ...recipe, lines: [{ ...recipe.lines[1], productId: foreign.id }] });
  await call("owner", path, 400, { ...recipe, lines: [recipe.lines[0], recipe.lines[0]] });
  await call("owner", path, 200, recipe);
  await call("owner", path, 409, recipe);
  const c = await read();
  const lines = fromRecipe(c.recipe, c.cycle.weight, (await get()).products);
  assert.deepEqual(
    lines.map((x) => x.amount),
    [500, 50],
  );
  const charges = {
    kind: "charges",
    cycleId,
    recipeRevision: 1,
    revision: 0,
    costs: { water: 500, power: 2000, labor: 2500, packaging: 500, overhead: 1000 },
  };
  await call("manager", path, 403, charges);
  await call("owner", path, 200, charges);
  const stock = async () =>
    Number((await call("owner", catalog, 200)).find((x: any) => x.id === liquid.id).current_quantity);
  const submit = { kind: "submit", cycleId, revision: 1, recipeRevision: 1, lines, stockVersion: c.stockVersion };
  await call("custom", path, 403, submit);
  await rights({ inventory: "write", machines: "read" });
  await call("custom", path, 200, submit);
  await call("operator", path, 409, submit);
  await call("operator", path, 200, { ...submit, revision: 2 });
  assert.equal(await stock(), 10);
  const use = { movementType: "consumption", productionCycleId: cycleId, quantity: 100, unit: "ml" };
  const url = catalog + "/" + liquid.id + "/movements";
  await call("operator", url, 201, use);
  const approve = { ...submit, kind: "approve", revision: 3, expectedCost: "1200" };
  await call("owner", path, 409, approve);
  approve.stockVersion = (await read()).stockVersion;
  await call("custom", path, 403, approve);
  await call("operator", path, 403, approve);
  await call("manager", path, 409, { ...approve, expectedCost: "0" });
  await call("manager", path, 409, { ...approve, lines: [lines[0], { ...lines[1], amount: 20000 }] });
  assert.equal(await stock(), 9.9);
  await call("manager", path, 409, { ...approve, lines: [{ ...lines[0], amount: 50 }], expectedCost: "100" });
  await pg.query("UPDATE inventory_products SET unit_cost=2500 WHERE id=$1", [liquid.id]);
  await call("manager", path, 409, approve);
  assert.equal(await stock(), 9.9);
  // 100 ml at the historical price and only the remaining 400 ml at the new price.
  approve.expectedCost = "1400";
  await call("manager", path, 200, approve);
  await pg.query("UPDATE inventory_products SET unit_cost=3000 WHERE id=$1", [liquid.id]);
  await call("manager", path, 409, approve);
  await call("owner", url, 409, use);
  assert.equal(await stock(), 9.5);
  const result = await read();
  assert.equal(result.sheet.total, "7900");
  assert.equal(result.cycle.approved, true);
  assert.equal(result.events.length, 4);
  assert.equal(result.existing.length, 2);
  for (const actor of ["custom", "operator"]) {
    const board = await get(actor);
    assert(!JSON.stringify(board).match(/"(price|cost|costs|ordersWithPrices|total|productCost)"/));
    assert.equal(board.rights.finance, false);
  }
  await checkMargins(call, pg, cycleId);
  console.log(
    "Cycle dosing: real permissions, recipe, previous usage, isolation, unit conversion, approval and frozen costs passed",
  );
}

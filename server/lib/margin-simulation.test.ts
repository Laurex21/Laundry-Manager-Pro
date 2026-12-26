import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate, type Trial } from "@shared/margin-simulation";
import { expenseKeys } from "@shared/production-margins";
import { cycleShares, type CycleRow } from "./margin-allocation";
const line = { key: "5-kg", name: "Washing", unit: "kg", price: "1500", cost: "1000", quantity: "10", minimum: "0" };
const base: Trial = { line, surcharge: "0", member: false, discount: "0", charges: "0" };
const run = (data: Partial<Trial>, target = "30") => simulate({ ...base, ...data }, target, 0);
test("simulation isolates costs from revenue and rounds the target up", () => {
  const r = run({})!;
  assert.equal(r.margin, 5000);
  assert.equal(r.threshold, 1000);
  assert.equal(r.suggested, 1429);
  assert.equal(simulate(base, "30", 2)?.suggested, 1428.58);
  assert.equal(run({ line: { ...line, price: "1428" } })!.rate! < 30, true);
  assert.equal(run({ line: { ...line, price: "1429" } })!.rate! >= 30, true);
  assert.equal(run({}, "0")?.suggested, 1000);
});
test("kg minimum, express, discount, and additional costs", () => {
  const r = run({
    line: { ...line, quantity: "2", minimum: "7500" },
    surcharge: "50",
    charges: "100",
    discount: "20",
  })!;
  assert.equal(r.minimumApplied, true);
  assert.equal(r.revenue, 9000);
  assert.equal(r.margin, 6900);
  assert.equal(r.suggested, 0);
  assert.equal(run({ discount: "100" })!.suggested, null);
  assert.equal(run({ discount: "100" })!.rate, null);
});
test("allocated membership revenue and standard mixed service", () => {
  const extra = { ...line, key: "6-piece", unit: "piece", quantity: "3", price: "600", cost: "200", minimum: "7500" };
  const r = run({
    member: true,
    line: { ...line, quantity: "2,5", minimum: "7500" },
    surcharge: "50",
    discount: "20",
    extra,
  })!;
  assert.equal(r.revenue, 5550);
  assert.equal(r.cost, 3100);
  assert.equal(r.margin, 2450);
  assert.equal(r.suggested, 1052);
  const other = run({ extra, discount: "20", surcharge: "50", charges: "500" })!;
  assert.equal(other.revenue, 19440);
  assert.equal(other.cost, 11100);
  assert.equal(other.suggested, 1202);
});
test("missing cost, bad targets, percentages, quantities and fractional pieces are rejected", () => {
  for (const value of ["", "-1", "1.5.6", "Infinity", "1e2"])
    assert.equal(run({ line: { ...line, cost: value } }), null);
  assert.equal(run({ line: { ...line, quantity: "0" } }), null);
  assert.equal(run({ line: { ...line, quantity: "1.1", unit: "piece" } }), null);
  assert.equal(run({ discount: "101" }), null);
  assert.equal(run({}, "96"), null);
});
test("approved costs are allocated once across all orders, including residual cents", () => {
  const rows = [1, 2, 3].map((orderId) => ({
    id: 7,
    stage: "washing",
    status: "completed",
    weight: "3",
    kg: "1",
    orderId,
    finished: true,
    approved: true,
    unpriced: false,
    sheet: {
      total: "100.01",
      productCost: "60",
      costs: { water: "20.01", power: "20", labor: 0, packaging: 0, overhead: 0 },
    },
  })) as unknown as CycleRow[];
  const cycles = [...cycleShares(rows).values()].flat();
  assert.equal(cycles.length, 3);
  assert.equal(
    cycles.reduce((s, c) => s + Math.round(c.cost! * 100), 0),
    10001,
  );
  for (const c of cycles) {
    assert.equal(
      expenseKeys.reduce((s, k) => s + Math.round((c.expenses?.[k] ?? 0) * 100), 0),
      Math.round(c.cost! * 100),
    );
    assert.equal(c.expenses?.other, undefined);
  }
});

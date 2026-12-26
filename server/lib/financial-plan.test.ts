import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activity,
  breakEven,
  classify,
  defaultSettings,
  daysIn,
  planInput,
  progress,
  type FinancialPlan,
} from "@shared/financial-plan";
import type { MarginOrder } from "@shared/production-margins";

const month = "2026-06";
const today = "2026-06-18";
const order = {
  date: today,
  status: "delivered",
  issues: ["cycle"],
  lines: [{ direct: 810000, membership: 90000, cost: null }],
} as MarginOrder;
const sample: FinancialPlan = {
  month,
  today,
  site: 10,
  revision: 1,
  canEdit: true,
  categories: [],
  settings: { ...defaultSettings(month), sales: 1500000, receipts: 1400000 },
  activity: activity(month, today, [order], [{ day: 16, orders: 745000, members: 75000, advances: 0 }]),
};

test("Monthly service and payment targets remain independent", () => {
  const target = progress(sample, "sales");
  assert.equal(target.used, 16);
  assert.equal(target.remaining, 10);
  assert.equal(target.daily, 60000);
  assert.equal(target.projected, 1462500);
  assert.equal(
    target.upcoming.reduce((s, d) => s + d.amount, 0),
    360000,
  );
  assert.deepEqual(
    target.upcoming.map((d) => d.day),
    [19, 20, 22, 23, 24, 25],
  );
  assert.equal(progress(sample, "receipts").daily, 58000);
  assert.equal(progress(sample, "receipts").actual, 820000);
});
test("Zero days left, upcoming months, missing and exceeded goals", () => {
  const closed = { ...sample, activity: activity(month, "2026-07-01", [order], []) };
  assert.equal(progress(closed, "sales").daily, null);
  assert.equal(progress(closed, "sales").projected, 900000);
  const future = { ...sample, activity: activity(month, "2026-05-01", [order], []) };
  assert.equal(progress(future, "sales").projected, null);
  assert.equal(progress({ ...sample, settings: defaultSettings(month) }, "sales").rest, null);
  assert.equal(progress({ ...sample, settings: { ...sample.settings, sales: 800000 } }, "sales").rest, 0);
});
test("No implicit sales on cancellations, future orders or another month", () => {
  const result = activity(
    month,
    today,
    [
      order,
      { ...order, status: "cancelled" },
      { ...order, status: "cancellation_requested" },
      { ...order, date: "2026-06-19" },
      { ...order, date: "2026-05-03" },
    ],
    [],
  );
  assert.equal(result.sales, 900000);
  assert.equal(result.pending, 1);
  assert.equal(result.incomplete, 0);
  assert.equal(activity(month, today, [{ ...order, issues: ["subscription"] }], []).incomplete, 1);
});
test("Fixed cost gap and necessary sales differ, including a zero contribution rate", () => {
  const fixed: [number, number, number, number] = [180000, 355000, 40000, 25000];
  const result = breakEven({ fixed, variable: 40 }, 900000);
  assert.deepEqual(result, {
    fixed: 600000,
    limit: 1000000,
    variable: 360000,
    contribution: 540000,
    coverage: 0.9,
    gap: 60000,
    need: 100000,
  });
  assert.equal(breakEven({ fixed, variable: 100 }, 900000).limit, null);
  assert.equal(breakEven({ fixed, variable: 0 }, 600000).need, 0);
  assert.equal(breakEven({ fixed: [1, 0, 0, 0], variable: 40 }, 0).limit, 2);
});
test("Category mapping assigns each expense once and keeps unknown items visible", () => {
  const rows = [
    { category: "A", amount: 15 },
    { category: "B", amount: 20 },
    { category: "C", amount: 50 },
    { category: "D", amount: 10 },
  ];
  assert.deepEqual(
    classify(rows, [
      { category: "A", kind: "variable" },
      { category: "B", kind: "other" },
      { category: "C", kind: "excluded" },
    ]),
    { fixed: [0, 0, 0, 20], variable: 15, excluded: 50, unclassified: [rows[3]] },
  );
});
test("Invalid percentages, amounts, duplicate days and impossible dates are rejected", () => {
  const valid = (patch: object) =>
    planInput.safeParse({ month, site: 1, revision: 0, settings: { ...sample.settings, ...patch } }).success;
  assert.equal(daysIn("2028-02"), 29);
  assert.equal(daysIn("2027-02"), 28);
  for (const open of [[1, 1], [31], [], [0]]) assert.equal(valid({ open }), false);
  for (const sales of [0, -1, 1.011, 1e10]) assert.equal(valid({ sales }), false);
  for (const variable of [101, -1, 0.001]) assert.equal(valid({ costs: { fixed: [0, 0, 0, 0], variable } }), false);
  assert.equal(
    valid({
      rules: [
        { category: "A", kind: "variable" },
        { category: "A", kind: "excluded" },
      ],
    }),
    false,
  );
  assert.equal(valid({ receipts: null }), true);
});

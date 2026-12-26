import { financialAdvice } from "@shared/financial-advice";
import { forecast, remainingFixed, currentBalance, type Scenario } from "@shared/financial-forecast";
import type { TreasuryReport } from "@shared/site-treasury";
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

const budget: FinancialPlan = {
  ...sample,
  settings: { ...sample.settings, costs: { fixed: [180000, 355000, 40000, 25000], variable: 40 } },
};
const example: Scenario = {
  variation: 0,
  collection: 90,
  balance: 415000,
  fixedDue: 120000,
  daily: progress(budget, "sales").pace,
  recoveries: 80000,
  loans: 90000,
  equipment: 0,
};
test("Operating forecast uses open days and net sales. Receipts and cash have distinct bases", () => {
  const f = forecast(budget, example)!;
  assert.equal(f.sales, progress(budget, "sales").projected);
  assert.equal(f.salesGap, -37500);
  assert.equal(f.limit, 1000000);
  assert.equal(f.thresholdGap, 462500);
  assert.equal(f.profit, 277500);
  assert.equal(f.receipts, 1406250);
  assert.equal(f.receiptsGap, 6250);
  assert.equal(f.cash, 566250);
});
test("Only future sales vary. Credit sales, collections, equipment and loan payments never change operating profit", () => {
  assert.equal(forecast(budget, { ...example, variation: -20 })!.sales, 1350000);
  assert.equal(forecast(budget, { ...example, variation: 20 })!.sales, 1575000);
  const f = forecast(budget, { ...example, collection: 0, loans: 100000, equipment: 300000, recoveries: 0 })!;
  assert.equal(f.profit, 277500);
  assert.equal(f.receipts, sample.activity.receipts);
  assert.equal(f.cash, -330000);
  assert.equal(forecast(budget, { ...example, daily: 0 })!.profit, -60000);
});
test("No invented costs, sales or cash when inputs are missing", () => {
  assert.equal(forecast(sample, example)?.cash, null);
  assert.equal(forecast(sample, example)?.profit, null);
  assert.equal(forecast(budget, { ...example, balance: null })?.cash, null);
  assert.equal(forecast(budget, { ...example, daily: null }), null);
  assert.equal(forecast({ ...budget, activity: { ...budget.activity, incomplete: 1 } }, example), null);
  const impossible = forecast(
    { ...budget, settings: { ...budget.settings, costs: { fixed: [5, 0, 0, 0], variable: 100 } } },
    example,
  )!;
  assert.equal(impossible.limit, null);
  assert.equal(impossible.thresholdGap, null);
  assert.equal(impossible.profit, -5);
});
test("A future month starts from a daily assumption. Closed months do not inherit today's cash", () => {
  const upcoming = { ...budget, today: "2026-05-01", activity: activity(month, "2026-05-01", [], []) };
  assert.equal(forecast(upcoming, { ...example, daily: 10 })?.sales, 260);
  const past = { ...budget, today: "2026-07-01", activity: activity(month, "2026-07-01", [order], []) };
  const r = forecast(past, { ...example, daily: null })!;
  assert.equal(r.cash, null);
  assert.equal(r.sales, 900000);
  assert.equal(r.receipts, 0);
});
test("Only matching currencies and fully allocated treasury balances can be used automatically", () => {
  const ledger = { balance: "-102.58", currency: "XAF", unallocated: { count: 0, net: "0" } } as TreasuryReport;
  assert.equal(currentBalance(ledger, "XAF"), -102.58);
  assert.equal(currentBalance(ledger, "XOF"), null);
  assert.equal(currentBalance({ ...ledger, unallocated: { count: 1, net: "10" } }, "XAF"), null);
  assert.equal(currentBalance(null, "XAF"), null);
});
test("Classified expenses reduce their own remaining budget once. Unclassified and variable costs are excluded", () => {
  const p: FinancialPlan = {
    ...budget,
    categories: [
      { category: "A", amount: 200000 },
      { category: "B", amount: 55000 },
      { category: "C", amount: 1000 },
      { category: "D", amount: 8000 },
    ],
    settings: {
      ...budget.settings,
      rules: [
        { category: "A", kind: "rent" },
        { category: "B", kind: "staff" },
        { category: "C", kind: "variable" },
      ],
    },
  };
  assert.equal(remainingFixed(p), 365000);
  assert.equal(remainingFixed(sample), null);
});

test("Daily requirement covers the larger of the sales target and threshold on open days only", () => {
  assert.equal(forecast(budget, example)?.dailyTarget, 60000);
  const below = { ...budget, settings: { ...budget.settings, sales: 500000 } };
  assert.equal(forecast(below, { ...example, variation: -20 })?.dailyTarget, 10000);
  assert.equal(forecast(sample, example)?.dailyTarget, null);
  const reached = {
    ...below,
    settings: { ...below.settings, costs: { fixed: [0, 0, 0, 0] as [number, number, number, number], variable: 0 } },
  };
  assert.equal(forecast(reached, example)?.dailyTarget, 0);
});

function advice(p: FinancialPlan, scenario = example) {
  return financialAdvice(p, {
    result: forecast(p, scenario),
    error: false,
    balance: "ready",
    money: String,
    number: String,
    l: (fr) => fr,
  });
}
test("Assistant distinguishes a sales delay from a receipts delay and prioritizes cash risk", () => {
  const p = { ...budget, settings: { ...budget.settings, receipts: 500000 } };
  const cards = advice(p, { ...example, equipment: 800000 });
  assert.equal(cards[0].rule, "cash");
  assert.equal(cards.find((c) => c.rule === "profit")?.priority, "good");
  assert.match(cards.find((c) => c.rule === "sales")!.text, /60000/);
  assert.equal(cards.find((c) => c.rule === "receipts")?.priority, "good");
  assert(!cards.some((c) => c.rule === "collections"));
  assert.notEqual(
    advice(budget).find((c) => c.rule === "receipts")?.evidence,
    cards.find((c) => c.rule === "receipts")?.evidence,
  );
});
test("Assistant alerts only above 5% for comparable electricity bills and a positive reference", () => {
  for (const [current, previous, alert] of [
    [105, 100, false],
    [105.01, 100, true],
    [100, 0, false],
    [1, 300, false],
  ] as const) {
    const cards = advice({ ...budget, energy: { current, previous, days: 18 } });
    assert.equal(
      cards.some((c) => c.rule === "energy"),
      alert,
    );
  }
});
test("Missing sales suppress sales conclusions, not recorded payments. Future months have no pace warnings", () => {
  const bad = { ...budget, activity: { ...budget.activity, incomplete: 1 } };
  const cards = advice(bad).map((c) => c.rule);
  assert(cards.includes("pricing") && cards.includes("receipts"));
  for (const rule of ["cash", "profit", "threshold", "sales"] as const) assert(!cards.includes(rule));
  const future = { ...budget, today: "2026-05-01", activity: activity(month, "2026-05-01", [], []) };
  assert(!advice(future).some((c) => ["sales", "receipts", "threshold"].includes(c.rule)));
  const past = { ...budget, today: "2026-07-01", activity: activity(month, "2026-07-01", [order], []) };
  assert.equal(advice(past).find((c) => c.rule === "sales")?.priority, "urgent");
  assert(!advice(past).some((c) => c.rule === "cash"));
});
test("Assistant excludes cancelled orders and separates actual losses, estimates and uncosted work", () => {
  const actual: MarginOrder = {
    ...order,
    number: 92,
    issues: [],
    cycles: [{ id: 1, stage: "washing", kg: 1, cost: 1000, issue: null }],
    lines: [{ ...order.lines[0], direct: 500, membership: 200, cost: 1000 }],
  };
  const estimated: MarginOrder = {
    ...actual,
    number: 93,
    cycles: [],
    lines: [{ ...actual.lines[0], cost: 1200, estimate: { unitCost: 1200, samples: 1, source: "manual" } }],
  };
  const a = activity(
    month,
    today,
    [actual, estimated, order, { ...actual, status: "cancelled" }, { ...estimated, status: "cancellation_requested" }],
    [],
  );
  assert.deepEqual(a.losses.actual, { number: 92, worst: -300, count: 1 });
  assert.deepEqual(a.losses.estimated, { number: 93, worst: -500, count: 1 });
  assert.equal(a.uncosted, 1);
  const cards = advice({ ...budget, activity: a });
  for (const rule of ["actual", "estimated", "pending", "uncosted"] as const)
    assert(cards.some((c) => c.rule === rule));
});
test("No false profit when costs are missing. A goal below break-even and 100% variable cost get separate explanations", () => {
  assert(!advice(sample).some((c) => c.rule === "profit"));
  assert(advice(sample).some((c) => c.rule === "costs"));
  assert(advice({ ...budget, settings: { ...budget.settings, sales: 500000 } }).some((c) => c.rule === "lowGoal"));
  const ratio = advice({
    ...budget,
    settings: { ...budget.settings, costs: { fixed: [100, 0, 0, 0], variable: 100 } },
  });
  assert.equal(ratio.find((c) => c.rule === "threshold")?.priority, "urgent");
});

test("Projected sales shortfalls use the daily requirement, without suggesting scenarios for past months", () => {
  const short = advice(budget, { ...example, daily: 100 }).find((c) => c.rule === "salesForecast");
  assert.match(short!.text, /60000/);
  assert(!advice(budget, { ...example, daily: 1000000 }).some((c) => c.rule === "salesForecast"));
  const past = { ...budget, today: "2026-07-01", activity: activity(month, "2026-07-01", [], []) };
  const cards = advice(past);
  assert(!cards.some((c) => c.rule === "salesForecast"));
  assert.match(cards.find((c) => c.rule === "profit")!.text, /bilan/);
});

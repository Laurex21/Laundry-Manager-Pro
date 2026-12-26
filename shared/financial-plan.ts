import { z } from "zod";
import { marginBasis, totals, type MarginOrder } from "./production-margins";

export const monthKey = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const value = z
  .number()
  .finite()
  .nonnegative()
  .max(999999999)
  .refine((n) => Number(n.toFixed(2)) === n);
export const kinds = ["rent", "staff", "contracts", "other", "variable", "excluded"] as const;
const settings = z
  .object({
    sales: value.refine((n) => n > 0).nullable(),
    receipts: value.refine((n) => n > 0).nullable(),
    open: z.array(z.number().int().min(1).max(31)).min(1).max(31),
    costs: z
      .object({
        fixed: z.tuple([value, value, value, value]),
        variable: value.refine((n) => n <= 100),
      })
      .strict()
      .nullable(),
    rules: z.array(z.object({ category: z.string().max(500), kind: z.enum(kinds) }).strict()).max(500),
  })
  .strict();
export type Settings = z.infer<typeof settings>;
export const planInput = z
  .object({
    site: z.number().int().positive(),
    month: monthKey,
    revision: z.number().int().min(0).max(2147483646),
    settings,
  })
  .strict()
  .refine(
    ({ month, settings: s }) =>
      new Set(s.open).size === s.open.length &&
      s.open.every((d) => d <= daysIn(month)) &&
      new Set(s.rules.map((r) => r.category)).size === s.rules.length,
  );
export function daysIn(month: string) {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
}
export function defaultSettings(month: string): Settings {
  const open = Array.from({ length: daysIn(month) }, (_, i) => i + 1).filter(
    (d) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1, d)).getUTCDay() !== 0,
  );
  return { sales: null, receipts: null, open, costs: null, rules: [] };
}
export const roundMoney = (n: number) => Math.round(n * 100) / 100;
export type CashDay = { day: number; orders: number; members: number; advances: number };
export type Category = { category: string; amount: number };
export function activity(month: string, today: string, orders: MarginOrder[], cash: CashDay[]) {
  const elapsed = month < today.slice(0, 7) ? daysIn(month) : month > today.slice(0, 7) ? 0 : +today.slice(8);
  const days = Array.from({ length: daysIn(month) }, (_, index) => ({ day: index + 1, sales: 0, receipts: 0 }));
  let pending = 0,
    incomplete = 0,
    provisional = 0,
    direct = 0,
    membership = 0,
    received = 0,
    members = 0,
    advances = 0;
  let uncosted = 0,
    pendingRevenue = 0;
  const losses: {
    actual: { count: number; worst: number; number: number };
    estimated: { count: number; worst: number; number: number };
  } = {
    actual: { count: 0, worst: 0, number: 0 },
    estimated: { count: 0, worst: 0, number: 0 },
  };
  for (const o of orders) {
    const d = +o.date.slice(8);
    if (!o.date.startsWith(month + "-") || d > elapsed || !days[d - 1] || ["cancelled", "canceled"].includes(o.status))
      continue;
    if (o.status === "cancellation_requested") {
      pending++;
      continue;
    }
    if (o.issues.some((issue) => issue === "subscription" || issue === "pricing")) incomplete++;
    if (o.provisional) provisional++;
    const t = totals(o.lines);
    const basis = marginBasis(o);
    if (basis === "pending") {
      uncosted++;
      pendingRevenue += t.revenue;
    } else if (t.margin < 0) {
      const group = losses[basis];
      group.count++;
      if (t.margin < group.worst) {
        group.worst = t.margin;
        group.number = o.number;
      }
    }
    direct += t.direct;
    membership += t.membership;
    days[d - 1].sales = roundMoney(days[d - 1].sales + t.revenue);
  }
  for (const c of cash) {
    if (c.day > elapsed || !days[c.day - 1]) continue;
    received += c.orders;
    members += c.members;
    advances += c.advances;
    days[c.day - 1].receipts = roundMoney(c.orders + c.members + c.advances);
  }
  return {
    days,
    elapsed,
    uncosted,
    pendingRevenue: roundMoney(pendingRevenue),
    losses,
    pending,
    incomplete,
    provisional,
    direct: roundMoney(direct),
    membership: roundMoney(membership),
    orders: roundMoney(received),
    members: roundMoney(members),
    advances: roundMoney(advances),
    sales: roundMoney(direct + membership),
    receipts: roundMoney(received + members + advances),
  };
}
export type FinancialPlan = {
  site: number;
  month: string;
  today: string;
  canEdit: boolean;
  revision: number;
  settings: Settings;
  activity: ReturnType<typeof activity>;
  categories: Category[];
  energy?: { current: number; previous: number; days: number };
};
export function progress(p: FinancialPlan, basis: "sales" | "receipts") {
  const a = p.activity,
    s = p.settings,
    actual = a[basis],
    goal = s[basis];
  const open = [...s.open].sort((a, b) => a - b);
  const future = open.filter((d) => d > a.elapsed),
    remaining = future.length,
    used = open.length - remaining;
  const pace = used ? actual / used : null;
  const rest = goal === null ? null : Math.max(0, roundMoney(goal - actual));
  const expected = goal === null ? null : roundMoney((goal * used) / open.length);
  const daily = rest === null || !remaining ? null : Math.ceil(Math.round(rest * 100) / (100 * remaining));
  const projected = remaining === 0 ? actual : pace === null ? null : roundMoney(actual + pace * remaining);
  const upcoming =
    rest === null
      ? []
      : future.slice(0, 6).map((day, i) => {
          const cents = Math.round(rest * 100);
          return {
            day,
            amount: (Math.round((cents * (i + 1)) / remaining) - Math.round((cents * i) / remaining)) / 100,
          };
        });
  return { actual, goal, expected, pace, rest, daily, upcoming, projected, remaining, used };
}
export function breakEven(costs: NonNullable<Settings["costs"]>, sales: number) {
  const fixed = roundMoney(costs.fixed.reduce((a, b) => a + b, 0)),
    bps = 10000 - Math.round(costs.variable * 100);
  const limit = bps === 0 ? (fixed === 0 ? 0 : null) : Math.ceil((Math.round(fixed * 100) * 100) / bps);
  const variable = roundMoney((sales * costs.variable) / 100),
    contribution = roundMoney(sales - variable);
  return {
    fixed,
    limit,
    variable,
    contribution,
    coverage: fixed ? contribution / fixed : null,
    gap: roundMoney(fixed - contribution),
    need: limit === null ? null : Math.max(0, roundMoney(limit - sales)),
  };
}
export function classify(categories: Category[], rules: Settings["rules"]) {
  const byCategory = new Map(rules.map((r) => [r.category, r.kind]));
  const amounts = [0, 0, 0, 0, 0, 0],
    unclassified = [];
  for (const c of categories) {
    const k = byCategory.get(c.category);
    if (!k) {
      unclassified.push(c);
      continue;
    }
    const i = kinds.indexOf(k);
    amounts[i] = roundMoney(amounts[i] + c.amount);
  }
  return { fixed: amounts.slice(0, 4), variable: amounts[4], excluded: amounts[5], unclassified };
}

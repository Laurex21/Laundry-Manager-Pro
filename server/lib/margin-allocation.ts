import { Decimal } from "decimal.js";
import { expenseKeys, type ExpenseKey } from "@shared/production-margins";
import { allocateCycleCost, type Sheet } from "@shared/cycle-dosing";
import type { IntakeSnapshot } from "@shared/order-intake";
import type { MarginCycle, MarginIssue, MarginOrder } from "@shared/production-margins";

type Amount = string | number | null;
const d = (v?: Amount) => new Decimal(v ?? 0);
const positive = (v: Decimal) => Decimal.max(0, v);
const sum = (values: Decimal[]) => values.reduce((a, b) => a.plus(b), d());
const cents = (v: Decimal) => v.toDecimalPlaces(2);
const canceled = (status: string) => status === "cancelled" || status === "canceled";

// Allocate the rounded total, including the last cent, without rounding each ratio.
function split(total: Decimal, weights: Decimal[]) {
  let mass = sum(weights);
  if (mass.eq(0)) {
    weights = weights.map(() => d(1));
    mass = d(weights.length);
  }
  let previous = d(),
    running = d();
  return weights.map((w) => {
    running = running.plus(w);
    const cumulative = cents(cents(total).times(running).div(mass));
    const amount = cumulative.minus(previous);
    previous = cumulative;
    return amount.toNumber();
  });
}

export type Use = {
  id: number;
  subscription: number;
  orderId: number;
  at: number;
  name: string;
  status: string;
  orderStatus: string;
  kg: Amount;
  pieces: Amount;
  covered: Amount;
  kgLimit: Amount;
  pieceLimit: Amount;
  orderLimit: Amount;
  activation: Amount;
  expires: string;
};
export type Payment = { subscription: number; at: number; amount: string; status: string };
export type Share = {
  plan: string;
  status: string;
  amount: number;
  provisional: boolean;
  unknown: boolean;
  kgFraction?: number;
};
function group<T>(values: T[], key: (x: T) => number) {
  const map = new Map<number, T[]>();
  for (const v of values) {
    const id = key(v);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(v);
  }
  return map;
}

// Payment *creation* marks the reset of quotas. A backdated payment date does not
// retroactively move earlier laundry into the next period. Never count advance_available.
export function membershipShares(uses: Use[], payments: Payment[], today: string) {
  const shares = new Map<number, Share>();
  const paid = group(payments, (p) => p.subscription);
  for (const [sub, rows] of group(uses, (u) => u.subscription)) {
    const terms = rows[0];
    const periods: { at: number; budget: Decimal; uses: Use[] }[] = [];
    let initial = d(),
      renewal = d();
    for (const p of paid.get(sub) ?? []) {
      if (p.status === "partial" || p.status === "completed") {
        initial = initial.plus(p.amount);
        if (p.status === "completed" && !periods.length)
          periods.push({ at: p.at, budget: positive(initial.minus(terms.activation ?? 0)), uses: [] });
      }
      if (["renewal_partial", "advance_applied", "renewal_completed"].includes(p.status)) {
        renewal = renewal.plus(p.amount);
        if (p.status === "renewal_completed") {
          periods.push({ at: p.at, budget: positive(renewal), uses: [] });
          renewal = d();
        }
      }
    }
    for (const u of rows) {
      const voided = canceled(u.status) || canceled(u.orderStatus);
      const period = periods.findLast((p) => p.at <= u.at);
      const prior = shares.has(u.orderId);
      shares.set(u.orderId, {
        amount: 0,
        plan: u.name,
        status: u.status,
        unknown: !voided && (prior || !period || u.status === "pending"),
        provisional: false,
      });
      if (voided || prior || !period || u.status === "pending") continue;
      if (d(u.kg).lte(0) && d(u.pieces).lte(0) && d(u.covered).lte(0) && d(terms.orderLimit).lte(0)) continue;
      period.uses.push(u);
    }
    const kg = d(terms.kgLimit),
      pieces = d(terms.pieceLimit),
      orders = d(terms.orderLimit);
    const unlimited = kg.lte(0) && pieces.lte(0) && orders.lte(0);
    for (const period of periods) {
      // Dual quotas each represent half of one package. Never add kilograms to pieces.
      const weights = period.uses.map((u) => {
        const portions: Decimal[] = [];
        if (kg.gt(0)) portions.push(positive(d(u.kg)).div(kg));
        if (pieces.gt(0)) portions.push(positive(d(u.pieces)).div(pieces));
        if (portions.length) return sum(portions).div(portions.length);
        if (orders.gt(0)) return d(1).div(orders);
        return positive(d(u.covered));
      });
      const budget = unlimited ? period.budget : period.budget.times(Decimal.min(1, sum(weights)));
      const values = split(budget, weights);
      period.uses.forEach((u, i) => {
        const share = shares.get(u.orderId)!;
        share.amount = values[i];
        const mass = kg.gt(0) ? positive(d(u.kg)).div(kg) : d();
        const units = pieces.gt(0) ? positive(d(u.pieces)).div(pieces) : d();
        if (mass.plus(units).gt(0)) share.kgFraction = mass.div(mass.plus(units)).toNumber();
        share.provisional = unlimited && period === periods.at(-1) && u.expires >= today && u.status !== "expired";
      });
    }
  }
  return shares;
}

export type CycleRow = {
  id: number;
  stage: string;
  status: string;
  weight: string;
  orderId: number;
  kg: string;
  approved: boolean;
  sheet: Sheet | null;
  unpriced: boolean;
  finished: boolean;
};
export function cycleShares(rows: CycleRow[]) {
  const result = new Map<number, MarginCycle[]>();
  for (const [id, parts] of group(rows, (c) => c.id)) {
    const c = parts[0];
    const amounts =
      c.approved && c.sheet?.total != null
        ? allocateCycleCost(
            c.sheet.total,
            c.weight,
            parts.map((p) => ({ weight: p.kg, number: p.orderId, reference: "" })),
          )
        : null;
    const issue: MarginIssue | null =
      c.status !== "completed" || !c.finished
        ? "inProgress"
        : !c.approved
          ? "approval"
          : !amounts
            ? "weight"
            : !c.sheet?.costs
              ? "charges"
              : c.unpriced
                ? "price"
                : null;
    // Use the order's share, not the whole batch. Reconcile the final cent
    // against the amount allocated to this order, including cross-month batches.
    const fields = c.sheet?.costs;
    const keys = expenseKeys.filter((k) => k !== "other");
    const weights = keys.map((k) => positive(d(k === "products" ? c.sheet?.productCost : fields?.[k])));
    const known = c.sheet?.productCost != null && cents(sum(weights)).eq(cents(d(c.sheet?.total)));
    parts.forEach((p, i) => {
      const expenses: Partial<Record<ExpenseKey, number>> = {};
      if (!issue && amounts) {
        if (known) {
          const values = split(d(amounts[i]), weights);
          keys.forEach((key, j) => {
            expenses[key] = values[j];
          });
        } else expenses.other = amounts[i];
      }
      if (!result.has(p.orderId)) result.set(p.orderId, []);
      result
        .get(p.orderId)!
        .push({
          ...(!issue ? { expenses } : {}),
          id,
          stage: c.stage,
          kg: Number(p.kg),
          cost: amounts?.[i] ?? null,
          issue,
        });
    });
  }
  return result;
}
export type ItemRow = { serviceId: number; name: string; unit: string; quantity: string; price: string };
export type OrderRow = {
  id: number;
  number: number;
  reference: string | null;
  date: string;
  status: string;
  intake: Pick<IntakeSnapshot, "member" | "lines"> | null;
  total: string;
  transport: Amount;
  discount: Amount;
  items: ItemRow[];
};
export function orderMargin(o: OrderRow, cycles: MarginCycle[], share?: Share): MarginOrder {
  const voided = canceled(o.status);
  const issues = new Set<MarginIssue>();
  if (!cycles.length) issues.add("cycle");
  for (const cycle of cycles) if (cycle.issue) issues.add(cycle.issue);
  if (o.status === "cancellation_requested") issues.add("pending");
  if (!voided && (share?.unknown || (o.intake?.member && !share))) issues.add("subscription");
  // The legacy subscription endpoint replaced total_amount with the service extra alone.
  const net = share && !o.intake?.member ? d(o.total) : d(o.total).minus(o.transport ?? 0);
  if (!voided && net.lt(0)) issues.add("pricing");
  const direct = voided ? d() : positive(net);
  const membership = voided ? d() : d(share?.amount);
  // Older intake records can contain only quantities and express flags.
  // Fall back to billed items rather than treating absent fields as free services.
  const snapshot = o.intake?.lines;
  const saved =
    Array.isArray(snapshot) &&
    snapshot.every(
      (l) =>
        l &&
        Number.isInteger(l.serviceId) &&
        typeof l.name === "string" &&
        typeof l.unit === "string" &&
        [l.quantity, l.price, l.total, l.due, l.covered].every((v) => /^[0-9]+(?:[.][0-9]+)?$/.test(String(v))),
    )
      ? snapshot
      : undefined;
  const legacy = !saved?.length || (!!share && !o.intake?.member);
  const items: (ItemRow & { covered: Amount; total: string; due: string })[] = !saved?.length
    ? o.items.map((l) => ({
        ...l,
        covered: 0,
        total: d(l.quantity).times(l.price).toFixed(),
        due: d(l.quantity).times(l.price).toFixed(),
      }))
    : saved.slice();
  if (!items.length) {
    issues.add("pricing");
    items.push({ serviceId: 0, name: "—", unit: "", quantity: "0", covered: 0, due: "0", total: "0", price: "0" });
  }
  const gross = items.map((l) => positive(d(l.total)));
  const due = items.map((l) => positive(d(l.due)));
  // Discounted extra charges are already in the recorded order total. Transport
  // and the face value of the subscription benefit are never additional sales.
  const payable = split(direct, due);
  let covered = items.map((l) => positive(d(l.covered)).times(l.price));
  if (sum(covered).eq(0)) covered = items.map((l) => positive(d(l.total).minus(l.due)));
  if (sum(covered).eq(0)) covered = gross;
  // For metered plans a kilo earns the same share on each eligible kg line.
  // Unbilled garment inventories do not generate service lines.
  if (share?.kgFraction != null) {
    const masses = items.map((l) => (l.unit === "kg" ? positive(d(l.covered)) : d()));
    const units = items.map((l) => (l.unit !== "kg" ? positive(d(l.covered)) : d()));
    const mass = sum(masses),
      count = sum(units);
    if (mass.gt(0) && count.gt(0))
      covered = items.map((_, i) =>
        masses[i]
          .div(mass)
          .times(share.kgFraction!)
          .plus(units[i].div(count).times(d(1).minus(share.kgFraction!))),
      );
    else if (mass.gt(0)) covered = masses;
    else if (count.gt(0)) covered = units;
  }
  const included = split(membership, covered);
  const mixedBasis = new Set(items.map((l) => l.unit)).size > 1;
  const weights = mixedBasis ? gross : items.map((l) => positive(d(l.quantity)));
  const cost =
    cycles.length && cycles.every((c) => c.cost != null) ? split(sum(cycles.map((c) => d(c.cost))), weights) : null;
  return {
    id: o.id,
    number: o.number,
    reference: o.reference,
    status: o.status,
    date: o.date,
    plan: share?.plan ?? null,
    planStatus: share?.status ?? null,
    provisional: share?.provisional ?? false,
    legacy,
    mixedBasis,
    transport: Number(o.transport),
    discount: Number(o.discount),
    issues: [...issues],
    cycles,
    lines: items.map((l, i) => ({
      serviceId: l.serviceId,
      name: l.name,
      unit: l.unit,
      quantity: Number(l.quantity),
      covered: Number(l.covered),
      direct: payable[i],
      membership: included[i],
      cost: cost?.[i] ?? null,
    })),
  };
}

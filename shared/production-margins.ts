export type MarginIssue =
  | "cycle"
  | "estimate"
  | "inProgress"
  | "approval"
  | "charges"
  | "weight"
  | "price"
  | "subscription"
  | "pricing"
  | "pending";
export type MarginCycle = {
  expenses?: Partial<Record<ExpenseKey, number>>;
  id: number;
  stage: string;
  kg: number;
  cost: number | null;
  issue: MarginIssue | null;
};
export type MarginLine = {
  serviceId: number;
  name: string;
  unit: string;
  quantity: number;
  covered: number;
  estimate?: { unitCost: number; source: "manual" | "average"; samples: number };
  direct: number;
  membership: number;
  cost: number | null;
};
export type MarginOrder = {
  id: number;
  number: number;
  reference: string | null;
  date: string;
  status: string;
  plan: string | null;
  planStatus: string | null;
  provisional: boolean;
  mixedBasis: boolean;
  legacy: boolean;
  transport: number;
  discount: number;
  issues: MarginIssue[];
  cycles: MarginCycle[];
  lines: MarginLine[];
};
export type MarginBasis = "actual" | "estimated" | "pending";
export type EstimateRate = {
  serviceId: number;
  unit: string;
  name: string;
  count: number;
  samples: number;
  average: number | null;
  manual: number | null;
  revision: number;
};
export type MarginReport = {
  month: string;
  currentMonth: string;
  site: number;
  orders: MarginOrder[];
  rates: EstimateRate[];
  canEdit: boolean;
};
export function marginBasis(order: MarginOrder): MarginBasis {
  if (order.issues.length || !order.lines.length || order.lines.some((l) => l.cost == null)) return "pending";
  if (order.provisional || order.lines.some((l) => l.estimate)) return "estimated";
  return order.cycles.length && order.cycles.every((c) => !c.issue && c.cost != null) ? "actual" : "pending";
}
export type Totals = {
  direct: number;
  membership: number;
  cost: number;
  revenue: number;
  margin: number;
  rate: number | null;
};

export function totals(lines: MarginLine[]): Totals {
  let cost = 0,
    direct = 0,
    membership = 0;
  for (const l of lines) {
    cost += Math.round((l.cost ?? 0) * 100);
    direct += Math.round(l.direct * 100);
    membership += Math.round(l.membership * 100);
  }
  const revenue = direct + membership,
    margin = revenue - cost;
  return {
    direct: direct / 100,
    membership: membership / 100,
    revenue: revenue / 100,
    cost: cost / 100,
    margin: margin / 100,
    rate: revenue > 0 ? (margin / revenue) * 100 : null,
  };
}

export function serviceKey(line: Pick<MarginLine, "serviceId" | "unit">) {
  return line.serviceId + "-" + line.unit;
}
// One financial result per basis. Never sum simulated costs into validated ones.
export function serviceResults(orders: MarginOrder[]) {
  const groups = new Map<
    string,
    {
      key: string;
      basis: MarginBasis;
      name: string;
      unit: string;
      lines: MarginLine[];
      count: number;
      pending: number;
      pendingOrders: MarginOrder[];
    }
  >();
  for (const order of orders) {
    const seen = new Set<string>();
    const basis = marginBasis(order);
    for (const line of order.lines) {
      const key = serviceKey(line);
      const id = key + ":" + basis;
      const group = groups.get(id) ?? {
        basis,
        key,
        name: line.name,
        unit: line.unit,
        lines: [],
        count: 0,
        pending: 0,
        pendingOrders: [] as MarginOrder[],
      };
      if (!seen.has(key)) {
        group.count++;
        if (basis === "pending") group.pendingOrders.push(order);
      }
      group.lines.push(line);
      if (basis === "pending") group.pending += Math.round(line.direct * 100) + Math.round(line.membership * 100);
      seen.add(key);
      groups.set(id, group);
    }
  }
  return Array.from(groups, ([id, g]) => ({
    id,
    key: g.key,
    basis: g.basis,
    name: g.name,
    unit: g.unit,
    count: g.count,
    missing: g.basis === "pending" ? g.count : 0,
    pendingRevenue: g.pending / 100,
    pendingOrders: g.pendingOrders,
    quantity: g.lines.reduce((a, l) => a + l.quantity, 0),
    result: g.basis === "pending" ? null : totals(g.lines),
  }));
}

export type MarginStep = {
  kind: MarginIssue | "cancelled";
  order: MarginOrder;
  rate?: EstimateRate;
  cycleId?: number;
};

// A rate can unblock multiple orders. A mixed order needs all its services,
// including those other than the one selected in the report.
export function marginSteps(orders: MarginOrder[], rates: Map<string, EstimateRate>) {
  const steps = new Map<string, MarginStep>();
  for (const order of orders) {
    if (marginBasis(order) !== "pending") continue;
    for (const kind of order.issues) {
      if (kind === "estimate") {
        let found = false;
        for (const line of order.lines) {
          const key = serviceKey(line);
          const rate = rates.get(key);
          if (!rate || (rate.manual ?? rate.average ?? 0) > 0) continue;
          steps.set("rate-" + key, { kind, order, rate });
          found = true;
        }
        if (found) continue;
      }
      if (kind === "cycle") {
        if (order.issues.some((issue) => ["pending", "pricing", "subscription"].includes(issue))) continue;
        if (["cancelled", "canceled"].includes(order.status)) {
          steps.set("cancelled", { kind: "cancelled", order });
          continue;
        }
      }
      const cycles = order.cycles.filter((c) => c.issue === kind);
      if (cycles.length) {
        for (const cycle of cycles) steps.set(kind + "-" + cycle.id, { kind, order, cycleId: cycle.id });
      } else {
        steps.set(kind + "-" + order.id, { kind, order });
      }
    }
  }
  return [...steps.values()].sort((a, b) => Number(a.kind === "cancelled") - Number(b.kind === "cancelled"));
}

export const expenseKeys = ["products", "labor", "water", "power", "packaging", "overhead", "other"] as const;
export type ExpenseKey = (typeof expenseKeys)[number];
export type MarginPoint = { month: string; actual: number | null; estimated: number | null };
export type BranchMargin = { id: number; name: string; count: number; value: Totals | null };
export type MarginContext = { site: number; month: string; history: MarginPoint[]; branches: BranchMargin[] };
export function marginPoint(month: string, orders: MarginOrder[]): MarginPoint {
  const value = (basis: MarginBasis) => {
    const selected = orders.filter((o) => marginBasis(o) === basis);
    return selected.length ? totals(selected.flatMap((o) => o.lines)).margin : null;
  };
  return { month, actual: value("actual"), estimated: value("estimated") };
}

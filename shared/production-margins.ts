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
export type MarginCycle = { id: number; stage: string; kg: number; cost: number | null; issue: MarginIssue | null };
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
    { key: string; basis: MarginBasis; name: string; unit: string; lines: MarginLine[]; count: number; pending: number }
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
      };
      if (!seen.has(key)) group.count++;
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
    quantity: g.lines.reduce((a, l) => a + l.quantity, 0),
    result: g.basis === "pending" ? null : totals(g.lines),
  }));
}

export type MarginIssue =
  | "cycle"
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
export type MarginReport = { month: string; currentMonth: string; site: number; orders: MarginOrder[] };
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

export function serviceKey(line: MarginLine) {
  return line.serviceId + "-" + line.unit;
}
export function serviceResults(orders: MarginOrder[]) {
  const groups = new Map<
    string,
    { name: string; unit: string; lines: MarginLine[]; count: number; missing: number; pending: number }
  >();
  for (const order of orders) {
    const seen = new Set<string>();
    for (const line of order.lines) {
      const key = serviceKey(line);
      const group = groups.get(key) ?? {
        name: line.name,
        unit: line.unit,
        lines: [],
        count: 0,
        missing: 0,
        pending: 0,
      };
      if (!seen.has(key)) {
        group.count++;
        if (order.issues.length) group.missing++;
      }
      if (!order.issues.length) group.lines.push(line);
      else group.pending += Math.round((line.direct + line.membership) * 100);
      seen.add(key);
      groups.set(key, group);
    }
  }
  return Array.from(groups, ([key, g]) => ({
    key,
    name: g.name,
    unit: g.unit,
    count: g.count,
    missing: g.missing,
    pendingRevenue: g.pending / 100,
    quantity: g.lines.reduce((a, l) => a + l.quantity, 0),
    result: g.lines.length ? totals(g.lines) : null,
  }));
}

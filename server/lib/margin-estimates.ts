import { Decimal } from "decimal.js";
import { marginBasis, serviceKey, type EstimateRate, type MarginOrder } from "@shared/production-margins";

export type SavedCost = { serviceId: number; unit: string; revision: number; manual: number | null };
const eligibleLines = (o: MarginOrder) =>
  o.lines.length > 0 &&
  o.lines.every(
    (line) =>
      line.serviceId > 0 &&
      (line.unit === "kg" || line.unit === "piece") &&
      Number.isFinite(line.quantity) &&
      line.quantity > 0,
  );
const excluded = (o: MarginOrder) => ["cancelled", "canceled", "cancellation_requested"].includes(o.status);

// Input is the unfiltered month of one site. Never learn from an estimate, a mixed
// order or a different site. A wash and a dry count once with their combined cost.
export function estimateMonth(orders: MarginOrder[], saved: SavedCost[], today: string) {
  const manual = new Map(saved.map((r) => [serviceKey(r), r]));
  const averages = new Map<string, { cost: Decimal; qty: Decimal; samples: number }>();
  for (const o of orders) {
    if (excluded(o) || marginBasis(o) !== "actual" || !eligibleLines(o)) continue;
    const key = serviceKey(o.lines[0]);
    if (o.lines.some((line) => serviceKey(line) !== key)) continue;
    const row = averages.get(key) ?? { cost: new Decimal(0), qty: new Decimal(0), samples: 0 };
    for (const l of o.lines) {
      row.cost = row.cost.plus(l.cost!);
      row.qty = row.qty.plus(l.quantity);
    }
    row.samples++;
    averages.set(key, row);
  }
  const rates = new Map<string, EstimateRate>();
  const results = orders.map((o) => {
    if (
      excluded(o) ||
      o.cycles.length ||
      o.issues.length !== 1 ||
      o.issues[0] !== "cycle" ||
      !eligibleLines(o) ||
      o.date > today ||
      (o.date === today && !["ready", "delivered"].includes(o.status))
    )
      return o;
    const seen = new Set<string>();
    const lines = o.lines.map((line) => {
      const key = serviceKey(line),
        ref = averages.get(key),
        entry = manual.get(key);
      const rate = rates.get(key) ?? {
        name: line.name,
        serviceId: line.serviceId,
        unit: line.unit,
        count: 0,
        average: ref?.cost.div(ref.qty).toDecimalPlaces(6).toNumber() ?? null,
        samples: ref?.samples ?? 0,
        manual: entry?.manual ?? null,
        revision: entry?.revision ?? 0,
      };
      if (!seen.has(key)) rate.count++;
      seen.add(key);
      rates.set(key, rate);
      const unitCost = rate.manual ?? rate.average;
      if (!unitCost || unitCost <= 0) return line;
      const source = rate.manual != null ? ("manual" as const) : ("average" as const);
      return {
        ...line,
        cost: new Decimal(line.quantity).times(unitCost).toDecimalPlaces(2).toNumber(),
        estimate: { unitCost, source, samples: source === "average" ? rate.samples : 0 },
      };
    });
    // Keep the whole order out of totals until every line can be costed.
    if (lines.some((l) => l.cost == null)) return { ...o, issues: ["estimate" as const] };
    return { ...o, lines, issues: [] };
  });
  return { orders: results, rates: Array.from(rates.values()) };
}

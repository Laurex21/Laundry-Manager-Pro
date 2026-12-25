import { Decimal } from "decimal.js";

export const units = ["ml", "l", "g", "kg", "piece"] as const;
export type Unit = (typeof units)[number];

export function compatibleUnits(unit: Unit): Unit[] {
  switch (unit) {
    case "l": return ["l", "ml"];
    case "ml": return ["ml", "l"];
    case "kg": return ["kg", "g"];
    case "g": return ["g", "kg"];
    case "piece": return ["piece"];
  }
}

const factors = { l: 1000, ml: 1, kg: 1000, g: 1, piece: 1 };
const max = "99999999.999999";

// Both the entered amount and the normalized movement must fit NUMERIC(14,6).
// Never round away a dose, or accept a partial piece.
export function convertStockQuantity(value: number, from: Unit, to: Unit): number | null {
  if (!Number.isFinite(value) || !compatibleUnits(to)?.includes(from)) return null;
  const entered = new Decimal(value);
  if (entered.abs().gt(max) || entered.dp() > 6 || (to === "piece" && !entered.isInteger())) return null;
  const normalized = entered.times(factors[from]).div(factors[to]);
  return normalized.dp() > 6 || normalized.abs().gt(max) ? null : normalized.toNumber();
}

export function stockBalance(current: string, delta: number) {
  return new Decimal(current).plus(delta).toNumber();
}

export function quantityStep(from: Unit, to: Unit) {
  if (from === "piece") return 1;
  return factors[from] < factors[to] ? 0.001 : 0.000001;
}

export function movementValue(quantity: number, cost: string) {
  return new Decimal(quantity).abs().times(cost).toNumber();
}

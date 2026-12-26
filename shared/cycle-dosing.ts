import { z } from "zod";
import { Decimal } from "decimal.js";
import { compatibleUnits, convertStockQuantity, units, quantityStep, type Unit } from "./inventory-units";

const id = z.number().int().positive().max(2147483647);
const revision = z.number().int().nonnegative();
const dose = z
  .object({
    productId: id,
    unit: z.enum(units),
    amount: z.number().nonnegative().max(99999999.999999).multipleOf(0.000001),
  })
  .strict();
const lines = z
  .array(dose)
  .max(80)
  .refine((a) => new Set(a.map((l) => l.productId)).size === a.length);
const expense = z.number().nonnegative().max(99999999.99).multipleOf(0.01);
const costs = z
  .object({ water: expense, power: expense, labor: expense, packaging: expense, overhead: expense })
  .strict();
const base = { cycleId: id, revision, recipeRevision: revision };
export const doseAction = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("recipe"), lines }).strict(),
  z.object({ ...base, kind: z.literal("charges"), costs }).strict(),
  z.object({ ...base, kind: z.literal("submit"), lines, stockVersion: z.string().max(160) }).strict(),
  z
    .object({
      ...base,
      kind: z.literal("approve"),
      lines,
      stockVersion: z.string().max(160),
      expectedCost: z.string().max(64),
    })
    .strict(),
]);
export type DoseAction = z.infer<typeof doseAction>;
export type Dose = z.infer<typeof dose>;
export type Charges = z.infer<typeof costs>;
export const costKeys = ["water", "power", "labor", "packaging", "overhead"] as const;
export type DosingRights = { finance: boolean; owner: boolean; submit: boolean; approve: boolean };
export type Ingredient = { id: number; name: string; unit: Unit; available: string; price?: string; active: boolean };
export type Consumed = {
  productId: number;
  name: string;
  quantity: string;
  unit: Unit;
  cost?: string;
  unknown: boolean;
};
export type CycleItem = {
  id: number;
  machineId: number;
  machine: string;
  stage: string;
  status: string;
  weight: string;
  date: string;
  approved: boolean;
  submitted: boolean;
};
export type Sheet = {
  lines: Dose[] | null;
  costs?: Charges;
  planned?: Dose[];
  total?: string;
  productCost?: string;
  recipeRevision?: number;
};
export type CycleDetails = {
  cycle: CycleItem;
  revision: number;
  stockVersion: string;
  recipeRevision: number;
  recipe: Dose[];
  sheet: Sheet;
  existing: Consumed[];
  orders: { number: number; weight: string; reference: string }[];
  events: { kind: string; name: string; at: string }[];
};
export type DoseBoard = {
  rights: DosingRights;
  cycles: CycleItem[];
  products: Ingredient[];
  detail: CycleDetails | null;
  more: boolean;
};

export function fromRecipe(recipe: Dose[], weight: string, products: Ingredient[]) {
  return recipe.map((l) => {
    const product = products.find((p) => p.id === l.productId);
    const step = quantityStep(l.unit, product?.unit || l.unit);
    const n = new Decimal(l.amount).times(weight);
    return { ...l, amount: l.unit === "piece" ? n.ceil().toNumber() : n.toNearest(step).toNumber() };
  });
}
export function amountIn(l: Dose, unit: Unit) {
  return convertStockQuantity(l.amount, l.unit, unit);
}
// A reading is a cumulative total for this cycle, not another stock withdrawal.
export function reviewDoses(lines: Dose[], products: Ingredient[], existing: Consumed[]) {
  let cost = existing.reduce((a, x) => a.plus(x.cost || 0), new Decimal(0));
  let valid = !existing.some((x) => x.unknown);
  const rows = lines.map((l) => {
    const product = products.find((p) => p.id === l.productId);
    const previous = existing.find((x) => x.productId === l.productId);
    const normalized = product && amountIn(l, product.unit);
    const delta = new Decimal(normalized ?? 0).minus(previous?.quantity || 0);
    const problem =
      !product || normalized == null || !compatibleUnits(product.unit)?.includes(l.unit)
        ? "unit"
        : delta.lt(0)
          ? "previous"
          : delta.gt(0) && !product.active
            ? "inactive"
            : delta.gt(product.available)
              ? "stock"
              : null;
    if (problem) valid = false;
    const extraCost = delta.times(product?.price || 0);
    cost = cost.plus(extraCost);
    return {
      line: l,
      product,
      previous,
      problem,
      delta: delta.toNumber(),
      remaining: new Decimal(product?.available || 0).minus(delta).toNumber(),
      extraCost: extraCost.toNumber(),
    };
  });
  return { rows, valid, cost: cost.toFixed() };
}
export function fullCost(products: string, charges?: Charges) {
  return costKeys.reduce((s, k) => s.plus(charges?.[k] || 0), new Decimal(products)).toFixed();
}

// Round cumulative shares so the amounts displayed always add up to the displayed cycle cost.
export function allocateCycleCost(total: string, weight: string, orders: CycleDetails["orders"]) {
  const mass = new Decimal(weight);
  if (
    !mass.isPositive() ||
    mass.isZero() ||
    orders.some((o) => !(Number(o.weight) > 0)) ||
    !orders.reduce((s, o) => s.plus(o.weight), new Decimal(0)).eq(mass)
  )
    return null;
  let cumulative = new Decimal(0),
    allocated = new Decimal(0);
  const value = new Decimal(total).toDecimalPlaces(2);
  return orders.map((o) => {
    cumulative = cumulative.plus(o.weight);
    const next = value.times(cumulative).div(mass).toDecimalPlaces(2);
    const amount = next.minus(allocated);
    allocated = next;
    return amount.toNumber();
  });
}

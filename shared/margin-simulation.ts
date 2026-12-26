import { Decimal } from "decimal.js";
import { linePrice } from "./order-intake";

export type TrialLine = {
  key: string;
  name: string;
  unit: string;
  quantity: string;
  price: string;
  cost: string;
  minimum: string;
};
export type Trial = {
  line: TrialLine;
  extra?: TrialLine;
  discount: string;
  surcharge: string;
  charges: string;
  member: boolean;
};
export function numeric(text: string, max = 9999999999.999999) {
  const value = text.trim().replace(",", ".");
  return /^\d{1,10}(?:\.\d{1,6})?$/.test(value) && Number(value) <= max ? new Decimal(value) : null;
}
function readLine(line: TrialLine, fee: Decimal, covered = false) {
  const price = numeric(line.price),
    qty = numeric(line.quantity, 1000000),
    cost = numeric(line.cost);
  const min = covered || line.unit !== "kg" ? new Decimal(0) : numeric(line.minimum);
  if (!qty?.gt(0) || (!qty.isInteger() && line.unit !== "kg") || !price || !cost || !min) return null;
  const item = linePrice({
    quantity: qty.toString(),
    express: fee.gt(0),
    service: {
      id: 0,
      name: line.name,
      unit: line.unit,
      price: price.toString(),
      minimumCharge: min.toString(),
      expressAvailable: true,
      expressSurcharge: fee.toString(),
    },
  });
  return {
    qty,
    min,
    base: new Decimal(item.base),
    total: new Decimal(item.total),
    fee: Number(item.fee),
    minimumApplied: item.minimumApplied,
    cost: qty.mul(cost),
  };
}
export function priceForGoal(cost: Decimal, goal: Decimal, digits: number) {
  return cost
    .div(new Decimal(1).sub(goal.div(100)))
    .toDecimalPlaces(digits, Decimal.ROUND_UP)
    .toNumber();
}
export function simulate(trial: Trial, target: string, digits: number) {
  const zero = new Decimal(0);
  const goal = numeric(target, 95),
    charges = numeric(trial.charges),
    fee = trial.member ? zero : numeric(trial.surcharge, 999.99),
    discount = trial.member ? zero : numeric(trial.discount, 100);
  if (!goal || !charges || !fee || !discount) return null;
  const line = readLine(trial.line, fee, trial.member);
  const extra = trial.extra ? readLine(trial.extra, zero) : null;
  if (!line || (trial.extra && !extra)) return null;
  const other = extra?.total ?? zero;
  const gross = line.total.add(other);
  const deduction = gross.mul(discount).div(100).toDecimalPlaces(6);
  const revenue = gross.sub(deduction);
  const cost = line.cost.add(charges).add(extra?.cost ?? zero);
  const margin = revenue.sub(cost);
  // The discount applies to the entire basket. Only the main line carries express.
  function required(percent: Decimal) {
    const retained = new Decimal(1).sub(discount!.div(100));
    if (retained.isZero()) return null;
    const needed = cost
      .div(new Decimal(1).sub(percent.div(100)))
      .div(retained)
      .sub(other)
      .div(fee!.div(100).add(1));
    if (needed.lte(line!.min)) return 0;
    return needed.div(line!.qty).toDecimalPlaces(digits, Decimal.ROUND_CEIL).toNumber();
  }
  return {
    base: line.base.toNumber(),
    fee: line.fee,
    minimumApplied: line.minimumApplied,
    other: other.toNumber(),
    deduction: deduction.toNumber(),
    charges: charges.toNumber(),
    production: cost.sub(charges).toNumber(),
    cost: cost.toNumber(),
    revenue: revenue.toNumber(),
    margin: margin.toNumber(),
    rate: revenue.gt(0) ? margin.mul(100).div(revenue).toNumber() : null,
    threshold: required(zero),
    suggested: required(goal),
  };
}

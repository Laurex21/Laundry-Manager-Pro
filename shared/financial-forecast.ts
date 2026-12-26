import { breakEven, classify, progress, roundMoney, type FinancialPlan } from "./financial-plan";
import type { TreasuryReport } from "./site-treasury";

export type Scenario = {
  variation: number;
  collection: number;
  daily: number | null;
  balance: number | null;
  fixedDue: number | null;
  recoveries: number;
  loans: number;
  equipment: number;
};

export function currentBalance(report: TreasuryReport | null | undefined, currency: string) {
  if (!report || report.currency !== currency || report.unallocated.count !== 0 || !report.balance.trim()) return null;
  const amount = Number(report.balance);
  return Number.isFinite(amount) ? roundMoney(amount) : null;
}

// Only subtract expenses explicitly classified into the corresponding fixed budget.
export function remainingFixed(p: FinancialPlan) {
  if (!p.settings.costs) return null;
  const { fixed } = classify(p.categories, p.settings.rules);
  return roundMoney(p.settings.costs.fixed.reduce((sum, amount, i) => sum + Math.max(0, amount - fixed[i]), 0));
}

export function forecast(p: FinancialPlan, s: Scenario) {
  const { actual, remaining } = progress(p, "sales");
  const closed = p.month < p.today.slice(0, 7);
  if (p.activity.incomplete || (remaining && s.daily === null)) return null;
  const daily = remaining ? (s.daily ?? 0) * (1 + s.variation / 100) : 0;
  const future = roundMoney(daily * remaining);
  const sales = roundMoney(actual + future);
  const payments = roundMoney((future * s.collection) / 100);
  const receipts = roundMoney(p.activity.receipts + payments + (closed ? 0 : s.recoveries));
  const costs = p.settings.costs;
  const result = costs ? breakEven(costs, sales) : null;
  // Cash starts at the current balance. Only upcoming payments change it.
  const variableDue = costs ? roundMoney((future * costs.variable) / 100) : null;
  const cash =
    closed || s.balance === null || s.fixedDue === null || variableDue === null
      ? null
      : roundMoney(s.balance + payments + s.recoveries - s.fixedDue - variableDue - s.loans - s.equipment);
  const dailyTarget =
    remaining && result?.limit != null && p.settings.sales !== null
      ? Math.max(
          0,
          Math.ceil(Math.round((Math.max(result.limit, p.settings.sales) - actual) * 100) / (100 * remaining)),
        )
      : null;
  const gap = (target: number | null, total: number) => (target === null ? null : roundMoney(total - target));
  return {
    dailyTarget,
    daily,
    future,
    sales,
    receipts,
    payments,
    variableDue,
    cash,
    profit: result ? roundMoney(result.contribution - result.fixed) : null,
    fixed: result?.fixed ?? null,
    variable: result?.variable ?? null,
    limit: result?.limit ?? null,
    salesGap: gap(p.settings.sales, sales),
    receiptsGap: gap(p.settings.receipts, receipts),
    thresholdGap: gap(result?.limit ?? null, sales),
  };
}

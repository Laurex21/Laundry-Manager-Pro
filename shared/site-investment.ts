import { z } from "zod";

export const investmentCategories = ["equipment", "premises", "stock", "training", "marketing", "other"] as const;

const date = z.iso.date().refine(value => value >= "1900-01-01");

export const investmentProjectInput = z.strictObject({ startedOn: date });

export const investmentCostInput = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.literal("manual"),
    category: z.enum(investmentCategories),
    label: z.string().trim().min(1).max(160),
    documentReference: z.string().trim().max(180).optional(),
    paidOn: date,
    amount: z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/).refine(value => Number(value) > 0),
  }),
  z.strictObject({
    source: z.literal("expense"),
    category: z.enum(investmentCategories),
    label: z.string().trim().min(1).max(160),
    documentReference: z.string().trim().max(180).optional(),
    expenseId: z.number().int().positive().max(2147483647),
  }),
]);

export type InvestmentCostInput = z.infer<typeof investmentCostInput>;
export type InvestmentCategory = typeof investmentCategories[number];

export type InvestmentCost = {
  id: string;
  category: InvestmentCategory;
  label: string;
  documentReference: string | null;
  paidOn: string;
  amount: string;
  expenseId: number | null;
};

export type InvestmentMonth = {
  month: string;
  receipts: number;
  expenses: number;
  net: number;
  balance: number;
  partial: boolean;
  hasData: boolean;
};

export type InvestmentReport = {
  startedOn: string;
  timeZone: string;
  today: string;
  costs: InvestmentCost[];
  months: InvestmentMonth[];
  invested: number;
  recovered: number;
  remaining: number;
  recoveryPercent: number;
  recoveredMonth: string | null;
  projection: { monthlyAverage: number; monthsLeft: number } | null;
};

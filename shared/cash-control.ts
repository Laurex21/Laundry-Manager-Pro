import { treasuryAmountInput } from "./site-treasury";
import Decimal from "decimal.js";
import { z } from "zod";
import type { TreasuryAccount, TreasuryMovementKind, TreasurySource } from "./site-treasury";

export const denominations = [10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5, 2, 1];
export const cashStatuses = ["open", "pending", "returned", "approved", "anomaly", "resolved"] as const;
export type CashStatus = (typeof cashStatuses)[number];
export const cashDay = z.iso.date().refine((d) => /^20/.test(d));
export const amount = treasuryAmountInput;
const base = { day: cashDay, revision: z.number().int().min(0), stamp: z.string().length(64) };
const note = z.string().trim().max(600);
export const cashAction = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("open") }),
  z.strictObject({
    ...base,
    action: z.literal("submit"),
    cash: amount,
    mobile: amount,
    bills: z.array(z.number().int().min(0).max(999999)).length(denominations.length).optional(),
    reference: z.string().trim().max(100),
    note,
    confirmed: z.literal(true),
  }),
  z.strictObject({ ...base, action: z.literal("return"), note: note.min(3) }),
  z.strictObject({ ...base, action: z.literal("approve"), note, confirmed: z.literal(true) }),
  z.strictObject({ ...base, action: z.literal("resolve"), note: note.min(4), confirmed: z.literal(true) }),
]);
export type CashAction = z.infer<typeof cashAction>;
export type CashTotals = { opening: string; incoming: string; outgoing: string; expected: string };
export type CashMovement = {
  kind: TreasuryMovementKind;
  source: TreasurySource | null;
  debit: TreasuryAccount | null;
  credit: TreasuryAccount | null;
  amount: string;
  count: number;
};
export type CashSnapshot = {
  cash: CashTotals;
  mobile: CashTotals;
  movements: CashMovement[];
  unallocated: number;
  cancelled: number;
  stamp: string;
  currency: string;
  zone: string;
};
export type CashCount = {
  cash: string;
  mobile: string;
  reference: string;
  bills?: number[];
  cashGap: string;
  mobileGap: string;
};
export type CashSummary = {
  day: string;
  revision: number;
  status: CashStatus;
  counter: string;
  mine: boolean;
  cashGap: string | null;
  mobileGap: string | null;
  cash: string | null;
  mobile: string | null;
  currency: string;
};
export type CashEvent = CashSummary & {
  actor: string;
  at: string;
  note: string;
  action: CashAction["action"];
  counted: CashCount | null;
  snapshot: CashSnapshot;
};
export type CashView = {
  today: string;
  day: string;
  first: string;
  supervisor: boolean;
  owner: boolean;
  write: boolean;
  busy: boolean;
  live: CashSnapshot;
  events: CashEvent[];
};
export const billTotal = (bills: number[]) => bills.reduce((sum, qty, i) => sum + qty * denominations[i], 0);
const Exact = Decimal.clone({ precision: 40 });
export const difference = (count: string, expected: string) => new Exact(count).minus(expected).toFixed();
export const hasGap = (value: { cashGap: string | null; mobileGap: string | null }) =>
  !!(Number(value.cashGap) || Number(value.mobileGap));
export const needsMobile = (snapshot: CashSnapshot) =>
  Object.values(snapshot.mobile).some((v) => Number(v) !== 0);

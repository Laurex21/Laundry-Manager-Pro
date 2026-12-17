import { z } from "zod";

export const treasuryAccounts = ["cash", "bank", "mobile"] as const;
export const treasurySources = ["order_payment", "membership_payment", "overpayment", "expense"] as const;
export const treasuryMovementKinds = ["receipt", "expense", "contribution", "transfer", "loan_receipt", "loan_repayment"] as const;
export const treasuryAccountInput = z.enum(treasuryAccounts);
export type TreasuryAccount = typeof treasuryAccounts[number];
export type TreasurySource = typeof treasurySources[number];
export type TreasuryMovementKind = typeof treasuryMovementKinds[number];

export const treasuryHistoryQuery = z.strictObject({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  filter: z.enum(["all", "unallocated"]).default("all"),
  month: z.string().regex(/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/).optional(),
  account: treasuryAccountInput.optional(),
  kind: z.enum(treasuryMovementKinds).optional(),
});
export type TreasuryHistoryQuery = z.infer<typeof treasuryHistoryQuery>;

export const treasuryAmountInput = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
export const treasuryMovementAmountInput = treasuryAmountInput.refine(value => Number(value) > 0);
export const treasuryInstantInput = z.iso.datetime({ offset: true }).refine(value => {
  const time = Date.parse(value);
  return Number.isFinite(time) && time >= Date.UTC(1900, 0, 1);
});
export const treasuryReferenceInput = z.string().trim().max(160).default("");

export const treasuryOpeningInput = z.strictObject({
  openedAt: treasuryInstantInput,
  currency: z.string().regex(/^[A-Z]{3}$/),
  cash: treasuryAmountInput,
  bank: z.string().regex(/^-?\d{1,12}(?:\.\d{1,6})?$/),
  mobile: treasuryAmountInput,
});

const movementFields = {
  credit: treasuryAccountInput,
  amount: treasuryMovementAmountInput,
  occurredAt: treasuryInstantInput,
  reference: treasuryReferenceInput,
};

export const treasuryMovementInput = z.discriminatedUnion("kind", [
  z.strictObject({kind: z.literal("contribution"), ...movementFields}),
  z.strictObject({kind: z.literal("transfer"), debit: treasuryAccountInput, ...movementFields}),
]).refine(value => value.kind !== "transfer" || value.debit !== value.credit);

export const treasuryAllocationInput = z.strictObject({
  source: z.enum(treasurySources),
  sourceId: z.number().int().positive().max(2147483647),
  account: treasuryAccountInput,
});

export type TreasuryOpeningInput = z.infer<typeof treasuryOpeningInput>;
export type TreasuryMovementInput = z.infer<typeof treasuryMovementInput>;
export type TreasuryAllocationInput = z.infer<typeof treasuryAllocationInput>;

export type TreasuryEntry = {
  id: string;
  kind: TreasuryMovementKind;
  source: TreasurySource | null;
  sourceId: number | null;
  debit: TreasuryAccount | null;
  credit: TreasuryAccount | null;
  amount: string;
  net: string;
  occurredAt: string;
  description: string;
};

export type TreasuryReport = {
  openedAt: string;
  currency: string;
  timeZone: string;
  accounts: Record<TreasuryAccount, {opening: string; balance: string}>;
  balance: string;
  unallocated: {count: number; net: string};
  entries: TreasuryEntry[];
  hasMore: boolean;
};

export const treasuryPageSize = 25;

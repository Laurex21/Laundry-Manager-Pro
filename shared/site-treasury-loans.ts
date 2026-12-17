import { z } from "zod";
import {
  treasuryAccountInput, treasuryAmountInput, treasuryInstantInput, treasuryMovementAmountInput, treasuryReferenceInput,
  type TreasuryAccount,
} from "./site-treasury";

const transactionFields = {
  account: treasuryAccountInput,
  occurredAt: treasuryInstantInput,
  reference: treasuryReferenceInput,
};

export const treasuryLoanInput = z.strictObject({
  ...transactionFields,
  label: z.string().trim().min(1).max(120),
  principal: treasuryMovementAmountInput,
});

export const treasuryLoanTransactionInput = z.discriminatedUnion("kind", [
  z.strictObject({...transactionFields, kind: z.literal("loan_receipt"), principal: treasuryMovementAmountInput}),
  z.strictObject({...transactionFields, kind: z.literal("loan_repayment"), principal: treasuryAmountInput, interest: treasuryAmountInput.default("0")}),
]).refine(event => event.kind === "loan_receipt" || Number(event.principal) > 0 || Number(event.interest) > 0);

export type TreasuryLoanInput = z.infer<typeof treasuryLoanInput>;
export type TreasuryLoanTransactionInput = z.infer<typeof treasuryLoanTransactionInput>;
export type TreasuryLoanKind = TreasuryLoanTransactionInput["kind"];

export type TreasuryLoanTotals = {received: string; repaid: string; remaining: string; interest: string};
export type TreasuryLoan = TreasuryLoanTotals & {id: string; label: string};
export type TreasuryLoanReport = {
  openedAt: string;
  timeZone: string;
  currency: string;
  totals: TreasuryLoanTotals;
  loans: TreasuryLoan[];
};
export type TreasuryLoanTransaction = {
  id: string;
  kind: TreasuryLoanKind;
  account: TreasuryAccount;
  principal: string;
  interest: string;
  amount: string;
  occurredAt: string;
  reference: string;
};
export type TreasuryLoanHistory = {entries: TreasuryLoanTransaction[]; hasMore: boolean};

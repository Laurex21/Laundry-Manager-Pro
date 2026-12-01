import { samePaymentAmount, type PaymentConversion } from "./consulting-currencies";

type InvoiceAmounts = { total_xaf: number; quote: { paymentConversion?: PaymentConversion } };
type Money = { country: string; currency: string; amount: string };

export function subscriptionAmounts(invoice: InvoiceAmounts): Money[] {
  const saved = invoice.quote.paymentConversion;
  // Older checkouts, domestic pilots and zero-balance credits were denominated in XAF.
  if (saved === undefined) return [{ country: "CMR", currency: "XAF", amount: String(invoice.total_xaf) }];
  if (saved.base !== "XAF" || saved.baseAmount !== invoice.total_xaf || !saved.amounts?.length)
    throw new Error("INVALID_PAYMENT_CONVERSION");
  return saved.amounts;
}

export function matchesSubscriptionAmount(expected: Money[], value?: Partial<Money>): boolean {
  return expected.some(option => option.country === value?.country &&
    option.currency === value.currency && samePaymentAmount(option.amount, value.amount));
}

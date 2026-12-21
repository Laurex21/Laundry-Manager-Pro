export type MembershipBillingCycle = "weekly" | "monthly" | "quarterly" | "annual";

export function monthlyEquivalent(recurringPrice: number, billingCycle: MembershipBillingCycle): number {
  if (billingCycle === "weekly") return recurringPrice * 4.33;
  if (billingCycle === "quarterly") return recurringPrice / 3;
  if (billingCycle === "annual") return recurringPrice / 12;
  return recurringPrice;
}

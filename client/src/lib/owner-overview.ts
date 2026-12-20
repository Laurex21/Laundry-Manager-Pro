import { addDecimals, multiplyDecimal } from "@shared/exact-decimal";
import { shiftReportingDate } from "@shared/reporting-period";
import type { TreasuryReport } from "@shared/site-treasury";

type Amount = { day: string; amount: string };
export type OwnerOverview = {
  dayStart?: number;
  late: number;
  receipts: (Amount & { siteId: number })[];
  costs: Amount[];
  due: { count: number; amount: string };
};

export function summarize(data: OwnerOverview, today: string, days: number) {
  const start = shiftReportingDate(today, 1 - days);
  const previous = shiftReportingDate(start, -days);
  const series = Array.from({ length: days }, (_, n) => ({
    day: shiftReportingDate(start, n),
    revenue: "0",
    expenses: "0",
  }));
  const byDay = new Map(series.map((point) => [point.day, point]));
  const bySite = new Map<number, string>();
  const previousBySite = new Map<number, string>();
  let previousRevenue = "0";
  let previousCosts = "0";
  for (const item of data.receipts) {
    const point = byDay.get(item.day);
    if (point) {
      point.revenue = addDecimals(point.revenue, item.amount);
      bySite.set(item.siteId, addDecimals(bySite.get(item.siteId) ?? 0, item.amount));
    } else if (item.day >= previous && item.day < start) {
      previousBySite.set(item.siteId, addDecimals(previousBySite.get(item.siteId) ?? 0, item.amount));
      previousRevenue = addDecimals(previousRevenue, item.amount);
    }
  }
  for (const item of data.costs) {
    const point = byDay.get(item.day);
    if (point) point.expenses = addDecimals(point.expenses, item.amount);
    else if (item.day >= previous && item.day < start) previousCosts = addDecimals(previousCosts, item.amount);
  }
  const revenue = addDecimals(...series.map((p) => p.revenue));
  const expenses = addDecimals(...series.map((p) => p.expenses));
  const profit = addDecimals(revenue, multiplyDecimal(expenses, -1));
  const previousProfit = addDecimals(previousRevenue, multiplyDecimal(previousCosts, -1));
  return { start, series, bySite, previousBySite, revenue, expenses, profit, previousRevenue, previousProfit };
}

type Balance = Pick<TreasuryReport, "balance" | "currency" | "unallocated">;
export function consolidate(books: (Balance | undefined | null)[]) {
  const opened = books.filter((book): book is Balance => !!book);
  const complete = opened.length === books.length && opened.length > 0;
  const sameCurrency = complete && opened.every((book) => book.currency === opened[0].currency);
  return {
    balance: sameCurrency ? opened.reduce((sum, b) => addDecimals(sum, b.balance), "0") : null,
    currency: sameCurrency ? opened[0].currency : null,
    unallocated: opened.reduce((sum, b) => sum + b.unallocated.count, 0),
  };
}

type Order = { status: string; pickupDate?: string | Date | null };
export function isOverdue(order: Order, today: string, dayStart?: number) {
  if (!order.pickupDate || ["cancelled", "cancellation_requested", "delivered"].includes(order.status))
    return false;
  const day = order.pickupDate instanceof Date ? order.pickupDate.toISOString() : order.pickupDate;
  // Timestamp pickups are instants. Older date-only orders already carry the business day.
  if (dayStart && Number.isFinite(dayStart) && day.length > 10) return Date.parse(day) < dayStart;
  return day.slice(0, 10) < today;
}

export function isUnpaid(order: { status: string; paymentStatus: string }) {
  return (
    !["cancelled", "cancellation_requested"].includes(order.status) &&
    (order.paymentStatus === "unpaid" || order.paymentStatus === "partial")
  );
}

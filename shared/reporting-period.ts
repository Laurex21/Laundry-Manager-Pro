export const reportingPeriods = ["day", "week", "month", "year"] as const;
export type ReportingPeriod = typeof reportingPeriods[number];

export function reportingPeriodStart(period: string, today: string): string {
  if (period === "day") return today;
  if (period === "year") return today.slice(0, 4) + "-01-01";
  if (period === "week") {
    const date = new Date(today + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() - 6);
    return date.toISOString().slice(0, 10);
  }
  return today.slice(0, 7) + "-01";
}

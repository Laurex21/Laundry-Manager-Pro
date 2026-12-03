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

export function shiftReportingDate(date: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return shifted.toISOString().slice(0, 10);
}

export function previousReportingDays(firstDay: string, lastDay: string) {
  const dayCount = 1 + (Date.parse(lastDay) - Date.parse(firstDay)) / 86400000;
  return { start: shiftReportingDate(firstDay, -dayCount), end: shiftReportingDate(firstDay, -1) };
}

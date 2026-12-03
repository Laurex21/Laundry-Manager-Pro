import { format, isValid, parseISO } from "date-fns";
import { reportingPeriods, reportingPeriodStart, type ReportingPeriod } from "@shared/reporting-period";

export type ReportSelection = {
  start: string;
  end: string;
  site: string;
  preset: ReportingPeriod | null;
  granularity: "day" | "week" | "month";
};

export function readReportSelection(search: string, today: string): ReportSelection | null {
  const params = new URLSearchParams(search);
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? "";
  const site = params.get("site") || "current";
  if (![start, end].every(value => /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value)))) return null;
  if (!/^(current|all|[1-9]\d*)$/.test(site)) return null;
  const preset = reportingPeriods.find(value => value === params.get("preset") &&
    end === today && start === reportingPeriodStart(value, today)) ?? null;
  const unit = params.get("granularity");
  return { start, end, site, preset, granularity: unit === "month" || unit === "week" ? unit : "day" };
}

export function reportLink(path: "/reports" | "/pilotage" | "/analytics", selection: ReportSelection) {
  const { start, end, site, preset, granularity } = selection;
  const params = new URLSearchParams({ start, end, site });
  if (path !== "/reports") params.set("view", path === "/analytics" ? "comparison" : "reports");
  if (preset) params.set("preset", preset);
  if (granularity !== "day") params.set("granularity", granularity);
  return path + "?" + params;
}

export function performanceQueryKey({ start, end, site }: ReportSelection, currentSiteId?: number) {
  return [`/api/reports/performance?start=${start}&end=${end}&site=${site}`, currentSiteId ?? "all"];
}

export function todayForReport() {
  return format(new Date(), "yyyy-MM-dd");
}

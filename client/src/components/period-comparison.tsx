import { financialRefresh } from "@/lib/financial-queries";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import type { z } from "zod";
import { previousReportingDays } from "@shared/reporting-period";
import type { api } from "@shared/routes";
import { useAuth } from "@/hooks/use-auth";
import { useReportMoney } from "@/hooks/use-report-money";
import { performanceQueryKey, readReportSelection, reportLink, todayForReport, type ReportSelection } from "@/lib/report-selection";
import { Button } from "@/components/ui/button";
import { AccessNotice } from "@/components/access-notice";
import { Skeleton } from "@/components/ui/skeleton";

type Performance = z.infer<typeof api.performance.get.responses[200]>;

export function PeriodComparison({ search }: { search: string }) {
  const { t } = useTranslation();
  const { currentSite, allSites, userRole } = useAuth();
  const selection = readReportSelection(search, todayForReport());
  const path = userRole === "custom" ? "/reports" : "/pilotage";
  const site = selection?.site;
  const selectedSite = site === "current" ? currentSite :
    [currentSite, ...allSites].find(item => item && String(item.id) === site);
  const all = site === "all" || (site === "current" && !currentSite);
  const valid = selection && selection.start <= selection.end && (all || selectedSite);
  const back = valid ? reportLink(path, selection) : path === "/reports" ? path : "/pilotage?view=reports";

  return <div className="min-w-0 space-y-4" data-testid="period-comparison">
    <Button asChild variant="outline"><Link href={back}><ArrowLeft aria-hidden="true" />{t("back_to_report")}</Link></Button>
    <header>
      <h1 className="text-2xl font-display font-bold">{t("report_comparison")}</h1>
      {valid && <p className="mt-1 text-sm text-muted-foreground">{all ? t("all_sites") : selectedSite.name}</p>}
    </header>
    {valid && selection ? <ComparisonFigures selection={selection} /> : <p role="alert">{t("comparison_invalid")}</p>}
  </div>;
}

export function ComparisonFigures({ selection }: { selection: ReportSelection }) {
  const { t, i18n } = useTranslation();
  const { currentSite } = useAuth();
  const money = useReportMoney();
  const { data, isLoading, error } = useQuery<Performance>({
    queryKey: performanceQueryKey(selection, currentSite?.id),
    ...financialRefresh,
  });
  if (error) return <AccessNotice error={error} />;
  if (isLoading || !data) return <Skeleton className="h-52 rounded-xl" />;
  const dates = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeZone: "UTC" });
  const range = (period: { start: string; end: string }) =>
    dates.formatRange(new Date(period.start), new Date(period.end));
  const signed = (amount: number) => (amount > 0 ? "+" : "") + money(amount);
  const revenueChange = data.last30Revenue - data.prev30Revenue;
  const expenseChange = data.last30Expenses - data.prev30Expenses;
  const balanceChange = data.last30Profit - data.prev30Profit;
  const comparable = data.hasCurrentData !== false && data.hasPreviousData !== false;
  const impacts = [
    { key: "collections", label: t("report_collections"), value: revenueChange },
    { key: "expenses", label: t("report_recorded_expenses"), value: -expenseChange || 0 },
  ];
  const scale = Math.max(...impacts.map(impact => Math.abs(impact.value)));
  const periodValue = (amount: number, hasData?: boolean) => hasData === false ? t("chart_no_data") : money(amount);
  const days = 1 + (Date.parse(selection.end) - Date.parse(selection.start)) / 86_400_000;
  const rows = [
    { name: t("report_collections"), previous: data.prev30Revenue, current: data.last30Revenue },
    { name: t("report_recorded_expenses"), previous: data.prev30Expenses, current: data.last30Expenses },
    { name: t("report_period_balance"), previous: data.prev30Profit, current: data.last30Profit },
  ];
  const previousLabel = t(selection.preset === "week" ? "comparison_previous_week" : "comparison_previous");
  const selectedLabel = t(selection.preset === "week" ? "comparison_selected_week" : "comparison_selected");
  const headline = balanceChange > 0 ? "comparison_up" : balanceChange < 0 ? "comparison_down" : "comparison_flat";

  return <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-6">
    <div>
      <p className="text-sm text-muted-foreground">{range(selection)}</p>
      <h2 className="mt-1 text-xl font-semibold sm:text-2xl" data-testid="balance-change">
        {comparable ? t(headline, { amount: money(Math.abs(balanceChange)) }) : t("comparison_unavailable")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("comparison_previous_days", { count: days })} · {range(previousReportingDays(selection.start, selection.end))}</p>
    </div>
    <div className="border-y py-3" data-testid="balance-impacts">
      <h3 className="font-semibold">{t("comparison_impact")}</h3>
      {comparable ? <ul className="mt-3 space-y-3">
        {impacts.map(({ key, label, value }) => <li key={key} data-testid={`impact-${key}`}>
          <dl className="flex flex-wrap justify-between gap-x-2 text-sm">
            <dt>{label}</dt><dd className="font-semibold tabular-nums">{signed(value)}</dd>
          </dl>
          <div aria-hidden="true" className="relative mt-1 h-3 rounded-sm bg-muted">
            <span className="absolute inset-y-0 left-1/2 w-px bg-muted-foreground" />
            {value !== 0 && <span data-testid="impact-bar" className={`absolute inset-y-0 rounded-sm ${value < 0 ? "right-1/2 bg-amber-700" : "left-1/2 bg-teal-700"}`}
              style={{ width: `${Math.abs(value) * 50 / scale}%` }} />}
          </div>
        </li>)}
        <li aria-hidden="true" className="text-center text-xs tabular-nums text-muted-foreground">0</li>
      </ul> : <div className="mt-2 text-sm text-muted-foreground">
        {data.hasPreviousData === false && <p>{t("comparison_missing_period", { period: range(previousReportingDays(selection.start, selection.end)) })}</p>}
        {data.hasCurrentData === false && <p>{t("comparison_missing_period", { period: range(selection) })}</p>}
      </div>}
    </div>
    <details key={reportLink("/analytics", selection)}>
      <summary className="w-fit cursor-pointer py-2 font-medium text-primary">{t("comparison_detail")}</summary>
      <div className="divide-y sm:hidden">
        {rows.map(row => <section key={row.name} className="py-3">
          <h3 className="text-sm font-semibold">{row.name}</h3>
          <dl className="mt-2 space-y-1 text-sm">
            {[[previousLabel, periodValue(row.previous, data.hasPreviousData)], [selectedLabel, periodValue(row.current, data.hasCurrentData)]].map(([label, amount]) =>
              <div key={label} className="flex flex-wrap justify-between gap-x-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="ml-auto text-right font-medium tabular-nums">{amount}</dd>
              </div>)}
          </dl>
        </section>)}
      </div>
      <table className="mt-2 hidden w-full table-fixed text-sm sm:table">
        <caption className="sr-only">{t("report_comparison")}</caption>
        <thead><tr>
          <td />
          <th scope="col" className="px-1 py-2 text-right">{previousLabel}</th>
          <th scope="col" className="px-1 py-2 text-right">{selectedLabel}</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr className="border-t" key={row.name}>
          <th scope="row" className="py-2 text-left font-medium">{row.name}</th>
          <td className="break-words px-1 text-right tabular-nums">{periodValue(row.previous, data.hasPreviousData)}</td>
          <td className="break-words px-1 text-right tabular-nums">{periodValue(row.current, data.hasCurrentData)}</td>
        </tr>)}</tbody>
      </table>
    </details>
  </section>;
}

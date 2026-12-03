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
    staleTime: 0,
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
        {t(headline, { amount: money(Math.abs(balanceChange)) })}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("comparison_previous_days", { count: days })} · {range(previousReportingDays(selection.start, selection.end))}</p>
    </div>
    <div className="border-y py-3">
      <h3 className="text-sm font-medium">{t("comparison_drivers")}</h3>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {[{ label: t("report_collections"), change: revenueChange }, { label: t("report_recorded_expenses"), change: expenseChange }].map(({ label, change }) =>
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-2 sm:block">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{signed(change)}</dd>
          </div>)}
      </dl>
    </div>
    <details key={reportLink("/analytics", selection)}>
      <summary className="w-fit cursor-pointer py-2 font-medium text-primary">{t("comparison_detail")}</summary>
      <div className="divide-y sm:hidden">
        {rows.map(row => <section key={row.name} className="py-3">
          <h3 className="text-sm font-semibold">{row.name}</h3>
          <dl className="mt-2 space-y-1 text-sm">
            {[[previousLabel, money(row.previous)], [selectedLabel, money(row.current)]].map(([label, amount]) =>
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
          <td className="break-words px-1 text-right tabular-nums">{money(row.previous)}</td>
          <td className="break-words px-1 text-right tabular-nums">{money(row.current)}</td>
        </tr>)}</tbody>
      </table>
    </details>
  </section>;
}

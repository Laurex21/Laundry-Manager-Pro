import { useReportMoney } from "@/hooks/use-report-money";
import { reportingPeriodStart, type ReportingPeriod } from "@shared/reporting-period";
import { ReportingPeriodFilter } from "@/components/reporting-period-filter";
import { GarmentControlReport } from "@/components/garment-control-report";
import { Link, useLocation, useSearch } from "wouter";
import { readReportSelection, reportLink, performanceQueryKey, todayForReport, type ReportSelection } from "@/lib/report-selection";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { useAuth } from "@/hooks/use-auth";
import { format, startOfMonth, differenceInCalendarMonths, eachMonthOfInterval, type Locale } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  ShoppingBag,
  Download,
  CalendarIcon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  CheckCircle2,
  MapPin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function dateLocaleFor(language: string) {
  if (language.startsWith("fr")) return fr;
  if (language.startsWith("pt")) return pt;
  return enUS;
}
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  BarChart,
  Bar,
  ComposedChart,
} from "recharts";

const CHART_COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--chart-2, 173 58% 39%))",
  "hsl(var(--chart-3, 197 37% 24%))",
  "hsl(var(--chart-4, 43 74% 66%))",
  "hsl(var(--chart-5, 27 87% 67%))",
  "hsl(220 70% 55%)",
  "hsl(280 60% 55%)",
  "hsl(340 70% 55%)",
];

type ReportData = {
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  totalOrders: number;
  dailyRevenue: { date: string; revenue: number }[];
  serviceDistribution: { name: string; count: number }[];
  topCustomers: { name: string; orderCount: number; orderValue: number; amountCollected: number; outstandingBalance: number }[];
  customerAreas: { area: string; customerCount: number; orderCount: number; orderValue: number; amountCollected: number; outstandingBalance: number }[];
};

type PerformanceData = {
  currentMonthRevenue: number;
  currentMonthExpenses: number;
  currentMonthProfit: number;
  last30Revenue: number;
  prev30Revenue: number;
  last30Expenses: number;
  prev30Expenses: number;
  last30Profit: number;
  prev30Profit: number;
  monthlyComparison: { month: string; income: number; expenses: number }[];
};

type EvolutionMetric = "customersServed" | "newCustomers" | "revenue" | "expenses" | "profit";
type EvolutionRow = { period: string; customersServed: number; newCustomers: number; revenue: number; expenses: number; profit: number };
type EvolutionData = { start: string; end: string; granularity: "day" | "week" | "month"; items: EvolutionRow[] };
const EVOLUTION_COLORS: Record<EvolutionMetric, string> = {
  customersServed: "#0d9488", newCustomers: "#3971d8", revenue: "#082d5b", expenses: "#d98b21", profit: "#c95e62",
};

export default function Reports({ embedded = false }: { embedded?: boolean }) {
  const { t, i18n } = useTranslation();
  const { allSites, currentSite, canAccess, hasFeature } = useAuth();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol().trim();
  const money = useReportMoney();
  const activeDateLocale = dateLocaleFor(i18n.language);

  const today = todayForReport();
  const search = useSearch();
  const [, navigate] = useLocation();
  const path = embedded ? "/pilotage" : "/reports";
  const selection: ReportSelection = readReportSelection(search, today) ?? {
    start: reportingPeriodStart("month", today), end: today, site: "current", preset: "month", granularity: "day",
  };
  const { preset, granularity } = selection;
  const siteChoice = String(currentSite?.id) === selection.site || (!currentSite && selection.site === "all")
    ? "current" : selection.site;
  const effectiveSite = siteChoice === "current" ? String(currentSite?.id ?? "all") : siteChoice;
  const scopedSelection = { ...selection, site: effectiveSite };
  const updateSelection = (changes: Partial<ReportSelection>) =>
    navigate(reportLink(path, { ...selection, ...changes }), { replace: true });
  const dateFrom = useMemo(() => new Date(selection.start + "T00:00:00"), [selection.start]);
  const dateTo = useMemo(() => new Date(selection.end + "T00:00:00"), [selection.end]);
  const [visibleMetrics, setVisibleMetrics] = useState<Record<EvolutionMetric, boolean>>({
    customersServed: true, newCustomers: true, revenue: true, expenses: true, profit: true,
  });

  const queryParams = selection;
  const validDates = selection.start <= selection.end;
  const selectPeriod = (period: ReportingPeriod) =>
    updateSelection({ start: reportingPeriodStart(period, today), end: today, preset: period });
  const { data, isLoading, isError } = useQuery<ReportData>({
    queryKey: [`/api/reports?start=${queryParams.start}&end=${queryParams.end}&site=${queryParams.site}`, currentSite?.id ?? "all"],
    enabled: validDates,
  });

  const { data: perfData, isLoading: perfLoading, isError: perfError } = useQuery<PerformanceData>({
    queryKey: performanceQueryKey(selection, currentSite?.id),
    enabled: validDates,
  });

  const evolutionRangeValid = validDates && Date.parse(queryParams.end) - Date.parse(queryParams.start) <= 366 * 86400000;
  const evolution = useQuery<EvolutionData>({
    queryKey: [`/api/reports/business-evolution?start=${queryParams.start}&end=${queryParams.end}&granularity=${granularity}&site=${queryParams.site}`, currentSite?.id ?? "all"],
    enabled: evolutionRangeValid,
  });

  const showHistoricalCharts = validDates && (!evolutionRangeValid || evolution.isError);
  const evolutionRows = evolution.data?.items ?? [];
  const evolutionMetrics: { key: EvolutionMetric; label: string; kind: "money" | "count" }[] = [
    { key: "customersServed", label: t("business_evolution_customers_served"), kind: "count" },
    { key: "newCustomers", label: t("business_evolution_new_customers"), kind: "count" },
    { key: "revenue", label: t("business_evolution_revenue"), kind: "money" },
    { key: "expenses", label: t("business_evolution_expenses"), kind: "money" },
    { key: "profit", label: t("business_evolution_profit"), kind: "money" },
  ];
  const displayedEvolutionMetrics = evolutionMetrics.filter(metric => visibleMetrics[metric.key]);
  const periodLabel = (period: string) => {
    const date = new Date(`${period}T12:00:00Z`);
    if (granularity === "month") return format(date, "MMM yyyy", { locale: activeDateLocale });
    if (granularity === "week") return format(date, "d MMM", { locale: activeDateLocale });
    return format(date, "d MMM", { locale: activeDateLocale });
  };
  const evolutionChartRows = evolutionRows.map(item => ({ ...item, label: periodLabel(item.period) }));

  const alerts = useMemo(() => {
    if (!perfData) return [];
    const result: { type: "warning" | "danger" | "success"; message: string }[] = [];

    if (perfData.prev30Expenses > 0) {
      const expChange = ((perfData.last30Expenses - perfData.prev30Expenses) / perfData.prev30Expenses) * 100;
      if (expChange > 5) {
        result.push({ type: "warning", message: t("alert_spending_increase", { percent: Math.round(expChange) }) });
      }
    }

    if (perfData.prev30Revenue > 0) {
      const revChange = ((perfData.last30Revenue - perfData.prev30Revenue) / perfData.prev30Revenue) * 100;
      if (revChange < -5) {
        result.push({ type: "danger", message: t("notice_revenue_decrease", { percent: Math.abs(Math.round(revChange)) }) });
      }
    }

    const change = perfData.last30Profit - perfData.prev30Profit;
    if (change !== 0) {
      result.push({ type: change > 0 ? "success" : "warning", message: t("report_balance_change", {
        amount: (change > 0 ? "+" : "") + money(change),
      }) });
    }

    return result;
  }, [perfData, t, money]);

  function handleDownloadReport() {
    if (!data) return;
    const lines: string[] = [];
    lines.push(`XpressPro - ${t("report_period_title")}`);
    lines.push(`${t("period")}: ${format(dateFrom, "MMM d, yyyy", { locale: activeDateLocale })} - ${format(dateTo, "MMM d, yyyy", { locale: activeDateLocale })}`);
    lines.push("");
    lines.push(`--- ${t("summary")} ---`);
    lines.push(`${t("business_evolution_revenue")}: ${money(data.totalRevenue ?? 0)}`);
    lines.push(`${t("total_expenses_label")}: ${money(data.totalExpenses ?? 0)}`);
    lines.push(`${t("business_evolution_profit")}: ${money(data.netProfit ?? 0)}`);
    lines.push(`${t("number_of_orders")}: ${data.totalOrders}`);
    lines.push("");
    lines.push(`--- ${t("daily_revenue_trend")} ---`);
    for (const d of data.dailyRevenue) {
      lines.push(`${d.date}: ${money(d.revenue ?? 0)}`);
    }
    lines.push("");
    lines.push(`--- ${t("service_distribution")} ---`);
    for (const s of data.serviceDistribution) {
      lines.push(`${s.name}: ${s.count} ${t("bookings")}`);
    }
    lines.push("");
    lines.push(`--- ${t("top_customers")} ---`);
    lines.push(`${t("name")} | ${t("order_count")} | ${t("order_value")} | ${t("amount_collected")} | ${t("report_cohort_due")}`);
    for (const c of data.topCustomers) {
      lines.push(`${c.name} | ${c.orderCount} | ${money(c.orderValue ?? 0)} | ${money(c.amountCollected ?? 0)} | ${money(c.outstandingBalance ?? 0)}`);
    }
    lines.push("");
    lines.push(`--- ${t("customers_by_area")} ---`);
    lines.push(`${t("area")} | ${t("customers")} | ${t("order_count")} | ${t("order_value")} | ${t("amount_collected")} | ${t("report_cohort_due")}`);
    for (const area of data.customerAreas || []) {
      lines.push(`${area.area} | ${area.customerCount} | ${area.orderCount} | ${money(area.orderValue ?? 0)} | ${money(area.amountCollected ?? 0)} | ${money(area.outstandingBalance ?? 0)}`);
    }

    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `XpressClean_Report_${queryParams.start}_${queryParams.end}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const formattedDailyRevenue = useMemo(() => {
    if (!data?.dailyRevenue) return [];
    return data.dailyRevenue.map((d) => ({
      ...d,
      label: format(new Date(d.date + "T00:00:00"), "MMM d", { locale: dateLocaleFor(i18n.language) }),
    }));
  }, [data?.dailyRevenue, i18n.language]);

  const formattedMonthlyComparison = useMemo(() => {
    if (!perfData?.monthlyComparison) return [];
    const monthCount = Math.max(1, differenceInCalendarMonths(dateTo, dateFrom) + 1);
    const monthLabels = eachMonthOfInterval({ start: startOfMonth(dateFrom), end: startOfMonth(dateTo) })
      .map((date) => format(date, "MMM yy", { locale: activeDateLocale }));

    return perfData.monthlyComparison.map((item, index) => ({
      ...item,
      month: monthLabels[index] || item.month,
      shortMonth: monthLabels[index] || item.month,
      fullMonth: monthLabels[index] || item.month,
      _monthCount: monthCount,
    }));
  }, [perfData?.monthlyComparison, dateFrom, dateTo, activeDateLocale]);

  const monthTickAngle = formattedMonthlyComparison.length > 4 ? -35 : 0;
  const monthChartBottomMargin = formattedMonthlyComparison.length > 4 ? 36 : 12;

  return (
    <div className="min-w-0 space-y-8 page-fade-in" data-testid="reports-page-redesign">
      <div className={`${embedded ? "flex justify-end" : "rounded-2xl border border-primary/10 bg-card p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between"}`}>
        {!embedded && <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary"><Activity className="h-4 w-4" aria-hidden="true" />{t("reports")}</div>
          <h1 className="text-2xl font-display font-bold text-[#082D5B] sm:text-3xl" data-testid="text-reports-title">
            {t("reports_analytics")}
          </h1>
          <p className="text-muted-foreground mt-1">{t("reports_subtitle")}</p>
        </div>}
        <Button
          onClick={handleDownloadReport}
          disabled={!data || isLoading}
          className="shadow-lg shadow-primary/25"
          data-testid="button-download-report"
        >
          <Download className="w-4 h-4 mr-2" />
          {t("report_period_download")}
        </Button>
      </div>

      <div className="flex flex-col items-start gap-3 rounded-2xl border border-primary/10 bg-card p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-end" data-testid="card-date-filter">
        <ReportingPeriodFilter value={preset} onChange={selectPeriod} />
            <label className="space-y-1 text-sm font-medium">
              <span className="block text-muted-foreground">{t("business_evolution_site")}</span>
              <select value={siteChoice} onChange={event => updateSelection({ site: event.target.value })}
                className="h-10 max-w-64 rounded-md border border-input bg-background px-3" aria-label={t("business_evolution_site")}
                data-testid="select-evolution-site">
                <option value="current">{currentSite?.name || t("all_sites")}</option>
                {currentSite && allSites.length > 1 && <option value="all">{t("all_sites")}</option>}
                {allSites.length > 1 && allSites.filter(site => site.id !== currentSite?.id).map((site: any) => <option key={site.id} value={String(site.id)}>{site.name}</option>)}
              </select>
            </label>
        <span className="text-sm font-medium text-muted-foreground">{t("date_range")}</span>
        <div className="flex items-center gap-2 flex-wrap">
          <DatePickerButton
            date={dateFrom}
            onSelect={date => updateSelection({ start: format(date, "yyyy-MM-dd"), preset: null })}
            label={t("from")}
            testId="button-date-from"
            locale={activeDateLocale}
          />
          <span className="text-muted-foreground text-sm">{t("to")}</span>
          <DatePickerButton
            date={dateTo}
            onSelect={date => updateSelection({ end: format(date, "yyyy-MM-dd"), preset: null })}
            label={t("to")}
            testId="button-date-to"
            locale={activeDateLocale}
          />
        </div>
      </div>

      {validDates && (isError ? <p role="alert">{t("decision_load_error")}</p> : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <MetricCard
            title={t("business_evolution_revenue")}
            value={`${money(data?.totalRevenue ?? 0)}`}
            icon={DollarSign}
            iconColor="text-emerald-600 dark:text-emerald-400"
            iconBg="bg-emerald-100 dark:bg-emerald-900/30"
            testId="card-metric-revenue"
          />
          <MetricCard
            title={t("total_expenses_label")}
            value={`${money(data?.totalExpenses ?? 0)}`}
            icon={TrendingDown}
            iconColor="text-red-600 dark:text-red-400"
            iconBg="bg-red-100 dark:bg-red-900/30"
            testId="card-metric-expenses"
          />
          <MetricCard
            title={t("business_evolution_profit")}
            value={`${money(data?.netProfit ?? 0)}`}
            icon={TrendingUp}
            iconColor="text-primary"
            iconBg="bg-primary/10"
            testId="card-metric-profit"
          />
          <MetricCard
            title={t("number_of_orders")}
            value={String(data?.totalOrders ?? 0)}
            icon={ShoppingBag}
            iconColor="text-violet-600 dark:text-violet-400"
            iconBg="bg-violet-100 dark:bg-violet-900/30"
            testId="card-metric-orders"
          />
        </div>
      ))}

      {validDates && canAccess("analytics") && hasFeature("analytics") && (
        <Button asChild variant="outline">
          <Link href={reportLink("/analytics", scopedSelection)} data-testid="analyse-period">{t("analyse_report_period")}</Link>
        </Button>
      )}

      <Card className="rounded-2xl border-primary/10 shadow-sm" data-testid="business-evolution">
        <CardHeader className="space-y-1">
          <CardTitle className="text-xl text-[#082D5B]">{t("business_evolution_title")}</CardTitle>
          <p className="text-sm text-muted-foreground">{t("business_evolution_subtitle")}</p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm font-medium">
              <span className="block text-muted-foreground">{t("business_evolution_granularity")}</span>
              <select value={granularity} onChange={event => updateSelection({ granularity: event.target.value as ReportSelection["granularity"] })}
                className="h-10 rounded-md border border-input bg-background px-3" aria-label={t("business_evolution_granularity")}
                data-testid="select-evolution-granularity">
                <option value="day">{t("business_evolution_day")}</option>
                <option value="week">{t("business_evolution_week")}</option>
                <option value="month">{t("business_evolution_month")}</option>
              </select>
            </label>
            <p className="pb-2 text-xs text-muted-foreground">{t("business_evolution_period_hint")}</p>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label={t("business_evolution_indicators")}>
            {evolutionMetrics.map(metric => <button key={metric.key} type="button"
              aria-pressed={visibleMetrics[metric.key]}
              onClick={() => setVisibleMetrics(previous => ({ ...previous, [metric.key]: !previous[metric.key] }))}
              className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", visibleMetrics[metric.key] ? "border-primary/25 bg-primary/5 text-foreground" : "border-border text-muted-foreground")}
              data-testid={`toggle-evolution-${metric.key}`}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: visibleMetrics[metric.key] ? EVOLUTION_COLORS[metric.key] : "#94a3b8" }} />
              {metric.label}
            </button>)}
          </div>

          {!evolutionRangeValid && <p className="text-sm text-destructive" role="alert">{t("business_evolution_invalid_range")}</p>}
          {evolution.error && <p className="text-sm text-destructive" role="alert">{t("business_evolution_load_error")}</p>}
          {evolution.isLoading && <Skeleton className="h-72 w-full rounded-xl" />}
          {!evolution.isLoading && !evolution.error && evolutionRangeValid && (
            <>
              <div data-testid="business-evolution-chart">
                {evolutionMetrics.some(metric => visibleMetrics[metric.key]) && <div className="min-w-0 rounded-xl border border-border p-3 sm:p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
                    <span>{t("business_evolution_finances_chart")}</span>
                    <span>{t("business_evolution_clients_chart")}</span>
                  </div>
                  {evolutionChartRows.length > 0 ? <ResponsiveContainer width="100%" height={280}>
                    <ComposedChart data={evolutionChartRows} barSize={Math.min(24, Math.max(8, 360 / evolutionChartRows.length))} barGap={2} margin={{ top: 8, right: 0, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis yAxisId="money" tick={{ fontSize: 10 }} width={56} tickFormatter={value => Number(value).toLocaleString(i18n.language)} hide={!visibleMetrics.revenue && !visibleMetrics.expenses && !visibleMetrics.profit} />
                      <YAxis yAxisId="count" orientation="right" domain={[0, "auto"]} allowDecimals={false} tick={{ fontSize: 10 }} width={30} hide={!visibleMetrics.customersServed && !visibleMetrics.newCustomers} />
                      <Tooltip formatter={(value, name) => `${Number(value).toLocaleString(i18n.language)}${[t("business_evolution_revenue"), t("business_evolution_expenses"), t("business_evolution_profit")].includes(String(name)) ? ` ${symbol}` : ""}`} />
                      {visibleMetrics.revenue && <Bar yAxisId="money" dataKey="revenue" name={t("business_evolution_revenue")} fill={EVOLUTION_COLORS.revenue} radius={[3, 3, 0, 0]} />}
                      {visibleMetrics.expenses && <Bar yAxisId="money" dataKey="expenses" name={t("business_evolution_expenses")} fill={EVOLUTION_COLORS.expenses} radius={[3, 3, 0, 0]} />}
                      {visibleMetrics.profit && <Line yAxisId="money" dataKey="profit" name={t("business_evolution_profit")} stroke={EVOLUTION_COLORS.profit} strokeWidth={2} dot={evolutionChartRows.length <= 3} connectNulls={false} />}
                      {visibleMetrics.customersServed && <Line yAxisId="count" dataKey="customersServed" name={t("business_evolution_customers_served")} stroke={EVOLUTION_COLORS.customersServed} strokeWidth={2} dot={evolutionChartRows.length <= 3} connectNulls={false} />}
                      {visibleMetrics.newCustomers && <Line yAxisId="count" dataKey="newCustomers" name={t("business_evolution_new_customers")} stroke={EVOLUTION_COLORS.newCustomers} strokeWidth={2} dot={evolutionChartRows.length <= 3} connectNulls={false} />}
                    </ComposedChart>
                  </ResponsiveContainer> : <p className="py-12 text-center text-sm text-muted-foreground">{t("business_evolution_empty")}</p>}
                </div>}
                {!evolutionMetrics.some(metric => visibleMetrics[metric.key]) && <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">{t("business_evolution_select_indicator")}</p>}
              </div>
              <p className="text-xs text-muted-foreground">{t("business_evolution_definition")}</p>
              {displayedEvolutionMetrics.length > 0 && <div
                className="relative isolate max-h-[440px] w-full overflow-auto rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                role="region" aria-label={t("business_evolution_title")} tabIndex={0}
                data-testid="business-evolution-table">
                <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: 140 + displayedEvolutionMetrics.length * 145 }}>
                  <caption className="sr-only">{t("business_evolution_title")}</caption>
                  <thead><tr>
                    <th scope="col" className="sticky left-0 top-0 z-30 w-[140px] border-b border-r border-white/15 bg-[#082D5B] px-4 py-3 text-left font-semibold text-white">{t("period")}</th>
                    {displayedEvolutionMetrics.map(metric => <th scope="col" key={metric.key} className="sticky top-0 z-20 border-b border-white/15 bg-[#082D5B] px-4 py-3 text-right align-middle font-semibold leading-snug text-white">
                      {metric.label}{metric.kind === "money" && <span className="mt-1 block text-xs font-normal text-white/75">{symbol}</span>}
                    </th>)}
                  </tr></thead>
                  <tbody>
                    {evolutionRows.map((item, index) => <tr key={item.period} className={index % 2 ? "bg-muted/30" : "bg-background"}>
                      <th scope="row" className={cn("sticky left-0 z-10 border-b border-r border-border px-4 py-3 text-left font-medium whitespace-nowrap", index % 2 ? "bg-muted" : "bg-background")}>{periodLabel(item.period)}</th>
                      {displayedEvolutionMetrics.map(metric => <td key={metric.key} className={cn("border-b border-border px-4 py-3 text-right tabular-nums whitespace-nowrap", metric.key === "profit" && (Number(item.profit) < 0 ? "font-semibold text-destructive" : "font-semibold"))}>
                        {Number(item[metric.key]).toLocaleString(i18n.language)}
                      </td>)}
                    </tr>)}
                    {evolutionRows.length === 0 && <tr><td className="px-4 py-10 text-center text-muted-foreground" colSpan={displayedEvolutionMetrics.length + 1}>{t("business_evolution_empty")}</td></tr>}
                  </tbody>
                </table>
              </div>}

            </>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-primary/10 shadow-sm" data-testid="card-performance-monitor">
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary" />
              {t("performance_monitor")}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">{t("performance_subtitle")}</p>
          </div>
        </CardHeader>
        <CardContent>
          {perfError ? <p role="alert">{t("decision_load_error")}</p> : perfLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-8 w-48 rounded-md" />
              <Skeleton className="h-64 w-full rounded-lg" />
            </div>
          ) : perfData ? (
            <div className="space-y-6">
              {(alerts.length > 0 || (!perfLoading && perfData)) && (
                <div>
                  <h4 className="text-sm font-semibold mb-2">{t("smart_trend_notifications")}</h4>
                  <p className="text-xs text-muted-foreground mb-3">{t("vs_previous_period")}</p>
                  <div className="space-y-2">
                    {alerts.length === 0 ? (
                      <div className="flex items-center gap-3 px-3 py-2.5 rounded-md bg-muted/40" data-testid="card-alert-0">
                        <CheckCircle2 className="w-4 h-4 text-muted-foreground shrink-0" />
                        <p className="text-sm text-muted-foreground" data-testid="text-no-alerts">{t("no_alerts")}</p>
                      </div>
                    ) : (
                      alerts.map((alert, idx) => (
                        <div key={idx} className={cn(
                          "flex items-center gap-3 px-3 py-2.5 rounded-md",
                          alert.type === "warning" ? "bg-amber-50 dark:bg-amber-900/20" :
                          alert.type === "danger" ? "bg-red-50 dark:bg-red-900/20" :
                          "bg-emerald-50 dark:bg-emerald-900/20"
                        )} data-testid={`card-alert-${idx}`}>
                          {alert.type === "warning" ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          ) : alert.type === "danger" ? (
                            <ArrowDownRight className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <p className={cn(
                            "text-sm",
                            alert.type === "warning" ? "text-amber-700 dark:text-amber-300" :
                            alert.type === "danger" ? "text-red-700 dark:text-red-300" :
                            "text-emerald-700 dark:text-emerald-300"
                          )} data-testid={`text-alert-${idx}`}>
                            {alert.message}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {showHistoricalCharts && <div>
                <h4 className="text-sm font-semibold mb-1">{t("income_vs_expenses")}</h4>
                <p className="text-xs text-muted-foreground mb-3">{t("income_vs_expenses_subtitle")}</p>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={formattedMonthlyComparison} barGap={4} margin={{ top: 8, right: 6, left: 0, bottom: monthChartBottomMargin }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis
                      dataKey="month"
                      interval={0}
                      minTickGap={0}
                      angle={monthTickAngle}
                      textAnchor={monthTickAngle ? "end" : "middle"}
                      height={monthTickAngle ? 52 : 30}
                      tick={{ fontSize: 10 }}
                      tickMargin={8}
                      className="fill-muted-foreground"
                    />
                    <YAxis tick={{ fontSize: 12 }} className="fill-muted-foreground" tickFormatter={(v) => money(v)} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "8px",
                        fontSize: "13px",
                      }}
                      formatter={(value: number, name: string) => [
                        money(value),
                        name === "income" ? t("business_evolution_revenue") : t("expenses"),
                      ]}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: "12px" }}
                      formatter={(value) => value === "income" ? t("business_evolution_revenue") : t("expenses")}
                    />
                    <Bar dataKey="income" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className={cn("grid gap-6", showHistoricalCharts && "lg:grid-cols-3")}>
        {showHistoricalCharts && <Card className="rounded-2xl border-primary/10 shadow-sm lg:col-span-2" data-testid="card-daily-revenue-chart">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-base font-semibold">{t("daily_revenue_trend")}</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-72 w-full rounded-lg" />
            ) : formattedDailyRevenue.length === 0 ? (
              <div className="h-72 flex items-center justify-center text-muted-foreground text-sm">
                {t("no_data_for_period")}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={288}>
                <LineChart data={formattedDailyRevenue}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12 }}
                    className="fill-muted-foreground"
                  />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    className="fill-muted-foreground"
                    tickFormatter={(v) => money(v)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "13px",
                    }}
                    formatter={(value: number) => [money(value), t("business_evolution_revenue")]}
                  />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2.5}
                    dot={{ fill: "hsl(var(--primary))", r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>}

        <Card data-testid="card-service-distribution-chart">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">{t("service_distribution")}</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-72 w-full rounded-lg" />
            ) : !data?.serviceDistribution?.length ? (
              <div className="h-72 flex items-center justify-center text-muted-foreground text-sm">
                {t("no_data_for_period")}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={288}>
                <PieChart>
                  <Pie
                    data={data.serviceDistribution}
                    cx="50%"
                    cy="45%"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={3}
                    dataKey="count"
                    nameKey="name"
                  >
                    {data.serviceDistribution.map((_, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={CHART_COLORS[index % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "13px",
                    }}
                    formatter={(value: number, name: string) => [
                      `${value} ${t("bookings")}`,
                      name,
                    ]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: "12px" }}
                    iconType="circle"
                    iconSize={8}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card data-testid="card-top-customers">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold">{t("top_customers")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full rounded-md" />
              ))}
            </div>
          ) : !data?.topCustomers?.length ? (
            <div className="py-12 text-center text-muted-foreground text-sm">
              {t("no_data_for_period")}
            </div>
          ) : (
            <div className="min-w-0 rounded-xl border border-border">
              <Table className="min-w-[760px]">
                <TableHeader className="bg-[#082D5B] [&_th]:font-semibold [&_th]:text-white">
                  <TableRow>
                    <TableHead>{t("name")}</TableHead>
                    <TableHead className="text-center">{t("order_count")}</TableHead>
                    <TableHead className="text-right">{t("order_value")}</TableHead>
                    <TableHead className="text-right">{t("amount_collected")}</TableHead>
                    <TableHead className="text-right">{t("report_cohort_due")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topCustomers.map((c, idx) => (
                    <TableRow key={idx} data-testid={`row-top-customer-${idx}`}>
                      <TableCell className="min-w-[160px] max-w-[240px] break-words font-medium" data-testid={`text-customer-name-${idx}`}>
                        {c.name}
                      </TableCell>
                      <TableCell className="text-center" data-testid={`text-customer-orders-${idx}`}>
                        {c.orderCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-customer-order-value-${idx}`}>
                        {money(c.orderValue)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-customer-collected-${idx}`}>
                        {money(c.amountCollected)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-customer-balance-${idx}`}>
                        {money(c.outstandingBalance)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card data-testid="card-customer-areas">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <MapPin className="w-5 h-5 text-primary" />
            {t("customers_by_area")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full rounded-md" />
              ))}
            </div>
          ) : !data?.customerAreas?.length ? (
            <div className="py-12 text-center text-muted-foreground text-sm">
              {t("no_data_for_period")}
            </div>
          ) : (
            <div className="min-w-0 rounded-xl border border-border">
              <Table className="min-w-[760px]">
                <TableHeader className="bg-[#082D5B] [&_th]:font-semibold [&_th]:text-white">
                  <TableRow>
                    <TableHead>{t("area")}</TableHead>
                    <TableHead className="text-center">{t("customers")}</TableHead>
                    <TableHead className="text-center">{t("order_count")}</TableHead>
                    <TableHead className="text-right">{t("order_value")}</TableHead>
                    <TableHead className="text-right">{t("amount_collected")}</TableHead>
                    <TableHead className="text-right">{t("report_cohort_due")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.customerAreas.map((area, idx) => (
                    <TableRow key={area.area} data-testid={`row-customer-area-${idx}`}>
                      <TableCell className="min-w-[160px] max-w-[280px] break-words font-medium" title={area.area} data-testid={`text-customer-area-${idx}`}>
                        {area.area}
                      </TableCell>
                      <TableCell className="text-center" data-testid={`text-area-customers-${idx}`}>
                        {area.customerCount}
                      </TableCell>
                      <TableCell className="text-center" data-testid={`text-area-orders-${idx}`}>
                        {area.orderCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-area-order-value-${idx}`}>
                        {money(area.orderValue)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-area-collected-${idx}`}>
                        {money(area.amountCollected)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={`text-area-balance-${idx}`}>
                        {money(area.outstandingBalance)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <GarmentControlReport start={queryParams.start} end={queryParams.end} site={queryParams.site} validRange={evolutionRangeValid} />
    </div>
  );
}

function MetricCard({
  title,
  value,
  icon: Icon,
  iconColor,
  iconBg,
  testId,
}: {
  title: string;
  value: string;
  icon: React.ElementType;
  iconColor: string;
  iconBg: string;
  testId: string;
}) {
  return (
    <Card data-testid={testId}>
      <CardContent className="p-4 sm:p-5 xl:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted-foreground font-medium">{title}</p>
            <p className="mt-1 break-words font-mono text-xl font-bold leading-tight sm:text-2xl" data-testid={`${testId}-value`}>
              {value}
            </p>
          </div>
          <div className={cn("w-10 h-10 sm:w-11 sm:h-11 xl:w-12 xl:h-12 rounded-xl flex items-center justify-center flex-shrink-0", iconBg)}>
            <Icon className={cn("w-5 h-5 xl:w-6 xl:h-6", iconColor)} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function DatePickerButton({
  date,
  onSelect,
  label,
  testId,
  locale,
}: {
  date: Date;
  onSelect: (d: Date) => void;
  label: string;
  testId: string;
  locale: Locale;
}) {
  const { t } = useTranslation();
  const formattedDate = format(date, "PP", { locale });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="justify-start text-left font-normal min-w-[160px]"
          data-testid={testId}
          aria-label={`${label} ${formattedDate}`}
        >
          <CalendarIcon className="mr-2 h-4 w-4 text-muted-foreground" />
          {formattedDate}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={locale}
          defaultMonth={date}
          labels={{
            labelPrevious: () => t("previous_month"),
            labelNext: () => t("next_month"),
          }}
          selected={date}
          onSelect={(d) => {
            if (d) onSelect(d);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}

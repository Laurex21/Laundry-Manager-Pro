import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { useReportMoney } from "@/hooks/use-report-money";
import { cn } from "@/lib/utils";

export type EvolutionRow = {
  period: string;
  hasFinancialData?: boolean;
  customersServed: number;
  newCustomers: number;
  revenue: number;
  expenses: number;
  profit: number;
};

const series = {
  finances: [
    { key: "revenue", color: "#082d5b" },
    { key: "expenses", color: "#b76a13" },
  ],
  customers: [
    { key: "customersServed", color: "#0f766e" },
    { key: "newCustomers", color: "#3971d8" },
  ],
} as const;

export function BusinessEvolutionChart({ rows, periodLabel, symbol }: {
  rows: EvolutionRow[];
  periodLabel: (period: string) => string;
  symbol: string;
}) {
  const { t, i18n } = useTranslation();
  const money = useReportMoney();
  const [group, setGroup] = useState<keyof typeof series>("finances");
  const [period, setPeriod] = useState("");
  const financial = group === "finances";
  const labels = {
    revenue: t("report_collections"), expenses: t("report_recorded_expenses"),
    customersServed: t("business_evolution_customers_served"), newCustomers: t("business_evolution_new_customers"),
    profit: t("report_period_balance"),
  };
  const hasData = (row: EvolutionRow) => row.hasFinancialData !== false || (!financial && row.customersServed > 0);
  const selected = rows.find(row => row.period === period) ?? rows[rows.length - 1];
  const metrics = series[group];
  const detailKeys = financial ? (["revenue", "expenses", "profit"] as const) : (["customersServed", "newCustomers"] as const);
  const compact = new Intl.NumberFormat(i18n.language, { notation: "compact", maximumFractionDigits: 1 });
  const formatValue = (value: number) => financial ? money(value) : value.toLocaleString(i18n.language);
  const empty = t("chart_no_data");
  const chartRows = rows.map(row => hasData(row) ? row : {
    period: row.period, revenue: null, expenses: null, customersServed: null, newCustomers: null,
  });
  return <div className="min-w-0 space-y-3" data-testid="business-evolution-chart">
    <div className="inline-flex rounded-lg border p-1" role="group" aria-label={t("business_evolution_indicators")}>
      {(["finances", "customers"] as const).map(option =>
        <button type="button" key={option} aria-pressed={group === option} onClick={() => setGroup(option)}
          className={cn("rounded-md px-4 py-2 text-sm font-medium", group === option && "bg-primary text-primary-foreground")}>
          {t(option === "finances" ? "chart_finances" : "customers")}
        </button>)}
    </div>
    {rows.some(hasData) ? <>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {metrics.map(metric => <span key={metric.key}><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: metric.color }} />{labels[metric.key]}</span>)}
      </div>
      <p className="text-xs text-muted-foreground">{financial ? symbol : t("customers")}</p>
      <ResponsiveContainer width="100%" height={190}>
        <BarChart data={chartRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          onClick={event => { if (typeof event?.activeLabel === "string") setPeriod(event.activeLabel); }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="period" tickFormatter={periodLabel} minTickGap={12} tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} width={44} tickFormatter={value => compact.format(value)} tick={{ fontSize: 11 }} />
          <Tooltip content={() => null} />
          {metrics.map(metric => <Bar key={metric.key} dataKey={metric.key} name={labels[metric.key]}
            fill={metric.color} maxBarSize={22} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
      {selected && <div className="rounded-lg bg-muted/40 p-3">
        <label className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {t("period")}
          <select className="min-h-10 rounded-md border bg-background px-2" data-testid="evolution-period"
            value={selected.period} onChange={event => setPeriod(event.target.value)}>
            {rows.map(row => <option key={row.period} value={row.period}>{periodLabel(row.period)}</option>)}
          </select>
        </label>
        <div aria-live="polite" data-testid="evolution-values" className="mt-2">
          {hasData(selected) ? <dl className="space-y-1 text-sm">{metrics.map(metric =>
            <div key={metric.key} className="flex flex-wrap justify-between gap-x-2">
              <dt>{labels[metric.key]}</dt><dd className="font-semibold tabular-nums">{formatValue(selected[metric.key])}</dd>
            </div>)}</dl> : <p>{empty}</p>}
        </div>
      </div>}
    </> : <p role="status" className="rounded-lg border border-dashed p-4">{empty}</p>}
    {!!rows.length && rows.some(hasData) && <details key={group}>
      <summary className="w-fit cursor-pointer py-2 text-sm font-medium text-primary">{t("chart_view_data")}</summary>
      <div className="max-h-80 overflow-auto" tabIndex={0} role="region" aria-label={t("business_evolution_title")} data-testid="business-evolution-table">
        <table className="w-full text-sm"><thead><tr>
          <th scope="col" className="pr-2 text-left">{t("period")}</th>
          {detailKeys.map(key => <th key={key} scope="col" className="px-1 text-right font-medium">{labels[key]}{financial && <small className="block">{symbol}</small>}</th>)}
        </tr></thead><tbody>
          {rows.map(row => <tr key={row.period} className="border-t">
            <th scope="row" className="py-2 pr-2 text-left font-normal">{periodLabel(row.period)}</th>
            {hasData(row) ? detailKeys.map(key => <td key={key} className="px-1 text-right tabular-nums">{row[key].toLocaleString(i18n.language)}</td>) :
              <td colSpan={detailKeys.length} className="text-right text-muted-foreground">{empty}</td>}
          </tr>)}
        </tbody></table>
      </div>
    </details>}
    <p className="text-xs text-muted-foreground">{t(financial ? "business_evolution_subtitle" : "business_evolution_definition")}</p>
  </div>;
}

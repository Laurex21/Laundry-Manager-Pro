import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useQueries } from "@tanstack/react-query";
import {
  AlarmClock,
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  ChartSpline,
  ChevronDown,
  ChevronRight,
  Clock3,
  MessageCircle,
  RefreshCw,
  Store,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { formatExactDecimal } from "@shared/exact-decimal";
import type { TreasuryReport } from "@shared/site-treasury";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { financialRefresh } from "@/lib/financial-queries";
import { reportLink } from "@/lib/report-selection";
import { consolidate, summarize, type OwnerOverview } from "@/lib/owner-overview";
import { treasuryMoney } from "@/lib/treasury-format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

// Outfit renders narrow no-break spaces almost invisibly on some devices.
const amountText = (value: string, locale: string) =>
  formatExactDecimal(value, locale).replace(/\u202f/g, "\u00a0");

const panel = "min-w-0 rounded-2xl border border-border/75 bg-card shadow-sm";
const tones = {
  violet: "bg-white/20 text-white",
  teal: "bg-emerald-100 text-emerald-700",
  blue: "bg-blue-100 text-blue-700",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-rose-100 text-rose-700",
};
const treasuryURL = "/pilotage?view=treasury";
type Site = { id: number; name: string };
type Refresh = { busy: boolean; failed: boolean; updatedAt: number; refresh: () => void; timeZone?: string };

function ActivityChart({
  series,
  report,
  symbol,
}: {
  series: ReturnType<typeof summarize>["series"];
  report?: string;
  symbol: string;
}) {
  const { t, i18n } = useTranslation();
  const [point, setPoint] = useState<number | null>(null);
  const [detail, setDetail] = useState(false);
  const fmt = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", timeZone: "UTC" });
  const compact = new Intl.NumberFormat(i18n.language, { notation: "compact", maximumFractionDigits: 1 });
  const date = (day: string) => fmt.format(new Date(day + "T12:00Z"));
  const lines = [
    { key: "revenue", color: "#6956f5", label: t("total_revenue") },
    { key: "expenses", color: "#0ba58b", label: t("expenses") },
  ] as const;
  const values = series.flatMap((row) => [Number(row.revenue), Number(row.expenses)]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const raw = (high - low || 3) / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = Math.ceil(raw / unit) * unit;
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step || (min === 0 ? step * 3 : 0);
  const y = (amount: string | number) => 5 + (90 * (max - Number(amount))) / (max - min);
  const x = (index: number) => (100 * index) / (series.length - 1);
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, idx) => min + idx * step);
  const active = point !== null ? series[point] : null;
  return (
    <section className={cn(panel, "p-3.5 sm:p-6")} data-testid="activity-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm sm:text-xl">
          {t("owner_activity")} · {date(series[0].day)} – {date(series[series.length - 1].day)}
        </h2>
        {report && (
          <Link
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary sm:text-sm"
            href={report}
          >
            {t("owner_report")}
            <ArrowRight className="size-4" />
          </Link>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground sm:text-sm">
        {lines.map((l) => (
          <span className="flex items-center gap-1.5" key={l.key}>
            <span style={{ background: l.color }} className="size-2.5 rounded-full" />
            {l.label}
          </span>
        ))}
        <span className="ml-auto">{symbol}</span>
      </div>
      <div className="relative focus-within:ring-2 focus-within:ring-primary/30 mb-5 ml-11 mr-3 mt-2 h-[105px] sm:mb-7 sm:mt-3 sm:ml-16 sm:h-48">
        {ticks.map((value) => (
          <div className="absolute inset-x-0 border-t border-dashed" style={{ top: y(value) + "%" }} key={value}>
            <span className="absolute right-[102%] -translate-y-1/2 whitespace-nowrap text-[10px] text-muted-foreground sm:text-xs">
              {compact.format(value)}
            </span>
          </div>
        ))}
        <svg
          className="absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id="revenue-fade" x2="0" y2="1">
              <stop stopColor="#6956f5" stopOpacity=".21" />
              <stop offset="1" stopColor="#6956f5" stopOpacity="0" />
            </linearGradient>
          </defs>
          {lines.map((line) => {
            const d = series
              .map((row, j) => {
                if (!j) return "M0 " + y(row[line.key]);
                const mid = (x(j - 1) + x(j)) / 2;
                return `C${mid} ${y(series[j - 1][line.key])} ${mid} ${y(row[line.key])} ${x(j)} ${y(
                  row[line.key]
                )}`;
              })
              .join(" ");
            return (
              <g key={line.key}>
                {line.key === "revenue" && <path d={d + " V" + y(0) + " H0Z"} fill="url(#revenue-fade)" />}
                <path d={d} stroke={line.color} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="2.5" />
              </g>
            );
          })}
        </svg>
        {series.map((row, j) => (
          <div key={row.day} style={{ left: x(j) + "%" }} className="absolute inset-y-0">
            {series.length === 7 || j === point
              ? lines.map((l) => (
                  <span
                    key={l.key}
                    style={{ top: y(row[l.key]) + "%", borderColor: l.color }}
                    className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-card"
                  />
                ))
              : null}
            {(j % Math.ceil((series.length - 1) / 6) === 0 || j === series.length - 1) && (
              <span className="absolute top-full -translate-x-1/2 text-xs text-muted-foreground">
                {row.day.slice(-2)}
              </span>
            )}
          </div>
        ))}
        <input
          type="range"
          className="absolute inset-0 h-full w-full cursor-crosshair opacity-0"
          min="0"
          max={series.length - 1}
          value={point ?? series.length - 1}
          onFocus={() => setPoint(point ?? series.length - 1)}
          onBlur={() => setPoint(null)}
          onChange={(e) => setPoint(Number(e.target.value))}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse")
              setPoint(
                Math.round(
                  ((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth) *
                    (series.length - 1)
                )
              );
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setPoint(null);
          }}
          aria-label={t("owner_per_day")}
          aria-valuetext={
            active
              ? date(active.day) + " " + lines.map((l) => l.label + " " + active[l.key]).join(", ")
              : undefined
          }
        />
        {active && (
          <div className="pointer-events-none absolute -top-2 left-1/2 w-max max-w-full -translate-x-1/2 rounded-lg border bg-popover p-2 text-xs shadow">
            <strong>{date(active.day)}</strong>
            {lines.map((l) => (
              <div key={l.key}>
                {l.label} · {formatExactDecimal(active[l.key], i18n.language)} {symbol}
              </div>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"
        onClick={() => setDetail(!detail)}
        aria-expanded={detail}
      >
        {t("owner_per_day")}
        <ChevronDown className={cn("size-4", detail && "rotate-180")} />
      </button>
      {detail && (
        <table className="mt-2 w-full table-fixed text-right text-xs tabular-nums [overflow-wrap:anywhere]">
          <thead>
            <tr>
              <th className="w-1/4 text-left">{t("date")}</th>
              {lines.map((l) => (
                <th key={l.key}>{l.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((row) => (
              <tr key={row.day} className="border-t">
                <td className="py-2 text-left">{date(row.day)}</td>
                {lines.map((l) => (
                  <td key={l.key}>{formatExactDecimal(row[l.key], i18n.language)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Metric({
  title,
  icon: Icon,
  tone,
  amount,
  unit,
  hint,
  href,
  explanation,
}: {
  title: string;
  icon: LucideIcon;
  tone: keyof typeof tones;
  amount?: string | null;
  unit: string;
  hint: ReactNode;
  href?: string;
  explanation?: string;
}) {
  const { i18n } = useTranslation();
  const formatted = amount == null ? "—" : amountText(amount, i18n.language);
  const content = (
    <>
      <div className="flex items-center gap-1.5 text-[12px] min-[390px]:text-[13px] font-semibold sm:text-sm">
        <span className={cn("rounded-lg p-1.5 sm:p-2", tones[tone])}>
          <Icon className="size-3.5 sm:size-5" />
        </span>
        {title}
      </div>
      <p
        className={cn(
          "my-2 font-display font-semibold leading-tight tracking-normal tabular-nums [overflow-wrap:anywhere] sm:my-3",
          formatted.length > 11 ? "text-base sm:text-xl" : "text-[clamp(1.12rem,5.6vw,1.5rem)] xl:text-[1.8rem]"
        )}
      >
        {formatted}{" "}
        {amount != null && (
          <span className="font-sans text-[11px] font-medium tracking-normal opacity-80 sm:text-sm">{unit}</span>
        )}
      </p>
      <div className={cn("text-xs sm:text-[13px]", tone === "violet" ? "text-white/95" : "text-muted-foreground")}>
        {hint}
      </div>
    </>
  );
  const style = cn(
    panel,
    "block px-2.5 py-2.5 sm:p-5",
    tone === "violet" && "border-transparent bg-gradient-to-br from-[#5441d9] to-[#705cf8] text-white"
  );
  return href ? (
    <Link href={href} title={explanation} className={cn(style, "transition-shadow hover:shadow-md")}>
      {content}
    </Link>
  ) : (
    <div title={explanation} className={style}>
      {content}
    </div>
  );
}

export function OwnerDashboard({
  data,
  today,
  sites,
  refresh,
}: {
  data: OwnerOverview;
  today: string;
  sites: Site[];
  refresh: Refresh;
}) {
  const { t, i18n } = useTranslation();
  const { user, currentSite, canAccess, switchSite, isSwitchingSite } = useAuth();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol().trim();
  const locale = i18n.language;
  const [days, setDays] = useState(7);
  const [showSites, setShowSites] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const late = data.late;
  const paid = canAccess("reports") && canAccess("pilotage");
  const books = useQueries({
    queries: paid
      ? sites.map((site) => ({
          ...financialRefresh,
          queryKey: [`/api/reports/treasury/${site.id}`, user?.id, "owner-summary"],
          select: (book: TreasuryReport | null) => book,
        }))
      : [],
  });
  const failed = books.some((q) => q.isError);
  const cash = consolidate(books.map((q) => q.data));
  const pending = books.some((q) => q.isPending);
  const totals = summarize(data, today, days);
  const report = paid
    ? reportLink("/pilotage", {
        site: "current",
        start: totals.start,
        end: today,
        preset: null,
        granularity: "day",
      })
    : undefined;
  const labels = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const agencies = sites
    .map((s) => ({ ...s, revenue: totals.bySite.get(s.id) ?? "0" }))
    .sort((a, b) => Number(b.revenue) - Number(a.revenue));
  const compare = (amount: string, previous: string, highlight = false) => {
    const change = Number(previous) > 0 ? (Number(amount) / Number(previous) - 1) * 100 : null;
    if (change === null) return t("owner_days", { n: days });
    return (
      <span className="inline-flex flex-wrap items-center gap-1 text-[11px] sm:text-xs">
        <b
          className={cn(
            "rounded-md px-1 py-0.5",
            highlight ? "bg-white/20" : change < 0 ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"
          )}
        >
          {change.toLocaleString(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" })} %
        </b>
        {t("owner_compare", { n: days })}
      </span>
    );
  };
  const actions: { title: string; href: string; icon: LucideIcon; tone: keyof typeof tones }[] = [];
  if (late)
    actions.push({
      title: t("owner_late", { count: late }),
      href: "/orders?status=late&day=" + today + (data.dayStart ? "&before=" + data.dayStart : ""),
      icon: AlarmClock,
      tone: "red",
    });
  if (data.due.count)
    actions.push({
      title: t("owner_due_count", { count: data.due.count }),
      href: "/orders?status=unpaid",
      icon: MessageCircle,
      tone: "amber",
    });
  if (cash.unallocated && !failed && !pending)
    actions.push({
      title: t("owner_assign", { count: cash.unallocated }),
      href: treasuryURL + "&section=movements&filter=unallocated",
      icon: ArrowLeftRight,
      tone: "blue",
    });
  const stamp = Math.min(refresh.updatedAt, ...books.map((q) => q.dataUpdatedAt));
  const busy = refresh.busy || books.some((q) => q.isFetching);
  const retry = () => {
    refresh.refresh();
    books.forEach((q) => void q.refetch());
  };
  return (
    <div className="space-y-3 lg:space-y-5" data-testid="owner-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl min-[370px]:text-2xl sm:text-3xl">{t("pilotage_overview")}</h1>
          <p className="mt-1 hidden text-sm text-muted-foreground sm:block">
            {labels.formatRange(new Date(totals.start + "T12:00Z"), new Date(today + "T12:00Z"))}
          </p>
        </div>
        <div className="flex items-center gap-1 sm:gap-3">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={retry}
            aria-label={t("financial_refresh")}
            title={t("financial_refresh")}
            className="h-10 px-2 text-muted-foreground"
          >
            <RefreshCw className={cn("size-4", busy && "animate-spin")} />
            {stamp > 0 && (
              <span className="hidden text-xs md:block">
                {t("financial_updated", {
                  time: new Date(stamp).toLocaleString(locale, {
                    timeZone: refresh.timeZone,
                    dateStyle: "short",
                    timeStyle: "short",
                  }),
                })}
              </span>
            )}
          </Button>
          <label className="relative flex min-h-10 focus-within:ring-2 focus-within:ring-ring items-center gap-2 rounded-xl border bg-card px-2.5 text-sm font-semibold sm:px-4">
            <CalendarDays className="size-4" />
            <span className="hidden sm:inline">{t("owner_days", { n: days })}</span>
            <span className="sm:hidden">{t("owner_short", { n: days })}</span>
            <ChevronDown className="size-4" />
            <select
              aria-label={t("owner_period")}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {t("owner_days", { n })}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {(refresh.failed || failed) && (
        <p role="alert" className="text-sm text-destructive">
          {t("financial_refresh_failed")}{" "}
          <button onClick={retry} className="underline">
            {t("retry")}
          </button>
        </p>
      )}
      <div
        className={cn("grid grid-cols-2 gap-3 xl:gap-5", paid ? "lg:grid-cols-4" : "sm:grid-cols-3")}
        data-testid="owner-kpis"
      >
        <Metric
          title={t("total_revenue")}
          icon={ChartSpline}
          tone="violet"
          amount={totals.revenue}
          unit={symbol}
          hint={compare(totals.revenue, totals.previousRevenue, true)}
          href={report}
        />
        <Metric
          title={t("net_profit")}
          icon={TrendingUp}
          tone="teal"
          amount={totals.profit}
          unit={symbol}
          hint={compare(totals.profit, totals.previousProfit)}
          href={report}
          explanation={t("owner_profit_help")}
        />
        {paid && (
          <Metric
            title={t("pilotage_treasury")}
            icon={Wallet}
            tone="blue"
            amount={failed ? null : cash.balance}
            unit={cash.currency ? treasuryMoney(cash.currency, locale).symbol : symbol}
            hint={
              failed
                ? t("owner_unavailable")
                : pending
                ? "…"
                : cash.balance != null
                ? t("owner_current")
                : sites.length > 1
                ? t("owner_choose")
                : t("owner_open")
            }
            href={treasuryURL}
          />
        )}
        <Metric
          title={t("owner_due")}
          icon={Clock3}
          tone="amber"
          amount={data.due.amount}
          unit={symbol}
          hint={t("owner_due_count", { count: data.due.count })}
          href="/orders?status=unpaid"
        />
      </div>
      <div className={cn("grid gap-5", !currentSite && sites.length > 1 && "xl:grid-cols-[1.75fr_1fr]")}>
        <ActivityChart key={days} series={totals.series} symbol={symbol} report={report} />
        {!currentSite && sites.length > 1 && (
          <section className={cn(panel, "order-last hidden p-5 xl:block")} data-testid="agency-shares">
            {renderAgencies()}
          </section>
        )}
      </div>
      <section className="space-y-1 sm:space-y-3" data-testid="owner-tasks">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl">{t("owner_today")}</h2>
          {actions.length > 1 && (
            <button
              className="min-h-9 text-sm font-semibold text-primary md:hidden"
              onClick={() => setShowAll(!showAll)}
              aria-expanded={showAll}
            >
              {t(showAll ? "owner_less" : "owner_more")} <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
        {!actions.length && !failed && !pending && late != null && (
          <p className="text-sm text-muted-foreground">{t("owner_none")}</p>
        )}
        {late == null && (
          <p className="text-sm text-muted-foreground">
            {t("owner_late_filter")} · {t("owner_unavailable")}
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {actions.map(({ href, title, icon: Icon, tone }, idx) => (
            <Link
              key={href}
              href={href}
              className={cn(
                panel,
                "flex items-center gap-3 p-3 text-sm font-semibold hover:border-primary sm:p-5",
                idx > 0 && !showAll && "hidden md:flex"
              )}
            >
              <span className={cn("rounded-xl p-2.5", tones[tone])}>
                <Icon className="size-5" />
              </span>
              {title}
              <ChevronRight className="ml-auto size-4 shrink-0" />
            </Link>
          ))}
        </div>
      </section>
      {!currentSite && sites.length > 1 && (
        <section className={cn(panel, "p-4 xl:hidden")}>{renderAgencies()}</section>
      )}
    </div>
  );

  function renderAgencies() {
    return (
      <>
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl">{t("owner_agencies")}</h2>
          <Store className="size-5" />
        </div>
        {agencies.slice(0, showSites ? undefined : 3).map((site, index) => {
          const share = Number(totals.revenue) > 0 ? (100 * Number(site.revenue)) / Number(totals.revenue) : 0;
          return (
            <button
              type="button"
              key={site.id}
              onClick={() => switchSite(site.id)}
              disabled={isSwitchingSite}
              className="mt-4 block w-full rounded-md text-left text-sm hover:text-primary"
            >
              <span className="flex flex-wrap justify-between gap-1">
                <span className="break-words">{site.name}</span>
                <b>
                  {formatExactDecimal(site.revenue, locale)} {symbol}
                </b>
              </span>
              <span className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-2 flex-1 rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: Math.max(0, Math.min(share, 100)) + "%",
                      background: ["#6956f5", "#2582ca", "#11a692"][index % 3],
                    }}
                  />
                </span>
                {share.toLocaleString(locale, { maximumFractionDigits: 1 })} %
              </span>
              {showSites && (
                <span className="mt-2 block text-xs text-muted-foreground">
                  {t("owner_compare", { n: days })} ·{" "}
                  {amountText(totals.previousBySite.get(site.id) ?? "0", locale)} {symbol}
                </span>
              )}
            </button>
          );
        })}
        <div className="mt-6 border-t pt-4 text-sm font-semibold text-primary">
          <button
            className="flex min-h-9 w-full items-center justify-between"
            onClick={() => setShowSites(!showSites)}
            aria-expanded={showSites}
          >
            {t(showSites ? "owner_less" : "owner_compare_sites")}
            <ChevronDown className={cn("size-4", showSites && "rotate-180")} />
          </button>
          {showSites && (
            <p className="mt-2 text-muted-foreground">
              {t("total_revenue")} · {formatExactDecimal(totals.revenue, locale)} {symbol}
            </p>
          )}
        </div>
      </>
    );
  }
}

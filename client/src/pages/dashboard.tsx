import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { phoneProblem } from "@/lib/order-whatsapp";
import { OrderIdentity } from "@/components/order-identity";
import { ReceptionDashboard, ReceptionSitePicker } from "@/components/reception-overview";
import { isReceptionRole } from "@/lib/reception";
import { OwnerDashboard } from "@/components/owner-overview";
import { FinancialRefresh } from "@/components/financial-refresh";
import { financialRefresh } from "@/lib/financial-queries";
import { CustomerFollowUpNotice } from "@/components/customer-follow-up-notice";
import { AccessNotice } from "@/components/access-notice";
import { historicalSite, requireOk } from "@/lib/access-feedback";
import { useStats } from "@/hooks/use-stats";
import { PendingCancellations } from "@/components/pending-cancellations";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { useAuth } from "@/hooks/use-auth";
import {
  ShoppingBag, Users, DollarSign, Clock, ChevronRight, Plus,
  AlertCircle, AlertTriangle, Info, Building2, MapPin, UserCheck,
  TrendingUp, CalendarDays, Package, CreditCard, Wallet, RotateCcw, FileText, MessageCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { orderDisplayLabel } from "@/lib/order-display";
import { formatBusinessDateTime } from "@/lib/date-time";
import { useWhatsAppLauncher, whatsappRequestFromUrl } from "@/components/whatsapp-launcher";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";
import { cn } from "@/lib/utils";

function dateLocaleFor(language: string) {
  if (language.startsWith("fr")) return fr;
  if (language.startsWith("pt")) return pt;
  return enUS;
}

function shortReportingDate(value: string, language: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${value}T12:00:00Z`));
}

function endOfReportingWeek(monday: string): string {
  const sunday = new Date(`${monday}T12:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return sunday.toISOString().slice(0, 10);
}

const QUEUE_STAGES = [
  { key: "received", colorCls: "text-amber-700 bg-amber-50 border-amber-100 dark:bg-amber-950/20 dark:border-amber-900/30 dark:text-amber-400" },
  { key: "washing",  colorCls: "text-sky-700 bg-sky-50 border-sky-100 dark:bg-sky-950/20 dark:border-sky-900/30 dark:text-sky-400" },
  { key: "ready",    colorCls: "text-emerald-700 bg-emerald-50 border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900/30 dark:text-emerald-400" },
  { key: "delivered",colorCls: "text-muted-foreground bg-muted/40 border-border/40" },
];

export default function Dashboard() {
  const { user, userRole, currentSite, canAccess } = useAuth();
  if (!historicalSite(user) && canAccess("dashboard") && canAccess("orders")
      && isReceptionRole(userRole, user?.accessProfile?.title)) {
    if (!currentSite) return <ReceptionSitePicker />;
    return <ReceptionDashboard key={JSON.stringify([user?.id, currentSite.id, user?.accessProfile])} />;
  }
  return <GeneralDashboard />;
}

function GeneralDashboard() {
  const { openWhatsApp } = useWhatsAppLauncher();
  const { canContactCustomers, currentSite, allSites, isOwner, userRole, switchSite, isSwitchingSite, hasFeature, user, canAccess } = useAuth();
  const historical = historicalSite(user);
  const canAnalyze = hasFeature("reports") && !historical;
  const scope = [user?.id, currentSite?.id ?? "all"] as const;
  const statsQuery = useStats(scope);
  const stats = statsQuery.data;
  const { data: recentOrders, isLoading: ordersLoading, isError: recentFailed, refetch: retryRecent } = useQuery<any[]>({
    queryKey: ["/api/orders", "recent", ...scope, user?.accessProfile],
    enabled: userRole !== "custom" || canAccess("orders"),
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/orders?view=recent", { credentials: "include", signal });
      await requireOk(res);
      return res.json();
    },
  });
  const dashboard = useQuery<any>({
    ...financialRefresh,
    queryKey: ["/api/analytics/dashboard", ...scope],
  });
  const dashData = dashboard.data;

  const showFollowUp = !historical && (userRole !== "custom" || canAccess("customerFollowUps"));
  const followUp = useQuery<{ count: number }>({
    queryKey: ["/api/analytics/customer-follow-up-summary", ...scope],
    enabled: showFollowUp,
    queryFn:async()=>{const res=await fetch("/api/analytics/customer-follow-up-summary",{credentials:"include"});await requireOk(res);return res.json();},
    refetchInterval:60_000,refetchOnWindowFocus:true,
  });
  const storage = useQuery<any[]>({
    enabled: canAnalyze && (userRole !== "custom" || canAccess("analytics")),
    queryKey: ["/api/analytics/storage-occupancy", currentSite?.id ?? "all"],
    // Storage alerts are operational data shared by the whole team. Refresh
    // them while the dashboard is open so pickups recorded elsewhere disappear
    // without requiring a manual page reload.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const showCredit = userRole !== "custom" || canAccess("analytics");
  const creditQuery = useQuery<any>({
    ...financialRefresh,
    enabled: showCredit,
    queryKey: ["/api/analytics/credit-summary", ...scope],
    queryFn: () => fetch("/api/analytics/credit-summary", { credentials: "include" }).then((res) => {
      if (!res.ok) throw new Error("Failed to load credit summary");
      return res.json();
    }),
  });
  const creditSummary = creditQuery.data;
  const indicators = showCredit ? [dashboard, statsQuery, creditQuery] : [dashboard, statsQuery];
  const { data: garmentReturns = [] } = useQuery<any[]>({
    enabled: userRole !== "custom" || canAccess("qualityOperations"),
    queryKey: ["/api/garment-returns", currentSite?.id ?? "all"],
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const { data: dailyReports = [] } = useQuery<any[]>({
    enabled: userRole !== "custom" || canAccess("dailyReports"),
    queryKey: ["/api/daily-site-reports", currentSite?.id ?? "all"],
    queryFn: () => fetch("/api/daily-site-reports", { credentials: "include" }).then((response) => response.ok ? response.json() : []),
    refetchOnWindowFocus: true,
  });
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const money = (value: unknown) => `${Number(value || 0).toLocaleString(i18n.language, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${symbol}`;
  const weekPeriod = dashData?.weekStartDate && dashData?.reportingDate
    ? `${shortReportingDate(dashData.weekStartDate, i18n.language)} – ${shortReportingDate(endOfReportingWeek(dashData.weekStartDate), i18n.language)} · ${t('week_to_date')}`
    : undefined;
  const monthPeriod = dashData?.reportingDate
    ? `${shortReportingDate(`${dashData.reportingDate.slice(0, 7)}-01`, i18n.language)} – ${shortReportingDate(dashData.reportingDate, i18n.language)}`
    : undefined;

  const isAllSitesMode = isOwner && currentSite === null;
  const sitesOverview: any[] = dashData?.sitesOverview ?? [];
  const siteCount = dashData?.siteCount ?? allSites.length;
  const latestOrders = recentOrders?.slice().sort((a: any, b: any) => b.id - a.id).slice(0, 6) || [];
  const readyForPickup: any[] = dashData?.readyForPickup ?? [];
  const overduePickupById = new Map(((canAnalyze ? storage.data : undefined) ?? []).map((order: any) => [order.id, order]));
  const overduePickupCount = overduePickupById.size;
  const churnCount = showFollowUp ? (followUp.data?.count ?? 0) : 0;
  const openReturnCount = garmentReturns.filter((item) => !["rejected", "resolved"].includes(item.returnCase.status)).length;
  const unacknowledgedReportCount = dailyReports.filter((item) => item.report.status === "submitted").length;

  if (statsQuery.isLoading || dashboard.isLoading) return <DashboardSkeleton />;

  const overview = isOwner && !historical && dashData?.reportingDate && dashData.ownerOverview;
  const overviewSites = currentSite ? [currentSite] : sitesOverview;
  const refresh = {
    updatedAt: Math.min(...indicators.map(query => query.dataUpdatedAt)),
    timeZone: dashData?.timeZone,
    busy: indicators.some(query => query.isFetching),
    failed: indicators.some(query => query.isError),
    refresh: () => indicators.forEach(query => void query.refetch()),
  };
  const alerts = dashData?.alerts || [];
  const monthProfit = (dashData?.monthRevenue || 0) - (dashData?.monthExpenses || 0);
  const ordersByStatus = dashData?.ordersByStatus;
  const priorityCount = openReturnCount + unacknowledgedReportCount;
  const hasDistinctOwnerActions = openReturnCount > 0 || unacknowledgedReportCount > 0;

  return (
    <div className="space-y-5 page-fade-in" data-testid="dashboard-global-redesign">

      <PendingCancellations />
      {overview && (
        <OwnerDashboard key={JSON.stringify(scope)} data={overview} today={dashData.reportingDate}
          sites={overviewSites} refresh={refresh} />
      )}
      {!overview && <>
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#082D5B]/10 bg-card p-4 shadow-[0_1px_3px_rgba(8,45,91,0.05)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#082D5B] dark:text-foreground" data-testid="text-dashboard-title">
            {t('dashboard')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{format(dashData?.reportingDate ? new Date(`${dashData.reportingDate}T12:00:00`) : new Date(), "EEEE, MMMM d, yyyy", { locale: dateLocaleFor(i18n.language) })}</p>
        </div>
        {!isAllSitesMode && currentSite && (
          <div className="flex items-center gap-1.5" data-testid="banner-current-site">
            <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground hidden sm:inline">{currentSite.name}</span>
            {currentSite.city && <span className="text-xs text-muted-foreground hidden sm:inline opacity-60">· {currentSite.city}</span>}
            <Badge variant="outline" className="capitalize text-[10px] h-5">{userRole}</Badge>
          </div>
        )}
      </div>

      </>}
      {overview && <h2 className="border-t pt-5 text-xl font-bold text-foreground">{t("owner_summary")}</h2>}
      {/* Operations command strip */}
      <div className="grid w-full min-w-0 grid-cols-2 gap-1.5 rounded-xl border border-[#082D5B]/10 bg-card p-1.5 shadow-[0_1px_2px_rgba(8,45,91,0.04)] sm:max-w-3xl sm:grid-cols-4">
        <Link href="/orders?create=true" className="contents">
          <Button size="sm" className="h-9 w-full rounded-md px-3 text-xs font-medium" data-testid="button-new-order">
            <Plus className="w-3.5 h-3.5 mr-1.5" />{t('new_order')}
          </Button>
        </Link>
        <Link href="/payments" className="contents">
          <Button variant="ghost" size="sm" className="h-9 w-full rounded-md px-3 text-xs">
            <CreditCard className="w-3.5 h-3.5 mr-1.5" />{t('register_payment')}
          </Button>
        </Link>
        <Link href="/pilotage?view=quality" className="contents">
          <Button variant="ghost" size="sm" className={`h-9 w-full rounded-md px-3 text-xs${openReturnCount > 0 ? " text-orange-700 dark:text-orange-400" : ""}`}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            {t('quality_operations_open')}
            {openReturnCount > 0 && <span className="ml-1.5 rounded-sm bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-orange-700 dark:bg-orange-900/40 dark:text-orange-400">{openReturnCount}</span>}
          </Button>
        </Link>
        <Link href="/pilotage?view=daily" className="contents">
          <Button variant="ghost" size="sm" className={`h-9 w-full rounded-md px-3 text-xs${unacknowledgedReportCount > 0 ? " text-blue-700 dark:text-blue-400" : ""}`}>
            <FileText className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            {t('daily_reports')}
            {unacknowledgedReportCount > 0 && <span className="ml-1.5 rounded-sm bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-blue-700 dark:bg-blue-900/40 dark:text-blue-400" aria-label={t("daily_report_unacknowledged", { count: unacknowledgedReportCount })}>{unacknowledgedReportCount}</span>}
          </Button>
        </Link>
      </div>

      {/* All-sites banner */}
      {!overview && isAllSitesMode && (
        <div className="flex items-center gap-3 px-3.5 py-2 rounded-lg bg-primary/5 border border-primary/15" data-testid="banner-all-sites">
          <Building2 className="w-4 h-4 text-primary flex-shrink-0" />
          <p className="text-sm font-medium text-foreground">{t('all_sites_view')}</p>
          <span className="text-xs text-muted-foreground hidden sm:inline">· {t('all_sites_subtitle', { count: siteCount })}</span>
          <Badge variant="secondary" className="ml-auto hidden sm:flex text-xs">{t('consolidated_data')}</Badge>
        </div>
      )}

      {!overview && <>
      <FinancialRefresh {...refresh} />
      {/* Core KPI strip */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="dashboard-core-kpis">
        <MetricCard label={`${t('total_revenue')} · ${t('this_month')}`} value={dashData ? money(dashData.monthRevenue) : "—"} period={monthPeriod} icon={DollarSign} color="green" data-testid="card-month-revenue" />
        <MetricCard label={`${t('net_profit')} · ${t('this_month')}`} value={dashData ? money(monthProfit) : "—"} period={monthPeriod} icon={TrendingUp} color={monthProfit >= 0 ? "green" : "red"} data-testid="card-month-profit" />
        <MetricCard href="/orders?status=received" label={t('pending_orders')} value={stats?.pendingOrders ?? "—"} icon={Clock} color="amber" data-testid="card-pending-orders" />
        <MetricCard href="/orders?status=ready" label={t('ready_for_pickup')} value={dashData ? readyForPickup.length : "—"} icon={Package} color="emerald" data-testid="card-ready-count" />
      </div>
      </>}

      {/* Alerts */}
      {(alerts.length > 0 || churnCount > 0) && (
        <div className="rounded-xl border border-[#082D5B]/10 bg-card p-3 shadow-[0_1px_2px_rgba(8,45,91,0.04)]" data-testid="dashboard-alerts">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#082D5B] dark:text-foreground">{t('alerts')}</p>
            <Badge variant="secondary" className="h-5 text-[10px]">{alerts.length + (churnCount > 0 ? 1 : 0)}</Badge>
          </div>
          <div className="space-y-1.5">
          {alerts.map((alert: any, i: number) => {
            const styles: Record<string, { bg: string; icon: any }> = {
              danger:  { bg: "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/30 dark:border-red-900 dark:text-red-400",    icon: AlertCircle },
              warning: { bg: "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-400", icon: AlertTriangle },
              info:    { bg: "bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/30 dark:border-blue-900 dark:text-blue-400",   icon: Info },
            };
            const s = styles[alert.type] || styles.info;
            const Icon = s.icon;
            const message = t(alert.messageKey, alert.params);
            const detail = alert.detailKey ? t(alert.detailKey, alert.params) : null;
            return (
              <div key={i} className={`flex items-center gap-3 px-3.5 py-2 rounded-lg border text-sm ${s.bg}`} data-testid={`alert-banner-${i}`}>
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span className="font-medium">{typeof message === "string" ? message : alert.messageKey}</span>
                {detail !== null && <span className="ml-1 opacity-75">{typeof detail === "string" ? detail : alert.detailKey}</span>}
              </div>
            );
          })}
          <CustomerFollowUpNotice count={churnCount} canAnalyze={canAnalyze} />
          </div>
        </div>
      )}

      {!historical && (!canAnalyze || followUp.isError || storage.isError) && <AccessNotice kind={!canAnalyze ? (historical ? "historical" : "premium") : undefined} error={followUp.error || storage.error}/> }

      {/* Workflow queue strip */}
      {ordersByStatus && (
        <div data-testid="card-orders-status-chart">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
            {t('order_pipeline')}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {QUEUE_STAGES.map(({ key, colorCls }) => (
              <Link
                href={`/orders?status=${key}`}
                key={key}
                className={`group rounded-lg border px-3 py-2.5 min-w-0 transition-all hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${colorCls}`}
                aria-label={`${t(`stage_${key}` as any)}: ${ordersByStatus[key] ?? 0}`}
              >
                <div>
                  <p className="text-xl font-bold tabular-nums leading-none">{ordersByStatus[key] ?? 0}</p>
                  <p className="mt-1 flex items-center justify-between text-[11px] font-medium opacity-75">
                    {t(`stage_${key}` as any)}
                    <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Supporting period metrics */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" data-testid="dashboard-supporting-kpis">
        <MetricCard href="/orders?period=today" label={t('today_orders')} value={dashData?.todayOrders ?? "—"} icon={ShoppingBag} color="neutral" data-testid="card-today-orders" />
        <MetricCard label={t('today_revenue')} value={dashData ? money(dashData.todayRevenue) : "—"} icon={DollarSign} color="green" data-testid="card-today-revenue" />
        <MetricCard href="/orders?period=week" label={t('week_orders')} value={dashData?.weekOrders ?? "—"} period={weekPeriod} icon={ShoppingBag} color="neutral" data-testid="card-week-orders" />
        <MetricCard label={t('week_revenue')} value={dashData ? money(dashData.weekRevenue) : "—"} period={weekPeriod} icon={DollarSign} color="green" data-testid="card-week-revenue" />
        <MetricCard href="/orders?period=month" label={`${t('total_orders')} · ${t('this_month')}`} value={dashData?.monthOrders ?? "—"} period={monthPeriod} icon={ShoppingBag} color="neutral" data-testid="card-month-orders" />
        <MetricCard href={`/expenses?period=${dashData?.reportingDate?.slice(0, 7) ?? format(new Date(), "yyyy-MM")}`} label={`${t('total_expenses_label')} · ${t('this_month')}`} value={dashData ? money(dashData.monthExpenses) : "—"} period={monthPeriod} icon={DollarSign} color="red" data-testid="card-month-expenses" />
      </div>
      <div className="space-y-3">
        {Number(creditSummary?.totalCreditBalance ?? 0) > 0 && (
          <Link href="/customers?filter=credit">
            <div className="cursor-pointer" data-testid="card-credit-liability">
              <MetricCard
                label={t("credit_to_honor", { count: creditSummary.clientsWithCredit })}
                value={money(creditSummary.totalCreditBalance)}
                icon={Wallet}
                color="emerald"
              />
            </div>
          </Link>
        )}
      </div>

      {/* Sites overview (owner / all-sites mode) */}
      {!overview && isAllSitesMode && sitesOverview.length > 0 && (
        <Card className="border-border/50" data-testid="card-sites-overview">
          <CardHeader className="pb-2 pt-4 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-muted-foreground" />{t('sites_overview')}
              </CardTitle>
              <Link href="/settings">
                <Button variant="ghost" size="sm" className="text-muted-foreground text-xs h-7">
                  {t('settings')} <ChevronRight className="w-3 h-3 ml-1" />
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="divide-y divide-border/40">
              {sitesOverview.map((site: any) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => switchSite(site.id)}
                  disabled={isSwitchingSite}
                  className="flex w-full items-center gap-3 py-2.5 first:pt-0 last:pb-0 text-left rounded-md transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
                  data-testid={`button-site-${site.id}`}
                >
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground leading-tight truncate">{site.name}</p>
                    {site.city && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <MapPin className="w-2.5 h-2.5" />{site.city}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-xs text-muted-foreground">
                      <UserCheck className="w-3 h-3 inline mr-0.5" />{t('site_members', { count: site.memberCount })}
                    </span>
                    <Badge variant={site.isActive ? "default" : "secondary"} className="text-[10px]">
                      {site.isActive ? "Active" : "Inactive"}
                    </Badge>
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main grid: Recent Orders + Sidebar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">

        {/* Recent Orders */}
        <Card className="border-[#082D5B]/10 shadow-[0_1px_3px_rgba(8,45,91,0.05)] xl:col-span-2" data-testid="card-recent-orders">
          <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-semibold">{t('recent_orders')}</CardTitle>
            <Link href="/orders">
              <Button variant="ghost" size="sm" className="text-muted-foreground text-xs h-7">
                {t('view_all')} <ChevronRight className="w-3 h-3 ml-1" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {ordersLoading ? (
              <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full rounded" />)}</div>
            ) : recentFailed ? (
              <div role="alert">{t("financial_refresh_failed")} <Button variant="outline" onClick={() => void retryRecent()}>{t("retry")}</Button></div>
            ) : latestOrders.length === 0 ? (
              <div className="flex items-center justify-center py-8 text-sm text-muted-foreground border border-dashed border-border/50 rounded-lg">
                {t('no_orders_yet')}
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {latestOrders.map((order: any) => (
                  <div key={order.id} className="group flex items-center justify-between py-2.5 hover:bg-muted/30 px-1 rounded transition-colors" data-testid={`row-order-${order.id}`}>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground leading-tight">{order.customer?.name}</span>
                      <OrderIdentity order={order} />
                      <span className="text-xs text-muted-foreground">{format(new Date(order.createdAt), "MMM d", { locale: dateLocaleFor(i18n.language) })}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={order.status} />
                      <span className="w-28 text-right font-mono text-sm">{money(order.totalAmount)}</span>
                      <Link href={`/orders/${order.id}`}>
                        <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity">
                          <ChevronRight className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Sidebar */}
        <div className="space-y-4" data-testid="dashboard-action-center">

          {hasDistinctOwnerActions && <Card className="border-[#082D5B]/10 shadow-[0_1px_3px_rgba(8,45,91,0.05)]" data-testid="card-owner-actions">
            <CardHeader className="px-4 pb-2 pt-4">
              <CardTitle className="flex items-center justify-between text-sm font-semibold text-[#082D5B] dark:text-foreground">
                {t('what_should_owner_do')}
                <Badge variant="secondary" className="text-[10px]">{priorityCount}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-4 pb-4">
              {openReturnCount > 0 && <ActionRow href="/pilotage?view=quality" label={`${openReturnCount} ${t('quality_operations_open')}`} tone="orange" />}
              {unacknowledgedReportCount > 0 && <ActionRow href="/pilotage?view=daily" label={`${unacknowledgedReportCount} ${t('daily_reports')}`} tone="blue" />}
              {priorityCount === 0 && <p className="rounded-lg border border-dashed border-border/50 py-4 text-center text-xs text-muted-foreground">{t('no_alerts')}</p>}
            </CardContent>
          </Card>}

          {/* Ready for Pickup */}
          <Card className={overduePickupCount > 0 ? "border-orange-200 dark:border-orange-900/60" : "border-border/50"} data-testid="card-ready-for-pickup">
            <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {overduePickupCount > 0 ? t('overdue_pickups') : t('ready_for_pickup')}
                {readyForPickup.length > 0 && (
                  <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-0 text-[10px] h-4 px-1">
                    {readyForPickup.length}
                  </Badge>
                )}
                {overduePickupCount > 0 && (
                  <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 border-0 text-[10px] h-4 px-1">
                    {overduePickupCount} {t('delays_overdue')}
                  </Badge>
                )}
              </CardTitle>
              {readyForPickup.length > 0 && (
                <Button asChild variant="ghost" size="sm" className="text-muted-foreground text-xs h-7">
                  <Link href="/orders?status=ready">
                    {t('view_all')} <ChevronRight aria-hidden="true" className="w-3 h-3 ml-1" />
                  </Link>
                </Button>
              )}
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {readyForPickup.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3 text-center border border-dashed border-border/40 rounded-lg">
                  {t('no_pending_pickups')}
                </p>
              ) : (
                <div className="divide-y divide-border/30">
                  {readyForPickup.slice(0, 5).map((order: any) => {
                    const overdueOrder: any = overduePickupById.get(order.id);
                    const phone = orderWhatsAppPhone(order.customer?.phone);
                    const reminderUrl = overdueOrder?.whatsappUrl;
                    return (
                      <div key={order.id} className="flex items-center justify-between gap-3 py-2" data-testid={`row-ready-${order.id}`}>
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-tight truncate">{order.customer?.name}</p>
                          <OrderIdentity order={order} />
                          <p className="text-xs text-muted-foreground">
                            {money(order.totalAmount)}
                            {overdueOrder && <> · <span className="text-orange-700 dark:text-orange-400">{t('days_value', { count: overdueOrder.daysWaiting })} · {t('delays_overdue')}</span></>}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {canContactCustomers && overdueOrder && (
                            <div className="grid justify-items-center gap-1">
                            <Button disabled={!phone || !reminderUrl}
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-[#128C7E] hover:bg-emerald-50 hover:text-[#128C7E] disabled:text-muted-foreground"
                              onClick={() => { if (phone && reminderUrl) openWhatsApp({...whatsappRequestFromUrl(reminderUrl),phone}); }}
                              aria-label={`WhatsApp ${order.customer?.name ?? ""} ${orderDisplayLabel(order, i18n.language)}`}
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            {!phone&&<small className="max-w-24">{phoneProblem(order.customer?.phone,i18n.language)}</small>}
                            </div>
                          )}
                          <Button asChild variant="ghost" size="icon" className="h-7 w-7">
                            <Link href={`/orders/${order.id}`} aria-label={`${t('view_order')} ${order.customer?.name ?? ''} ${orderDisplayLabel(order, i18n.language)}`}>
                              <ChevronRight aria-hidden="true" className="w-3.5 h-3.5 text-muted-foreground" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Quick Actions */}
          <div>
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{t('quick_actions')}</p>
            <div className="rounded-lg border border-border/50 bg-card overflow-hidden divide-y divide-border/30">
              <Link href="/customers">
                <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-foreground hover:bg-muted/30 transition-colors cursor-pointer" data-testid="button-add-customer">
                  <Users className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />{t('add_customer')}
                </div>
              </Link>
              <Link href="/expenses">
                <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-foreground hover:bg-muted/30 transition-colors cursor-pointer" data-testid="button-log-expense">
                  <DollarSign className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />{t('log_expense')}
                </div>
              </Link>
              {isOwner && (
                <Link href="/settings">
                  <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-foreground hover:bg-muted/30 transition-colors cursor-pointer" data-testid="button-manage-sites">
                    <Building2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />{t('sites')}
                  </div>
                </Link>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value, period, icon: Icon, color, href, ...props }: any) {
  const iconCls: Record<string, string> = {
    neutral: "text-muted-foreground",
    green:   "text-emerald-600 dark:text-emerald-400",
    amber:   "text-amber-600 dark:text-amber-400",
    emerald: "text-emerald-600 dark:text-emerald-400",
    red:     "text-red-600 dark:text-red-400",
    blue:    "text-blue-600 dark:text-blue-400",
    orange:  "text-orange-600 dark:text-orange-400",
    indigo:  "text-indigo-600 dark:text-indigo-400",
  };
  const content = (
    <div className={cn(
      "rounded-xl border border-[#082D5B]/10 bg-card p-3.5 min-w-0 shadow-[0_1px_2px_rgba(8,45,91,0.04)]",
      href && "group h-full cursor-pointer transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_8px_24px_rgba(8,45,91,0.08)]"
    )} {...props}>
      <div className="flex items-center justify-between mb-1">
        <p className="text-[11px] text-muted-foreground leading-tight truncate">{label}</p>
        <div className="flex items-center gap-1">
          <Icon className={`w-3 h-3 flex-shrink-0 ${iconCls[color] ?? iconCls.neutral}`} aria-hidden="true" />
          {href && <ChevronRight className="h-3 w-3 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
        </div>
      </div>
      <p className="text-lg font-bold text-[#082D5B] dark:text-foreground tabular-nums leading-none">{value}</p>
      {period && <p className="mt-1 text-[10px] leading-tight text-muted-foreground">{period}</p>}
    </div>
  );
  if (!href) return content;
  return (
    <Link
      href={href}
      className="block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={`${label}: ${value}`}
    >
      {content}
    </Link>
  );
}

function ActionRow({ href, label, tone }: { href: string; label: string; tone: "orange" | "blue" }) {
  const toneClasses = tone === "orange"
    ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-300"
    : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300";
  return (
    <Link href={href}>
      <div className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold", toneClasses)}>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">{label}</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </div>
    </Link>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-start">
        <div className="space-y-1">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-36" />
        </div>
        <Skeleton className="h-5 w-28 rounded" />
      </div>
      <Skeleton className="h-9 w-full rounded-lg" />
      <div className="grid grid-cols-4 gap-2">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[60px] rounded-lg" />)}</div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Skeleton className="lg:col-span-2 h-52 rounded-lg" />
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

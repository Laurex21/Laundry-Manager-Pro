import { useAuth } from "@/hooks/use-auth";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { phoneProblem } from "@/lib/order-whatsapp";
import { SubscriberList, type Subscriber } from "@/components/subscriber-list";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bell,
  Clock,
  DollarSign,
  Download,
  Percent,
  RefreshCw,
  TrendingDown,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrency } from "@/hooks/use-currency";
import { apiRequest, queryClient } from "@/lib/queryClient";

type Period = "month" | "quarter" | "year";
type DashboardData = {
  mrr: number;
  arr: number;
  activeSubscribers: number;
  newSubscribersThisPeriod: number;
  renewalsThisPeriod: number;
  renewalRate: number;
  expiringSoon: number;
  cancelledThisPeriod: number;
  churnRate: number;
  avgRevenuePerSubscriber: number;
  collectedRevenueThisPeriod: number;
  outstandingBalance: number;
  advanceCredit: number;
  pendingSubscribers: number;
  revenueByPlan: Array<{
    planId: number;
    planName: string;
    subscriberCount: number;
    monthlyRevenue: number;
    pctOfTotal: number;
  }>;
  topSubscribers: Array<{
    clientId: number;
    clientName: string;
    planName: string;
    totalSpend: number;
    utilizationPct: number;
  }>;
  expiringSoonList: Array<{
    clientId: number;
    clientName: string;
    planName: string;
    daysUntilExpiry: number;
    whatsappUrl: string;
  }>;
  pendingSubscriberList: Array<{
    clientId: number;
    clientName: string;
    planName: string;
    balance: number;
  }>;
  subscribers: Subscriber[];
  mrrTrend: Array<{ month: string; mrr: number }>;
  subscriptionGrowth: Array<{
    month: string;
    new: number;
    cancelled: number;
    net: number;
  }>;
  planDistribution: Array<{ planName: string; count: number; pct: number }>;
};

const PLAN_COLORS = ["#1E63F0", "#16A34A", "#D97706", "#7C3AED", "#0E7490"];

async function fetchDashboard(period: Period): Promise<DashboardData> {
  const response = await fetch(
    `/api/subscriptions/dashboard?period=${period}`,
    { credentials: "include" },
  );
  if (!response.ok) throw new Error("Unable to load subscription dashboard");
  return response.json();
}

function ReminderLink({url,name,onClick}:{url:string;name:string;onClick?:()=>void}) {
  const {canContactCustomers} = useAuth();
  const {i18n}=useTranslation();
  if (!canContactCustomers) return null;
  const raw = url?.match(/^https:\/\/wa\.me\/([^?]*)/)?.[1];
  const number = orderWhatsAppPhone(raw);
  if (!number) return <div className="grid gap-1"><Button size="sm" disabled>WhatsApp</Button>
    <small>{phoneProblem(raw,i18n.language)}</small></div>;
  const link = new URL(url);
  link.pathname="/"+number;
  return <Button size="sm" className="bg-green-700 text-white hover:bg-green-800" asChild>
    <a href={link.href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
      WhatsApp<span className="sr-only"> — {name}</span>
    </a>
  </Button>;
}

export default function SubscriptionDashboardPage({
  embedded = false,
  viewOverride,
}: { embedded?: boolean; viewOverride?: "subscribers" | "revenue" } = {}) {
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const [, navigate] = useLocation();
  const viewParam = new URLSearchParams(useSearch()).get("view");
  const view =
    viewOverride ?? (viewParam === "subscribers" ? "subscribers" : "revenue");
  const [period, setPeriod] = useState<Period>("month");
  const { data, isLoading, error } = useQuery({
    queryKey: ["subscription-dashboard", period],
    queryFn: () => fetchDashboard(period),
    staleTime: 0,
  });
  const money = (value: number) =>
    `${value.toLocaleString(i18n.language, { maximumFractionDigits: 2 })} ${getSymbol()}`;
  const copy = i18n.language.startsWith("fr")
    ? { plans: "Plans", subscribers: "Abonnés", revenue: "Revenus", updated: "Mis à jour", subscriberTitle: "Suivi des abonnés", subscriberHelp: "Plans, utilisation et situation de paiement actuelle des abonnés.", attention: "Attention requise", pendingPayments: "Paiements d’abonnement en attente", collected: "Encaissé sur la période", collectedDetail: "Encaissements reçus sur la période", outstanding: "Solde restant", pendingDetail: "abonnés en attente", advance: "Crédit d’avance détenu", advanceDetail: "Disponible pour les prochains renouvellements", health: "Fidélisation et santé des abonnés", tabs: "Vues de gestion des abonnements", search: "Rechercher un abonné" }
    : i18n.language.startsWith("pt")
      ? { plans: "Planos", subscribers: "Assinantes", revenue: "Receita", updated: "Atualizado", subscriberTitle: "Acompanhamento dos assinantes", subscriberHelp: "Planos, utilização e situação atual de pagamento dos assinantes.", attention: "Atenção necessária", pendingPayments: "Pagamentos de assinatura pendentes", collected: "Recebido no período", collectedDetail: "Recebimentos do período", outstanding: "Saldo em aberto", pendingDetail: "assinantes pendentes", advance: "Crédito antecipado", advanceDetail: "Disponível para futuras renovações", health: "Retenção e saúde dos assinantes", tabs: "Vistas de gestão das assinaturas", search: "Pesquisar assinante" }
      : { plans: "Plans", subscribers: "Subscribers", revenue: "Revenue", updated: "Updated", subscriberTitle: "Subscriber overview", subscriberHelp: "Customer plans, usage and current-cycle payment position.", attention: "Attention required", pendingPayments: "Pending subscription payments", collected: "Collected this period", collectedDetail: "Cash received during the period", outstanding: "Outstanding", pendingDetail: "pending subscribers", advance: "Advance credit held", advanceDetail: "Available for future renewals", health: "Retention and subscriber health", tabs: "Subscription management views", search: "Search subscriber" };
  const localizeMonth = (month: string) => {
    const [year, value] = month.split("-").map(Number);
    if (!year || !value) return month;
    return new Intl.DateTimeFormat(i18n.language, {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, value - 1, 1)));
  };
  const mrrTrend = (data?.mrrTrend ?? []).map((item) => ({
    ...item,
    month: localizeMonth(item.month),
  }));
  const subscriptionGrowth = (data?.subscriptionGrowth ?? []).map((item) => ({
    ...item,
    month: localizeMonth(item.month),
  }));
  const lastUpdated = new Intl.DateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  if (isLoading)
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  if (error)
    return (
      <Card role="alert">
        <CardContent className="p-6 text-sm text-destructive">
          {t("subscription_dashboard_load_error")}
        </CardContent>
      </Card>
    );

  const kpis = [
    [t("active_subscribers"), String(data?.activeSubscribers ?? 0), Users],
    [t("new_subscribers"), `+${data?.newSubscribersThisPeriod ?? 0}`, UserPlus],
    [t("churn_rate"), `${(data?.churnRate ?? 0).toFixed(1)}%`, TrendingDown],
    [
      t("avg_revenue_per_subscriber"),
      money(data?.avgRevenuePerSubscriber ?? 0),
      DollarSign,
    ],
    [t("renewals"), String(data?.renewalsThisPeriod ?? 0), RefreshCw],
    [t("renewal_rate"), `${(data?.renewalRate ?? 0).toFixed(0)}%`, Percent],
    [t("cancellations"), String(data?.cancelledThisPeriod ?? 0), XCircle],
    [t("expiring_soon"), String(data?.expiringSoon ?? 0), Clock],
  ] as const;

  const viewTabs = (
    <Tabs
      value={view}
      onValueChange={(value) =>
        navigate(
          value === "plans"
            ? "/membership-plans"
            : `/membership-plans?view=${value}`,
        )
      }
    >
      <TabsList aria-label={copy.tabs}>
        <TabsTrigger value="plans">{copy.plans}</TabsTrigger>
        <TabsTrigger value="subscribers">{copy.subscribers}</TabsTrigger>
        <TabsTrigger value="revenue">{copy.revenue}</TabsTrigger>
      </TabsList>
    </Tabs>
  );

  if (view === "subscribers")
    return (
      <main
        className={`${embedded ? "" : "mx-auto max-w-7xl page-fade-in"} space-y-6`}
      >
        {!embedded && (
          <header className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">{copy.subscriberTitle}</h1>
              <p className="text-sm text-muted-foreground">
                {copy.subscriberHelp} · {copy.updated} {lastUpdated}
              </p>
            </div>
            {viewTabs}
          </header>
        )}
        <SubscriberList
          subscribers={data?.subscribers ?? []}
          money={money}
          searchLabel={copy.search}
        />
      </main>
    );

  return (
    <main
      className={`${embedded ? "" : "mx-auto max-w-7xl page-fade-in"} space-y-6`}
    >
      <header
        className={`flex flex-wrap items-center justify-between gap-4 ${embedded ? "justify-end" : ""}`}
      >
        {!embedded && (
          <div>
            <h1 className="text-2xl font-bold">
              {t("subscription_dashboard")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("subscription_dashboard_subtitle")} · {copy.updated} {lastUpdated}
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-lg bg-muted p-1"
            role="group"
            aria-label={t("dashboard_period")}
          >
            {(["month", "quarter", "year"] as Period[]).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={period === value ? "default" : "ghost"}
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {t(`period_${value}`)}
              </Button>
            ))}
          </div>
          <Button variant="outline" asChild>
            <a
              href={`/api/subscriptions/dashboard/export?format=csv&period=${period}`}
              download
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              CSV
            </a>
          </Button>
        </div>
      </header>

      {!embedded && viewTabs}

      {((data?.pendingSubscriberList?.length ?? 0) > 0 ||
        (data?.expiringSoonList?.length ?? 0) > 0) && (
        <section
          aria-labelledby="attention-title"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-slate-950 dark:border-amber-800 dark:bg-amber-950 dark:text-slate-50"
        >
          <h2
            id="attention-title"
            className="mb-4 flex items-center gap-2 text-base font-semibold"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {copy.attention}
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {(data?.pendingSubscriberList?.length ?? 0) > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium">
                  {copy.pendingPayments} ({data?.pendingSubscribers})
                </h3>
                <ul className="space-y-2">
                  {(data?.pendingSubscriberList ?? [])
                    .slice(0, 5)
                    .map((item) => (
                      <li
                        key={item.clientId}
                        className="flex items-center justify-between rounded-lg bg-white/70 px-3 py-2 dark:bg-black/20"
                      >
                        <div>
                          <Link
                            href={`/customers/${item.clientId}?tab=membership`}
                            className="text-sm font-medium underline-offset-4 hover:underline"
                          >
                            {item.clientName}
                          </Link>
                          <p className="text-xs opacity-70">{item.planName}</p>
                        </div>
                        <b className="text-sm">{money(item.balance)}</b>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {(data?.expiringSoonList?.length ?? 0) > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium">
                  {t("expiring_soon")} ({data?.expiringSoon})
                </h3>
                <ul className="space-y-2">
                  {(data?.expiringSoonList ?? []).slice(0, 5).map((item) => (
                    <li
                      key={`${item.clientId}-${item.planName}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2 dark:bg-black/20"
                    >
                      <div>
                        <Link
                          href={`/customers/${item.clientId}?tab=membership`}
                          className="text-sm font-medium underline-offset-4 hover:underline"
                        >
                          {item.clientName}
                        </Link>
                        <p className="text-xs opacity-70">
                          {item.planName} ·{" "}
                          {t("expires_in_days", {
                            count: item.daysUntilExpiry,
                          })}
                        </p>
                      </div>
                      <ReminderLink url={item.whatsappUrl} name={item.clientName} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      <section
        aria-label={copy.health}
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <MetricCard
          label={copy.collected}
          value={money(data?.collectedRevenueThisPeriod ?? 0)}
          detail={copy.collectedDetail}
          emphasis
        />
        <MetricCard
          label={t("mrr")}
          value={money(data?.mrr ?? 0)}
          detail={t("monthly_recurring_revenue")}
        />
        <MetricCard
          label={copy.outstanding}
          value={money(data?.outstandingBalance ?? 0)}
          detail={`${data?.pendingSubscribers ?? 0} ${copy.pendingDetail}`}
          tone="warning"
        />
        <MetricCard
          label={copy.advance}
          value={money(data?.advanceCredit ?? 0)}
          detail={copy.advanceDetail}
        />
      </section>

      <section aria-label={t("subscription_kpis")}>
        <h2 className="mb-3 text-base font-semibold">
          {copy.health}
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis
            .filter((_, i) => [0, 2, 5, 7].includes(i))
            .map(([label, value, Icon]) => (
              <Card key={label}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className="mt-2 text-2xl font-bold tabular-nums">
                        {value}
                      </p>
                    </div>
                    <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>
            ))}
        </div>
      </section>

      <section
        className="grid gap-6 lg:grid-cols-2"
        aria-label={t("subscription_charts")}
      >
        <ChartCard title={t("mrr_trend")}>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={mrrTrend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" fontSize={10} />
              <YAxis fontSize={10} />
              <Tooltip formatter={(value: number) => money(value)} />
              <Area
                type="monotone"
                dataKey="mrr"
                stroke="#1E63F0"
                fill="#1E63F0"
                fillOpacity={0.15}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title={t("plan_distribution")}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart
              data={data?.planDistribution ?? []}
              layout="vertical"
              margin={{ left: 12, right: 20 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" allowDecimals={false} fontSize={10} />
              <YAxis
                type="category"
                dataKey="planName"
                width={90}
                fontSize={11}
              />
              <Tooltip />
              <Bar
                dataKey="count"
                name={t("active_subscribers")}
                fill="#1E63F0"
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title={t("subscription_growth")}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={subscriptionGrowth}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" fontSize={10} />
              <YAxis fontSize={10} />
              <Tooltip />
              <Bar dataKey="new" name={t("new_subscribers")} fill="#16A34A" />
              <Bar
                dataKey="cancelled"
                name={t("cancellations")}
                fill="#DC2626"
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("revenue_by_plan")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {(data?.revenueByPlan ?? []).map((plan, i) => (
              <div key={plan.planId}>
                <div className="mb-1 flex justify-between gap-3 text-xs">
                  <span className="font-medium">{plan.planName}</span>
                  <span className="text-muted-foreground">
                    {money(plan.monthlyRevenue)} · {plan.subscriberCount}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, plan.pctOfTotal)}%`,
                      backgroundColor: PLAN_COLORS[i % PLAN_COLORS.length],
                    }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <SubscriberOverview
        subscribers={data?.subscribers ?? []}
        money={money}
        searchLabel={copy.search}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("top_subscribers")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2">
            {(data?.topSubscribers ?? []).map((subscriber, i) => (
              <li
                key={`${subscriber.clientId}-${subscriber.planName}`}
                className="flex items-center gap-3 border-b py-2 last:border-0"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/customers/${subscriber.clientId}?tab=membership`}
                    className="block truncate text-sm font-medium underline-offset-4 hover:underline"
                  >
                    {subscriber.clientName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {subscriber.planName}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-primary">
                    {money(subscriber.totalSpend)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {subscriber.utilizationPct.toFixed(0)}% {t("utilization")}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <NotificationCenter />
    </main>
  );
}

function SubscriberOverview({
  subscribers,
  money,
  searchLabel,
}: {
  subscribers: DashboardData["subscribers"];
  money: (value: number) => string;
  searchLabel: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLocaleLowerCase();
  const visible = normalized
    ? subscribers.filter((item) =>
        `${item.clientName} ${item.planName} ${item.membershipNumber}`
          .toLocaleLowerCase()
          .includes(normalized),
      )
    : subscribers;

  const usage = (subscriber: DashboardData["subscribers"][number]) => (
    <div className="min-w-36">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <span>{t("usage_level")}</span>
        <strong className="tabular-nums">
          {subscriber.utilizationPct.toFixed(0)}%
        </strong>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${subscriber.clientName}: ${t("usage_level")}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(100, subscriber.utilizationPct))}
      >
        <div
          className={`h-full rounded-full ${subscriber.utilizationPct >= 90 ? "bg-red-600" : subscriber.utilizationPct >= 75 ? "bg-amber-500" : "bg-emerald-600"}`}
          style={{ width: `${Math.min(100, subscriber.utilizationPct)}%` }}
        />
      </div>
    </div>
  );

  return (
    <section aria-labelledby="subscriber-overview-title">
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <CardTitle id="subscriber-overview-title" className="text-base">
              {t("subscriber_overview")}
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("subscriber_overview_help")}
            </p>
          </div>
          <label className="block w-full sm:w-72">
            <span className="sr-only">{searchLabel}</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchLabel}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        </CardHeader>
        <CardContent>
          {visible.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t("no_subscribers_found")}
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th scope="col" className="pb-3 pr-4 font-medium">
                        {t("customer")}
                      </th>
                      <th scope="col" className="px-4 pb-3 font-medium">
                        {t("subscription_plan")}
                      </th>
                      <th scope="col" className="px-4 pb-3 font-medium">
                        {t("usage_level")}
                      </th>
                      <th
                        scope="col"
                        className="px-4 pb-3 text-right font-medium"
                      >
                        {t("subscription_cost")}
                      </th>
                      <th
                        scope="col"
                        className="px-4 pb-3 text-right font-medium"
                      >
                        {t("amount_paid")}
                      </th>
                      <th
                        scope="col"
                        className="px-4 pb-3 text-right font-medium"
                      >
                        {t("payment_due")}
                      </th>
                      <th
                        scope="col"
                        className="pb-3 pl-4 text-right font-medium"
                      >
                        <span className="sr-only">{t("actions")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((subscriber) => (
                      <tr
                        key={subscriber.subscriptionId}
                        className="border-b last:border-0"
                      >
                        <td className="py-4 pr-4">
                          <Link
                            href={`/customers/${subscriber.clientId}?tab=membership`}
                            className="font-semibold underline-offset-4 hover:underline focus-visible:underline"
                          >
                            {subscriber.clientName}
                          </Link>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {subscriber.membershipNumber}
                          </p>
                        </td>
                        <td className="px-4 py-4">
                          <p className="font-medium">{subscriber.planName}</p>
                          <p className="mt-1 text-xs capitalize text-muted-foreground">
                            {t(
                              `membership_status_${subscriber.status}`,
                              subscriber.status,
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-4">{usage(subscriber)}</td>
                        <td className="px-4 py-4 text-right font-medium tabular-nums">
                          {money(subscriber.subscriptionCost)}
                        </td>
                        <td className="px-4 py-4 text-right font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                          {money(subscriber.amountPaid)}
                        </td>
                        <td
                          className={`px-4 py-4 text-right font-bold tabular-nums ${subscriber.paymentDue > 0 ? "text-red-700 dark:text-red-400" : "text-muted-foreground"}`}
                        >
                          {money(subscriber.paymentDue)}
                        </td>
                        <td className="py-4 pl-4 text-right">
                          <Button variant="outline" size="sm" asChild>
                            <Link href={`/customers/${subscriber.clientId}?tab=membership`}>
                              {t("view")}
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-3 md:hidden">
                {visible.map((subscriber) => (
                  <li
                    key={subscriber.subscriptionId}
                    className="rounded-xl border p-4"
                  >
                    <div className="mb-4 flex items-start justify-between gap-3">
                      <div>
                        <Link
                          href={`/customers/${subscriber.clientId}?tab=membership`}
                          className="font-semibold underline-offset-4 hover:underline"
                        >
                          {subscriber.clientName}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {subscriber.planName} · {subscriber.membershipNumber}
                        </p>
                      </div>
                      <span className="rounded-full bg-muted px-2 py-1 text-[11px] font-medium capitalize">
                        {t(
                          `membership_status_${subscriber.status}`,
                          subscriber.status,
                        )}
                      </span>
                    </div>
                    {usage(subscriber)}
                    <dl className="mt-4 grid grid-cols-3 gap-2 border-t pt-4 text-xs">
                      <div>
                        <dt className="text-muted-foreground">
                          {t("subscription_cost")}
                        </dt>
                        <dd className="mt-1 font-semibold tabular-nums">
                          {money(subscriber.subscriptionCost)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">
                          {t("amount_paid")}
                        </dt>
                        <dd className="mt-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {money(subscriber.amountPaid)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">
                          {t("payment_due")}
                        </dt>
                        <dd
                          className={`mt-1 font-bold tabular-nums ${subscriber.paymentDue > 0 ? "text-red-700 dark:text-red-400" : "text-muted-foreground"}`}
                        >
                          {money(subscriber.paymentDue)}
                        </dd>
                      </div>
                    </dl>
                    <Button variant="outline" className="mt-4 w-full" asChild>
                      <Link href={`/customers/${subscriber.clientId}?tab=membership`}>
                        {t("view_membership")}
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

function ChartCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function MetricCard({
  label,
  value,
  detail,
  emphasis = false,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  emphasis?: boolean;
  tone?: "warning";
}) {
  return (
    <Card
      className={
        emphasis ? "border-primary bg-primary text-primary-foreground" : ""
      }
    >
      <CardContent className="p-5">
        <p
          className={`text-xs ${emphasis ? "opacity-75" : "text-muted-foreground"}`}
        >
          {label}
        </p>
        <p
          className={`mt-2 text-2xl font-black tabular-nums ${tone === "warning" ? "text-amber-700 dark:text-amber-400" : ""}`}
        >
          {value}
        </p>
        <p
          className={`mt-2 text-xs ${emphasis ? "opacity-75" : "text-muted-foreground"}`}
        >
          {detail}
        </p>
      </CardContent>
    </Card>
  );
}

function NotificationCenter() {
  const { t,i18n } = useTranslation();
  const { user, currentSite,canContactCustomers } = useAuth();
  const [confirm,setConfirm]=useState<number|null>(null);
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const fr=i18n.language.startsWith("fr");
  const { data = [] } = useQuery<
    Array<{
      id: number;
      clientName: string;
      planName: string;
      trigger: string;
      whatsappUrl: string;
    }>
  >({
    queryKey: ["subscription-notifications-due",user?.id,currentSite?.id],
    queryFn: async () => {
      const response = await fetch("/api/subscriptions/notifications/due", {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Unable to load notifications");
      return response.json();
    },
    refetchInterval: 30 * 60 * 1000,
  });
  const markSent = async (id: number) => {
    if(saving || confirm!==id || !canContactCustomers) return;
    setSaving(true);
    try {
      await apiRequest("PATCH", `/api/subscriptions/notifications/${id}/sent`);
      setConfirm(null);
      await queryClient.invalidateQueries({queryKey:["subscription-notifications-due"]});
    } catch { setFailed(true); } finally {setSaving(false);}

  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Bell className="h-4 w-4 text-primary" aria-hidden="true" />
          {t("notifications_to_send")} ({data.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("no_pending_notifications")}
          </p>
        ) : (
          <ul className="space-y-2">
            {data.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 border-b py-2 last:border-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {item.clientName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {item.planName} · {t(`notification_${item.trigger}`)}
                  </p>
                </div>
                <div className="flex max-w-[55%] flex-col gap-2">
                  <ReminderLink url={item.whatsappUrl} name={item.clientName} onClick={()=>{setFailed(false);setConfirm(item.id)}} />
                  {canContactCustomers && confirm===item.id && <>
                    <Button size="sm" disabled={saving} className="h-auto whitespace-normal" onClick={()=>void markSent(item.id)}>
                      {fr?"Je confirme l’envoi":"Confirm I sent it"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={()=>setConfirm(null)}>{fr?"Plus tard":"Later"}</Button>
                    {failed&&<span role="alert">{fr?"Confirmation impossible":"Unable to confirm"}</span>}
                  </>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

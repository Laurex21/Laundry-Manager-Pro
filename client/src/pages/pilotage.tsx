import { Wallet as CashbookWallet } from "lucide-react";
import type { TreasurySection } from "@/pages/site-treasury";
import { AccessNotice } from "@/components/access-notice";
import { ApiResponseError, requireOk } from "@/lib/access-feedback";
import { Overview360, type OverviewData } from "@/components/pilotage/overview-360";
import { useReportMoney } from "@/hooks/use-report-money";
import { apiRequest } from "@/lib/queryClient";
import { lazy, Suspense, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { Target, TrendingUp, BarChart3, CheckCircle2, ClipboardList, FileText, RotateCcw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";

const Cashbook = lazy(() => import("@/pages/cashbook"));
const FinancialPlan = lazy(() => import("@/pages/financial-plan"));
const Margins = lazy(() => import("@/pages/production-margins"));
const SiteTreasury = lazy(() => import("@/pages/site-treasury"));
const Reports = lazy(() => import("@/pages/reports"));
const QualityOperations = lazy(() => import("@/pages/quality-operations"));
const DailySiteReports = lazy(() => import("@/pages/daily-site-reports"));

type PilotageView = "goals" | "margins" | "cashbook" | "overview" | "reports" | "treasury" | "quality" | "daily";

type DailySummary = {
  date: string;
  ordersCount: number;
  recentOrders: { id: number; orderNumber?: number; customer_name: string; status: string; total_amount: string }[];
  newCustomersCount: number;
  newCustomers: { id: number; name: string }[];
  collections: number;
  expenses: number;
};

function Overview({ onSelect }: { onSelect: (view: PilotageView) => void }) {
  const { t, i18n } = useTranslation();
  const { currentSite, canAccess } = useAuth();
  const money = useReportMoney();
  const managerView = canAccess("dailyReports") && canAccess("reports");
  const { data, isLoading, isError, refetch, error } = useQuery<DailySummary>({
    queryKey: ["/api/pilotage/today", currentSite?.id ?? "all"],
    queryFn: async () => {
      const response = await fetch("/api/pilotage/today", { credentials: "include", headers: { "X-Client-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone } });
      await requireOk(response);
      return response.json();
    },
    staleTime: 0, refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const riskQuery = useQuery<{churn:{atRiskCount:number;insufficientHistoryCount:number}}>({
    queryKey: ["/api/analytics/customer-behavior", "month", currentSite?.id ?? "all"],
    queryFn: () => apiRequest("GET", "/api/analytics/customer-behavior?period=month").then(r=>r.json()),
    enabled: canAccess("analytics"), staleTime: 0, refetchInterval: 60_000, refetchOnWindowFocus: true,
  });
  const returnsQuery = useQuery<any[]>({ enabled: canAccess("qualityOperations"), queryKey: ["/api/garment-returns", currentSite?.id ?? "all"], queryFn: () => apiRequest("GET", `/api/garment-returns${currentSite?.id ? `?siteId=${currentSite.id}` : ""}`).then(r=>r.json()), staleTime: 0, refetchInterval: 60_000 });
  const reportsQuery = useQuery<any[]>({ queryKey: ["/api/daily-site-reports", currentSite?.id ?? "all"], queryFn: () => apiRequest("GET", "/api/daily-site-reports").then(response => response.json()), staleTime: 0, refetchInterval: 60_000, refetchOnWindowFocus: true, enabled: managerView });
  const returns = returnsQuery.data || [];
  const reports = reportsQuery.data || [];
  const openReturns = returns.filter((item) => !["rejected", "resolved"].includes(item.returnCase.status)).length;
  const reportsToReview = managerView ? reports.filter((item) => item.report.status === "submitted").length : 0;
  const overview = useQuery<OverviewData>({
    queryKey: ["/api/pilotage/overview", currentSite?.id ?? "all"],
    queryFn: () => apiRequest("GET", "/api/pilotage/overview").then(response=>response.json()),
    staleTime: 0, refetchInterval: 60_000, refetchOnWindowFocus: true,
  });
  if ((error instanceof ApiResponseError && error.status === 403) || (overview.error instanceof ApiResponseError && overview.error.status === 403)) return <AccessNotice error={error || overview.error}/>;
  if (isLoading || overview.isLoading) return <div className="space-y-3"><Skeleton className="h-28"/><Skeleton className="h-64"/></div>;
  if (isError || !data || overview.isError || !overview.data) return <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive"><p>{t("pilotage_today_error")}</p><button className="min-h-11 underline" onClick={()=>{overview.refetch(); refetch();}}>{t("decision_retry")}</button></div>;
  return <Overview360 showRisk={canAccess("analytics")} risk={riskQuery.data?.churn} riskError={riskQuery.isError} data={overview.data} today={data} money={money} openReturns={openReturns} reportsToReview={reportsToReview} partialError={returnsQuery.isError || (managerView && reportsQuery.isError)} onSelect={onSelect}/>;

}

export default function Pilotage() {
  const { t, i18n } = useTranslation(); const { canAccess, user, userRole, hasFeature, currentSite, canSeePilotageOverview } = useAuth(); const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const marginMonth=!params.get("cycle")&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(params.get("month")??"")?params.get("month")!:"";
  const marginFilter=marginMonth&&["loss","pending"].includes(params.get("filter")??"")?params.get("filter")!:"";
  const oldInvestment = params.get("view") === "investment";
  const requested = oldInvestment ? "treasury" : params.get("view");
  const section = params.get("section");
  const treasurySection: TreasurySection = oldInvestment ? "investment" :
    section === "cash" || section === "investment" || section === "movements" || section === "loans" ? section : "accounts";
  const tabs = [
    ...(import.meta.env.DEV && canAccess("reports") && user?.role !== "custom" ? [{ value: "cashbook" as const, label: "Suivi de caisse", icon: CashbookWallet }] : []),
    ...(canSeePilotageOverview ? [{ value: "overview" as const, label: t("pilotage_overview"), icon: ClipboardList }] : []),
    ...(canAccess("reports") ? [{ value: "reports" as const, label: t("reports"), icon: BarChart3 }] : []),
    ...(canAccess("reports") && hasFeature("reports") && ["owner","manager"].includes(userRole) ? [{
      value: "margins" as const, icon: TrendingUp,
      label: i18n.language.startsWith("fr") ? "Rentabilité" : i18n.language.startsWith("pt") ? "Rentabilidade" : "Profitability",
    }, {
      value: "goals" as const, icon: Target,
      label: i18n.language.startsWith("fr") ? "Objectifs" : i18n.language.startsWith("pt") ? "Metas" : "Goals",
    }] : []),
    ...(canAccess("reports") && (user?.role === "owner" || user?.role === "manager") ? [{ value: "treasury" as const, label: t("pilotage_treasury"), icon: CashbookWallet }] : []),
    ...(userRole==="custom" && canAccess("cashControl") ? [{value:"treasury" as const,label:t("cashControl"),icon:CashbookWallet}] : []),
    ...(canAccess("qualityOperations") ? [{ value: "quality" as const, label: t("quality_operations"), icon: RotateCcw }] : []),
    ...(canAccess("dailyReports") ? [{ value: "daily" as const, label: t("daily_reports"), icon: FileText }] : []),
  ];
  const active = tabs.find(tab => tab.value === requested)?.value ?? tabs[0]?.value;
  useEffect(() => {
    const button = document.getElementById("pilotage-tab-" + active);
    const bar = button?.parentElement;
    if (!bar || !button) return;
    const item = button.getBoundingClientRect(), bounds = bar.getBoundingClientRect();
    if (item.left < bounds.left || item.right > bounds.right) {
      bar.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
    }
  }, [active]);
  const select = (view: PilotageView) => setLocation(`/pilotage?view=${view}`);
  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    select(tabs[next].value); requestAnimationFrame(() => document.getElementById(`pilotage-tab-${tabs[next].value}`)?.focus());
  };

  const counting = active==="treasury" && (treasurySection==="cash" || userRole==="custom");
  return <div className="space-y-5 page-fade-in" data-testid="pilotage-page-redesign"><header className={counting ? "sr-only" : "rounded-2xl border border-[#082D5B]/10 bg-card p-4 shadow-sm sm:p-6"}><div className={`mb-2 items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary ${active === "reports" || active === "margins" || active === "goals" ? "hidden sm:flex" : "flex"}`}><CheckCircle2 className="h-4 w-4" aria-hidden="true"/>{t("management", "Gestion")}</div><h1 className="text-2xl font-display font-bold text-[#082D5B] sm:text-3xl">{t("pilotage")}</h1><p className={`mt-1 text-sm text-muted-foreground ${active === "reports" || active === "margins" || active === "goals" ? "hidden sm:block" : ""}`}>{t("pilotage_subtitle")}</p></header>
    <div role="tablist" aria-label={t("pilotage_sections")} className="flex gap-1 overflow-x-auto rounded-xl border border-primary/10 bg-card p-1.5 shadow-sm">
      {tabs.map(({ value, label, icon: Icon }, index) => <button id={`pilotage-tab-${value}`} key={value} type="button" role="tab" aria-selected={active === value} aria-controls="pilotage-panel" tabIndex={active === value ? 0 : -1} onClick={() => select(value)} onKeyDown={(event) => onTabKeyDown(event, index)} className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-primary/5 hover:text-foreground"}`}><Icon className="h-4 w-4" aria-hidden="true"/>{label}</button>)}
    </div>
    <main id="pilotage-panel" role="tabpanel" aria-labelledby={`pilotage-tab-${active}`} tabIndex={0} className="focus:outline-none">
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-32"/><Skeleton className="h-48"/></div>}>
        {active === "overview" && <Overview onSelect={select} />}
        {active === "reports" && <Reports embedded />}
        {active === "goals" && <FinancialPlan key={[user?.id,currentSite?.id,userRole].join("-")} site={currentSite} />}
        {active === "margins" && <Margins key={[user?.id,currentSite?.id,userRole,params.get("cycle"),marginMonth,marginFilter].join("-")} initialMonth={marginMonth} initialFilter={marginFilter} site={currentSite} cycle={params.get("cycle")} />}
        {active === "treasury" && <SiteTreasury key={user?.currentSiteId ?? "all"} cashOnly={userRole==="custom"} section={userRole==="custom" ? "cash" : treasurySection} startUnallocated={params.get("filter") === "unallocated"}
          onSelect={section => setLocation(`/pilotage?view=treasury&section=${section}`)} />}
        {import.meta.env.DEV && active === "cashbook" && <Cashbook />}
        {active === "quality" && <QualityOperations embedded />}
        {active === "daily" && <DailySiteReports key={[currentSite?.id,params.get("site"),params.get("day")].join("/")} embedded />}
      </Suspense>
    </main>
  </div>;
}

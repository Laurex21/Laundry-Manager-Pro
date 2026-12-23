import { accessCopy } from "@/lib/access-feedback";
import { teamModulePaths, teamModules } from "@shared/team-access";
import { usePublicSeo } from "@/lib/use-public-seo";
import { TRAINING_VISIBLE } from "@/lib/training-availability";
import { Switch, Route, Redirect, useSearch, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { useTranslation } from "react-i18next";
import { Loader2, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect, lazy, Suspense } from "react";
import LayoutShell, { ToolsPage } from "@/components/layout-shell";
import { WhatsAppLauncherProvider } from "@/components/whatsapp-launcher";
import Dashboard from "@/pages/dashboard";
import MarketingMeasurement from "@/components/marketing-measurement";

// ─── Lazy-loaded routes (code-split into separate chunks) ─────────────────────
const FormationHub = lazy(() => import("@/pages/formation-hub"));
const TrainingPage = lazy(() => import("@/pages/training"));
const loadCourses = () => import("@/pages/mes-formations");
const MyCourses = lazy(loadCourses);
const ConsultationPage = lazy(() => loadCourses().then(m => ({ default: m.ConsultationPage })));
const LaunchPage = lazy(() => loadCourses().then(m => ({ default: m.LaunchPage })));
const CoachingPage = lazy(() => loadCourses().then(m => ({ default: m.CoachingPage })));
const NotFound          = lazy(() => import("@/pages/not-found"));
const LandingPage       = lazy(() => import("@/pages/landing"));
const XpressBranchPage  = lazy(() => import("@/pages/xpress-branch"));
const FippPage          = lazy(() => import("@/pages/fipp"));
const AuthPage          = lazy(() => import("@/pages/auth-page"));
const StaffLogin        = lazy(() => import("@/pages/staff-login"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password"));
const LegalPage         = lazy(() => import("@/pages/legal"));
const CalculatorPage    = lazy(() => import("@/pages/calculator"));
const DiagnosticPage    = lazy(() => import("@/pages/diagnostic"));
const RentabilitePage   = lazy(() => import("@/pages/rentabilite"));
const PublicReportPage  = lazy(() => import("@/pages/report-public"));
const Customers         = lazy(() => import("@/pages/customers"));
const Automations = lazy(() => import("@/pages/automations"));
const Notifications = lazy(() => import("@/pages/notifications"));
const CustomerFollowUps = lazy(() => import("@/pages/customer-follow-ups"));
const CustomerDetail    = lazy(() => import("@/pages/customer-detail"));
const Workshop = lazy(() => import("@/pages/workshop"));
const Orders            = lazy(() => import("@/pages/orders"));
const OrderDetail       = lazy(() => import("@/pages/order-detail"));
const Pilotage          = lazy(() => import("@/pages/pilotage"));
const Services          = lazy(() => import("@/pages/services"));
const StorefrontPublic = lazy(() => import("@/pages/storefront-public"));
const StorefrontTracking = lazy(() => import("@/pages/storefront-tracking"));
const StorefrontAdmin = lazy(() => import("@/pages/storefront-admin"));
const Cashbook = lazy(() => import("@/pages/cashbook"));
const Expenses          = lazy(() => import("@/pages/expenses"));
const Inventory         = lazy(() => import("@/pages/inventory"));
const Payments          = lazy(() => import("@/pages/payments"));
const Machines          = lazy(() => import("@/pages/machines"));
const Employees         = lazy(() => import("@/pages/employees"));
const Analytics         = lazy(() => import("@/pages/analytics"));
const Subscriptions     = lazy(() => import("@/pages/subscriptions"));
const MembershipPlans   = lazy(() => import("@/pages/membership-plans"));
const SettingsPage      = lazy(() => import("@/pages/settings"));
const AcceptInvitation  = lazy(() => import("@/pages/accept-invitation"));
const DemoInvitationPage = lazy(() => import("@/pages/demo-invitation"));
const AmbassadorPage    = lazy(() => import("@/pages/ambassador"));
const SalesPortal       = lazy(() => import("@/pages/sales-portal"));
const PlatformAdmin     = lazy(() => import("@/pages/platform-admin"));

// ─── Skeleton fallback while a chunk loads ────────────────────────────────────
function PageSkeleton() {
  return (
    <div className="min-h-screen bg-background animate-pulse">
      <div className="h-14 border-b border-border/40 bg-muted/20" />
      <div className="max-w-5xl mx-auto px-4 pt-8 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-1.5">
            <div className="h-4 w-28 bg-muted rounded" />
            <div className="h-3 w-40 bg-muted/60 rounded" />
          </div>
          <div className="h-5 w-28 bg-muted/70 rounded" />
        </div>
        <div className="h-9 bg-muted/50 rounded-lg" />
        <div className="grid grid-cols-4 gap-2">
          <div className="h-14 bg-muted/60 rounded-lg" />
          <div className="h-14 bg-muted/60 rounded-lg" />
          <div className="h-14 bg-muted/60 rounded-lg" />
          <div className="h-14 bg-muted/60 rounded-lg" />
        </div>
        <div className="h-48 bg-muted/40 rounded-lg" />
      </div>
    </div>
  );
}

function AccessDenied({ agencyAccessRevoked = false }: { agencyAccessRevoked?: boolean }) {
  const { t, i18n } = useTranslation();
  const [, setLocation] = useLocation();
  return (
    <div className="flex items-center justify-center min-h-48 p-8">
      <div className="text-center max-w-sm space-y-4 p-6 rounded-xl border border-border/60 bg-card">
        <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center mx-auto">
          <ShieldOff className="w-5 h-5 text-muted-foreground" />
        </div>
        <div>
          <h2 className="font-semibold text-foreground text-sm">{t('access_denied')}</h2>
          <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{agencyAccessRevoked ? accessCopy(i18n.language).revoked : t('access_denied_msg')}</p>
        </div>
        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setLocation("/")}>
          {t('go_home')}
        </Button>
      </div>
    </div>
  );
}

function MembershipEntry() {
  const { canAccess } = useAuth();
  const params = new URLSearchParams(useSearch());
  const view = params.get("view");
  if (view === "revenue" || view === "subscribers") {
    if (canAccess("customers")) return <Redirect to={`/customers?${params}`} replace />;
  } else if (canAccess("services")) {
    return <Redirect to="/services?view=plans" replace />;
  }
  // Some staff can read plans without having access to services or customer records.
  return <MembershipPlans />;
}

function LegacySubscriptionDashboardRoute() {
  const [, setLocation] = useLocation();
  useEffect(() => setLocation("/membership-plans?view=revenue", { replace: true }), [setLocation]);
  return <PageSkeleton />;
}

function LegacyPilotageRoute({ view }: { view: "reports" | "quality" | "daily" }) {
  const [, setLocation] = useLocation();
  useEffect(() => setLocation(`/pilotage?view=${view}`), [setLocation, view]);
  return <PageSkeleton />;
}

const SiteReports = lazy(() => import("@/pages/reports"));
function LegacyReportsRoute() {
  const { userRole } = useAuth();
  return userRole === "custom" ? <SiteReports /> : <LegacyPilotageRoute view="reports" />;
}
function LegacyQualityRoute() { return <LegacyPilotageRoute view="quality" />; }
function LegacyDailyReportsRoute() { return <LegacyPilotageRoute view="daily" />; }

function RootRoute() {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    const hostname = window.location.hostname.toLowerCase();
    const isPlatformAdminHost = hostname === "superadmin.xpressclean.cm" || hostname.startsWith("superadmin.");
    if (!isPlatformAdminHost && !isLoading && user) setLocation("/dashboard");
  }, [isLoading, user, setLocation]);

  const hostname = window.location.hostname.toLowerCase();
  const isPlatformAdminHost = hostname === "superadmin.xpressclean.cm" || hostname.startsWith("superadmin.");
  if (isPlatformAdminHost) return <PlatformAdmin />;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }
  if (user) return null;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LandingPage />
    </Suspense>
  );
}

function ProtectedRoute({ component: Component, page }: { component: React.ComponentType; page?: string }) {
  const { user, isLoading, canAccess, sessionUnavailable, retrySession } = useAuth();
  const { t } = useTranslation();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!isLoading && !user && !sessionUnavailable) setLocation("/auth");
  }, [isLoading, user, sessionUnavailable, setLocation]);

  // A failed session read is not a logout. Keep the requested URL for retry.
  if (sessionUnavailable) return (
    <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 px-5 text-center">
      <p>{t("network_error_retry")}</p>
      <Button onClick={() => void retrySession()}>{t("retry")}</Button>
    </div>
  );

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (page === "dashboard" && user.role === "custom") {
    const first = !canAccess("dashboard") && teamModules.find(module => canAccess(module));
    if (first) return <Redirect to={teamModulePaths[first] ?? "/" + first}/>;
  }
  const hasAccess = !user.agencyAccessRevoked && (!page || canAccess(page));
  return (
    <LayoutShell>
      {hasAccess ? <Component /> : <AccessDenied agencyAccessRevoked={user.agencyAccessRevoked} />}
    </LayoutShell>
  );
}

function CalculatorRedirect() {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation("/calculateur"); }, []);
  return null;
}

function Router() {
  usePublicSeo();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Switch>
        <Route path="/b/:slug" component={StorefrontPublic} />
        <Route path="/suivi-boutique" component={StorefrontTracking} />
        <Route path="/boutique"><ProtectedRoute component={StorefrontAdmin} page="storefront" /></Route>
        <Route path="/rencontre" component={FippPage} />
        <Route path="/xpresspro"><XpressBranchPage branch="pro" /></Route>
        <Route path="/xpress-consulting"><XpressBranchPage branch="consulting" /></Route>
        <Route path="/xpress-clean"><XpressBranchPage branch="clean" /></Route>
        <Route path="/calculateur" component={CalculatorPage} />
        <Route path="/diagnostic" component={DiagnosticPage} />
        <Route path="/rentabilite" component={RentabilitePage} />
        <Route path="/calculator" component={CalculatorRedirect} />
        <Route path="/rapport/:leadId" component={PublicReportPage} />
        <Route path="/auth" component={AuthPage} />
        <Route path="/commercial" component={SalesPortal} />
        <Route path="/ambassador"><ProtectedRoute component={AmbassadorPage} /></Route>
        <Route path="/terms" component={LegalPage} />
        <Route path="/privacy" component={LegalPage} />
        <Route path="/cookies" component={LegalPage} />
        <Route path="/staff-login" component={StaffLogin} />
        <Route path="/reset-password" component={ResetPasswordPage} />
        <Route path="/reset-password/:token" component={ResetPasswordPage} />
        <Route path="/join/:token" component={AcceptInvitation} />
        <Route path="/demo/invitation/:token" component={DemoInvitationPage} />
        <Route path="/platform-admin" component={PlatformAdmin} />
        <Route path="/superadmin" component={PlatformAdmin} />

        <Route path="/">
          <RootRoute />
        </Route>
        <Route path="/tools"><ProtectedRoute component={ToolsPage} /></Route>
        <Route path="/dashboard">
          <ProtectedRoute component={Dashboard} page="dashboard" />
        </Route>
        <Route path="/customers">
          <ProtectedRoute component={Customers} page="customers" />
        </Route>
        <Route path="/automations"><ProtectedRoute component={Automations} page="automations" /></Route>
        <Route path="/notifications"><ProtectedRoute component={Notifications} page="notifications" /></Route>
        <Route path="/customer-follow-ups/:id">
          <ProtectedRoute component={CustomerFollowUps} page="customerFollowUps" />
        </Route>
        <Route path="/customer-follow-ups">
          <ProtectedRoute component={CustomerFollowUps} page="customerFollowUps" />
        </Route>
        <Route path="/customers/:id">
          <ProtectedRoute component={CustomerDetail} page="customers" />
        </Route>
        <Route path="/atelier"><ProtectedRoute component={Workshop} page="orders" /></Route>
        <Route path="/orders">
          <ProtectedRoute component={Orders} page="orders" />
        </Route>
        <Route path="/orders/:id">
          <ProtectedRoute component={OrderDetail} page="orders" />
        </Route>
        <Route path="/pilotage">
          <ProtectedRoute component={Pilotage} page="pilotage" />
        </Route>
        <Route path="/quality-operations">
          <ProtectedRoute component={LegacyQualityRoute} page="qualityOperations" />
        </Route>
        <Route path="/daily-reports">
          <ProtectedRoute component={LegacyDailyReportsRoute} page="dailyReports" />
        </Route>
        <Route path="/services">
          <ProtectedRoute component={Services} page="services" />
        </Route>
        <Route path="/expenses">
          <ProtectedRoute component={Expenses} page="expenses" />
        </Route>
        <Route path="/inventory">
          <ProtectedRoute component={Inventory} page="inventory" />
        </Route>
        {import.meta.env.DEV && <Route path="/cashbook"><ProtectedRoute component={Cashbook} page="reports" /></Route>}
        <Route path="/payments">
          <ProtectedRoute component={Payments} page="payments" />
        </Route>
        <Route path="/reports">
          <ProtectedRoute component={LegacyReportsRoute} page="reports" />
        </Route>
        <Route path="/machines">
          <ProtectedRoute component={Machines} page="machines" />
        </Route>
        <Route path="/employees">
          <ProtectedRoute component={Employees} page="employees" />
        </Route>
        <Route path="/analytics">
          <ProtectedRoute component={Analytics} page="analytics" />
        </Route>
        <Route path="/subscriptions">
          <ProtectedRoute component={Subscriptions} page="subscriptions" />
        </Route>
        <Route path="/membership-plans">
          <ProtectedRoute component={MembershipEntry} page="memberships" />
        </Route>
        <Route path="/subscription-dashboard">
          <ProtectedRoute component={LegacySubscriptionDashboardRoute} page="memberships" />
        </Route>
        <Route path="/mes-formations"><ProtectedRoute component={MyCourses} /></Route>
        <Route path="/formation/consultation"><ProtectedRoute component={ConsultationPage} /></Route>
        <Route path="/formation/plan-de-lancement"><ProtectedRoute component={LaunchPage} /></Route>
        <Route path="/formation/accompagnement"><ProtectedRoute component={CoachingPage} /></Route>
        <Route path="/formation"><ProtectedRoute component={FormationHub} /></Route>
        {TRAINING_VISIBLE && <Route path="/formation/xpresspro"><ProtectedRoute component={TrainingPage} /></Route>}
        <Route path="/settings">
          <ProtectedRoute component={SettingsPage} page="settings" />
        </Route>

        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MarketingMeasurement />
      <TooltipProvider>
        <WhatsAppLauncherProvider>
          <Router />
        </WhatsAppLauncherProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

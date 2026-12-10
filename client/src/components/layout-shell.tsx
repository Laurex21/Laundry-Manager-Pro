import { AgencyAlertBell } from "@/components/agency-alert-bell";
import { useQueryClient } from "@tanstack/react-query";
import { BrandLogo } from "@/components/brand-logo";
import { TRAINING_VISIBLE } from "@/lib/training-availability";
import { consumeRegistrationWelcome } from "@/lib/onboarding-welcome";
import { OnboardingIntroduction } from "@/components/onboarding-introduction";
import { SaasNotice } from "./saas-notice";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { isDemoMode, exitDemoMode } from "@/lib/demo-mode";
import { useCurrency, type Currency } from "@/hooks/use-currency";
import { CURRENCIES, currencyName } from "@/lib/currency-registry";
import {
  LayoutDashboard, ShoppingBag, Users, Menu, LogOut, Shirt, DollarSign,
  Globe, Banknote, CreditCard, BarChart3, Check, Cog, UserCheck, TrendingUp,
  Settings, Building2, ChevronDown, MoreHorizontal, ChevronRight, ArrowLeft,
  ListChecks, CircleHelp, Download, Boxes, Handshake, GraduationCap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { useAmbassador } from "@/hooks/use-ambassador";
import { useAuth } from "@/hooks/use-auth";
import { LegalAcceptanceGate } from "@/components/legal-acceptance-gate";
import { GettingStartedGuide } from "@/components/getting-started-guide";
import { PwaInstallDialog } from "@/components/pwa-install-dialog";
import { clearWhatsAppDevicePreference, useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

type NavItem = { icon: LucideIcon; labelKey: string; href: string; page: string };
type NavGroup = { key: string; fallback: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    key: "operations",
    fallback: "Operations",
    items: [
      { icon: LayoutDashboard, labelKey: "dashboard", href: "/", page: "dashboard" },
      { icon: ShoppingBag, labelKey: "orders", href: "/orders", page: "orders" },
      { icon: ShoppingBag, labelKey: "Boutique WhatsApp", href: "/boutique", page: "storefront" },
      { icon: Users, labelKey: "customers", href: "/customers", page: "customers" },
      { icon: Users, labelKey: "customer_follow_up", href: "/customer-follow-ups", page: "customerFollowUps" },
      { icon: ListChecks, labelKey: "subscription_plans", href: "/membership-plans", page: "memberships" },
      { icon: CreditCard, labelKey: "payments", href: "/payments", page: "payments" },
    ],
  },
  {
    key: "production",
    fallback: "Production",
    items: [
      { icon: Cog, labelKey: "machines", href: "/machines", page: "machines" },
      { icon: Shirt, labelKey: "services", href: "/services", page: "services" },
    ],
  },
  {
    key: "management",
    fallback: "Management",
    items: [
      { icon: BarChart3, labelKey: "pilotage", href: "/pilotage", page: "pilotage" },
      { icon: BarChart3, labelKey: "reports", href: "/reports", page: "reports" },
      { icon: TrendingUp, labelKey: "analytics", href: "/analytics", page: "analytics" },
      { icon: UserCheck, labelKey: "employees", href: "/employees", page: "employees" },
      { icon: DollarSign, labelKey: "expenses", href: "/expenses", page: "expenses" },
      { icon: Boxes, labelKey: "inventory", href: "/inventory", page: "inventory" },
    ],
  },
  {
    key: "administration",
    fallback: "Administration",
    items: [
      { icon: CreditCard, labelKey: "subscription", href: "/subscriptions", page: "subscriptions" },
      { icon: Handshake, labelKey: "ambassador", href: "/ambassador", page: "ambassador" },
      { icon: GraduationCap, labelKey: "Formation", href: "/formation", page: "training" },
      { icon: Settings, labelKey: "settings", href: "/settings", page: "settings" },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

// Use exact routes here. Several subscription screens intentionally share the
// "customers" permission, but must not become duplicate bottom-nav entries.
const BOTTOM_NAV_HREFS = ["/", "/orders", "/customers", "/payments"];

const LANGUAGES = [
  { code: "en", label: "English", short: "EN" },
  { code: "fr", label: "Français", short: "FR" },
  { code: "pt", label: "Português", short: "PT" },
];

const WHATSAPP_SUPPORT_URL = "https://wa.me/237651638889";
const PWA_LEGACY_DISMISS_STORAGE_KEY = "xpresspro-install-dismissed-at";
const pwaSuggestionKey = (userId: string) => `xpresspro-install-suggested-v1:${userId}`;
const guideProgressKey = (userId: string) => `xpresspro-getting-started-v1:${userId}`;

const PAGE_TITLES: Record<string, string> = {
  "/": "dashboard",
  "/orders": "orders",
  "/pilotage": "pilotage",
  "/customers": "customers",
  "/customer-follow-ups": "customer_follow_up",
  "/services": "services",
  "/expenses": "expenses",
  "/inventory": "inventory",
  "/payments": "payments",
  "/machines": "machines",
  "/employees": "employees",
  "/analytics": "analytics",
  "/subscriptions": "subscription",
  "/membership-plans": "subscription_plans",
  "/settings": "settings",
  "/ambassador": "ambassador",
  "/mes-formations": "Formation",
  "/formation/accompagnement": "Formation",
  "/formation/xpresspro": "Formation",
  "/formation": "Formation",
};

const ROOT_APP_ROUTES = new Set([
  "/", "/dashboard", "/orders", "/pilotage", "/customers", "/services",
  "/expenses", "/inventory", "/payments", "/machines", "/employees", "/analytics",
  "/subscriptions", "/membership-plans", "/settings", "/ambassador",
]);

function BackButton({ location }: { location: string }) {
  const [, setLocation] = useLocation();
  const { t } = useTranslation();
  const path = location.split(/[?#]/)[0];
  const hasDeepLink = location.includes("?") || location.includes("#");
  const shouldShow = !ROOT_APP_ROUTES.has(path) || hasDeepLink;

  if (!shouldShow || path.startsWith("/orders/") || path.startsWith("/customers/")) return null;

  const goBack = () => {
    const referrer = document.referrer ? new URL(document.referrer) : null;
    const hasInternalReferrer = referrer?.origin === window.location.origin;
    if (window.history.length > 1 && hasInternalReferrer) window.history.back();
    else setLocation("/dashboard");
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
      onClick={goBack}
      aria-label={t("back", "Back")}
      data-testid="button-page-back"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">{t("back", "Back")}</span>
    </Button>
  );
}

function RegionalSettings() {
  const { t, i18n } = useTranslation();
  const { currency, setCurrency, locked } = useCurrency();
  const [currencySearch, setCurrencySearch] = useState("");
  const currentLang = LANGUAGES.find((l) => l.code === i18n.language) || LANGUAGES[0];
  const currentCurrency = CURRENCIES.find((c) => c.code === currency) || CURRENCIES[0];
  const filteredCurrencies = useMemo(() => {
    const query = currencySearch.trim().toLocaleLowerCase(i18n.language);
    if (!query) return CURRENCIES;
    return CURRENCIES.filter((item) =>
      `${item.symbol} ${item.code} ${currencyName(item.code, i18n.language)}`
        .toLocaleLowerCase(i18n.language)
        .includes(query),
    );
  }, [currencySearch, i18n.language]);
  const searchLabel = i18n.language.startsWith("fr")
    ? "Rechercher une monnaie"
    : i18n.language.startsWith("pt")
      ? "Pesquisar moeda"
      : "Search currency";

  return (
    <div className="flex items-center gap-0.5" data-testid="regional-settings">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground px-2.5 h-8"
            data-testid="button-language-toggle"
          >
            <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="text-xs font-medium hidden sm:inline">{currentLang.short}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground pb-1">{t("language")}</DropdownMenuLabel>
          {LANGUAGES.map((lang) => (
            <DropdownMenuItem
              key={lang.code}
              onClick={() => i18n.changeLanguage(lang.code)}
              className={cn("flex items-center justify-between gap-2 text-sm", i18n.language === lang.code && "text-primary font-semibold")}
              data-testid={`menu-item-lang-${lang.code}`}
            >
              <span>{lang.label}</span>
              {i18n.language === lang.code && <Check className="w-3.5 h-3.5 text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Separator orientation="vertical" className="h-4 mx-0.5" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground px-2.5 h-8"
            data-testid="button-currency-toggle"
            disabled={locked}
            title={locked ? "Devise commune aux boutiques, à la caisse et aux reçus" : undefined}
          >
            <Banknote className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="text-xs font-medium hidden sm:inline">{currentCurrency.symbol}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1rem))]">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground pb-1">{t("currency_label")}</DropdownMenuLabel>
          <div className="px-2 pb-2">
            <Input
              value={currencySearch}
              onChange={(event) => setCurrencySearch(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
              placeholder={searchLabel}
              aria-label={searchLabel}
              className="h-9"
            />
          </div>
          <div className="max-h-[min(60vh,24rem)] overflow-y-auto overscroll-contain" role="listbox" aria-label={t("currency_label") }>
            {filteredCurrencies.map((cur) => (
              <DropdownMenuItem
                key={cur.code}
                onClick={() => { setCurrency(cur.code as Currency); setCurrencySearch(""); }}
                className={cn("flex min-h-11 items-center justify-between gap-3 text-sm", currency === cur.code && "text-primary font-semibold")}
                data-testid={`menu-item-currency-${cur.code}`}
                role="option"
                aria-selected={currency === cur.code}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="w-12 shrink-0 font-semibold text-foreground">{cur.symbol}</span>
                  <span className="truncate">{currencyName(cur.code, i18n.language)}</span>
                </span>
                {currency === cur.code && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
              </DropdownMenuItem>
            ))}
            {filteredCurrencies.length === 0 && (
              <p className="px-3 py-4 text-center text-sm text-muted-foreground" role="status">
                {i18n.language.startsWith("fr") ? "Aucune monnaie trouvée" : i18n.language.startsWith("pt") ? "Nenhuma moeda encontrada" : "No currency found"}
              </p>
            )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function SiteSwitcher() {
  const { t } = useTranslation();
  const { user, currentSite, allSites, isOwner, userRole, switchSite, isSwitchingSite } = useAuth();

  if (!isOwner && !currentSite) return null;

  if (!isOwner && allSites.length < 2) {
    return (
      <div className="px-3 py-2 mb-1">
        <div className="flex items-center gap-2 px-2.5 py-2 bg-muted/50 rounded-lg">
          <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs font-medium truncate flex-1">{currentSite?.name || t("main_site")}</span>
          <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 h-auto ml-auto">{user?.accessProfile?.title || t("role_" + userRole, userRole)}</Badge>
        </div>
      </div>
    );
  }

  return (
    <div className="px-3 py-2 mb-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-between text-xs h-8 bg-muted/50 hover:bg-muted font-medium text-foreground"
            disabled={isSwitchingSite}
            data-testid="button-site-switcher"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="truncate">{currentSite ? currentSite.name : t("all_sites")}</span>
            </div>
            <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0 ml-1" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground pb-1">{t("switch_site")}</DropdownMenuLabel>
          {isOwner && <DropdownMenuItem
            onClick={() => switchSite(null)}
            className={cn("text-sm", !currentSite && "font-semibold text-primary")}
            data-testid="menu-item-all-sites"
          >
            <LayoutDashboard className="w-3.5 h-3.5 mr-2" />
            {t("all_sites")}
            {!currentSite && <Check className="w-3.5 h-3.5 ml-auto text-primary" />}
          </DropdownMenuItem>}
          <DropdownMenuSeparator />
          {allSites.map((site: any) => (
            <DropdownMenuItem
              key={site.id}
              onClick={() => switchSite(site.id)}
              className={cn("text-sm", currentSite?.id === site.id && "font-semibold text-primary")}
              data-testid={`menu-item-site-${site.id}`}
            >
              <Building2 className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
              {site.name}
              {currentSite?.id === site.id && <Check className="w-3.5 h-3.5 ml-auto text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const PLAN_COLORS: Record<string, string> = {
  free: "bg-slate-100 text-slate-600 border-slate-200",
  starter: "bg-blue-50 text-blue-700 border-blue-200",
  pro: "bg-violet-50 text-violet-700 border-violet-200",
  enterprise: "bg-amber-50 text-amber-700 border-amber-200",
};

function DemoBanner() {
  const { t } = useTranslation();
  if (!isDemoMode()) return null;
  return (
    <div className="w-full bg-amber-50 border-b border-amber-200 flex items-center justify-between px-4 py-1.5 gap-3 shrink-0">
      <span className="text-[11px] font-medium text-amber-800 tracking-wide">{t("demo_mode_banner")}</span>
      <button
        onClick={exitDemoMode}
        className="text-[11px] font-semibold text-amber-700 hover:text-amber-900 underline underline-offset-2 shrink-0"
        data-testid="button-exit-demo"
      >
        {t("demo_exit")}
      </button>
    </div>
  );
}

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { openWhatsApp } = useWhatsAppLauncher();
  const { user, logout, planSlug, canAccess, currentSite, allSites, userRole } = useAuth();
  const alertSite = currentSite ?? (allSites.length === 1 ? allSites[0] : null);
  const client = useQueryClient();
  const staffScope = user?.userType === "staff" ? JSON.stringify([user.id, user.currentSite?.id, user.role, user.accessProfile, user.saasSuspended, user.agencyAccessRevoked]) : "";
  const priorScope = useRef(staffScope);
  useEffect(() => {
    if (staffScope !== priorScope.current) {
      priorScope.current = staffScope;
      void client.resetQueries({ predicate: q => q.queryKey[0] !== "/api/auth/user" });
    }
  }, [client, staffScope]);
  const ambassador = useAmbassador();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideIntro, setGuideIntro] = useState<"welcome" | "reminder" | null>(null);
  const guideRestartToken = 0;
  const pwaInstaller = usePwaInstall();
  const { t, i18n } = useTranslation();

  useEffect(() => {
    if (!user?.id || (user as any).role !== "owner" || user.legalAcceptance?.required) return;
    try {
      if (consumeRegistrationWelcome(window.sessionStorage, user.id)) setGuideIntro("welcome");
    } catch { /* No automatic interruption if browser storage is unavailable. */ }
  }, [user?.id, (user as any)?.role, user?.legalAcceptance?.required]);

  useEffect(() => {
    if (!user?.id || location !== "/dashboard" || user.legalAcceptance?.required || guideOpen || guideIntro !== null || pwaInstaller.installed
      || (!pwaInstaller.canInstall && !pwaInstaller.isIos && !pwaInstaller.isAndroid && !pwaInstaller.isMacSafari)) return;
    try {
      // Existing users who dismissed the old prompt should not be interrupted again.
      if (window.localStorage.getItem(pwaSuggestionKey(user.id)) || window.localStorage.getItem(PWA_LEGACY_DISMISS_STORAGE_KEY)) return;
    } catch { return; }
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(pwaSuggestionKey(user.id), "shown"); } catch { return; }
      setInstallOpen(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [location, user?.id, user?.legalAcceptance?.required, guideOpen, guideIntro, pwaInstaller.canInstall, pwaInstaller.installed, pwaInstaller.isIos, pwaInstaller.isAndroid, pwaInstaller.isMacSafari]);

  useEffect(() => {
    const openInstallHelp = () => setInstallOpen(true);
    window.addEventListener("xpresspro:open-install-help", openInstallHelp);
    return () => window.removeEventListener("xpresspro:open-install-help", openInstallHelp);
  }, []);

  const handleInstallOpenChange = (open: boolean) => {
    setInstallOpen(open);
    if (!open && user?.id) {
      try { window.localStorage.setItem(pwaSuggestionKey(user.id), "shown"); } catch { /* Storage may be disabled. */ }
    }
  };

  const bottomNavItems = ALL_NAV_ITEMS.filter(
    (item) => BOTTOM_NAV_HREFS.includes(item.href) && canAccess(item.page)
  );

  const currentPath = location.split(/[?#]/)[0];
  const pageTitleKey = PAGE_TITLES[currentPath]
    || (currentPath.startsWith("/orders/") ? "orders" : undefined)
    || (currentPath.startsWith("/customers/") ? "customers" : undefined)
    || (currentPath.startsWith("/customer-follow-ups/") ? "customer_follow_up" : undefined)
    || "dashboard";
  const planColor = PLAN_COLORS[planSlug] || PLAN_COLORS.free;

  const NavContent = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="border-b border-white/10 py-3 pl-1.5 pr-[29px] lg:px-4 lg:py-2">
        <div className="flex items-center gap-3" data-testid="xpresspro-brand">
          <BrandLogo brand="pro" theme="dark" size="navigation" priority />
        </div>
      </div>

      {/* Site switcher */}
      <div className="pt-2 lg:pt-1">
        <SiteSwitcher />
      </div>

      {/* Nav items */}
      <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2 lg:flex lg:flex-col lg:overflow-y-auto" data-testid="grouped-navigation">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter(item => {
            if (user?.role === "custom") return canAccess(item.page);
            if (item.page === "reports" || item.page === "customerFollowUps") return false;
            return item.page === "training" || (item.page === "ambassador" ? ambassador.enabled : canAccess(item.page));
          });
          if (!items.length) return null;
          return (
            <div key={group.key} style={{ flexGrow: items.length, flexBasis: 0 }} className="mb-2.5 last:mb-0 lg:mb-1.5 lg:flex lg:min-h-0 lg:flex-col">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/50 lg:shrink-0 lg:pb-0.5 lg:text-[11px]">
                {t(group.key, group.fallback)}
              </p>
              <div className="space-y-0.5 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:space-y-0">
                {items.map((item) => {
                  const isActive = location === item.href || (item.href === "/formation" && (currentPath === "/mes-formations" || currentPath.startsWith("/formation/"))) || (item.href === "/customers" && currentPath.startsWith("/customer-follow-ups"));
                  return (
                    <Link key={item.href} href={item.href} className="lg:flex lg:min-h-0 lg:flex-1">
                      <div
                        className={cn(
                          "group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 lg:h-full lg:min-h-0 lg:w-full lg:py-0 lg:text-[14px] lg:leading-5",
                          isActive
                            ? "bg-sidebar-primary text-white shadow-sm shadow-black/10"
                            : "text-white/68 hover:bg-white/8 hover:text-white"
                        )}
                        onClick={() => setMobileOpen(false)}
                        data-testid={`nav-${item.page}`}
                      >
                        <item.icon className={cn("h-4 w-4 shrink-0 lg:h-[18px] lg:w-[18px]", isActive ? "text-white" : "text-white/55 group-hover:text-white")} />
                        <span className="flex-1">{t(item.labelKey)}</span>
                        {isActive && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/65" />}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom: plan + user */}
      <div className="shrink-0 border-t border-white/10 px-3 pb-3 pt-2.5 space-y-2 lg:pb-2 lg:pt-1.5 lg:space-y-1.5">
        {/* Plan badge */}
        <div
          className={cn("flex items-center justify-between px-3 py-2 lg:py-1 rounded-lg border text-xs font-semibold", planColor)}
          data-testid="plan-badge"
        >
          <span className="uppercase tracking-wide">{t("current_plan")}</span>
          <span className="capitalize">{planSlug}</span>
        </div>

        {/* User row */}
        <div className="flex items-center gap-2.5 px-1">
          <Avatar className="w-8 h-8 border border-border shrink-0">
            <AvatarImage src={user?.profileImageUrl || undefined} />
            <AvatarFallback className="text-xs font-semibold">
              {user?.firstName?.[0]}{user?.lastName?.[0]}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold truncate leading-tight">{user?.firstName} {user?.lastName}</p>
            <p className="text-[10px] text-muted-foreground truncate leading-tight mt-0.5">{user?.email}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="w-7 h-7 text-muted-foreground hover:text-[#128C7E] shrink-0"
            onClick={clearWhatsAppDevicePreference}
            data-testid="button-change-whatsapp-app"
            title={t("change_whatsapp_app")}
            aria-label={t("change_whatsapp_app")}
          >
            <FaWhatsapp className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="w-7 h-7 text-muted-foreground hover:text-destructive shrink-0"
            onClick={() => logout()}
            data-testid="button-sign-out"
            title={t("sign_out")}
          >
            <LogOut className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-muted/30 flex overflow-x-hidden w-full">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 bg-sidebar text-sidebar-foreground border-r border-sidebar-border fixed inset-y-0 z-30 shadow-[8px_0_30px_rgba(8,45,91,0.08)]">
        <NavContent />
      </aside>

      {/* Mobile sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" aria-describedby={undefined} className="p-0 w-64 bg-sidebar text-sidebar-foreground border-sidebar-border [&>button]:right-1.5 [&>button]:after:absolute [&>button]:after:-inset-x-1.5 [&>button]:after:-inset-y-3.5">
          <SheetTitle className="sr-only">{t("ui_sidebar")}</SheetTitle>
          <NavContent />
        </SheetContent>
      </Sheet>

      <main className="flex-1 lg:ml-64 min-h-screen flex flex-col min-w-0 overflow-x-hidden">
        {/* Top header */}
        <header
          className="h-14 bg-card/95 backdrop-blur-sm border-b border-[#082D5B]/10 flex items-center justify-between px-4 sm:px-5 sticky top-0 z-20"
          data-testid="top-navbar"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-8 w-8 text-muted-foreground"
              onClick={() => setMobileOpen(true)}
              data-testid="button-mobile-menu"
            >
              <Menu className="w-4.5 h-4.5" />
            </Button>
            <BackButton location={location} />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base leading-tight capitalize">
                {t(pageTitleKey)}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {user && alertSite && canAccess("orders") && <AgencyAlertBell key={JSON.stringify([user.id, alertSite.id, userRole, user.accessProfile])}
              userId={user.id} siteId={alertSite.id} roleKey={JSON.stringify([userRole, user.accessProfile])} />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={t("help", "Help")} data-testid="button-help-menu">
                  <CircleHelp className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>{t("help", "Help")}</DropdownMenuLabel>
                {TRAINING_VISIBLE && <DropdownMenuItem asChild><Link href="/formation/xpresspro" data-testid="help-training"><GraduationCap className="mr-2 h-4 w-4" />Formation vidéo</Link></DropdownMenuItem>}
                {(user as any)?.role === "owner" && <DropdownMenuItem onClick={() => { setGuideIntro(null); setGuideOpen(true); }} data-testid="menu-item-getting-started-guide">
                  <ListChecks className="mr-2 h-4 w-4 text-blue-600" aria-hidden="true" />
                  {i18n.language.startsWith("fr") ? "Guide de prise en main" : "Getting started guide"}
                </DropdownMenuItem>}
                {!pwaInstaller.installed && (
                  <DropdownMenuItem onClick={() => setInstallOpen(true)} data-testid="menu-item-install-xpresspro">
                    <Download className="mr-2 h-4 w-4 text-[#6B5CFF]" aria-hidden="true" />
                    {t("install_xpresspro", "Installer XpressPro")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => openWhatsApp({ phone: WHATSAPP_SUPPORT_URL.replace("https://wa.me/", "") })}>
                  <FaWhatsapp className="mr-2 h-4 w-4 text-[#25D366]" aria-hidden="true" />
                  {t("whatsapp_contact_support")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <RegionalSettings />
          </div>
        </header>

        {/* Demo banner */}
        <DemoBanner />
        <SaasNotice />

        {/* Page content */}
        <div className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1440px] mx-auto w-full pb-24 lg:pb-8 min-w-0 overflow-x-hidden">
          {children}
        </div>
      </main>
      {guideOpen && user?.id && <GettingStartedGuide userId={user.id} restartToken={guideRestartToken} onClose={() => { setGuideOpen(false);
        try { if (window.localStorage.getItem(guideProgressKey(user.id)) !== "done") setGuideIntro("reminder"); } catch { setGuideIntro("reminder"); } }} />}
      <OnboardingIntroduction mode={guideIntro} onStart={() => { setGuideIntro(null); setGuideOpen(true); }} onSkip={() => setGuideIntro("reminder")} onClose={() => setGuideIntro(null)} />
      <LegalAcceptanceGate />
      <PwaInstallDialog open={installOpen} onOpenChange={handleInstallOpenChange} installer={pwaInstaller} />

      {/* Mobile bottom nav */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-sm border-t border-border flex items-stretch pb-[env(safe-area-inset-bottom)]"
        data-testid="bottom-nav"
      >
        {bottomNavItems.map((item) => {
          const isActive = location === item.href || (item.href === "/formation" && (currentPath === "/mes-formations" || currentPath.startsWith("/formation/"))) || (item.href === "/customers" && currentPath.startsWith("/customer-follow-ups"));
          return (
            <Link key={item.href} href={item.href} className="flex-1">
              <div
                className={cn(
                  "flex flex-col items-center justify-center gap-1 py-3 transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground"
                )}
                data-testid={`bottom-nav-${item.page}`}
              >
                <item.icon className={cn("w-4.5 h-4.5", isActive && "stroke-[2.5]")} />
                <span className="max-w-full truncate px-1 text-[10px] font-semibold leading-none">{t(item.labelKey)}</span>
              </div>
            </Link>
          );
        })}
        <button
          className="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-muted-foreground"
          onClick={() => setMobileOpen(true)}
          data-testid="bottom-nav-more"
        >
          <MoreHorizontal className="w-4.5 h-4.5" />
          <span className="text-[10px] font-semibold leading-none">{t("more")}</span>
        </button>
      </nav>
    </div>
  );
}

import { isReceptionRole } from "@/lib/reception";
import { AgencyAlertBell } from "@/components/agency-alert-bell";
import { useQueryClient } from "@tanstack/react-query";
import { BrandLogo } from "@/components/brand-logo";
import { TRAINING_VISIBLE } from "@/lib/training-availability";
import { consumeRegistrationWelcome } from "@/lib/onboarding-welcome";
import { OnboardingIntroduction } from "@/components/onboarding-introduction";
import { SaasNotice } from "./saas-notice";
import { historicalSite } from "@/lib/access-feedback";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { isDemoMode, exitDemoMode } from "@/lib/demo-mode";
import { useCurrency, type Currency } from "@/hooks/use-currency";
import { CURRENCIES, currencyName } from "@/lib/currency-registry";
import {
  Bell, Workflow, LayoutDashboard, ShoppingBag, Users, Menu, LogOut, Shirt, Receipt, House, Store, Search, RotateCcw, MessageCircle, Wallet, FileText, Pencil, LayoutGrid,
  PackageCheck, UserPlus, Globe, Banknote, CreditCard, BarChart3, Check, Cog, UserCheck, TrendingUp,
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
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

type NavItem = { icon: LucideIcon; labelKey: string; href: string; page: string };
type NavGroup = { key: string; icon: LucideIcon; color: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    key: "nav_home",
    icon: House,
    color: "bg-violet-100 text-violet-700",
    items: [{ icon: House, labelKey: "dashboard", href: "/", page: "dashboard" }],
  },
  {
    key: "operations",
    icon: ShoppingBag,
    color: "bg-blue-100 text-blue-700",
    items: [
      { icon: ShoppingBag, labelKey: "orders", href: "/orders", page: "orders" },
      { icon: Bell, labelKey: "notification_centre", href: "/notifications", page: "notifications" },
      { icon: Workflow, labelKey: "nav_automations", href: "/automations", page: "automations" },
      { icon: LayoutGrid, labelKey: "workshop", href: "/atelier", page: "workshop" },
      { icon: Store, labelKey: "Boutique WhatsApp", href: "/boutique", page: "storefront" },
      { icon: Cog, labelKey: "machines", href: "/machines", page: "machines" },
      { icon: RotateCcw, labelKey: "quality_operations", href: "/pilotage?view=quality", page: "qualityOperations" },
    ],
  },
  {
    key: "customers",
    icon: Users,
    color: "bg-emerald-100 text-emerald-700",
    items: [
      { icon: Users, labelKey: "nav_customer_list", href: "/customers", page: "customers" },
      { icon: MessageCircle, labelKey: "nav_follow", href: "/customer-follow-ups", page: "customerFollowUps" },
      { icon: ListChecks, labelKey: "subscription_plans", href: "/membership-plans", page: "memberships" },
    ],
  },
  {
    key: "nav_finance",
    icon: Wallet,
    color: "bg-violet-100 text-violet-700",
    items: [
      { icon: CreditCard, labelKey: "payments", href: "/payments", page: "payments" },
      { icon: Receipt, labelKey: "expenses", href: "/expenses", page: "expenses" },
      { icon: Banknote, labelKey: "cashControl", href: "/pilotage?view=treasury&section=cash", page: "cashControl" },
      { icon: Wallet, labelKey: "pilotage_treasury", href: "/pilotage?view=treasury", page: "treasury" },
    ],
  },
  {
    key: "pilotage",
    icon: BarChart3,
    color: "bg-orange-100 text-orange-700",
    items: [
      { icon: LayoutDashboard, labelKey: "pilotage_overview", href: "/pilotage", page: "pilotage" },
      { icon: FileText, labelKey: "daily_reports", href: "/pilotage?view=daily", page: "dailyReports" },
      { icon: BarChart3, labelKey: "reports", href: "/pilotage?view=reports", page: "reports" },
      { icon: TrendingUp, labelKey: "analytics", href: "/analytics", page: "analytics" },
    ],
  },
  {
    key: "management",
    icon: Settings,
    color: "bg-slate-100 text-slate-700",
    items: [
      { icon: UserCheck, labelKey: "employees", href: "/employees", page: "employees" },
      { icon: Shirt, labelKey: "nav_services", href: "/services", page: "services" },
      { icon: Boxes, labelKey: "inventory", href: "/inventory", page: "inventory" },
      { icon: Settings, labelKey: "settings", href: "/settings", page: "settings" },
    ],
  },
];

const ACCOUNT_TOOLS: NavItem[] = [
  { icon: CreditCard, labelKey: "subscription", href: "/subscriptions", page: "subscriptions" },
  { icon: Handshake, labelKey: "ambassador", href: "/ambassador", page: "ambassador" },
  { icon: GraduationCap, labelKey: "Formation", href: "/formation", page: "training" },
];

const BOTTOM_NAV_HREFS = ["/", "/orders", "/customers", "/payments"];

function useWorkspace() {
  const { user, userRole, canAccess, canWrite, currentSite, hasFeature, canSeePilotageOverview } = useAuth();
  const reception = !!currentSite && !historicalSite(user) && canAccess("dashboard") && canAccess("orders")
    && isReceptionRole(userRole, user?.accessProfile?.title);
  const ambassador = useAmbassador();
  function permitted({ page }: NavItem) {
    if (user?.saasSuspended || user?.agencyAccessRevoked) return false;
    if (page === "workshop") return canAccess("orders") && !isDemoMode();
    if (page === "ambassador") return userRole !== "custom" && ambassador.enabled;
    if (page === "training") return userRole !== "custom" || canAccess(page);
    if (page === "cashControl") return userRole==="custom" && canAccess(page) && !historicalSite(user);
    if (page === "treasury")
      return (
        (userRole === "owner" || userRole === "manager") && canAccess("reports") && canAccess("pilotage") && !historicalSite(user)
      );
    if (page === "customerFollowUps" && (!hasFeature("reports") || historicalSite(user))) return false;
    if (page === "pilotage" && !canSeePilotageOverview) return false;
    return canAccess(page);
  }
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(permitted)
      .filter(item => item.page !== "memberships" || !canAccess("customers"))
      .map(item => item.page === "customers" && canAccess("memberships")
        ? { ...item, labelKey: "clients_members" } : item),
  })).filter((g) => g.items.length);
  const deskTools: NavItem[] = [];
  if (reception) {
    if (canWrite("customers")) deskTools.push({icon:UserPlus,href:"/customers?create=true",page:"new-customer",labelKey:"register_new_customer"});
    if (canWrite("orders")) deskTools.push({icon:FileText,href:"/orders?draft=true",page:"draft",labelKey:"desk_draft"});
    if (canAccess("payments")) deskTools.push({icon:Receipt,href:"/payments?view=history",page:"receipts",labelKey:"desk_receipts_link"});
    groups.push({key:"desk_area", icon:PackageCheck, color:"bg-teal-100 text-teal-700",
      items:[{icon:PackageCheck,href:"/orders?status=ready",page:"pickups",labelKey:"desk_pickups"}, ...deskTools]});
  }
  const items = groups.flatMap((g) => g.items);
  const primary = ["dashboard","orders","customers","payments","pickups"];
  const frontDesk = reception ? items.filter(i => primary.includes(i.page)).map(i =>
    i.page === "customers" ? {...i,labelKey:"customers"} :
    i.page === "payments" && canWrite("payments") ? {...i,labelKey:"nav_collect",icon:Banknote} : i) : [];
  const pinnable = (item: NavItem) => !frontDesk.some(i => i.page === item.page);
  const account = ACCOUNT_TOOLS.filter(permitted);
  const key = `xpresspro-shortcuts-v1:${user?.id}:${userRole}:${user?.organisationId}`;
  const [saved, setSaved] = useState<{ key: string; pages: string[] }>();
  const stored = useMemo(() => {
    try {
      const pages = JSON.parse(localStorage.getItem(key) ?? "null");
      if (Array.isArray(pages)) return pages.filter((page) => typeof page === "string");
    } catch {
      /* Storage may be unavailable. */
    }
    return reception ? ["new-customer","draft","receipts"] : ["payments", "treasury", "reports"];
  }, [key, reception]);
  const selection: string[] = saved?.key === key ? saved.pages : stored;
  const shortcuts = items.filter((item) => pinnable(item) && selection.includes(item.page)).slice(0, 4);
  function toggle(page: string) {
    const pages = shortcuts.map((item) => item.page);
    const next = pages.includes(page) ? pages.filter((p) => p !== page) : [...pages, page];
    if (next.length > 4) return;
    setSaved({ key, pages: next });
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* In-memory only. */
    }
  }
  return { groups, items, account, shortcuts, toggle, frontDesk, reception, pinnable };
}

const Workspace = createContext<ReturnType<typeof useWorkspace> | null>(null);
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function ToolsPage() {
  const { groups, account, shortcuts, toggle, pinnable } = useContext(Workspace)!;
  const { t } = useTranslation();
  const searchParams = useSearch();
  const params = new URLSearchParams(searchParams);
  const [, navigate] = useLocation();
  const edit = params.has("edit");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(params.get("group"));
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setExpanded(new URLSearchParams(searchParams).get("group"));
    setSearch("");
  }, [searchParams]);
  const query = normalize(search.trim());
  const matches = (item: NavItem) =>
    normalize(t(item.labelKey) + (item.page === "treasury" ? " " + t("nav_treasury_note") : "")).includes(query);
  const filtered = groups
    .map((g) => ({ ...g, items: g.items.filter(item => (!edit || pinnable(item)) && (normalize(t(g.key)).includes(query) || matches(item))) }))
    .filter((g) => g.items.length);
  const personal = edit ? [] : account.filter(matches);
  const row = (item: NavItem) => {
    const pinned = shortcuts.some((s) => s.page === item.page);
    const label = (
      <span>
        {t(item.labelKey)}
        {item.page === "treasury" && <small className="block font-normal text-muted-foreground">{t("nav_treasury_note")}</small>}
      </span>
    );
    const style = "flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm font-medium hover:text-primary";
    return edit ? (
      <label className={cn(style, "cursor-pointer")} key={item.page}>
        <input
          type="checkbox"
          checked={pinned}
          disabled={!pinned && shortcuts.length >= 4}
          onChange={() => toggle(item.page)}
          className="size-5 accent-primary"
        />
        {label}
      </label>
    ) : (
      <Link href={item.href} key={item.page} className={style} data-testid={`tool-${item.page}`}>
        <item.icon className="size-4 shrink-0 text-primary lg:hidden" />
        {label}
        <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
      </Link>
    );
  };
  return (
    <div className="space-y-4 lg:space-y-6" data-testid="tools-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl lg:text-3xl">{t("nav_tools")}</h1>
          <p className="mt-1 hidden text-sm text-muted-foreground lg:block">{t("nav_intro")}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => navigate(edit ? "/tools" : "/tools?edit=1", { replace: true })}
          aria-label={t(edit ? "nav_done" : "nav_edit")}
        >
          {edit ? <Check /> : <Pencil />}
          <span className={edit ? "" : "hidden sm:inline"}>{t(edit ? "nav_done" : "nav_edit")}</span>
        </Button>
      </div>
      {edit && (
        <p role="status" className="text-sm">
          {t("nav_limit")} ({shortcuts.length}/4)
        </p>
      )}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("nav_find")}
          aria-label={t("nav_find")}
          className="h-12 rounded-xl bg-card pl-12 text-base lg:h-14"
        />
      </div>
      {!filtered.length && !personal.length && <p role="status">{t("no_results")}</p>}
      {!!filtered.length && (
        <div className="overflow-hidden rounded-2xl border bg-card lg:grid lg:grid-cols-3 lg:gap-5 lg:border-none lg:bg-transparent">
          {filtered.map((group) => {
            const open = edit || !!query || expanded === group.key;
            const heading = (
              <>
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", group.color)}>
                  <group.icon className="size-5" />
                </span>
                {t(group.key)}
              </>
            );
            return (
              <section
                key={group.key}
                className={cn(
                  "border-b px-4 last:border-b-0 lg:border-0 lg:rounded-2xl lg:bg-card lg:p-5 lg:ring-1 lg:ring-inset lg:ring-border",
                  open && "bg-primary/5 lg:bg-card"
                )}
              >
                <h2 className="hidden items-center gap-3 pb-2 text-xl lg:flex">{heading}</h2>
                <button
                  type="button"
                  className="flex min-h-14 w-full items-center gap-3 text-left font-semibold lg:hidden"
                  aria-expanded={open}
                  disabled={edit || !!query}
                  onClick={() => setExpanded(open ? null : group.key)}
                >
                  {heading}
                  <ChevronDown className={cn("ml-auto size-4", open && "rotate-180")} />
                </button>
                <div className={cn("divide-y border-border/50 pl-6 lg:block lg:pl-0", !open && "hidden")}>
                  {group.items.map(row)}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {!!personal.length && (
        <section className="flex flex-wrap items-center gap-x-8">
          <h2>{t("nav_account")}</h2>
          {personal.map((item) => (
            <div key={item.page}>{row(item)}</div>
          ))}
        </section>
      )}
    </div>
  );
}

function SidebarLinks({ close }: { close: () => void }) {
  const { groups, shortcuts, account, frontDesk, reception } = useContext(Workspace)!;
  const { t } = useTranslation();
  const [path] = useLocation();
  const params = new URLSearchParams(useSearch());
  const view = params.get("view");
  const active = (item: NavItem) => {
    if (reception && path === "/orders" && params.has("draft")) return item.page === "draft";
    if (reception && path === "/orders" && params.get("status") === "ready") return item.page === "pickups";
    if (reception && path === "/payments" && params.get("view") === "history") return item.page === "receipts";
    if (reception && path === "/customers" && params.get("create") === "true") return item.page === "new-customer";
    if (item.page === "dashboard") return path === "/dashboard" || path === "/";
    if (path === "/pilotage") {
      if (item.page === "cashControl") return view==="treasury";
      return item.href === (view ? "/pilotage?view=" + (view === "investment" ? "treasury" : view) : "/pilotage");
    }
    return path === item.href || path.startsWith(item.href + "/") || (item.page === "training" && path === "/mes-formations");
  };
  const [open, setOpen] = useState<string | null>(() => groups.find((g) => g.items.some(active))?.key ?? null);
  const style =
    "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-white/90 hover:bg-white/10 focus-visible:ring-2";
  const selected = "bg-sidebar-primary text-white hover:bg-sidebar-primary";
  const label = "mb-2 mt-5 flex items-center justify-between px-3 text-[11px] font-bold uppercase tracking-widest text-white/65";
  function itemLink(item: NavItem, nested = false, shortcut = false) {
    return (
      <Link
        key={item.page}
        href={item.href}
        onClick={close}
        className={cn(style, nested && "pl-7", active(item) && selected)}
        aria-current={active(item) ? "page" : undefined}
        data-testid={shortcut ? `shortcut-${item.page}` : `nav-${item.page}`}
      >
        <item.icon className="size-[18px] shrink-0" />
        {t(item.page === "dashboard" ? "nav_home" : item.labelKey)}
      </Link>
    );
  }
  return (
    <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3" data-testid="grouped-navigation">
      <p className={label}>{t("nav_workspace")}</p>
      {reception ? frontDesk.map(i=>itemLink(i)) : groups.map((g) =>
        g.key === "nav_home" ? (
          itemLink(g.items[0])
        ) : (
          <div key={g.key}>
            <button
              type="button"
              className={cn(style, g.items.some(active) && "bg-white/10")}
              aria-expanded={open === g.key}
              onClick={() => setOpen(open === g.key ? null : g.key)}
            >
              <g.icon className="size-[18px] shrink-0" />
              {t(g.key)}
              <ChevronRight className={cn("ml-auto size-4", open === g.key && "rotate-90")} />
            </button>
            {open === g.key && g.items.map((item) => itemLink(item, true))}
          </div>
        )
      )}
      <div className="my-3 border-t border-white/15" />
      <Link href="/tools" onClick={close} className={cn(style, path === "/tools" && selected)}>
        <LayoutGrid className="size-[18px]" />
        {t("nav_tools")}
      </Link>
      <Link href="/tools?edit=1" onClick={close} className={label} aria-label={t("nav_edit")}>
        {t("nav_shortcuts")}
        <Pencil className="size-4" />
      </Link>
      {shortcuts.map((item) => itemLink(item, false, true))}
      {!!account.length && <div className="my-3 border-t border-white/15" />}
      {account.map((item) => itemLink(item))}
    </nav>
  );
}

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
  "/tools": "nav_tools",
  "/orders": "orders",
  "/atelier": "workshop",
  "/pilotage": "pilotage",
  "/customers": "customers",
  "/automations": "nav_automations",
  "/notifications": "notification_centre",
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
  "/", "/dashboard", "/tools", "/atelier", "/orders", "/pilotage", "/customers", "/services",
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
  const { currentSite, allSites, isOwner, switchSite, isSwitchingSite } = useAuth();

  if (!isOwner && !currentSite) return null;

  if (!isOwner && allSites.length < 2) {
    return (
      <div className="min-w-0 lg:max-w-xs">
        <div className="flex items-center gap-2 px-2.5 py-2 bg-muted/50 rounded-lg">
          <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs font-medium truncate flex-1">{currentSite?.name || t("main_site")}</span>

        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 lg:max-w-xs">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-between text-sm h-10 bg-muted/50 hover:bg-muted font-medium text-foreground"
            disabled={isSwitchingSite}
            data-testid="button-site-switcher"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="truncate">{currentSite ? currentSite.name : t("nav_all")}</span>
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

function ConnectionNotice() {
  const {t} = useTranslation();
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const sync = () => setOffline(navigator.onLine === false);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    sync();
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  return offline ? (
    <p role="status" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
      {t("connection_lost")}
    </p>
  ) : null;
}

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { openWhatsApp } = useWhatsAppLauncher();
  const { user, logout, planSlug, canAccess, canWrite, currentSite, allSites, userRole } = useAuth();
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
  const workspace = useWorkspace();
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

  const finance = workspace.groups.find(g => g.key === "nav_finance");
  const financeTab = userRole === "owner" && finance;
  const bottomNavItems = workspace.items.filter(item => BOTTOM_NAV_HREFS.includes(item.href))
    .map(item => item.page === "payments" && financeTab
      ? {page:"finances", href:"/tools?group=nav_finance", labelKey:"nav_finance", icon:Wallet}
      : {...item, labelKey: ({dashboard:"nav_home",customers:"customers",payments:canWrite("payments") ? "nav_collect" : "payments"} as Record<string,string>)[item.page] ?? item.labelKey});
  const params = new URLSearchParams(useSearch());
  const activeFinance = !!financeTab && (params.get("group") === "nav_finance" ||
    location === "/payments" || location === "/expenses" ||
    (location === "/pilotage" && ["investment","treasury"].includes(params.get("view") ?? "")));

  const currentPath = location.split(/[?#]/)[0];
  const pageTitleKey = PAGE_TITLES[currentPath]
    || (currentPath.startsWith("/orders/") ? "orders" : undefined)
    || (currentPath.startsWith("/customers/") ? "customers" : undefined)
    || (currentPath.startsWith("/customer-follow-ups/") ? "customer_follow_up" : undefined)
    || "dashboard";
  const planColor = PLAN_COLORS[planSlug] || PLAN_COLORS.free;

  const navContent = (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="border-b border-white/10 py-3 pl-1.5 pr-[29px] lg:px-4 lg:py-2">
        <div className="flex items-center gap-3" data-testid="xpresspro-brand">
          <BrandLogo brand="pro" theme="dark" size="navigation" priority />
        </div>
      </div>

      <SidebarLinks close={() => setMobileOpen(false)} />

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
            <AvatarFallback className="text-xs font-semibold text-foreground">
              {user?.firstName?.[0]}{user?.lastName?.[0]}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold truncate leading-tight">{user?.firstName} {user?.lastName}</p>
            <p className="text-xs text-white/75 truncate leading-tight mt-0.5">{user?.accessProfile?.title || t("role_" + userRole,userRole)}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="w-8 h-8 text-white/80 hover:text-[#128C7E] shrink-0"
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
            className="w-8 h-8 text-white/80 hover:text-destructive shrink-0"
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
    <Workspace.Provider value={workspace}>
    <div className="min-h-screen bg-muted/30 flex overflow-x-clip w-full">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 bg-sidebar text-sidebar-foreground border-r border-sidebar-border fixed inset-y-0 z-30 shadow-[8px_0_30px_rgba(8,45,91,0.08)]">
        {navContent}
      </aside>

      {/* Mobile sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" aria-describedby={undefined} className="p-0 w-64 bg-sidebar text-sidebar-foreground border-sidebar-border [&>button]:right-1.5 [&>button]:after:absolute [&>button]:after:-inset-x-1.5 [&>button]:after:-inset-y-3.5">
          <SheetTitle className="sr-only">{t("ui_sidebar")}</SheetTitle>
          {navContent}
        </SheetContent>
      </Sheet>

      <main className="flex-1 lg:ml-64 min-h-screen flex flex-col min-w-0 overflow-x-clip">
        {/* Top header */}
        <header
          className="h-14 bg-sidebar text-white lg:h-[72px] lg:bg-card lg:text-foreground [&_button]:max-lg:text-white border-b border-[#082D5B]/10 flex items-center justify-between px-4 sm:px-5 sticky top-0 z-20"
          data-testid="top-navbar"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-10 w-8 text-white"
              onClick={() => setMobileOpen(true)}
              aria-label={t("ui_sidebar")} data-testid="button-mobile-menu"
            >
              <Menu className="size-5" />
            </Button>
            <BackButton location={location} />
            <Link href="/dashboard" className="min-w-0 lg:hidden"><BrandLogo brand="pro" theme="dark" size="header" priority/></Link>
            <div className="hidden min-w-0 lg:block">
              <h2 className="font-display font-bold text-base leading-tight">
                {(currentPath === "/dashboard" || currentPath === "/tools") ? user?.businessName || t(pageTitleKey) : t(pageTitleKey)}
              </h2>
            </div>
            <div className="hidden min-w-0 lg:block"><SiteSwitcher/></div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {user && alertSite && canAccess("notifications") && <AgencyAlertBell key={JSON.stringify([user.id, alertSite.id, userRole, user.accessProfile])}
              userId={user.id} siteId={alertSite.id} roleKey={JSON.stringify([userRole, user.accessProfile,user.saas?.plan,user.planSlug])} />}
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

        <div className="flex items-center justify-between gap-2 px-3 pt-2 lg:hidden">
          <SiteSwitcher/>
          <span className="shrink-0 text-xs text-muted-foreground">{user?.accessProfile?.title || t("role_" + userRole,userRole)}</span>
        </div>
        <ConnectionNotice />
        {/* Demo banner */}
        <DemoBanner />
        <SaasNotice />

        {/* Page content */}
        <div className="flex-1 p-4 pt-2 md:p-6 lg:p-8 max-w-[1440px] mx-auto w-full pb-24 lg:pb-8 min-w-0 overflow-x-hidden">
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
          const isActive = item.page === "finances" ? activeFinance :
            currentPath === item.href || (item.page === "dashboard" && currentPath === "/dashboard") ||
            currentPath.startsWith(item.href + "/") || (item.page === "customers" && currentPath.startsWith("/customer-follow-ups"));
          return (
            <Link key={item.href} href={item.href} aria-current={isActive ? "page" : undefined} className="min-w-0 flex-1">
              <div
                className={cn(
                  "flex flex-col items-center justify-center gap-1 py-3 transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground"
                )}
                data-testid={`bottom-nav-${item.page}`}
              >
                <item.icon className={cn("size-5", isActive && "stroke-[2.5]")} />
                <span className="max-w-full break-words text-center text-[10px] min-[390px]:text-[11px] font-semibold leading-none">{t(item.labelKey)}</span>
              </div>
            </Link>
          );
        })}
        <Link href="/tools" className={cn("flex-1 flex flex-col items-center justify-center gap-1 py-3",currentPath==="/tools" && !activeFinance ? "text-primary" : "text-muted-foreground")} data-testid="bottom-nav-more">
          <MoreHorizontal className="size-5" />
          <span className="text-[11px] font-semibold leading-none">{t("nav_more")}</span>
        </Link>
      </nav>
    </div>
    </Workspace.Provider>
  );
}

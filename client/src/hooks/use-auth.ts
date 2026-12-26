import { permits, teamModules, type TeamProfile, type TeamModule } from "@shared/team-access";
import { hasSaasFeature, type SaasState } from "@shared/saas-plans";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { User } from "@shared/models/auth";

export interface LegalAcceptanceState {
  required: boolean;
  acceptedAt: string | null;
  current: {
    termsVersion: string;
    privacyVersion: string;
    cookieVersion: string;
    effectiveDate: string;
    documentHash: string;
    fullDocumentUrl: string;
    documents: { type: string; title: string; version: string; url: string }[];
  };
}

export type AuthUser = User & {
  accessProfile?: TeamProfile | null;
  planSlug?: string;
  saas?: SaasState;
  saasSuspended?: boolean;
  agencyAccessRevoked?: boolean;
  currentSite?: any;
  allSites?: any[];
  legalAcceptance?: LegalAcceptanceState;
  isPlatformAdmin?: boolean;
  storefrontCurrency?: string | null;
};

async function fetchUser(): Promise<User | null> {
  const response = await fetch("/api/auth/user", {
    credentials: "include",
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`${response.status}: ${response.statusText}`);
  }

  return response.json();
}

async function logoutFn(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "include",
  });
}

export function useAuth() {
  const queryClient = useQueryClient();
  const { data: user, isLoading, isPaused, isError, refetch } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/user"],
    queryFn: fetchUser,
    refetchInterval: query => query.state.data?.saas || query.state.data?.userType === "staff" ? 30_000 : false,
    retry: false,
    staleTime: 1000 * 60 * 5,
  });

  const logoutMutation = useMutation({
    mutationFn: logoutFn,
    onSuccess: () => {
      queryClient.setQueryData(["/api/auth/user"], null);
      window.location.href = "/auth";
    },
  });

  const switchSiteMutation = useMutation({
    mutationFn: async (siteId: number | null) => {
      const res = await fetch("/api/auth/switch-site", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId }),
      });
      if (!res.ok) throw new Error("Failed to switch site");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });

  const planSlug: string = user?.saas?.plan ?? user?.planSlug ?? (user as any)?.subscription?.plan?.slug ?? "starter";
  const userRole: string = (user as any)?.role ?? "owner";
  const currentSite = (user as any)?.currentSite ?? null;
  const allSites: any[] = (user as any)?.allSites ?? [];
  const isOwner = userRole === "owner";
  const canSeePilotageOverview = !!user && user.saas?.plan !== "starter"
    && (user.role === "owner" || user.role === "manager"
      || (user.role === "custom" && permits(user.accessProfile, "pilotage")));
  const isPlatformAdmin = user?.isPlatformAdmin === true;

  const hasFeature = (feature: string): boolean => {
    const state = (user as AuthUser)?.saas;
    if (state) {
      const mapped: Record<string,string> = {employeeAnalytics:"analytics",machineAnalytics:"analytics",advancedAnalytics:"analytics",predictiveMaintenance:"machines",multiSiteBenchmarking:"multiSite",waste:"analytics",performance:"analytics",employees:"team",api:"multiSite"};
      return hasSaasFeature(state.plan, (mapped[feature] || feature) as any);
    }
    const featureMap: Record<string, string[]> = {
      memberships: ["pro", "business", "enterprise"],
      analytics:   ["pro", "business", "enterprise"],
      employeeAnalytics: ["pro", "business", "enterprise"],
      machineAnalytics: ["pro", "business", "enterprise"],
      advancedAnalytics: ["business", "enterprise"],
      predictiveMaintenance: ["enterprise"],
      multiSiteBenchmarking: ["enterprise"],
      waste:       ["business", "enterprise"],
      performance: ["business", "enterprise"],
      machines:    ["starter", "pro", "business", "enterprise"],
      employees:   ["starter", "pro", "business", "enterprise"],
      reports:     ["pro", "business", "enterprise"],
      api:         ["enterprise"],
    };
    return featureMap[feature]?.includes(planSlug) ?? false;
  };

  const canAccess = (page: string): boolean => {
    const state = (user as AuthUser)?.saas;
    if (user?.agencyAccessRevoked || user?.saasSuspended) return false;
    if (page === "cashControl") return hasFeature("reports") &&
      (userRole === "owner" || userRole === "manager" || (userRole === "custom" && permits(user?.accessProfile,"cashControl")));
    if (page === "automations") return canAccess("notifications");
    if (page === "notifications") return canAccess("orders") || (hasFeature("reports") && canAccess("customerFollowUps"));
    if (state && state.plan === "starter" && ["reports","analytics","team","machines","employees"].includes(page)) return false;
    if (userRole === "custom") {
      if (page === "pilotage") return canAccess("cashControl") || ["pilotage", "reports", "qualityOperations", "dailyReports"].some(
        module => permits(user?.accessProfile, module as TeamModule) && (state?.plan !== "starter" || module !== "pilotage" && module !== "reports"),
      );
      if (page === "customerFollowUps" && !hasFeature("reports")) return false;
      return teamModules.includes(page as TeamModule) && permits(user?.accessProfile, page as TeamModule);
    }
    if (page === "storefront") return userRole === "owner" || userRole === "manager";
    if (page === "customerFollowUps") return canAccess("customers");
    const ownerPages = ["settings", "subscriptions", "memberships", "pilotage", "reports", "dailyReports", "analytics", "team", "dashboard", "orders", "qualityOperations", "customers", "payments", "services", "expenses", "inventory", "machines", "employees"];
    const managerPages = ["orders", "memberships", "pilotage", "reports", "qualityOperations", "dailyReports", "customers", "payments", "services", "expenses", "inventory", "machines", "employees", "analytics", "dashboard"];
    const operatorPages = ["orders", "memberships", "pilotage", "qualityOperations", "dailyReports", "customers", "payments", "inventory", "dashboard"];

    if (userRole === "owner") return ownerPages.includes(page) || page === "settings";
    if (userRole === "manager") return managerPages.includes(page);
    if (userRole === "operator") return operatorPages.includes(page);
    return false;
  };

  return {
    user,
    isLoading,
    sessionUnavailable: user === undefined && (isPaused || isError),
    retrySession: refetch,
    isAuthenticated: !!user,
    logout: logoutMutation.mutate,
    isLoggingOut: logoutMutation.isPending,
    planSlug,
    hasFeature,
    userRole,
    currentSite,
    allSites,
    isOwner,
    canSeePilotageOverview,
    isPlatformAdmin,
    switchSite: switchSiteMutation.mutate,
    isSwitchingSite: switchSiteMutation.isPending,
    canAccess,
    // Older profiles used the WhatsApp shortcuts of their existing customer modules.
    canContactCustomers: userRole !== "custom" || (!!user?.accessProfile &&
      (!user.accessProfile.actions || (user.accessProfile.actions.contactCustomer && permits(user.accessProfile,"customers")))),
    canWrite: (module: TeamModule) => !user?.agencyAccessRevoked && !user?.saasSuspended
      && (userRole !== "custom" || permits(user?.accessProfile, module, true)),
  };
}

import { MembershipEnrollment, useCanEnroll } from "@/components/membership-enrollment";
import { lazy } from "react";
import { ChartColumn, Contact, UserPlus } from "lucide-react";
import { CustomerReferrerField } from "@/components/customer-referrer-field";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCustomers, useCreateCustomer } from "@/hooks/use-customers";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { localizedZodResolver as zodResolver } from "@/lib/validation";
import { insertCustomerSchema, type InsertCustomer, type Customer } from "@shared/schema";
import { useTranslation } from "react-i18next";
import { useLocation, useSearch } from "wouter";
import {
  Plus,
  Search,
  Phone,
  Mail,
  MapPin,
  ChevronRight,
  Users,
  UserX,
  Wallet,
  Gift,
  Star,
  ArrowDownUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrency } from "@/hooks/use-currency";
import { useAuth } from "@/hooks/use-auth";
import { CustomerFollowUpEntry } from "@/components/customer-follow-up-revenue";

const SubscriptionDashboardPage = lazy(() => import("./subscription-dashboard"));

export default function Customers() {
  const { hasFeature, canWrite, canAccess, user, currentSite } = useAuth();
  const searchParams = new URLSearchParams(useSearch());
  const canEnroll = useCanEnroll();
  const [enrolling, setEnrolling] = useState(false);
  const memberships = canAccess("memberships");
  const requested = searchParams.get("view");
  const view = memberships && (requested === "subscribers" || requested === "revenue") ? requested : "customers";
  const scope = [user?.id, currentSite?.id, user?.accessProfile];
  const showDirectory = view === "customers";
  const directory = useQuery<Pick<Customer, "id" | "name" | "phone" | "email" | "address" | "segment" | "loyaltyPoints" | "creditBalance">[]>({
    queryKey: ["/api/customers", "directory", ...scope],
    enabled: showDirectory || enrolling,
    queryFn: async ({signal}) => {
      const response = await fetch("/api/customers?view=directory", {credentials:"include", signal});
      if (!response.ok) throw new Error("Customer directory unavailable");
      return response.json();
    },
  });
  const {data:customers,isLoading} = directory;
  const [limit,setLimit] = useState(40);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "expired" | "vip" | "credit" | "none" | "points" | "reward">(
    searchParams.get("filter") === "credit" ? "credit" : "all",
  );
  const [membershipColumns, setShowMembershipColumns] = useState(false);
  const showMembershipColumns = memberships && membershipColumns;
  const { data: subscriptionSummaries = {} } = useQuery<Record<string, any>>({ queryKey: ["/api/customer-subscription-summaries", ...scope], enabled: memberships && showDirectory });
  const { data: loyaltyProgram } = useQuery<{ rewardPointsRequired?: number; isActive?: boolean }>({ queryKey: ["/api/loyalty-program"], enabled: showDirectory });
  const [loyaltySort, setLoyaltySort] = useState<"default" | "points_desc" | "points_asc" | "nearest_reward">("default");
  const createRequested = canWrite("customers") && searchParams.get("create") === "true";
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const symbol = useCurrency((state) => state.getSymbol());
  const [, navigate] = useLocation();

  useEffect(() => {
    if (createRequested) {
      setOpen(true);
      navigate("/customers", { replace: true });
    }
  }, [createRequested, navigate]);

  const rewardThreshold = Math.max(1, Number(loyaltyProgram?.rewardPointsRequired ?? 100));
  const filteredCustomers = useMemo(() => customers?.filter((c) => {
    const matchesSearch = c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search);
    const sub = subscriptionSummaries[String(c.id)];
    const points = Number(c.loyaltyPoints ?? 0);
    const matchesFilter = filter === "all" || (filter === "active" && sub?.status === "active") || (filter === "expired" && (sub?.status === "expired" || (sub?.expiryDate && new Date(sub.expiryDate) < new Date()))) || (filter === "vip" && c.segment === "vip") || (filter === "credit" && Number((c as any).creditBalance ?? 0) > 0) || (filter === "none" && !sub) || (filter === "points" && points > 0) || (filter === "reward" && points >= rewardThreshold);
    return matchesSearch && matchesFilter;
  }).sort((a, b) => {
    const aPoints = Number(a.loyaltyPoints ?? 0);
    const bPoints = Number(b.loyaltyPoints ?? 0);
    if (loyaltySort === "points_desc") return bPoints - aPoints;
    if (loyaltySort === "points_asc") return aPoints - bPoints;
    if (loyaltySort === "nearest_reward") {
      const aDistance = aPoints >= rewardThreshold ? 0 : rewardThreshold - aPoints;
      const bDistance = bPoints >= rewardThreshold ? 0 : rewardThreshold - bPoints;
      return aDistance - bDistance || bPoints - aPoints;
    }
    return 0;
  }), [customers, filter, loyaltySort, rewardThreshold, search, subscriptionSummaries]);

  useEffect(() => setLimit(40), [filter, loyaltySort, search, currentSite?.id]);
  const totalCount = customers?.length ?? 0;
  const customerFilters = [
    ["all", t("all")],
    ...(memberships ? [["active", t("active_subscription")] as const] : []),
    ["vip", "VIP"],
    ["credit", t("customer_credit")],
    ["points", t("customers_with_points")],
    ["reward", t("loyalty_reward_available")],
  ] as const;

  return (
    <div className="space-y-5 page-fade-in" data-testid="customers-page-redesign">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-[#082D5B] dark:text-white sm:text-3xl">{t(memberships ? "clients_members" : "customers")}</h1>
        {view === "customers" ? (
        <Dialog open={open && canWrite("customers")} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button disabled={!canWrite("customers")} size="sm" className="h-10 shrink-0 rounded-xl px-4 shadow-sm shadow-primary/20" data-testid="onboarding-add-customer">
              <Plus className="w-4 h-4 mr-1.5" /> {t("add_customer")}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>{t("add_new_customer")}</DialogTitle>
            </DialogHeader>
            <CustomerForm onSuccess={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
        ) : canEnroll && <Button aria-label={t("member_new")} onClick={()=>setEnrolling(true)} data-testid="new-membership">
          <UserPlus size={17}/><span className="hidden sm:inline">{t("member_new")}</span>
        </Button>}
      </div>
      {memberships && <nav aria-label={t("clients_members")} className="flex items-center justify-between gap-1 border-b text-xs font-semibold sm:justify-start sm:gap-5 sm:text-sm">
        {([
          ["customers", Contact, "nav_customer_list", "customers"],
          ["subscribers", Users, "members_short", "members_short"],
          ["revenue", ChartColumn, "member_revenue", "revenue_short"],
        ] as const).map(([id, Icon, label, short]) =>
          <button key={id} onClick={() => navigate(id === "customers" ? "/customers" : "/customers?view="+id)}
            aria-current={view===id ? "page" : undefined} data-testid={`customers-${id}`}
            className={"flex min-h-11 items-center gap-1 border-b-2 sm:gap-2 "+(view===id?"border-primary text-primary":"border-transparent text-muted-foreground")}>
            <Icon size={16} className="hidden min-[350px]:block"/><span className="sm:hidden">{t(short)}</span><span className="hidden sm:inline">{t(label)}</span>
          </button>)}
      </nav>}
      {enrolling && <MembershipEnrollment customers={customers ?? []} onClose={()=>setEnrolling(false)}
        onSaved={()=>{setEnrolling(false); navigate("/customers?view=subscribers");}}/>}
      {view !== "customers" ? <>
        <SubscriptionDashboardPage key={searchParams.get("plan")} embedded viewOverride={view}/>
        <Button variant="outline" className="w-full" onClick={()=>navigate(canAccess("services") ? "/services?view=plans" : "/membership-plans")}>{t("member_browse")}</Button>
      </> : <>
      <CustomerFollowUpEntry canAnalyze={hasFeature('analytics')} />

      <div className="space-y-3 rounded-2xl border border-primary/10 bg-card p-3 shadow-sm">
        <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(260px,1fr)_190px_auto]">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={t("search_customer_short", { defaultValue: "Rechercher un client" })}
            className="h-10 rounded-xl border-primary/15 bg-background pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            name="customerSearch"
            autoComplete="off"
            aria-label={t("search_customers")}
          />
        </div>
        <label className="sr-only" htmlFor="loyalty-sort">{t("loyalty_sort")}</label>
        <Select value={loyaltySort} onValueChange={(value) => setLoyaltySort(value as typeof loyaltySort)}>
          <SelectTrigger id="loyalty-sort" className="h-10 w-full rounded-xl" aria-label={t("loyalty_sort")}>
            <ArrowDownUp className="mr-2 h-3.5 w-3.5" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">{t("loyalty_sort_default")}</SelectItem>
            <SelectItem value="points_desc">{t("loyalty_sort_highest")}</SelectItem>
            <SelectItem value="points_asc">{t("loyalty_sort_lowest")}</SelectItem>
            <SelectItem value="nearest_reward">{t("loyalty_sort_nearest_reward")}</SelectItem>
          </SelectContent>
        </Select>
        {!isLoading && (
          <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground sm:justify-self-end">
            <Users className="h-3.5 w-3.5" />
            {t("n_customers", { count: filteredCustomers?.length ?? totalCount })}
          </span>
        )}
        </div>
        <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="sr-only" htmlFor="customer-category-filter">Catégorie client</label>
        <select
          id="customer-category-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value as typeof filter)}
          className="h-11 w-full rounded-xl border border-primary/15 bg-background px-3 text-sm text-foreground sm:hidden"
          aria-label="Catégorie client"
        >
          {customerFilters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <div className="hidden min-w-0 flex-wrap gap-1 rounded-xl border border-primary/10 bg-background p-1 sm:flex">{customerFilters.map(([value,label])=><Button key={value} type="button" variant={filter === value ? "secondary" : "ghost"} size="sm" className="h-8 rounded-lg px-3 text-xs" onClick={() => setFilter(value)}>{label}</Button>)}</div>
        {memberships && <Button
          className="hidden xl:inline-flex"
          variant={showMembershipColumns ? "secondary" : "outline"}
          size="sm"
          aria-pressed={showMembershipColumns}
          onClick={() => setShowMembershipColumns((visible) => !visible)}
        >
          {showMembershipColumns ? t("hide_subscription_details") : t("show_subscription_details")}
        </Button>}
        </div>
      </div>

      {directory.isError || directory.isPaused ? (
        <div role="alert" className="p-4 text-center">
          {t("network_error_retry")} <Button variant="outline" disabled={directory.isPaused} onClick={() => void directory.refetch()}>{t("retry")}</Button>
        </div>
      ) : isLoading ? (
        <div className="divide-y divide-border border border-border rounded-lg overflow-hidden">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <Skeleton className="h-9 w-9 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-36" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-3 w-24 hidden sm:block" />
            </div>
          ))}
        </div>
      ) : filteredCustomers && filteredCustomers.length > 0 ? (
        <div className="overflow-hidden rounded-2xl border border-primary/10 bg-card shadow-sm">
          {showMembershipColumns && (
            <div
              className="hidden xl:grid grid-cols-[minmax(0,1fr)_430px_180px_200px_16px] items-center gap-4 bg-[#082D5B] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-white"
              aria-hidden="true"
            >
              <span>{t("customer")}</span>
              <span className="grid grid-cols-4 gap-3">
                <span>{t("membership_status")}</span>
                <span>{t("plan_name")}</span>
                <span>{t("renewal_reminder")}</span>
                <span>{t("remaining_balance")}</span>
              </span>
              <span>{t("email")}</span>
              <span>{t("address")}</span>
              <span />
            </div>
          )}
          {filteredCustomers.slice(0, limit).map((customer) => {
            const subscription = subscriptionSummaries[String(customer.id)];
            const points = Number(customer.loyaltyPoints ?? 0);
            const canRedeemReward = Boolean(loyaltyProgram?.isActive !== false && points >= rewardThreshold);
            const pointsRemaining = Math.max(0, rewardThreshold - points);
            return (
            <button
              key={customer.id}
              type="button"
              className="group flex min-h-16 w-full items-center gap-3 border-b border-border/60 px-3 py-3 text-left transition-colors last:border-b-0 hover:bg-primary/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:gap-4 sm:px-4"
              onClick={() => navigate(`/customers/${customer.id}`)}
              data-testid={`card-customer-${customer.id}`}
            >
              <Avatar className="h-9 w-9 shrink-0 border border-border bg-muted text-sm">
                <AvatarFallback className="font-semibold text-primary text-sm">
                  {customer.name.substring(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>

              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm leading-snug truncate">{customer.name}</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                  <Phone className="w-3 h-3 shrink-0" />
                  <span className="truncate">{customer.phone}</span>
                </p>
                {customer.segment && customer.segment !== "new" && (
                  <Badge variant="secondary" className="mt-1 h-5 px-1.5 text-[10px] capitalize">
                    {String(customer.segment).replace(/_/g, " ")}
                  </Badge>
                )}
                {Number((customer as any).creditBalance ?? 0) > 0 && (
                  <Badge className="mt-1 ml-1 h-5 bg-emerald-100 px-1.5 text-[10px] text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400">
                    <Wallet className="mr-1 h-3 w-3" />
                    {t("customer_credit")} {symbol}{Number((customer as any).creditBalance).toLocaleString()}
                  </Badge>
                )}
                {memberships && <Badge variant={subscription?.status === "active" ? "default" : "secondary"} className="mt-1 ml-1 h-5 px-1.5 text-[10px] sm:hidden">
                  {subscription?.status === "active" ? t("active_subscription") : subscription ? t("membership_status_"+subscription.status, {defaultValue:subscription.status}) : t("no_subscription")}
                </Badge>}
                {points > 0 && (
                  <Badge
                    variant="secondary"
                    className={canRedeemReward ? "mt-1 ml-1 h-5 bg-emerald-100 px-1.5 text-[10px] text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400 lg:hidden" : "mt-1 ml-1 h-5 bg-violet-50 px-1.5 text-[10px] text-violet-700 hover:bg-violet-50 dark:bg-violet-950/40 dark:text-violet-300 lg:hidden"}
                  >
                    {canRedeemReward ? <Gift className="mr-1 h-3 w-3" /> : <Star className="mr-1 h-3 w-3" />}
                    {canRedeemReward ? t("loyalty_reward_available") : t("loyalty_points_short", { points })}
                  </Badge>
                )}
              </div>
              {showMembershipColumns && (() => { const sub = subscriptionSummaries[String(customer.id)]; return <div className="hidden xl:grid min-w-[430px] grid-cols-4 gap-3 text-xs"><span><Badge variant={sub?.status === "active" ? "default" : "secondary"}>{sub?.status === "active" ? t("active_subscription") : sub ? t("membership_status_"+sub.status, {defaultValue:sub.status}) : t("no_subscription")}</Badge></span><span className="truncate">{sub?.planName || "—"}</span><span>{sub?.renewalDate || sub?.expiryDate || "—"}</span><span>{sub?.remainingKg != null ? `${sub.remainingKg} kg` : sub?.remainingPieces != null ? `${sub.remainingPieces} pcs` : sub?.remainingOrders != null ? `${sub.remainingOrders} cmd` : "—"}</span></div>; })()}

              <div className="hidden min-w-[190px] lg:block">
                {points <= 0 ? (
                  <span className="text-xs text-muted-foreground">—</span>
                ) : canRedeemReward ? (
                  <Badge className="h-7 bg-emerald-100 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400">
                    <Gift className="mr-1.5 h-3.5 w-3.5" />{t("loyalty_reward_available")}
                  </Badge>
                ) : (
                  <div>
                    <p className="text-sm font-semibold text-violet-700 dark:text-violet-300">{t("loyalty_points_short", { points })}</p>
                    <p className="text-[11px] text-muted-foreground">{t("loyalty_points_remaining", { points: pointsRemaining })}</p>
                  </div>
                )}
              </div>

              {/* Email - hidden on small screens */}
              {!showMembershipColumns && customer.email ? (
                <p className="hidden md:flex items-center gap-1 text-xs text-muted-foreground min-w-0 max-w-[180px]">
                  <Mail className="w-3 h-3 shrink-0" />
                  <span className="truncate">{customer.email}</span>
                </p>
              ) : !showMembershipColumns ? (
                <span className="hidden md:block w-[180px]" />
              ) : null}

              {/* Address - hidden on small screens */}
              {!showMembershipColumns && customer.address ? (
                <p className="hidden lg:flex items-center gap-1 text-xs text-muted-foreground min-w-0 max-w-[200px]">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{customer.address}</span>
                </p>
              ) : !showMembershipColumns ? (
                <span className="hidden lg:block w-[200px]" />
              ) : null}

              <ChevronRight className="w-4 h-4 text-muted-foreground/50 shrink-0 group-hover:text-muted-foreground transition-colors" />
            </button>
          );})}
          {filteredCustomers.length > limit && <div className="flex justify-center p-3">
            <Button variant="outline" onClick={() => setLimit(value => value+40)}>
              {t("desk_more")} · {limit} / {filteredCustomers.length}
            </Button>
          </div>}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-3 py-16 border border-dashed border-border rounded-lg text-center">
          <div className="bg-muted rounded-full p-3">
            <UserX className="w-6 h-6 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium text-sm">{t("no_customers_found")}</p>
            <p className="text-xs text-muted-foreground mt-1">{t("clients_subtitle")}</p>
          </div>
          <Button size="sm" disabled={!canWrite("customers")} variant="outline" onClick={() => setOpen(true)}>
            <Plus className="w-3.5 h-3.5 mr-1.5" /> {t("add_customer")}
          </Button>
        </div>
      )}
    </>}
    </div>
  );
}

function CustomerForm({ onSuccess }: { onSuccess: () => void }) {
  const { t } = useTranslation();
  const { mutate, isPending } = useCreateCustomer();
  const { data: existingCustomers = [] } = useCustomers();

  const form = useForm<InsertCustomer>({
    resolver: zodResolver(insertCustomerSchema.extend({ name: z.string().trim().min(1, t("customer_name_required", { defaultValue: "Customer name is required" })) })),
    defaultValues: { name: "", phone: "", email: "", address: "", notes: "", referredByCustomerId: null },
  });

  function onSubmit(data: InsertCustomer) {
    mutate(data, {
      onSuccess: () => {
        form.reset();
        onSuccess();
      },
    });
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-4">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("full_name")}</FormLabel>
              <FormControl>
                <Input placeholder={t("customer_name_placeholder")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("phone")}</FormLabel>
                <FormControl>
                  <Input type="tel" inputMode="tel" autoComplete="tel" placeholder={t("phone_placeholder")} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("email_optional")}</FormLabel>
                <FormControl>
                  <Input type="email" inputMode="email" autoComplete="email" spellCheck={false} placeholder={t("customer_email_placeholder")} {...field} value={field.value || ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="address"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("address")}</FormLabel>
              <FormControl>
                <Input placeholder={t("customer_address_placeholder")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <CustomerReferrerField control={form.control} customers={existingCustomers} />
        <Button type="submit" className="w-full mt-2" disabled={isPending}>
          {isPending ? t("saving") : t("create_customer")}
        </Button>
      </form>
    </Form>
  );
}

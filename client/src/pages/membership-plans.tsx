import { monthlyEquivalent, type MembershipBillingCycle } from "@shared/membership-price";
import { historicalSite } from "@/lib/access-feedback";
import { useAuth } from "@/hooks/use-auth";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Copy, MoreHorizontal, Plus, Users, Layers, Shirt, Weight, Truck, ClipboardList } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { useLocation, useSearch } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { lazy } from "react";

type Plan = Record<string, any> & {
  id: number;
  name: string;
  recurringPrice: string;
  billingCycle: MembershipBillingCycle;
  status: string;
  subscriberCount: number;
  services: { id: number; name: string }[];
};
const empty = {
  name: "",
  description: "",
  status: "active",
  billingCycle: "monthly",
  durationDays: 30,
  recurringPrice: "",
  activationFee: "0",
  includedWeightKg: "",
  includedPieces: "",
  maxOrders: "",
  allowCarryForward: false,
  carryForwardLimit: "",
  overagePricePerKg: "",
  overagePricePerPiece: "",
  pickupIncluded: false,
  deliveryIncluded: false,
  expressIncluded: false,
  priorityQueue: false,
  discountPercentage: "0",
  autoRenew: true,
  gracePeriodDays: 3,
  renewalReminderDays: 7,
  cancellationPolicy: "",
  serviceIds: [] as number[],
};
const optionalPositiveKeys = [
  "includedWeightKg",
  "includedPieces",
  "maxOrders",
] as const;
const optionalPositiveInput = (value: unknown) =>
  value == null || value === "" || Number(value) === 0 ? "" : value;
const optionalPositiveNumber = (value: unknown) =>
  value == null || value === "" || Number(value) === 0 ? null : Number(value);

const SubscriptionDashboardPage = lazy(() => import("@/pages/subscription-dashboard"));

export default function MembershipPlansPage({ renderHeader }: {
  renderHeader?: (create?: () => void) => React.ReactNode;
} = {}) {
  const { userRole, canAccess, user, hasFeature } = useAuth();
  const upgrade = !!user?.saas && !hasFeature("memberships");
  const manage = !upgrade && !historicalSite(user) && (userRole === "owner" || userRole === "manager");
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [form, setForm] = useState<any>(empty);
  const [fieldError, setFieldError] = useState<{
    field?: string;
    message: string;
  } | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    plan: Plan;
    type: "archive" | "delete";
  } | null>(null);
  const viewParam = new URLSearchParams(useSearch()).get("view");
  const view =
    viewParam === "subscribers" || viewParam === "revenue"
      ? viewParam
      : "plans";
  const { data: plans = [], isLoading, isError, refetch } = useQuery<Plan[]>({
    queryKey: ["/api/subscription-plans"], staleTime: 0,
  });
  const { data: services = [] } = useQuery<any[]>({
    queryKey: ["/api/services"],
    enabled: manage,
  });
  function friendlyError(e: Error) {
    try {
      const body = JSON.parse(e.message.replace(/^\d+:\s*/, ""));
      if (body?.message)
        return {
          field: body.field ? String(body.field) : undefined,
          message: String(body.message),
        };
    } catch {
      /* ignore */
    }
    return { message: e.message };
  }
  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        recurringPrice: Number(form.recurringPrice),
        activationFee: Number(form.activationFee || 0),
        includedWeightKg: optionalPositiveNumber(form.includedWeightKg),
        includedPieces: optionalPositiveNumber(form.includedPieces),
        maxOrders: optionalPositiveNumber(form.maxOrders),
        carryForwardLimit:
          form.carryForwardLimit === "" ? null : Number(form.carryForwardLimit),
        overagePricePerKg:
          form.overagePricePerKg === "" ? null : Number(form.overagePricePerKg),
        overagePricePerPiece:
          form.overagePricePerPiece === ""
            ? null
            : Number(form.overagePricePerPiece),
      };
      return apiRequest(
        editing ? "PUT" : "POST",
        editing
          ? `/api/subscription-plans/${editing.id}`
          : "/api/subscription-plans",
        payload,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
      for (const key of ["subscription-dashboard", "customer-subscription-status", "customer-subscription", "/api/customer-subscription-summaries"])
        void queryClient.invalidateQueries({ queryKey: [key] });
      setFieldError(null);
      setOpen(false);
      toast({ title: editing ? t("membership_plan_updated") : t("membership_plan_created") });
    },
    onError: (e: Error) => {
      const error = friendlyError(e);
      setFieldError(error);
      toast({
        title: t("membership_could_not_save_plan"),
        description: error.field
          ? `${error.field}: ${error.message}`
          : error.message,
        variant: "destructive",
      });
    },
  });
  const duplicate = useMutation({
    mutationFn: (id: number) =>
      apiRequest("POST", `/api/subscription-plans/${id}/duplicate`),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] }),
  });
  const statusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: number;
      status: "active" | "archived";
    }) =>
      apiRequest("PATCH", `/api/subscription-plans/${id}/status`, { status }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
      setPendingAction(null);
      toast({
        title:
          variables.status === "active" ? t("membership_plan_restored") : t("membership_plan_archived"),
      });
    },
    onError: (e: Error) =>
      toast({
        title: t("membership_could_not_update_plan"),
        description: e.message,
        variant: "destructive",
      }),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest("DELETE", `/api/subscription-plans/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
      setPendingAction(null);
      toast({ title: t("membership_plan_deleted") });
    },
    onError: (e: Error) =>
      toast({
        title: t("membership_could_not_delete_plan"),
        description: e.message,
        variant: "destructive",
      }),
  });
  const revenue = useMemo(
    () =>
      plans
        .filter((p) => p.status === "active")
        .reduce(
          (n, p) =>
            n + monthlyEquivalent(Number(p.recurringPrice), p.billingCycle) * Number(p.subscriberCount || 0),
          0,
        ),
    [plans],
  );
  const money = (value: unknown) =>
    `${Number(value || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 })} ${getSymbol()}`;
  const copy = i18n.language.startsWith("fr")
    ? { plans: "Plans", subscribers: "Abonnés", revenue: "Revenus", titleSubscribers: "Suivi des abonnés", titleRevenue: "Revenus des abonnements", plansHelp: "Configurez et gérez les offres clients de votre organisation.", subscribersHelp: "Plans, utilisation et situation de paiement actuelle des abonnés.", revenueHelp: "Revenus récurrents, paiements et performance des abonnements.", tabsLabel: "Vues de gestion des abonnements", activePlans: "Formules actives" }
    : i18n.language.startsWith("pt")
      ? { plans: "Planos", subscribers: "Assinantes", revenue: "Receita", titleSubscribers: "Acompanhamento dos assinantes", titleRevenue: "Receita das assinaturas", plansHelp: "Configure e gerencie as ofertas de clientes da sua organização.", subscribersHelp: "Planos, utilização e situação atual de pagamento dos assinantes.", revenueHelp: "Receita recorrente, pagamentos e desempenho das assinaturas.", tabsLabel: "Vistas de gestão das assinaturas", activePlans: "Planos ativos" }
      : { plans: "Plans", subscribers: "Subscribers", revenue: "Revenue", titleSubscribers: "Subscriber overview", titleRevenue: "Subscription revenue", plansHelp: "Configure and manage the customer offers sold by your organization.", subscribersHelp: "Customer plans, usage and current-cycle payment position.", revenueHelp: "Recurring revenue, payments and subscription performance.", tabsLabel: "Subscription management views", activePlans: "Active plans" };
  const edit = (plan?: Plan) => {
    setEditing(plan ?? null);
    setFieldError(null);
    setForm(
      plan
        ? {
            ...empty,
            ...plan,
            ...Object.fromEntries(
              optionalPositiveKeys.map((key) => [
                key,
                optionalPositiveInput(plan[key]),
              ]),
            ),
            serviceIds: plan.services.map((s) => s.id),
          }
        : empty,
    );
    setOpen(true);
  };
  const field = (
    key: string,
    label: string,
    type = "text",
    extras: Record<string, any> = {},
  ) => {
    const invalid = fieldError?.field === key;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={`plan-${key}`}>{label}</Label>
        <Input
          id={`plan-${key}`}
          type={type}
          value={form[key] ?? ""}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `plan-${key}-error` : undefined}
          onChange={(e) => {
            setForm({ ...form, [key]: e.target.value });
            if (invalid) setFieldError(null);
          }}
          {...extras}
        />
        {invalid && (
          <p
            id={`plan-${key}-error`}
            role="alert"
            className="text-xs text-destructive"
          >
            {fieldError.message}
          </p>
        )}
      </div>
    );
  };
  const toggle = (key: string, label: string) => (
    <div className="flex items-center justify-between rounded-lg border p-3">
      <Label>{label}</Label>
      <Switch
        checked={!!form[key]}
        onCheckedChange={(v) => setForm({ ...form, [key]: v })}
      />
    </div>
  );
  return (
    <div className="space-y-6 page-fade-in" data-testid="membership-management-redesign">
      {renderHeader ? renderHeader(manage ? () => edit() : undefined) : <>
      <div className="flex flex-col gap-4 rounded-2xl border border-primary/10 bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">{t("administration")}</p>
          <h1 className="mt-1 text-2xl font-bold text-[#082D5B] sm:text-3xl">
            {view === "plans"
              ? t("subscription_plans")
              : view === "subscribers"
                ? copy.titleSubscribers
                : copy.titleRevenue}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {view === "plans"
              ? copy.plansHelp
              : view === "subscribers"
                ? copy.subscribersHelp
                : copy.revenueHelp}
          </p>
        </div>
        {view === "plans" && manage && (
          <Button onClick={() => edit()}>
            <Plus className="mr-2 h-4 w-4" />
            {t("new_plan")}
          </Button>
        )}
      </div>
      {/* Radix Tabs supplies the WCAG keyboard model; URL navigation keeps each view refreshable and shareable. */}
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
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-xl border border-primary/10 bg-card p-1.5 shadow-sm sm:w-fit" aria-label={copy.tabsLabel}>
          <TabsTrigger value="plans">{copy.plans}</TabsTrigger>
          <TabsTrigger value="subscribers">{copy.subscribers}</TabsTrigger>
          <TabsTrigger value="revenue">{copy.revenue}</TabsTrigger>
        </TabsList>
      </Tabs>
      </>}
      {view === "plans" ? (
        <>
          {upgrade && <p className="rounded-xl border p-3 text-sm">{t("member_upgrade")}</p>}
          {isLoading ? <p role="status">{t("loading")}</p> : isError ?
            <Button variant="outline" onClick={() => refetch()}>{t("member_unavailable")} · {t("retry")}</Button>
            : !plans.length && <p className="rounded-xl border border-dashed p-6 text-center">{t("member_no_plans")}</p>}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {plans.map((plan) => (
              <Card key={plan.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border-t-[3px] border-t-primary shadow-sm even:border-t-emerald-500" data-testid={`formula-${plan.id}`}>
                <CardHeader className="flex-row items-start gap-2 space-y-0 p-3 sm:p-4">
                  <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Layers size={21}/></span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="break-words text-lg">{plan.name}</CardTitle>
                    <p className="mt-1 text-base font-bold">{money(plan.recurringPrice)} <span className="text-xs font-normal text-muted-foreground">/ {t(plan.billingCycle)} · {t("member_duration", {count:plan.durationDays})}</span></p>
                    {!!Number(plan.activationFee) && <p className="text-xs">{t("activation_fee")} · {money(plan.activationFee)}</p>}
                  </div>
                  <Badge variant="secondary" className={plan.status === "active" ? "bg-emerald-50 text-emerald-800" : ""}>{t(`membership_status_${plan.status}`, plan.status)}</Badge>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-2 p-3 pt-0 sm:p-4 sm:pt-0">
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-t pt-2 text-xs sm:text-sm">
                    {plan.includedWeightKg != null && <span className="flex items-center gap-2"><Weight size={16}/>{Number(plan.includedWeightKg)} kg</span>}
                    {plan.includedPieces != null && <span className="flex items-center gap-2"><Shirt size={16}/>{plan.includedPieces} {t("pieces")}</span>}
                    {plan.maxOrders != null && <span className="flex items-center gap-2"><ClipboardList size={16}/>{plan.maxOrders} {t("orders")}</span>}
                    <span className="flex w-full items-center gap-2"><Truck size={16}/>{[plan.pickupIncluded && t("pickup_included"), plan.deliveryIncluded && t("delivery_included")].filter(Boolean).join(" · ") || t("member_transport_extra")}</span>
                    {plan.expressIncluded && <Badge variant="secondary">{t("express_included")}</Badge>}
                    {Number(plan.discountPercentage)>0 && <Badge variant="secondary">−{Number(plan.discountPercentage)} %</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {!plan.services.length && <span className="text-xs text-muted-foreground">{t("member_service_empty")}</span>}
                    {plan.services.map((s) => (
                      <Badge key={s.id} className="max-w-full break-all" variant="outline">
                        {s.name}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-1 border-t pt-2">
                    <button className="mr-auto flex min-h-10 items-center gap-1 text-sm font-semibold text-primary" onClick={() => navigate(`${canAccess("customers") ? "/customers" : "/membership-plans"}?view=subscribers&plan=${plan.id}`)}>
                      <Users size={16}/> {plan.subscriberCount} {t(plan.subscriberCount === 1 ? "member_single" : "members_short").toLocaleLowerCase(i18n.language)}
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!manage}
                      onClick={() => edit(plan)}
                    >
                      {t("edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t("membership_duplicate_named", { name: plan.name })}
                      disabled={!manage}
                      onClick={() => duplicate.mutate(plan.id)}
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!manage}
                          aria-label={t("membership_actions_named", { name: plan.name })}
                        >
                          <MoreHorizontal
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>
                          {plan.subscriberCount > 0
                            ? t("membership_transfer_before_archive")
                            : t("membership_plan_actions")}
                        </DropdownMenuLabel>
                        {plan.status === "archived" ? (
                          <DropdownMenuItem
                            onClick={() =>
                              statusMutation.mutate({
                                id: plan.id,
                                status: "active",
                              })
                            }
                          >
                            {t("membership_restore_to_active")}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            disabled={plan.subscriberCount > 0}
                            onClick={() =>
                              setPendingAction({ plan, type: "archive" })
                            }
                          >
                            {t("membership_archive_plan")}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={plan.subscriberCount > 0}
                          onClick={() =>
                            setPendingAction({ plan, type: "delete" })
                          }
                        >
                          {t("membership_delete_plan")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          {canAccess("customers") && <Button className="w-full" variant="outline" onClick={() => navigate("/customers?view=subscribers")}>{t("view_members")} <ArrowRight size={16}/></Button>}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <Card>
              <CardContent className="p-2 sm:p-4">
                <p className="text-xs text-muted-foreground">{copy.activePlans}</p>
                <p className="break-words text-sm font-bold sm:text-xl">
                  {plans.filter((p) => p.status === "active").length}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-2 sm:p-4">
                <p className="text-xs text-muted-foreground">
                  {t("active_subscribers")}
                </p>
                <p className="break-words text-sm font-bold sm:text-xl">
                  {plans.reduce(
                    (n, p) => n + Number(p.subscriberCount || 0),
                    0,
                  )}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-2 sm:p-4">
                <p className="text-xs text-muted-foreground">
                  {t("monthly_revenue")}
                </p>
                <p className="break-words text-sm font-bold sm:text-xl">{money(revenue)}</p>
              </CardContent>
            </Card>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto p-4 sm:p-6">
              <DialogHeader>
                <DialogTitle>
                  {editing ? t("membership_edit_plan") : t("new_formula")}
                </DialogTitle>
              </DialogHeader>
              <form
                className="space-y-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate();
                }}
              >
                <section className="grid gap-4 sm:grid-cols-2">
                  <h3 className="sm:col-span-2 font-semibold">{t("membership_1_general")}</h3>
                  {field("name", t("plan_name"), "text", {maxLength:100})}
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label>{t("description")}</Label>
                    <Textarea
                      value={form.description ?? ""}
                      onChange={(e) =>
                        setForm({ ...form, description: e.target.value })
                      }
                    />
                  </div>
                </section>
                <section className="grid gap-4 sm:grid-cols-3">
                  <h3 className="sm:col-span-3 font-semibold">{t("membership_2_pricing")}</h3>
                  {field("recurringPrice", t("recurring_price"), "number")}
                  <div className="space-y-1.5">
                    <Label>{t("billing_cycle")}</Label>
                    <Select
                      value={form.billingCycle}
                      onValueChange={(v) =>
                        setForm({
                          ...form,
                          billingCycle: v,
                          durationDays: {
                            weekly: 7,
                            monthly: 30,
                            quarterly: 90,
                            annual: 365,
                          }[v],
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["weekly", "monthly", "quarterly", "annual"].map(
                          (v) => (
                            <SelectItem key={v} value={v}>
                              {t(v)}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  {field("durationDays", t("membership_duration_days"), "number")}
                  {field("activationFee", t("activation_fee"), "number")}
                </section>
                <section className="grid gap-4 sm:grid-cols-3">
                  <h3 className="sm:col-span-3 font-semibold">
                    {t("membership_3_usage_limits")}
                  </h3>
                  {field("includedWeightKg", t("included_weight"), "number", {step: "0.01", min: 0})}
                  {field("includedPieces", t("included_pieces"), "number")}
                  {field("maxOrders", t("max_orders"), "number")}
                </section>
                <section className="space-y-3">
                  <h3 className="font-semibold">{t("membership_4_included_services")}</h3>
                  <div className="grid sm:grid-cols-2">
                    {services.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 p-2">
                        <Checkbox
                          checked={form.serviceIds.includes(s.id)}
                          onCheckedChange={(v) =>
                            setForm({
                              ...form,
                              serviceIds: v
                                ? [...form.serviceIds, s.id]
                                : form.serviceIds.filter(
                                    (id: number) => id !== s.id,
                                  ),
                            })
                          }
                        />
                        {s.name} <span className="text-xs text-muted-foreground">· {s.unit === "kg" ? "kg" : t("pieces")}</span>
                      </label>
                    ))}
                  </div>
                </section>
                <section className="grid gap-3 sm:grid-cols-2">
                  <h3 className="sm:col-span-2 font-semibold">{t("membership_5_benefits")}</h3>
                  {toggle("pickupIncluded", t("pickup_included"))}
                  {toggle("deliveryIncluded", t("delivery_included"))}
                  {toggle("expressIncluded", t("express_included"))}
                  {toggle("priorityQueue", t("priority_queue"))}
                  {field("discountPercentage", t("membership_discount_0_100"), "number", {
                    min: 0,
                    max: 100,
                    step: "0.01",
                  })}
                </section>
                <details className="space-y-4 rounded-xl border p-3" open={!!editing || !!fieldError}>
                  <summary className="cursor-pointer text-sm font-medium">{t("membership_6_overage_rules")} · {t("membership_7_renewal_settings")}</summary>
                <section className="grid gap-4 sm:grid-cols-2">
                  <h3 className="sm:col-span-2 font-semibold">
                    {t("membership_6_overage_rules")}
                  </h3>
                  {toggle("allowCarryForward", t("carry_forward"))}
                  {field("carryForwardLimit", t("membership_carry_forward_limit"), "number")}
                  {field("overagePricePerKg", t("overage_price_kg"), "number")}
                  {field(
                    "overagePricePerPiece",
                    t("overage_price_piece"),
                    "number",
                  )}
                </section>
                <section className="grid gap-4 sm:grid-cols-2">
                  <h3 className="sm:col-span-2 font-semibold">
                    {t("membership_7_renewal_settings")}
                  </h3>
                  {toggle("autoRenew", t("auto_renew"))}
                  {field("gracePeriodDays", t("grace_period"), "number")}
                  {field(
                    "renewalReminderDays",
                    t("renewal_reminder"),
                    "number",
                  )}
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label>{t("membership_cancellation_policy")}</Label>
                    <Textarea
                      value={form.cancellationPolicy ?? ""}
                      onChange={(e) =>
                        setForm({ ...form, cancellationPolicy: e.target.value })
                      }
                    />
                  </div>
                </section>
                </details>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setOpen(false)}
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    disabled={
                      !form.name ||
                      !Number(form.recurringPrice) ||
                      mutation.isPending
                    }
                  >
                    {t("membership_save_plan")}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          <AlertDialog
            open={!!pendingAction}
            onOpenChange={(value) => {
              if (!value) setPendingAction(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {pendingAction?.type === "delete"
                    ? t("membership_delete_plan_confirm")
                    : t("membership_archive_plan_confirm")}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {pendingAction?.type === "delete"
                    ? t("membership_confirm_delete", { name: pendingAction?.plan.name })
                    : t("membership_confirm_archive", { name: pendingAction?.plan.name })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  className={
                    pendingAction?.type === "delete"
                      ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      : ""
                  }
                  disabled={
                    statusMutation.isPending || deleteMutation.isPending
                  }
                  onClick={() => {
                    if (!pendingAction) return;
                    if (pendingAction.type === "delete")
                      deleteMutation.mutate(pendingAction.plan.id);
                    else
                      statusMutation.mutate({
                        id: pendingAction.plan.id,
                        status: "archived",
                      });
                  }}
                >
                  {pendingAction?.type === "delete"
                    ? t("membership_delete_plan")
                    : t("membership_archive_plan")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      ) : (
        <SubscriptionDashboardPage embedded viewOverride={view} />
      )}
    </div>
  );
}

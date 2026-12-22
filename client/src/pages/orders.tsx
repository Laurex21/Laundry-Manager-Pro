import { orderWhatsAppPhone, type WhatsAppAction } from "@shared/order-whatsapp";
import { authorizeWhatsApp, contactError, phoneProblem, statusMessage } from "@/lib/order-whatsapp";
import { useOrderPages } from "@/hooks/use-order-pages";
import { classicOrderNumber, orderIdentity } from "@shared/order-identifiers";
import { Clock3, ClockAlert, SlidersHorizontal, Store, PackageCheck } from "lucide-react";
import { Initials, MoreActions, useOrderAccess, useOrderLabels } from "@/components/order-workspace";
import { outstanding, quantities } from "@/lib/order-workspace";
import { addDays, startOfWeek, endOfWeek } from "date-fns";
import { MembershipEnrollment, useCanEnroll, type EnrollmentResult } from "@/components/membership-enrollment";
import type { MemberTerms } from "@shared/order-intake";
import { TransportFields, useTransportRates, type Logistics } from "@/components/transport-rates";
import { priceIntake, priceSignature, defaultTransport, tripSchema } from "@shared/order-intake";
import { OrderReceiptTools, exportOrderReceipt } from "@/components/order-receipt-tools";
import { ServiceForm } from "./services";
import { ClipboardList, Zap, Truck, Minus } from "lucide-react";
import { useRef } from "react";
import { isOverdue, isUnpaid } from "@/lib/owner-overview";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { CustomerReferrerField } from "@/components/customer-referrer-field";
import { OrderIdentity } from "@/components/order-identity";
import { historicalSite, accessCopy } from "@/lib/access-feedback";
import { orderReceiptMessages } from "@/lib/order-receipt-messages";
import { downloadReceiptDocument } from "@/lib/receipt-export";
import { useState, useMemo, useEffect } from "react";
import { useCreateOrder, useUpdateOrderStatus } from "@/hooks/use-orders";
import { useCustomers, useCreateCustomer } from "@/hooks/use-customers";
import { useServices } from "@/hooks/use-services";
import { PendingCancellations } from "@/components/pending-cancellations";
import { useAuth } from "@/hooks/use-auth";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { localizedZodResolver as zodResolver } from "@/lib/validation";
import { createOrderWithItemsSchema } from "@shared/routes";
import { insertCustomerSchema, type Service } from "@shared/schema";
import { PRODUCTION_STAGE_KEYS, normalizeProductionStatus, isMachineStage } from "@shared/production-workflow";
import { z } from "zod";
import { Link, useSearch, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { generateDepositReceipt } from "@/lib/receipt";
import { useQuery, useQuery as useSettingsQuery } from "@tanstack/react-query";
import { receiptSettingsForOrder } from "@/lib/receipt-settings";
import { orderDisplayId, orderDisplayLabel } from "@/lib/order-display";
import {
  Plus,
  Search,
  Trash2,
  ChevronRight,
  UserPlus,
  Check,
  Shirt,
  AlertTriangle,
  PackageOpen,
  MessageCircle,
  Eye,
  Star,
  ChevronLeft,
  Save,
  X,
  Loader2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogClose,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { useToast } from "@/hooks/use-toast";
import { GarmentColorPicker } from "@/components/garment-color-picker";
import { Textarea } from "@/components/ui/textarea";
import { entryDay, formatDeposit, formatPickup, pickupDay } from "@shared/order-dates";
import { clientTimeZoneHeaders, queryClient } from "@/lib/queryClient";
import {
  addDecimals,
  formatExactDecimal,
  formatExactMoney,
  isIntegerDecimal,
  normalizeDecimalInput,
} from "@shared/exact-decimal";

type CreateOrderFormValues = z.infer<typeof createOrderWithItemsSchema>;
type CreateOrderFormInput = z.input<typeof createOrderWithItemsSchema>;

const ACTIVE_STATUSES = new Set(["processing","pending", "received", "sorting", "washing", "drying", "ironing", "packaging", "stain_treatment"]);
const PIPELINE_STATUSES = new Set<string>(PRODUCTION_STAGE_KEYS);
const ORDER_PIPELINE = PRODUCTION_STAGE_KEYS;
const STATUS_SELECT_COLORS: Record<string, string> = {
  received: "border-yellow-200 bg-yellow-100 text-yellow-700 dark:border-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
  sorting: "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  stain_treatment: "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  washing: "border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  drying: "border-cyan-200 bg-cyan-100 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-400",
  ironing: "border-violet-200 bg-violet-100 text-violet-700 dark:border-violet-800 dark:bg-violet-900/30 dark:text-violet-400",
  packaging: "border-indigo-200 bg-indigo-100 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400",
  ready: "border-indigo-200 bg-indigo-100 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400",
  delivered: "border-green-200 bg-green-100 text-green-700 dark:border-green-800 dark:bg-green-900/30 dark:text-green-400",
};
type OrderStatusFilter = "rework" | "complaints" | "cancelled" | "cancellation_requested" | typeof PRODUCTION_STAGE_KEYS[number] | "late" | "all" | "active" | "ready" | "unpaid" | "received" | "washing" | "delivered";
type OrderPeriodFilter = "all" | "today" | "week" | "month";

function dashboardOrderFilters(): { status: OrderStatusFilter; period: OrderPeriodFilter; discounted: boolean } {
  const params = new URLSearchParams(window.location.search);
  const statusParam = params.get("status") || "all";
  const periodParam = params.get("period") || "all";
  const status: OrderStatusFilter =
    statusParam === "cancellation_requested" || statusParam === "active" || statusParam === "late" || statusParam === "unpaid" || PIPELINE_STATUSES.has(statusParam)
      ? statusParam as OrderStatusFilter
      : "all";
  const period: OrderPeriodFilter =
    periodParam === "today" || periodParam === "week" || periodParam === "month"
      ? periodParam
      : "all";
  return { status, period, discounted: params.get("discounted") === "true" };
}

function shouldOpenCreateOrderFromUrl(): boolean {
  return new URLSearchParams(window.location.search).get("create") === "true";
}


function normalizeServiceSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .trim();
}

function ServiceCombobox({
  services,
  value,
  onChange,
  symbol,
}: {
  services: Service[];
  value: number;
  onChange: (serviceId: number) => void;
  symbol: string;
}) {
  const { t } = useTranslation();
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const selectedService = services.find((service) => service.id === value);
  const groupedServices = useMemo(() => {
    const groups = new Map<string, Service[]>();

    services.forEach((service) => {
      const category = service.category?.trim() || t("uncategorized");
      const categoryServices = groups.get(category) || [];
      categoryServices.push(service);
      groups.set(category, categoryServices);
    });

    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [services, t]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className={cn(
              "h-9 w-full justify-between px-3 font-normal",
              !selectedService && "text-muted-foreground"
            )}
          >
            <span className="truncate text-left">
              {selectedService
                ? `${selectedService.name} (${formatExactMoney(selectedService.price, symbol, i18n.language)}/${selectedService.unit})`
                : t("select_service")}
            </span>
            <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent portalled={false} className="w-[max(var(--radix-popover-trigger-width),280px)] p-0" align="start">
        <Command
          filter={(itemValue, searchValue) =>
            normalizeServiceSearch(itemValue).includes(normalizeServiceSearch(searchValue)) ? 1 : 0
          }
        >
          <CommandInput
            placeholder={t("search_services")}
            aria-label={t("search_services")}
          />
          <CommandList
            className="max-h-[min(300px,calc(100dvh-12rem))] touch-pan-y overscroll-contain"
            style={{
              WebkitOverflowScrolling: "touch",
              overscrollBehavior: "contain",
              touchAction: "pan-y",
            }}
            onTouchMove={(event) => event.stopPropagation()}
          >
            <CommandEmpty>{t("no_service_found")}</CommandEmpty>
            {groupedServices.map(([category, categoryServices]) => (
              <CommandGroup key={category} heading={category}>
                {categoryServices.map((service) => (
                  <CommandItem
                    key={service.id}
                    value={`${service.id} ${service.name} ${category}`}
                    onSelect={() => {
                      onChange(service.id);
                      setOpen(false);
                    }}
                    className="items-start py-2"
                  >
                    <Check
                      className={cn(
                        "mr-1 mt-0.5 h-4 w-4 shrink-0",
                        service.id === value ? "opacity-100" : "opacity-0"
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-sm leading-tight">{service.name}</div>
                      <div className="text-xs text-muted-foreground leading-tight mt-0.5">
                        {formatExactMoney(service.price, symbol, i18n.language)}/{service.unit}
                      </div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function buildOrderConfirmationWhatsAppMessage({
  order,
  symbol,
  businessName,
  language,
  paidAmount,
}: {
  order: any;
  symbol: string;
  businessName: string;
  language: string;
  paidAmount?: number;
}): string {
  const firstName = String(order.customer?.name || "").trim().split(/\s+/)[0] || "customer";
  const { reference } = orderIdentity(order);
  const displayId = classicOrderNumber(order) || orderDisplayId(order);
  const total = Number(order.totalAmount) || 0;
  const paid = paidAmount ?? (order.payments || []).reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0);
  const balance = Math.max(0, total - paid);

  if (language.startsWith("fr")) {
    return [
      `Bonjour ${firstName},`,
      "",
      `Votre commande ${businessName} #${displayId} a bien été enregistrée.`,
      ...(reference ? [reference] : []),
      `Total : ${symbol}${total.toFixed(2)}.`,
      `Payé : ${symbol}${paid.toFixed(2)}.`,
      `Solde : ${balance === 0 ? "entièrement payé" : `${symbol}${balance.toFixed(2)}`}.`,
      "Votre reçu/facture est joint à ce message.",
      "Nous vous informerons quand la commande sera prête à récupérer.",
      "",
      "Merci.",
    ].join("\n");
  }

  if (language.startsWith("pt")) {
    return [
      `Olá ${firstName},`,
      "",
      `A sua encomenda ${businessName} #${displayId} foi registada.`,
      ...(reference ? [reference] : []),
      `Total: ${symbol}${total.toFixed(2)}.`,
      `Pago: ${symbol}${paid.toFixed(2)}.`,
      `Saldo: ${balance === 0 ? "totalmente pago" : `${symbol}${balance.toFixed(2)}`}.`,
      "O recibo/fatura está anexado a esta mensagem.",
      "Vamos avisar quando estiver pronta para recolha.",
      "",
      "Obrigado.",
    ].join("\n");
  }

  return [
    `Hello ${firstName},`,
    "",
    `Your ${businessName} order #${displayId} has been registered.`,
    ...(reference ? [reference] : []),
    `Total: ${symbol}${total.toFixed(2)}.`,
    `Paid: ${symbol}${paid.toFixed(2)}.`,
    `Balance: ${balance === 0 ? "fully paid" : `${symbol}${balance.toFixed(2)}`}.`,
    "Your receipt/invoice is attached to this message.",
    "We will notify you when the order is ready for pickup.",
    "",
    "Thank you.",
  ].join("\n");
}

export default function Orders() {
  const { currentSite, allSites, switchSite, isOwner, userRole, planSlug, canWrite, canAccess } = useAuth() as any;
  const label = useOrderLabels();
  const access = useOrderAccess();
  const [showFilters,setShowFilters]=useState(false);
  const [kind,setKind]=useState("");
  const [member,setMember]=useState("");
  const [deadline,setDeadline]=useState("");
  const kindNames:Record<string,string> = {mixed:label("Mixte","Mixed","Misto"),kg:label("Au kg","By weight","Por kg"),piece:label("À la pièce","Per item","Por peça")};
  const [search, setSearch] = useState("");
  const [savedDraft, setSavedDraft] = useState<any | null>(null);
  const query = useSearch();
  const initialDashboardFilters = useMemo(dashboardOrderFilters, [query]);
  const dayStart = Number(new URLSearchParams(query).get("before"));
  const dueDay = useMemo(() => new URLSearchParams(window.location.search).get("day") || format(new Date(),"yyyy-MM-dd"), [query]);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>(initialDashboardFilters.status);
  const [periodFilter, setPeriodFilter] = useState<OrderPeriodFilter>(initialDashboardFilters.period);
  const [discountedOnly, setDiscountedOnly] = useState(initialDashboardFilters.discounted);
  const [open, setOpen] = useState(shouldOpenCreateOrderFromUrl);
  const drafts = new URLSearchParams(query).get("draft") === "true" && canWrite("orders");
  const [draftLoading, setDraftLoading] = useState(true);
  useEffect(() => {
    setMember(""); setKind(""); setDeadline("");
    setStatusFilter(initialDashboardFilters.status);
    setPeriodFilter(initialDashboardFilters.period);
    setDiscountedOnly(initialDashboardFilters.discounted);
    setSearch("");
  }, [initialDashboardFilters]);
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const { openWhatsApp } = useWhatsAppLauncher();
  const symbol = getSymbol();
  const formatListMoney = (total: string | number) => formatExactMoney(total, symbol, i18n.language);
  const { data: settings } = useSettingsQuery<any>({ queryKey: ["/api/settings", planSlug] });
  const [createdOrder, setCreatedOrder] = useState<any | null>(null);
  const { toast } = useToast();
  const [notifyingCustomer, setNotifyingCustomer] = useState(false);
  const correctionOrderId = (isOwner || userRole==="manager") && canWrite("orders")
    ? Number(new URLSearchParams(window.location.search).get("correct")) : 0;
  const {
    data: correctionOrder,
    error: correctionOrderError,
    isLoading: correctionOrderIsLoading,
    refetch: refetchCorrectionOrder,
  } = useQuery<any>({
    queryKey: ["/api/orders/:id", correctionOrderId],
    queryFn: async () => {
      const response = await fetch(`/api/orders/${correctionOrderId}`, { credentials: "include" });
      if (!response.ok) throw new Error("Unable to load order correction");
      return response.json();
    },
    enabled: Number.isInteger(correctionOrderId) && correctionOrderId > 0,
  });

  useEffect(() => {
    if (Number.isInteger(correctionOrderId) && correctionOrderId > 0) setOpen(true);
  }, [correctionOrderId]);

  useEffect(() => {
    let cancelled = false;
    setDraftLoading(true);
    fetch("/api/order-drafts/current", { credentials: "include" })
      .then(async (response) => response.ok ? response.json() : null)
      .then(draft => { if (!cancelled) setSavedDraft(draft); })
      .catch(() => { if (!cancelled) setSavedDraft(null); })
      .finally(() => { if (!cancelled) setDraftLoading(false); });
    return () => { cancelled = true; };
  }, [open, currentSite?.id, drafts]);

  async function deleteSavedDraft() {
    if (!window.confirm(t("delete_draft_confirm", "Supprimer définitivement ce brouillon ?"))) return;
    const response = await fetch("/api/order-drafts/current", { method: "DELETE", credentials: "include" });
    if (response.ok) setSavedDraft(null);
  }

  const createdRights = createdOrder && access(createdOrder);
  const createdOrderWhatsAppPhone = orderWhatsAppPhone(createdOrder?.customer?.phone);
  const phoneError = phoneProblem(createdOrder?.customer?.phone,i18n.language);

  async function handleCreatedOrderWhatsApp(action:WhatsAppAction) {
    if (!createdOrder || !createdOrderWhatsAppPhone || !(action==="sendInvoice"?createdRights.sendInvoice:createdRights.contact)) return;

    if (notifyingCustomer) return;
    setNotifyingCustomer(true);
    try {
      if (!await authorizeWhatsApp(createdOrder,action).catch(()=>false)) {
        toast({title:t("error"),description:contactError(i18n.language),variant:"destructive"});
        return;
      }
      if (action==="contactCustomer") {
        openWhatsApp({phone:createdOrderWhatsAppPhone,text:statusMessage(i18n.language,createdOrder.customer?.name,
          settings?.businessName||"Xpress Pro",orderDisplayLabel(createdOrder,i18n.language),t("order_registered"))});
        return;
      }
      const receiptSettings = receiptSettingsForOrder(settings, i18n.language, createdOrder.siteId, currentSite, allSites, planSlug);
      await exportOrderReceipt({order:createdOrder,symbol,settings:receiptSettings},"html");
      openWhatsApp({
        phone: createdOrderWhatsAppPhone,
        text: buildOrderConfirmationWhatsAppMessage({
          order: createdOrder, symbol,
          businessName: settings?.businessName || "Xpress Pro",
          language: i18n.language,
        }),
      });
    } catch {
      const message = orderReceiptMessages(i18n.language);
      toast({ title: message.receiptTitle, description: message.receiptDescription, variant: "destructive" });
    } finally {
      setNotifyingCustomer(false);
    }
  }

  const pageQuery = useOrderPages({
    search, status: statusFilter, period: periodFilter, discounted: discountedOnly,
    kind, member, deadline, dueDay, dayStart,
  });
  const { refetch } = pageQuery;
  const first = pageQuery.data?.pages[0];
  const orders = first?.legacy;
  const isLoading = pageQuery.waiting || pageQuery.isPending;
  const listFailed = pageQuery.isError && !pageQuery.isFetchNextPageError;
  const summary = useMemo(() => {
    if (first?.summary) return first.summary;
    if (!orders) return { total: 0, active: 0, ready: 0, unpaid: 0 };
    return {
      total: orders.length,
      active: orders.filter((o: any) => ACTIVE_STATUSES.has(o.status)).length,
      ready: orders.filter((o: any) => o.status === "ready").length,
      unpaid: orders.filter(isUnpaid).length,
    };
  }, [orders, first]);

  const filteredOrders = useMemo(() => {
    if (!orders) return pageQuery.data?.pages.flatMap(page => page.items) ?? [];
    let result = orders;
    if(kind) result=result.filter(o=>quantities(o).kind===kind);
    if(member) result=result.filter(o=>Boolean(o.hasMembership||o.intake?.member)===(member==="yes"));
    if(deadline) {
      const base=new Date(dueDay+"T12:00:00");
      const tomorrow=format(addDays(base,1),"yyyy-MM-dd");
      const monday=format(startOfWeek(base,{weekStartsOn:1}),"yyyy-MM-dd");
      const sunday=format(endOfWeek(base,{weekStartsOn:1}),"yyyy-MM-dd");
      result=result.filter(o=>{
        if(!o.pickupDate)return false;
        const d=pickupDay(o);
        return deadline==="week"?d>=monday&&d<=sunday:deadline==="past"?d<dueDay:d===(deadline==="today"?dueDay:tomorrow);
      });
    }
    if(statusFilter==="rework")result=result.filter(o=>o.hasReturnedItems&&!["cancelled","cancellation_requested","delivered"].includes(o.status));
    if(statusFilter==="complaints")result=result.filter(o=>o.hasComplaint);
    if (statusFilter === "cancelled") result = result.filter(o => ["cancelled", "canceled"].includes(o.status));
    if (statusFilter === "cancellation_requested") {
      result = result.filter(o => o.status === statusFilter && (userRole !== "manager" || access(o).review));
    }
    if (search) {
      const q = search.trim().toLowerCase();
      const phone = q.replace(/[^0-9]/g,"").replace(/^(?:00)?237/,"");
      result = result.filter((o: any) =>
        o.id.toString().includes(q) ||
        (phone && String(o.customer?.phone??"").replace(/[^0-9]/g,"").includes(phone)) ||
        orderDisplayLabel(o, i18n.language).toLowerCase().includes(q) ||
        (o.customer?.name || "").toLowerCase().includes(q)
      );
    }
    if (statusFilter === "active") result = result.filter((o: any) => ACTIVE_STATUSES.has(o.status));
    if (statusFilter === "ready") result = result.filter((o: any) => o.status === "ready");
    if (statusFilter === "unpaid") result = result.filter(isUnpaid);
    if (statusFilter === "late") result = result.filter(o => isOverdue(o, dueDay, dayStart));
    if (PIPELINE_STATUSES.has(statusFilter) && statusFilter !== "ready") {
      result = result.filter((o: any) => normalizeProductionStatus(o.status) === statusFilter);
    }
    if (discountedOnly) {
      result = result.filter((o: any) => Number(o.discountAmount ?? o.discount ?? 0) > 0);
    }
    if (periodFilter !== "all") {
      const now = new Date();
      const start = new Date(now);
      if (periodFilter === "today") start.setHours(0, 0, 0, 0);
      if (periodFilter === "week") {
        const daysSinceMonday = (start.getDay() + 6) % 7;
        start.setDate(start.getDate() - daysSinceMonday);
        start.setHours(0, 0, 0, 0);
      }
      if (periodFilter === "month") {
        start.setDate(1);
        start.setHours(0, 0, 0, 0);
      }
      result = result.filter((o: any) => {
        const entryDate = new Date(o.entryDate || o.createdAt || 0);
        return (statusFilter === "cancelled" || o.status !== "cancelled") && entryDate >= start && entryDate <= now;
      });
    }
    return result;
  }, [orders, pageQuery.data, search, statusFilter, periodFilter, discountedOnly, dueDay, dayStart,kind,member,deadline,userRole,allSites]);

  const [visibleCount,setVisibleCount]=useState(40);
  useEffect(()=>{
    setVisibleCount(40);
  },[currentSite?.id,search,statusFilter,periodFilter,discountedOnly,kind,member,deadline]);

  const matched = orders ? filteredOrders.length : first?.total ?? 0;
  const shown = orders ? filteredOrders.slice(0, visibleCount) : filteredOrders;
  const extraCount=[periodFilter!=="all",discountedOnly,kind,member,deadline].filter(Boolean).length;
  const metrics = [
    {key:"active",name:label("En cours","In progress","Em curso"),count:summary.active,icon:Clock3},
    {key:"ready",name:label("Prêtes","Ready","Prontos"),count:summary.ready,icon:PackageCheck},
    {key:"late",name:label("En retard","Overdue","Atrasados"),count:first?.summary?.late ?? orders?.filter(o=>isOverdue(o,dueDay,dayStart)).length??0,icon:ClockAlert},
    {key:"unpaid",name:label("Impayées","Unpaid","Em aberto"),count:summary.unpaid,icon:Wallet},
  ].filter(m=>m.key!=="unpaid"||canAccess("payments")) as {key:OrderStatusFilter;name:string;count:number;icon:typeof Clock3}[];
  const emptySiteMessage = currentSite?.name
    ? t("no_orders_for_site", "Aucune commande trouvée pour le site {{site}}.", { site: currentSite.name })
    : t("no_orders_found");
  const canViewAllSites = isOwner && currentSite && allSites?.length > 1;
  return (
    <div className="xp-space page-fade-in" data-testid="orders-page-redesign">
      <div className="xp-title">
        <div><h1>{t("orders")}</h1><p>{new Intl.DateTimeFormat(i18n.language,{dateStyle:"full"}).format(new Date())} · {currentSite?.name||t("all_sites")}</p></div>
        {canWrite("orders")&&<Button className="rounded-xl" data-testid="onboarding-new-order" onClick={()=>setOpen(true)}><Plus size={16}/>{t('new_order')}</Button>}
        <Dialog open={open && canWrite("orders")} onOpenChange={(next) => { setOpen(next); if (!next && correctionOrderId) window.history.replaceState({}, "", "/orders"); }}>
          <DialogContent data-testid="new-order-dialog" className="inset-0 top-0 left-0 h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 gap-3 overflow-x-hidden overflow-y-auto overscroll-contain border-0 bg-[#F8FAFC] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[94dvh] sm:w-full sm:max-w-[700px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:p-6 sm:[scrollbar-gutter:stable] content-start lg:h-[calc(100dvh-1.5rem)] lg:max-h-none lg:max-w-[1080px] lg:gap-2 lg:overflow-y-auto lg:px-5 lg:py-3">
            <DialogHeader className="sticky top-0 z-20 -mx-2 rounded-xl border border-primary/10 bg-background/95 px-4 py-3 shadow-sm backdrop-blur-sm lg:mb-1">
              <DialogTitle className="text-[#082D5B]">{correctionOrder ? <>{t("correct_order")} <OrderIdentity order={correctionOrder} /></> : t("create_new_order")}</DialogTitle>
              <DialogClose asChild><Button type="button" variant="ghost" size="icon" className="absolute right-3 top-2.5 h-9 w-9 rounded-full" aria-label={t("close", "Fermer")} title={t("close", "Fermer")}><X className="h-5 w-5" /></Button></DialogClose>
            </DialogHeader>
            {correctionOrderId > 0 && correctionOrderIsLoading ? (
              <div className="grid min-h-[280px] place-items-center" role="status" data-testid="order-correction-form-loading">
                <div className="text-center text-muted-foreground">
                  <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" aria-hidden="true" />
                  <p>{t("checking_order_correction")}</p>
                </div>
              </div>
            ) : correctionOrderId > 0 && correctionOrderError ? (
              <div className="grid min-h-[280px] place-items-center" role="alert" data-testid="order-correction-form-error">
                <div className="max-w-md space-y-4 text-center">
                  <AlertTriangle className="mx-auto h-8 w-8 text-destructive" aria-hidden="true" />
                  <p className="font-semibold">{t("order_correction_load_failed")}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="outline" onClick={() => refetchCorrectionOrder()}>{t("retry")}</Button>
                    <Button type="button" asChild><Link href={`/orders/${correctionOrderId}`}>{t("return_to_order")}</Link></Button>
                  </div>
                </div>
              </div>
            ) : (
              <OrderForm key={currentSite?.id} correctionOrder={correctionOrder} onSuccess={(orderDetails) => {
                setCreatedOrder(orderDetails);
                setOpen(false);
              }} />
            )}
          </DialogContent>
        </Dialog>
      </div>

      {drafts && !savedDraft && <p className="rounded-xl border bg-card p-4" role="status">{t(draftLoading ? "loading" : "desk_no_draft")}</p>}
      {savedDraft && !correctionOrderId && <div className="flex flex-col gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="saved-order-draft-banner">
        <div>
          <p className="font-semibold text-[#082D5B]">{t("order_draft_available", "Brouillon de commande disponible")}</p>
          <p className="text-sm text-muted-foreground">{t("order_draft_available_hint", "Reprenez votre saisie à l’étape enregistrée. Le brouillon n’affecte ni les revenus ni la production.")}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={deleteSavedDraft}>{t("delete")}</Button>
          <Button type="button" onClick={() => setOpen(true)}>{t("resume_draft", "Reprendre le brouillon")}</Button>
        </div>
      </div>}

      <Dialog open={!!createdOrder} onOpenChange={(isOpen) => !isOpen && setCreatedOrder(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{t("order_registered")}</DialogTitle>
          </DialogHeader>
          {createdOrder && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="font-semibold">{createdOrder.customer?.name || t("unknown")}</div>
                <div className="text-muted-foreground">
                  <OrderIdentity order={createdOrder} /> &bull; {symbol}{Number(createdOrder.totalAmount).toFixed(2)}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Link href={`/orders/${createdOrder.id}`}>
                  <Button variant="outline" className="w-full" onClick={() => setCreatedOrder(null)} data-testid="button-view-created-order">
                    <Eye className="w-4 h-4 mr-2" /> {t("view_order")}
                  </Button>
                </Link>
                {createdRights.contact&&<Button className="w-full disabled:bg-muted disabled:text-muted-foreground" disabled={!!phoneError||notifyingCustomer}
                  onClick={()=>handleCreatedOrderWhatsApp("contactCustomer")} title={phoneError||undefined} data-testid="button-send-order-confirmation-whatsapp">
                  <MessageCircle size={16}/> {label("Contacter le client","Contact customer","Contactar cliente")}
                </Button>}
                {createdRights.sendInvoice&&<Button className="w-full disabled:bg-muted disabled:text-muted-foreground sm:col-span-2" variant="outline"
                  onClick={()=>handleCreatedOrderWhatsApp("sendInvoice")} disabled={!!phoneError||notifyingCustomer} title={phoneError||undefined}>
                  <MessageCircle size={16}/> {label("Envoyer la facture sur WhatsApp","Send invoice on WhatsApp","Enviar fatura pelo WhatsApp")}
                </Button>}
              </div>
              {(createdRights.contact||createdRights.sendInvoice)&&phoneError&&<p className="text-xs text-muted-foreground">{phoneError}</p>}
              {createdOrder.items&&<OrderReceiptTools order={createdOrder} symbol={symbol} settings={receiptSettingsForOrder(settings,i18n.language,createdOrder.siteId,currentSite,allSites,planSlug)}/>}
              {createdOrder.subscriptionCoverage && <div className="rounded-xl border p-4"><div className="mb-3 flex items-center gap-2 font-semibold"><Star className="h-4 w-4 text-primary" />{t("subscription_coverage")}</div><div className="grid grid-cols-2 gap-2 text-sm"><div className="rounded-lg bg-green-50 p-3 dark:bg-green-950/30"><p className="text-xs text-muted-foreground">{t("covered_by_subscription")}</p><p className="font-bold text-green-700">{symbol}{Number(createdOrder.subscriptionCoverage.coveredAmount).toFixed(2)}</p></div><div className="rounded-lg bg-amber-50 p-3 dark:bg-amber-950/30"><p className="text-xs text-muted-foreground">{t("extra_charges")}</p><p className="font-bold text-amber-700">{symbol}{Number(createdOrder.subscriptionCoverage.extraAmount).toFixed(2)}</p></div></div><p className="mt-3 text-center text-xs text-muted-foreground">{t("remaining_balance")}: {createdOrder.subscriptionCoverage.remainingAfter.kg ?? "—"} kg · {createdOrder.subscriptionCoverage.remainingAfter.pieces ?? "—"} pcs</p></div>}
              {createdRights.sendInvoice&&!phoneError&&<p className="text-xs text-muted-foreground">{t("whatsapp_confirmation_hint")}</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <PendingCancellations onOpen={() => {
        setSearch(""); setMember(""); setKind(""); setDeadline(""); setPeriodFilter("all");
        setDiscountedOnly(false); setStatusFilter("cancellation_requested");
        void refetch();
      }} />
      <div className="xp-metrics">
        {metrics.map(({key, name, count, icon: Icon}) => (
          <button key={key} className={"xp-metric xp-" + key} aria-pressed={statusFilter===key} onClick={()=>setStatusFilter(statusFilter===key?"all":key)}>
            <span><Icon aria-hidden="true"/></span><div>{name}<strong>{first ? count : "—"}</strong></div><ChevronRight/>
          </button>
        ))}
      </div>
      <section className="xp-list" data-testid="onboarding-order-status">
        <div className="xp-filters">
          <label className="xp-search"><Search size={17}/><input aria-label={t("search_orders")} value={search} onChange={e=>setSearch(e.target.value)} placeholder={label("Nom, téléphone ou n° de commande","Name, phone or order number","Nome, telefone ou nº do pedido")}/></label>
          <select aria-label={t("status")} value={statusFilter} onChange={e=>setStatusFilter(e.target.value as OrderStatusFilter)}>
            <option value="all">{t("all")}</option>
            {metrics.map(m=><option key={m.key} value={m.key}>{m.name}</option>)}
            {ORDER_PIPELINE.filter(k=>k!=="ready").map(k=><option key={k} value={k}>{t("stage_"+k)}</option>)}
            <option value="cancelled">{t("cancelled")}</option>
            <option value="cancellation_requested">{t("cancellation_requested")}</option>
            <option value="rework">{label("Reprises","Rework","Retrabalho")}</option>
            {canAccess("qualityOperations")&&<option value="complaints">{label("Réclamations","Complaints","Reclamações")}</option>}
          </select>
          <Button variant="outline" onClick={()=>setShowFilters(v=>!v)} aria-expanded={showFilters}><SlidersHorizontal size={16}/>{label("Filtres","Filters","Filtros")}{extraCount>0?" · "+extraCount:""}</Button>
        </div>
        {showFilters&&<div className="xp-options">
          <label>{label("Dépôt","Intake","Entrada")}
            <select value={periodFilter} onChange={e=>setPeriodFilter(e.target.value as OrderPeriodFilter)}>
              <option value="all">{t("all")}</option><option value="today">{t("today")}</option><option value="week">{t("this_week")}</option><option value="month">{t("this_month")}</option>
            </select>
          </label>
          <label>{label("Échéance","Due date","Prazo")}<select value={deadline} onChange={e=>setDeadline(e.target.value)}>
            <option value="">{t("all")}</option><option value="today">{t("today")}</option><option value="tomorrow">{label("Demain","Tomorrow","Amanhã")}</option><option value="past">{label("Avant aujourd’hui","Before today","Antes de hoje")}</option><option value="week">{t("this_week")}</option>
          </select></label>
          <label>{label("Service","Service","Serviço")}<select value={kind} onChange={e=>setKind(e.target.value)}>
            <option value="">{t("all")}</option>{Object.entries(kindNames).map(([k,n])=><option value={k} key={k}>{n}</option>)}
          </select></label>
          {canAccess("memberships")&&<label>{label("Abonnement","Membership","Assinatura")}<select value={member} onChange={e=>setMember(e.target.value)}>
            <option value="">{t("all")}</option><option value="yes">{label("Avec abonnement","Subscriber","Com assinatura")}</option><option value="no">{label("Sans abonnement","Non-subscriber","Sem assinatura")}</option>
          </select></label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={discountedOnly} onChange={e=>setDiscountedOnly(e.target.checked)}/>{t("discounts")}</label>
        </div>}
        {(search||extraCount>0||statusFilter!=="all")&&<div className="flex flex-wrap items-center justify-between px-4 pb-2 text-sm">
          <span>{isLoading || listFailed ? "…" : matched + " / " + summary.total}</span>
          {periodFilter!=="all"&&<Button variant="ghost" data-testid="button-clear-dashboard-period" onClick={()=>setPeriodFilter("all")}>{t(periodFilter==="today"?"today":periodFilter==="week"?"this_week":"this_month")} ×</Button>}
          {discountedOnly&&<Button variant="ghost" data-testid="button-clear-discount-filter" onClick={()=>setDiscountedOnly(false)}>{t("discounts")} ×</Button>}
          <Button variant="ghost" onClick={()=>{setSearch("");setStatusFilter("all");setDiscountedOnly(false);setPeriodFilter("all");setKind("");setMember("");setDeadline("")}}>{label("Tout effacer","Clear filters","Limpar filtros")}</Button>
        </div>}
        <div className="xp-row xp-head">
          <span>{label("Client / Commande","Customer / Order","Cliente / Pedido")}</span><span>{label("Service","Service","Serviço")}</span>
          <span>{label("Échéance / Dépôt","Due / Intake","Prazo / Entrada")}</span><span>{t("status")}</span>
          <span>{canAccess("payments")?label("Solde / Total","Balance / Total","Saldo / Total"):""}</span><span>{t("actions")}</span>
        </div>
        {isLoading?<p role="status" className="p-6 text-center">{pageQuery.isPaused ? t("network_error_retry") : t("loading_orders")}</p>:listFailed?<div className="p-6 text-center" role="alert">{t("financial_refresh_failed")} <Button variant="outline" onClick={()=>refetch()}>{label("Réessayer","Retry","Tentar novamente")}</Button></div>:!filteredOrders.length?<div className="grid justify-items-center gap-3 p-8 text-center text-muted-foreground">
          <PackageOpen size={32}/>{emptySiteMessage}
          {canViewAllSites&&<Button variant="outline" onClick={()=>switchSite(null)}>{t("view_all_sites")}</Button>}
          {canWrite("orders")&&<Button onClick={()=>setOpen(true)}>{t("new_order")}</Button>}
        </div>:shown.map((order:any)=>{
          const rights=access(order);
          const due=rights.finance?outstanding(order):null;
          const link="/orders/"+order.id;
          const qty=quantities(order);
          const late=isOverdue(order,dueDay,dayStart);
          const delivery=order.intake?.trips?.some((trip:any)=>trip.kind==="delivery");
          const rework=order.hasReturnedItems && rights.process;
          const charge=!rework&&rights.charge&&due!=null&&Number(due)>0;
          const agency=allSites?.find((a:any)=>a.id===order.siteId)?.name;
          return <Card key={order.id} className="xp-row xp-order" data-testid={`card-order-${order.id}`}>
            <Link href={link} className="xp-client">
              <Initials name={order.customer?.name}/><div><b>{order.customer?.name||t("unknown")}</b>
              <small>{order.customer?.phone}</small><div className="xp-id"><OrderIdentity order={order}/>{canAccess("memberships")&&(order.hasMembership||order.intake?.member)&&<span><Star size={12}/>{label("Abonné","Member","Assinante")}</span>}</div></div>
            </Link>
            <div className="xp-service">{kindNames[qty.kind]||"—"}<small>{[Number(qty.kg)>0&&formatExactDecimal(qty.kg,i18n.language)+" kg",Number(qty.pieces)>0&&formatExactDecimal(qty.pieces,i18n.language)+" "+label("pce(s)","pcs","un.")].filter(Boolean).join(" + ")}</small></div>
            <div className={"xp-deadline "+(late?"text-destructive":"")}>
              {formatPickup(order)}
              <small>{delivery?<Truck size={14}/>:<Store size={14}/>}{delivery?label("Livraison","Delivery","Entrega"):label("Retrait","Collection","Retirada")}{late&&" · "+label("En retard","Overdue","Atrasado")}</small>
              <small>{label("Dépôt","Intake","Entrada")} · {formatDeposit(order)} {!currentSite&&agency}</small>
            </div>
            <div className="xp-state"><InlineOrderStatus order={order} mobile />
              {rights.review && <small className="break-words" data-testid="list-requester">
                {label("Demandée par","Requested by","Solicitado por")} {order.cancellationRequesterName || label("un compte non identifié","an unidentified account","uma conta não identificada")}
              </small>}
              {order.hasReturnedItems&&<small className="text-destructive"><AlertTriangle size={14}/>{label("Reprise","Rework","Retrabalho")}</small>}
              {order.hasComplaint&&canAccess("qualityOperations")&&<small>{label("Réclamation","Complaint","Reclamação")}</small>}
            </div>
            <div className="xp-balance">{rights.finance&&<>
              <strong>{due===null?"—":formatExactMoney(due,symbol,i18n.language)}</strong>
              {rights.active&&<StatusBadge status={order.paymentStatus}/>}
              <small>Total {formatListMoney(order.totalAmount)}</small>
            </>}</div>
            <div className="xp-row-actions">
              <Link className="xp-quick" href={rights.review?link+"?panel=review":charge?"/payments?orderId="+order.id:rework?link+"?panel=garments":rights.deliver?link+"?panel=handover":link}>{rights.review?label("Examiner","Review","Rever"):charge?label("Encaisser","Collect","Receber"):rework?label("Reprise","Rework","Retrabalho"):rights.deliver?label("Remettre","Hand over","Entregar"):label("Voir la fiche","Details","Detalhes")}</Link>
              <MoreActions order={order}/>
            </div>
          </Card>
        })}
        {!listFailed && !isLoading && (orders ? matched > visibleCount : pageQuery.hasNextPage) &&
          <div className="flex flex-wrap justify-center gap-2 p-3">
            {pageQuery.isFetchNextPageError && <p role="alert">{t("network_error_retry")}</p>}
            <Button variant="outline" disabled={pageQuery.isFetching || pageQuery.isPaused}
              onClick={() => orders ? setVisibleCount(n=>n+40) : void pageQuery.fetchNextPage()}>
              {pageQuery.isFetching ? t("loading_orders") : pageQuery.isFetchNextPageError ? t("retry") :
                label("Afficher plus","Show more","Ver mais")} · {shown.length} / {matched}
            </Button>
          </div>}
      </section>

    </div>
  );
}

function InlineOrderStatus({ order, mobile = false }: { order: any; mobile?: boolean }) {
  const { t, i18n } = useTranslation();
  const { user, canWrite, canAccess, hasFeature } = useAuth();
  const [, navigate]=useLocation();
  const readOnly = !canWrite("orders") || historicalSite(user, order.siteId);
  const { mutate: updateStatus, isPending } = useUpdateOrderStatus();
  const [confirmationStatus, setConfirmationStatus] = useState<string | null>(null);
  const normalizedCurrentStatus = normalizeProductionStatus(order.status);
  const currentIndex = ORDER_PIPELINE.indexOf(normalizedCurrentStatus as typeof ORDER_PIPELINE[number]);

  function requestStatusChange(nextStatus: string) {
    if (nextStatus === normalizedCurrentStatus || readOnly) return;
    const nextIndex = ORDER_PIPELINE.indexOf(nextStatus as typeof ORDER_PIPELINE[number]);
    const isBackward = currentIndex >= 0 && nextIndex >= 0 && nextIndex < currentIndex;
    if (nextStatus === "delivered" && order.status==="ready") {
      navigate("/orders/"+order.id+"?panel=handover");
      return;
    }
    if (isMachineStage(nextStatus) && canAccess("machines") && canWrite("machines") && hasFeature("machines")) {
      navigate("/orders/"+order.id+"?panel=stage&target="+nextStatus);
      return;
    }
    if (nextStatus === "delivered" || isBackward) {
      setConfirmationStatus(nextStatus);
      return;
    }
    updateStatus({ id: order.id, status: nextStatus });
  }

  function confirmStatusChange() {
    if (!confirmationStatus) return;
    updateStatus(
      { id: order.id, status: confirmationStatus },
      { onSuccess: () => setConfirmationStatus(null) },
    );
  }

  const isDelivered = order.status === "delivered";
  const isCancelled = order.status === "cancelled" || order.status === "canceled" || order.status === "cancellation_requested";
  if (isDelivered || isCancelled || readOnly) return <StatusBadge status={order.status} />;

  return (
    <>
      <Select value={normalizedCurrentStatus} onValueChange={requestStatusChange} disabled={isPending || readOnly}>
        <SelectTrigger
          className={cn(
            "h-9 rounded-full border px-2.5 text-xs font-semibold focus:ring-2 focus:ring-ring",
            "max-w-full w-auto rounded-full text-[11px] px-2 gap-1",
            STATUS_SELECT_COLORS[order.status] || "border-border bg-muted text-foreground",
          )}
          title={readOnly ? accessCopy(i18n.language).historical : undefined}
          aria-label={t("change_order_status", { order: orderDisplayLabel(order, i18n.language) })}
          data-testid={`select-inline-status-${order.id}`}
        >
          {isPending ? (
            <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />{t("saving")}</span>
          ) : (
            <SelectValue />
          )}
        </SelectTrigger>
        <SelectContent>
          {ORDER_PIPELINE.map((status) => (
            <SelectItem key={status} value={status}>{t(`stage_${status}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AlertDialog open={!!confirmationStatus} onOpenChange={(open) => { if (!open && !isPending) setConfirmationStatus(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmationStatus === "delivered" ? t("confirm_delivery_title") : t("confirm_status_change_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmationStatus === "delivered"
                ? order.hasReturnedItems ? t("returns_pending") : order.paymentStatus === "paid"
                  ? t("confirm_delivery_description")
                  : t("confirm_delivery_unpaid_description")
                : t("confirm_status_change_description", { status: t(`stage_${confirmationStatus}`) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmStatusChange} disabled={isPending || (confirmationStatus==="delivered" && order.hasReturnedItems)}>
              {isPending ? t("saving") : t("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function OrderForm({ onSuccess, correctionOrder }: { onSuccess: (orderDetails: any) => void; correctionOrder?: any }) {
  const { t, i18n } = useTranslation();
  const { currentSite, allSites, planSlug, canWrite, canAccess } = useAuth();
  const label = useOrderLabels();
  const { mutate: createOrder, isPending: isOrderPending } = useCreateOrder();
  const { mutate: createCustomer, isPending: isCustomerPending } = useCreateCustomer();
  const { toast } = useToast();
  const { data: customers } = useCustomers();
  const { data: services } = useServices();
  const { data: subscriptionSummaries = {} } = useQuery<Record<string, any>>({
    queryKey: ["/api/customer-subscription-summaries"],
    enabled: canAccess("memberships"),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const activeServices = useMemo(() => services?.filter((service) => service.active) || [], [services]);
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();

  const { data: settings } = useSettingsQuery<any>({ queryKey: ["/api/settings", planSlug] });
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [discountMode, setDiscountMode] = useState<"fixed" | "percentage">("fixed");
  const [correctionReason, setCorrectionReason] = useState("");
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [newService,setNewService]=useState(false);
  const [logistics,setLogistics]=useState<Logistics>({note:""});
  const [useCredit,setUseCredit]=useState(false);
  const [autoReceipt,setAutoReceipt]=useState(true);
  const [loaded,setLoaded]=useState(!!correctionOrder);
  const draftReadable=useRef(false);
  const [finishing,setFinishing]=useState(false);
  const rates=useTransportRates();
  const saveQueue=useRef(Promise.resolve());
  const closing=useRef(false);
  const [requestService]=useState(()=>Number(new URLSearchParams(window.location.search).get("service")));
  useEffect(()=>{
    document.querySelector('[data-testid="new-order-dialog"]')?.scrollTo(0,0);
    setSubmitExplicitlyRequested(false);
  },[wizardStep]);
  const [submitExplicitlyRequested, setSubmitExplicitlyRequested] = useState(false);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [draftState, setDraftState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const form = useForm<CreateOrderFormInput, unknown, CreateOrderFormValues>({
    resolver: zodResolver(createOrderWithItemsSchema),
    defaultValues: {
      status: "pending",
      paymentStatus: "unpaid",
      entryDate: format(new Date(), "yyyy-MM-dd"),
      pickupDate: "",
      pickupTime: "",
      discount: "0",
      discountPct: 0,
      pickupCost: "0",
      advancePayment: "0",
      advancePaymentMethod: "Cash",
      items: [{ serviceId: 0, quantity: "1" }],
      garmentItems: [],
      machineUsages: [],
    }
  });

  const customerForm = useForm<z.infer<typeof insertCustomerSchema>>({
    resolver: zodResolver(insertCustomerSchema),
    defaultValues: { name: "", phone: "", address: "", referredByCustomerId: null }
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items"
  });

  const { fields: garmentFields, append: appendGarment, remove: removeGarment } = useFieldArray({
    control: form.control,
    name: "garmentItems"
  });

  useEffect(() => {
    if (!correctionOrder) return;
    const pct = Number(correctionOrder.discountPct || 0);
    setDiscountMode(pct > 0 ? "percentage" : "fixed");
    setCorrectionReason("");
    form.reset({
      status: correctionOrder.status,
      paymentStatus: correctionOrder.paymentStatus,
      customerId: Number(correctionOrder.customerId),
      entryDate: entryDay(correctionOrder),
      pickupDate: pickupDay(correctionOrder),
      pickupTime: correctionOrder.intake?.pickupTime || "",
      discount: String(correctionOrder.discountAmount || correctionOrder.discount || 0),
      discountPct: pct,
      pickupCost: String(correctionOrder.pickupCost || 0),
      advancePayment: "0",
      advancePaymentMethod: "Cash",
      items: (correctionOrder.items || []).map((item: any) => ({ serviceId: Number(item.serviceId), quantity: normalizeDecimalInput(item.quantity) })),
      garmentItems: (correctionOrder.garmentItems || []).map((garment: any,index:number) => ({ lot:correctionOrder.intake?.lots[index]??undefined,itemName: garment.itemName, quantity: Number(garment.quantity), color: garment.color || "", textileReserve: garment.textileReserve || "" })),
      machineUsages: [],
    });
  }, [correctionOrder, form]);

  const watchedItems = useWatch({
    control: form.control,
    name: "items"
  });

  const watchedGarmentItems = useWatch({
    control: form.control,
    name: "garmentItems"
  });

  const watchedDiscount = useWatch({
    control: form.control,
    name: "discount"
  });

  const watchedDiscountPct = useWatch({
    control: form.control,
    name: "discountPct"
  });

  const watchedPickupCost = useWatch({
    control: form.control,
    name: "pickupCost"
  });

  const watchedAdvancePayment = useWatch({
    control: form.control,
    name: "advancePayment"
  });

  const watchedCustomerId = useWatch({
    control: form.control,
    name: "customerId"
  });
  const watchedForm = useWatch({ control: form.control });

  useEffect(() => {
    if (!services?.length || !watchedItems?.length) return;
    const validServiceIds = new Set(activeServices.map((service) => service.id));
    let clearedInvalidService = false;
    watchedItems.forEach((item, index) => {
      if (Number(item?.serviceId) > 0 && !validServiceIds.has(Number(item.serviceId))) {
        form.setValue(`items.${index}.serviceId`, 0, { shouldDirty: true, shouldValidate: true });
        clearedInvalidService = true;
      }
    });
    if (clearedInvalidService) toast({
      title: t("service_unavailable_for_site", "Service indisponible pour ce site"),
      description: t("select_service_for_active_site", "Sélectionnez un service disponible pour le site actif."),
      variant: "destructive",
    });
  }, [activeServices, form, services, t, toast, watchedItems]);

  useEffect(() => {
    if (correctionOrder) return;
    let cancelled = false;
    fetch("/api/order-drafts/current", {credentials:"include"})
      .then(async response=>{ if(!response.ok)throw new Error();return response.json() })
      .then(draft=>{
        if(cancelled)return;
        draftReadable.current=true;
        const payload=draft?.payload;
        const next={...form.getValues(),...payload?.form};
        const oldStep=Number(draft?.currentStep)||1;
        const step=payload?.version===2?oldStep:oldStep>=4?3:oldStep===3?2:oldStep;
        if(payload){
          setDraftId(draft.id);
          setDraftState("saved");
          setDiscountMode(payload.discountMode==="percentage"?"percentage":"fixed");
          setUseCredit(!!payload.useCredit);
          setAutoReceipt(payload.autoReceipt!==false);
          if(payload.logistics)setLogistics(payload.logistics);
          else if(Number(next.pickupCost)>0)setLogistics({note:"",delivery:{mode:"manual",amount:String(next.pickupCost),
            day:next.pickupDate||next.entryDate,zone:"",address:"",memo:"",driver:""}});
        }
        if(requestService>0){
          const list=next.items.filter((item:any)=>item.serviceId);
          const found=list.find((item:any)=>item.serviceId===requestService);
          if(found)found.quantity=addDecimals(found.quantity||"0",1);
          else list.push({serviceId:requestService,quantity:"1"});
          next.items=list;
          window.history.replaceState({}, "", "/orders?create=true");
        }
        form.reset(next);
        setWizardStep(!next.customerId?1:requestService?2:Math.max(1,Math.min(step,3)));
        setLoaded(true);
      }).catch(()=>{if(!cancelled){setDraftState("error");setLoaded(true)}});
    return ()=>{cancelled=true};
  }, [correctionOrder,form,requestService]);

  useEffect(()=>{
    if(!loaded || correctionOrder || closing.current || !draftReadable.current)return;
    const timer=window.setTimeout(()=>{
      if(closing.current)return;
      const body=JSON.stringify({currentStep:wizardStep,payload:{version:2,form:watchedForm,discountMode,logistics,useCredit,autoReceipt}});
      saveQueue.current=saveQueue.current.then(async()=>{
        if(closing.current)return;
        setDraftState("saving");
        const response=await fetch("/api/order-drafts/current",{method:"PUT",credentials:"include",headers:{"Content-Type":"application/json"},body});
        if(!response.ok)throw new Error();
        const draft=await response.json();
        setDraftId(draft.id);
        setDraftState("saved");
      }).catch(()=>setDraftState("error"));
    },700);
    return ()=>window.clearTimeout(timer);
  },[loaded,correctionOrder,discountMode,watchedForm,wizardStep,logistics,useCredit,autoReceipt]);

  const wizardSteps = [
    {id:1,label:t("step_customer")},{id:2,label:t("step_services")},{id:3,label:t("step_review")},
  ];
  async function goToNextStep(){
    const valid = await form.trigger(wizardStep===1?["customerId","entryDate"]:["items","garmentItems","pickupDate","pickupTime"],{shouldFocus:true});
    if(valid && !(wizardStep===2&&problem))setWizardStep(step=>Math.min(3,step+1));
  }
  const canEnroll = useCanEnroll();
  const [enrolling, setEnrolling] = useState(false);
  const [enrolled, setEnrolled] = useState<EnrollmentResult>();
  const { data: subscriptionStatus, isFetching:checkingPlan,isError:planError } = useQuery<any>({
    queryKey: ["customer-subscription-status", watchedCustomerId],
    queryFn: async () => {
      const r = await fetch(`/api/customers/${watchedCustomerId}/subscription/status`, { credentials: "include" });
      if (!r.ok) throw new Error("Unable to load subscription");
      return r.json();
    },
    enabled: !!watchedCustomerId && canWrite("memberships"),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: selectedCustomerOrders = [] } = useQuery<any[]>({
    queryKey: ["customer-orders-for-order", watchedCustomerId],
    queryFn: async () => {
      const response = await fetch(`/api/customers/${watchedCustomerId}/orders`, { credentials: "include" });
      if (!response.ok) throw new Error("Unable to load customer orders");
      return response.json();
    },
    enabled: !!watchedCustomerId,
  });
  const customerOutstanding = useMemo(() => selectedCustomerOrders.reduce((summary, order: any) => {
    if (order.status === "cancelled" || order.paymentStatus === "paid") return summary;
    const balance = Math.max(0, Number(order.balanceDue ?? order.remainingBalance ?? order.totalAmount ?? 0));
    if (balance > 0) { summary.count += 1; summary.amount += balance; }
    return summary;
  }, { count: 0, amount: 0 }), [selectedCustomerOrders]);
  const activeSub = !correctionOrder && canWrite("memberships") && subscriptionStatus?.status === "active" ? subscriptionStatus : null;
  const subscriptionLabel = (status: string) => status === "active" ? "Abonné" : t(`membership_status_${status}`);

  const selectedCustomer = customers?.find((c: any) => c.id === Number(watchedCustomerId));
  const customerDiscountPct = Number(selectedCustomer?.defaultDiscountPct || 0);
  const selectedCustomerCredit = Number((selectedCustomer as any)?.creditBalance ?? 0);

  const totalRegisteredGarments = useMemo(() => {
    return (watchedGarmentItems || []).reduce((sum, garment) => {
      if (!garment?.itemName?.trim()) return sum;
      return sum + Math.max(0, Number(garment.quantity) || 0);
    }, 0);
  }, [watchedGarmentItems]);

  const inventoryCount=totalRegisteredGarments;
  const lotCount=(watchedGarmentItems??[]).reduce((n,g)=>n+(g.lot&&g.itemName?.trim()?Number(g.quantity):0),0);
  const money=(value:string|number)=>formatExactMoney(value,symbol,i18n.language);
  const calculatePrice=useMemo(()=>(member: MemberTerms | null)=>{
    try{
      const items=(watchedItems??[]).flatMap(item=>{
        const service=activeServices.find(s=>s.id===Number(item.serviceId));
        if(!service)return [];
        const previous=correctionOrder?.items?.find((i:any)=>i.serviceId===service.id);
        const rule=correctionOrder?.intake?.lines.find((i:any)=>i.serviceId===service.id);
        const tariff=correctionOrder?{...service,price:previous?.priceAtOrder??service.price,
          minimumCharge:rule?rule.minimum:correctionOrder.intake?service.minimumCharge:null,expressAvailable:!!rule?.express,expressSurcharge:rule?.surcharge??null}:service;
        return [{service:tariff,quantity:normalizeDecimalInput(item.quantity||"0"),express:rule?.express??item.express}];
      });
      return priceIntake({items,garmentCount:inventoryCount,lotCount,member,rates:rates.data?.config??defaultTransport,
        pickup:logistics.pickup,delivery:logistics.delivery,discount:normalizeDecimalInput(watchedDiscount||"0"),
        discountPct:discountMode==="percentage"?Number(watchedDiscountPct||0):0});
    }catch{return null}
  },[watchedItems,activeServices,inventoryCount,lotCount,rates.data,logistics,watchedDiscount,watchedDiscountPct,discountMode,correctionOrder]);
  const price=useMemo(()=>calculatePrice(activeSub),[calculatePrice,activeSub]);
  const subtotal=price?.gross??"0";
  const discountAmount=price?.discount??"0";
  const total=addDecimals(price?.total??"0",correctionOrder?watchedPickupCost||"0":"0");
  const creditAmount=useCredit && canWrite("payments") && !correctionOrder?
    String(Math.floor(Math.max(0,Math.min(selectedCustomerCredit,Number(total)))*100+1e-7)/100):"0";
  const advance=String(watchedAdvancePayment||"0");
  const validAdvance=/^\d+(?:[.,]\d{1,6})?$/.test(advance);
  const remaining=addDecimals(total,"-"+creditAmount,validAdvance?"-"+advance:"0");
  const kgChoices=activeServices.filter(s=>s.unit==="kg"&&watchedItems?.some(i=>i.serviceId===s.id));
  const tripError=[logistics.pickup,logistics.delivery].some(v=>v&&(!tripSchema.safeParse(v).success || !v.day ||
    (v.mode==="zone"&&!rates.data?.config.zones.some(z=>z.name===v.zone))));
  const invalidItems=!watchedItems?.length || watchedItems.some((v,i)=>!v.serviceId||watchedItems.findIndex(r=>r.serviceId===v.serviceId)!==i||
    !activeServices.some(s=>s.id===v.serviceId) || !(Number(String(v.quantity).replace(",","."))>0) ||
    (activeServices.find(s=>s.id===v.serviceId)?.unit!=="kg"&&!Number.isInteger(Number(String(v.quantity).replace(",",".")))));
  const problem=!correctionOrder&&(checkingPlan||planError)?t(checkingPlan?"loading":"plan_failed"):
    invalidItems?t("invalid_items"):!price||tripError?t("invalid_tariff"):
    (!watchedForm.entryDate || (watchedForm.pickupDate && (watchedForm.pickupDate<watchedForm.entryDate ||
      watchedForm.pickupDate<(logistics.pickup?.day||""))))?t("invalid_dates"):
    activeSub?.remainingOrders===0?t("plan_limit"):null;
  const invalidPayment=!validAdvance||Number(remaining)<0||Number(discountAmount)<0||Number(discountAmount)>Number(price?.laundry??0);
  const changeCustomer=(id:number)=>{
    if(id===watchedCustomerId)return;
    setEnrolled(undefined);
    const pct=Number(customers?.find(c=>c.id===id)?.defaultDiscountPct||0);
    form.setValue("customerId",id);
    setDiscountMode(pct?"percentage":"fixed");
    form.setValue("discountPct",pct);form.setValue("discount","0");
    form.setValue("advancePayment","0");setUseCredit(false);
    if(watchedCustomerId)setLogistics({note:""});
  };
  function addService(service:Service){
    queryClient.setQueryData<Service[]>(["/api/services"],old=>[...(old??[]).filter(s=>s.id!==service.id),service]);
    setNewService(false);
    if(!service.active)return;
    const empty=watchedItems.findIndex(i=>!i.serviceId);
    if(empty>=0)form.setValue(`items.${empty}.serviceId`,service.id);
    else append({serviceId:service.id,quantity:"1"});
  }
  function onAddCustomerSubmit(data: z.infer<typeof insertCustomerSchema>) {
    createCustomer(data, {
      onSuccess: (newCustomer) => {
        changeCustomer(newCustomer.id);
        setShowAddCustomer(false);
        customerForm.reset();
      }
    });
  }

  async function onSubmit(data: CreateOrderFormValues) {
    if (wizardStep !== 3 || !submitExplicitlyRequested) return;
    setSubmitExplicitlyRequested(false);
    if(problem||invalidPayment||!price||finishing||closing.current)return;
    const formattedData = {
      ...data,
      pickupTime: data.pickupDate && !logistics.delivery ? data.pickupTime : undefined,
      intake:correctionOrder?undefined:{...logistics,subscriptionId:activeSub?.id,credit:creditAmount,expectedTotal:total,expectedPricing:priceSignature(price)},
      discount: discountAmount,
      discountPct: discountMode === "percentage" ? Number(data.discountPct || 0) : 0,
      customerId: Number(data.customerId),
      items: data.items.map(item => ({
        serviceId: Number(item.serviceId), express:!!item.express,
        quantity: normalizeDecimalInput(item.quantity)
      })),
      garmentItems: (data.garmentItems || []).filter(g => g.itemName.trim() !== "").map(g => ({
        itemName: g.itemName.trim(), lot:g.lot,
        quantity: Number(g.quantity),
        color: g.color?.trim() || null,
        textileReserve: g.textileReserve?.trim() || null,
      })),
      machineUsages: (data.machineUsages || []).filter(m => Number(m.machineId) > 0).map(m => ({
        machineId: Number(m.machineId),
        weightProcessed: String(m.weightProcessed || "0"),
        cycleDurationMinutes: Number(m.cycleDurationMinutes || 0),
      })),
    };

    if (correctionOrder) {
      if (correctionReason.trim().length < 5) return;
      setIsCorrecting(true);
      try {
        const response = await fetch(`/api/orders/${correctionOrder.id}/correct`, {
          method: "PATCH",
          credentials: "include",
          headers: { ...clientTimeZoneHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: formattedData.customerId,
            entryDate: correctionOrder.entryDate || formattedData.entryDate,
            entryDay: formattedData.entryDate !== entryDay(correctionOrder) ? formattedData.entryDate : undefined,
            pickupDate: formattedData.pickupDate === pickupDay(correctionOrder)
              ? correctionOrder.pickupDate : formattedData.pickupDate || null,
            pickupTime: formattedData.pickupTime || null,
            discount: formattedData.discount,
            discountPct: discountMode === "percentage" ? Number(formattedData.discountPct || 0) : 0,
            reason: correctionReason.trim(),
            items: formattedData.items,
            garments: formattedData.garmentItems,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.message || "Unable to correct order");
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", correctionOrder.id] });
        void invalidateFinancialQueries(queryClient);
        window.location.assign(`/orders/${correctionOrder.id}`);
      } catch (error) {
        toast({ title: t("order_correction_failed"), description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      } finally {
        setIsCorrecting(false);
      }
      return;
    }

    setFinishing(true);
    if (activeSub?.id) {
      try {
        const preview = await fetch("/api/subscriptions/calculate-coverage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ customerSubscriptionId: activeSub.id, customerId: formattedData.customerId, items: formattedData.items, garmentPieceCount: totalRegisteredGarments }),
        });
        const payload = await preview.json().catch(() => null);
        if (!preview.ok) throw new Error(payload?.message || "Unable to calculate subscription coverage");
      } catch (error) {
        setFinishing(false);
        const message=orderReceiptMessages(i18n.language);
        toast({ title: message.coverageTitle, description: error instanceof Error ? error.message : "Subscription coverage could not be calculated.", variant: "destructive" });
        return;
      }
    }

    createOrder(formattedData, {
      onError:()=>{
        setFinishing(false);
        void rates.refetch();
        void queryClient.invalidateQueries({queryKey:["/api/services"]});
        void queryClient.invalidateQueries({queryKey:["customer-subscription-status"]});
      },
      onSuccess: async (newOrder: any) => {
        closing.current=true;
        const subscriptionCoverage=activeSub?{coveredAmount:price.benefit,extraAmount:total,remainingAfter:{kg:price.remainingKg,pieces:price.remainingPieces,orders:price.remainingOrders}}:undefined;
        let orderDetails = {...newOrder,subscriptionCoverage};
        for (const key of ["/api/customers","subscription-dashboard","customer-subscription","customer-subscription-status","/api/customer-subscription-summaries","customer-orders-for-order"])
          void queryClient.invalidateQueries({queryKey:[key]});
        try {
          const res = await fetch(`/api/orders/${newOrder.id}`, { credentials: "include" });
          if (!res.ok) throw new Error("Order details unavailable");
          orderDetails = { ...(await res.json()), subscriptionCoverage };
          if (autoReceipt) {
            if (activeSub?.id) {
              const subscriberReceipt = await fetch(`/api/orders/${newOrder.id}/subscriber-receipt?format=a4`, { credentials: "include", headers:clientTimeZoneHeaders() });
              if (!subscriberReceipt.ok) throw new Error("Subscriber receipt could not be generated");
              const html = await subscriberReceipt.text();
              await downloadReceiptDocument(html, `subscriber-receipt-order-${orderDisplayId(orderDetails)}.html`, "html", { orderId: newOrder.id, kind: "subscriber" });
            } else {
              const receiptSettings = receiptSettingsForOrder(settings, i18n.language, orderDetails.siteId, currentSite, allSites, planSlug);
              await generateDepositReceipt(orderDetails, symbol, receiptSettings, "download");
            }
          }
        } catch {
          const message = orderReceiptMessages(i18n.language);
          toast({ title: message.receiptTitle, description: message.receiptDescription, variant: "destructive" });
        }
        await saveQueue.current;
        if(draftReadable.current)await fetch("/api/order-drafts/current", { method: "DELETE", credentials: "include" }).catch(() => undefined);
        setDraftId(null);
        setDraftState("idle");
        setWizardStep(1);
        onSuccess(orderDetails);
      }
    });
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="rounded-2xl border bg-card p-3 shadow-sm" data-testid="order-wizard-header">
        <ol className="grid grid-cols-3 gap-1" aria-label={t("new_order")}>
          {wizardSteps.map(step=><li key={step.id}>
            <button type="button" className={cn("flex w-full flex-col items-center justify-center gap-2 text-center text-xs font-semibold sm:flex-row sm:text-sm",step.id===wizardStep?"text-primary":"text-muted-foreground")}
              aria-current={step.id===wizardStep?"step":undefined} disabled={step.id>wizardStep||finishing} onClick={()=>{setShowAddCustomer(false);setWizardStep(step.id)}}>
              <span className={cn("grid size-8 place-items-center rounded-full",step.id===wizardStep?"bg-primary text-white ring-4 ring-primary/10":step.id<wizardStep?"bg-emerald-100 text-emerald-800":"bg-muted")}>{step.id<wizardStep?<Check size={16}/>:step.id}</span>
              {step.label}
            </button>
          </li>)}
        </ol>
      </div>
      {!loaded && draftState!=="error"?<p role="status">{t("loading")}</p>:<>
      {draftState==="error"&&<p role="alert" className="text-sm text-destructive">{t("save_failed","Sauvegarde impossible")}</p>}
      {correctionOrder&&<p className="text-sm text-amber-800">{t("correction_audit_notice")}</p>}
      {wizardStep === 1 && <div className="flex min-w-0 items-center justify-between gap-2 border-b pb-3 sm:pb-4" data-testid="order-wizard-customer-header">
        <h3 className="min-w-0 text-base font-semibold sm:text-lg">{t("order_details")}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canWrite("customers")}
          onClick={() => setShowAddCustomer(!showAddCustomer)}
        >
          <UserPlus className="h-4 w-4 shrink-0 sm:mr-2" aria-hidden="true" />
          <span className="hidden sm:inline">{showAddCustomer ? t("select_existing") : t("register_new_customer")}</span>
          <span className="sm:hidden">{showAddCustomer ? t("customers") : t("add_customer")}</span>
        </Button>
      </div>}

      {showAddCustomer ? (
        <Form {...customerForm}>
          <form onSubmit={customerForm.handleSubmit(onAddCustomerSubmit)} className="space-y-4 p-4 bg-muted/20 rounded-lg border">
            <h4 className="font-medium text-sm">{t("quick_register_customer")}</h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={customerForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">{t("name")}</FormLabel>
                    <FormControl><Input placeholder={t("customer_name_placeholder")} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={customerForm.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs">{t("phone")}</FormLabel>
                    <FormControl><Input type="tel" inputMode="tel" autoComplete="tel" placeholder="+1…" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={customerForm.control}
              name="address"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs">{t("address")}</FormLabel>
                  <FormControl><Input placeholder={t("street_address_placeholder")} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <CustomerReferrerField control={customerForm.control} customers={customers ?? []} />
            <Button type="submit" size="sm" className="w-full" disabled={isCustomerPending}>
              {isCustomerPending ? t("registering") : t("register_and_select")}
            </Button>
          </form>
        </Form>
      ) : (
        <Form {...form}>
          <form noValidate
            onSubmit={(event) => {
              if (wizardStep !== 3 || !submitExplicitlyRequested) {
                event.preventDefault();
                return;
              }
              void form.handleSubmit(onSubmit,errors=>{
                setSubmitExplicitlyRequested(false);
                if(errors.customerId||errors.entryDate)setWizardStep(1);
                else if(errors.items||errors.garmentItems||errors.pickupDate)setWizardStep(2);
                toast({title:t("invalid_order"),variant:"destructive"});
              })(event);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.target instanceof HTMLElement && event.target.tagName !== "TEXTAREA") {
                event.preventDefault();
              }
            }}
            className="space-y-4 lg:space-y-2"
          >
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)] lg:items-start lg:gap-4">
              <div className="min-w-0 space-y-4">
            <div className={cn("grid min-w-0 grid-cols-1 gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-[1fr_auto]", wizardStep !== 1 && "hidden")} data-testid="order-wizard-step-client">
              <FormField
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>{t("customers")}</FormLabel>
                    <Popover open={customerSearchOpen} onOpenChange={setCustomerSearchOpen}>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button
                            variant="outline"
                            role="combobox"
                            className={cn(
                              "w-full justify-between font-normal",
                              !field.value && "text-muted-foreground"
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate">{field.value ? customers?.find((c) => c.id === field.value)?.name : t("select_customer")}</span>
                              {field.value && subscriptionStatus && <Badge variant={subscriptionStatus.status === "active" ? "default" : "secondary"} className="shrink-0">{subscriptionLabel(subscriptionStatus.status)}</Badge>}
                            </span>
                            <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      {customerSearchOpen && wizardStep === 1 && <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
                        <Command>
                          <CommandInput placeholder={t("search_customers")} />
                          <CommandList>
                            <CommandEmpty>{t("no_customer_found")}</CommandEmpty>
                            <CommandGroup>
                              {customers?.map((customer) => (
                                <CommandItem
                                  key={customer.id}
                                  value={customer.name+" "+customer.phone+" "+customer.id}
                                  onSelect={() => {
                                    changeCustomer(customer.id);
                                    setCustomerSearchOpen(false);
                                  }}
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4",
                                      customer.id === field.value ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                  <span className="min-w-0 flex-1 truncate">{customer.name} ({customer.phone})</span>
                                  {subscriptionSummaries[String(customer.id)] && <Badge variant={subscriptionSummaries[String(customer.id)].status === "active" ? "default" : "secondary"} className="ml-2 shrink-0">{subscriptionLabel(subscriptionSummaries[String(customer.id)].status)}</Badge>}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>}
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid min-w-0 gap-2">
                <FormField
                  control={form.control}
                  name="entryDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("date_of_entry")}</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>
            {wizardStep === 1 && selectedCustomerCredit > 0 && (
              <div
                className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-100 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                role="status"
                aria-live="polite"
                data-testid="new-order-customer-credit-alert"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold">{t("customer_has_credit", { amount: `${symbol}${selectedCustomerCredit.toFixed(2)}` })}</p>
                    <p className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-300">{t("customer_credit_payment_prompt")}</p>
                  </div>
                </div>
              </div>
            )}
            {wizardStep === 1 && customerOutstanding.count > 0 && <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950" role="alert" data-testid="customer-outstanding-alert"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" /><div><p className="text-sm font-semibold">{t("customer_has_outstanding", "Ce client a {{count}} facture(s) en attente", { count: customerOutstanding.count })}</p><p className="text-xs">{t("customer_outstanding_amount", "Solde total restant : {{amount}}", { amount: `${customerOutstanding.amount.toLocaleString(i18n.language)} ${symbol}` })}</p><Link href={`/payments?view=register&customerId=${watchedCustomerId}`} className="mt-1 inline-block text-xs font-semibold underline">{t("view_outstanding", "Voir les impayés")}</Link></div></div>}
            {wizardStep === 1 && !correctionOrder && selectedCustomer && canEnroll && !checkingPlan && !planError && !activeSub &&
              <section className="space-y-3 rounded-xl border bg-card p-4" data-testid="order-subscribe">
                <p className="flex items-center gap-2 text-sm font-semibold"><Star size={17} className="text-primary"/>{t("member_none")}</p>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <Button type="button" onClick={()=>setEnrolling(true)}>
                    <Plus size={16}/>{t(subscriptionStatus && ["pending","suspended","expired"].includes(subscriptionStatus.status) ? "view_membership" : "member_subscribe")}
                  </Button>
                  <Button type="button" variant="outline" onClick={goToNextStep}>{t("member_continue")}</Button>
                </div>
              </section>}
            {wizardStep === 1 && planError && <Button type="button" variant="outline"
              onClick={()=>queryClient.invalidateQueries({queryKey:["customer-subscription-status",watchedCustomerId]})}>
              {t("plan_failed")} · {t("retry")}</Button>}
            {enrolled && enrolled.customerId === Number(watchedCustomerId) && <section className="rounded-xl border bg-card p-3 text-sm" data-testid="membership-payment-summary">
              <strong>{enrolled.name} · {t(enrolled.status === "active" ? "member_applied" : "member_pending_recorded")}</strong>
              <div className="mt-2 flex flex-wrap justify-between gap-1">{t("amount_paid")} <b>{money(enrolled.paid)}</b></div>
              <div className="flex flex-wrap justify-between gap-1">{t("member_balance")} <b>{money(enrolled.balance)}</b></div>
            </section>}
            {wizardStep === 1 && subscriptionStatus && <div role="status" data-testid="selected-customer-subscription-status" className={cn("rounded-xl border p-3 sm:p-4", subscriptionStatus.status === "active" ? "border-blue-200 bg-blue-50 dark:bg-blue-950/20" : "border-amber-300 bg-amber-50 dark:bg-amber-950/20")}><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", subscriptionStatus.status === "active" ? "bg-primary" : "bg-amber-600")}><Star className="h-3.5 w-3.5 text-white" aria-hidden="true" /></span><span className="truncate text-sm font-semibold">Abonné · {subscriptionStatus.planName}</span><Badge variant={subscriptionStatus.status === "active" ? "default" : "secondary"}>{subscriptionLabel(subscriptionStatus.status)}</Badge><span className="shrink-0 text-xs text-muted-foreground">#{subscriptionStatus.membershipNumber}</span></div><span className="text-xs text-muted-foreground">{t("expires")} {subscriptionStatus.expiryDate}</span></div>{subscriptionStatus.status !== "active" && <p className="mb-3 text-sm font-medium text-amber-800 dark:text-amber-200">Cet abonnement ne peut pas couvrir la commande tant que son statut est {subscriptionLabel(subscriptionStatus.status).toLowerCase()}.</p>}<div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-3">{subscriptionStatus.remainingKg != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingKg} kg</p><p className="text-muted-foreground">{t("remaining_balance")}</p></div>}{subscriptionStatus.remainingPieces != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingPieces}</p><p className="text-muted-foreground">Pièces</p></div>}{subscriptionStatus.remainingOrders != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingOrders}</p><p className="text-muted-foreground">Commandes</p></div>}</div></div>}

              <div className={cn("min-w-0 space-y-4 lg:space-y-2", wizardStep !== 2 && "hidden")} data-testid="order-form-primary-column">
                <div className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">{t("step_services")}</h3>
                    <div className="flex flex-wrap gap-1">
                      {canAccess("services")&&canWrite("services")&&!correctionOrder&&<Button type="button" variant="ghost" size="sm" className="text-primary" onClick={()=>setNewService(true)}>{t("add_service")}</Button>}
                      <Button type="button" variant="outline" size="sm" onClick={()=>append({serviceId:0,quantity:"1"})}><Plus size={16}/>{t("add_line")}</Button>
                    </div>
                  </div>

              {fields.map((field, index) => {
                const selectedService = services?.find(s => s.id === watchedItems[index]?.serviceId);
                const priced=price?.lines.find(l=>l.serviceId===selectedService?.id);
                const itemPrice=priced?.total??"0";
                const coveredByPlan = priced ? Number(priced.covered) > 0 : activeSub?.serviceIds?.includes(selectedService?.id ?? 0);
                const isWeightService = String(selectedService?.unit || "").toLowerCase() === "kg";

                return (
                  <div key={field.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_6.7rem_2.25rem] items-end gap-2 rounded-lg border border-border/50 bg-muted/20 p-2 sm:grid-cols-[minmax(0,1fr)_7rem_2.25rem] sm:gap-3 sm:p-3 lg:p-2">
                    <FormField
                      control={form.control}
                      name={`items.${index}.serviceId`}
                      render={({ field }) => (
                        <FormItem className="min-w-0">
                          <FormLabel className="text-xs">{t("service")}</FormLabel>
                          <ServiceCombobox
                            services={activeServices}
                            value={Number(field.value) || 0}
                            onChange={id=>{
                              if(watchedGarmentItems?.some(g=>g.lot===field.value)){toast({title:t("lot_attached")});return}
                              field.onChange(id);form.setValue(`items.${index}.express`,false);
                            }}
                            symbol={symbol}
                          />
                          {activeSub && Number(field.value) > 0 && <p className={cn("mt-1 text-xs font-medium", coveredByPlan ? "text-emerald-700" : "text-amber-700")}>{coveredByPlan ? t("member_item_covered", "Couvert par le forfait") : t("member_item_extra", "Non couvert par le forfait")}</p>}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`items.${index}.quantity`}
                      render={({ field }) => (
                        <FormItem className="min-w-0">
                          <FormLabel className="text-xs">{isWeightService?"kg":t("qty")}</FormLabel>
                          <div className="flex items-center gap-0.5">
                            {!isWeightService&&<button type="button" aria-label="−" className="rounded border p-1 text-primary" onClick={()=>field.onChange(String(Math.max(1,Number(field.value)-1)))}><Minus size={13}/></button>}
                          <FormControl>
                            <Input
                              type="text"
                              inputMode={isWeightService ? "decimal" : "numeric"}
                              className="h-9 min-w-0 px-1 text-center"
                              {...field}
                              value={String(field.value ?? "")}
                              onChange={(event) => {
                                const value = event.target.value.replace(",", ".");
                                if (value === "" || /^\d*(?:\.\d{0,6})?$/.test(value)) field.onChange(value);
                              }}
                              onBlur={(event) => {
                                field.onBlur();
                                try {
                                  const normalized = normalizeDecimalInput(event.target.value || "0");
                                  if (!isWeightService && !isIntegerDecimal(normalized)) {
                                    form.setError(`items.${index}.quantity`, { message: t("whole_quantity_required", "Une quantité entière est requise pour un service à la pièce.") });
                                    return;
                                  }
                                  form.clearErrors(`items.${index}.quantity`);
                                  field.onChange(normalized);
                                } catch {
                                  form.setError(`items.${index}.quantity`, { message: t("invalid_quantity", "Quantité invalide") });
                                }
                              }}
                            />
                          </FormControl>
                            {!isWeightService&&<button type="button" aria-label="+" className="rounded border p-1 text-primary" onClick={()=>field.onChange(String(Number(field.value)+1))}><Plus size={13}/></button>}
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="col-span-full row-start-2 flex flex-wrap items-center gap-2 text-xs">
                      {selectedService&&<><span className="text-muted-foreground">{money(selectedService.price)} / {isWeightService?"kg":t("unit_piece")}</span>
                      {priced?.minimumApplied&&<Badge variant="outline">{t("minimum_charge")} {money(priced.base)}</Badge>}
                      {selectedService.expressAvailable&&!correctionOrder&&<button type="button" aria-pressed={!!watchedItems[index]?.express}
                        className="flex items-center gap-1 rounded-lg border px-2 py-1 aria-pressed:border-orange-400 aria-pressed:bg-orange-100 aria-pressed:text-orange-800"
                        onClick={()=>form.setValue(`items.${index}.express`,!watchedItems[index]?.express)}><Zap size={13}/>{t("express")} {activeSub?.benefits.expressIncluded?t("plan_included"):"+"+Number(selectedService.expressSurcharge)+"%"}</button>}
                      <b className="ml-auto">{money(itemPrice)}</b>
                      {isWeightService&&!correctionOrder&&<Button type="button" size="sm" variant="ghost" className="w-full justify-start bg-primary/5 text-primary"
                        onClick={()=>appendGarment({itemName:"",quantity:1,color:"",textileReserve:"",lot:selectedService.id})}>
                        <Plus size={14}/>{t("lot_inventory")} · {watchedGarmentItems?.filter(g=>g.lot===selectedService.id).reduce((n,g)=>n+Number(g.quantity),0)||0}
                      </Button>}
                      {activeSub && priced && <span className={cn("flex w-full flex-wrap justify-between gap-1 rounded-md p-2", coveredByPlan ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>
                        {coveredByPlan && <span>{t("covered_by_subscription")} · {priced.covered} {isWeightService ? "kg" : t("pieces")}</span>}
                        {(!coveredByPlan || Number(priced.due) > 0) && <span>{t("extra_charges")} · {money(priced.due)}</span>}
                      </span>}
                      </>}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1||watchedGarmentItems?.some(g=>g.lot===selectedService?.id&&g.lot!=null)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}
            </div>

                <div className="overflow-hidden rounded-xl border bg-background" data-testid="garment-inventory-section">
              <div className="flex flex-col gap-3 border-b bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Shirt className="h-4 w-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold">{t('garment_inventory', 'Garment Inventory')}</h3>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{t('garment_inventory_hint', 'Track individual garment items for this order (not billed separately)')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="rounded-md border bg-background px-3 py-1.5 text-xs font-semibold text-muted-foreground" aria-live="polite" data-testid="text-total-registered-garments">
                    {t('garments_count', { count: totalRegisteredGarments })}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => appendGarment({ itemName: "", quantity: 1, color: "", textileReserve: "" })}>
                    <Plus className="w-3 h-3 mr-1" /> {t('add_garment', 'Add Garment')}
                  </Button>
                </div>
              </div>

              <div className="hidden grid-cols-[minmax(0,1fr)_5rem_minmax(9rem,0.65fr)_2.5rem] gap-3 border-b bg-muted/10 px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
                <span>{t('item_name', 'Garment')}</span>
                <span>{t('qty', 'Qty')}</span>
                <span>{t('garment_color', 'Colour')}</span>
                <span className="sr-only">{t('actions', 'Actions')}</span>
              </div>

              {garmentFields.map((field, index) => (
                <div key={field.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem_2.5rem] items-end gap-2 border-b p-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_5rem_minmax(9rem,0.65fr)_2.5rem] md:items-start md:gap-3">
                  {field.lot!=null&&<div className="col-span-full text-xs font-semibold text-primary">{kgChoices.find(s=>s.id===field.lot)?.name} · {t("lot_inventory")}</div>}
                  <FormField
                    control={form.control}
                    name={`garmentItems.${index}.itemName`}
                    render={({ field }) => (
                      <FormItem className="min-w-0">
                        <FormLabel className="text-xs md:sr-only">{t('item_name', 'Item Name')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('garment_placeholder', 'e.g. Shirt, Trousers, Dress')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField control={form.control} name={`garmentItems.${index}.textileReserve`} render={({ field }) => <FormItem className="order-last col-span-3 min-w-0 md:col-span-4"><FormLabel className="text-xs">{t("textile_reserve", "Réserve textile (facultative)")}</FormLabel><FormControl><Input placeholder={t("textile_reserve_placeholder", "Fragilité, tache ou risque constaté…")} {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>} />
                  <FormField
                    control={form.control}
                    name={`garmentItems.${index}.color`}
                    render={({ field }) => {
                      return <FormItem className="order-last col-span-3 min-w-0 md:order-none md:col-span-1">
                        <FormLabel className="text-xs md:sr-only">{t("garment_color")}</FormLabel>
                        <GarmentColorPicker compact value={field.value} onChange={field.onChange} testId={`palette-garment-color-${index}`} />
                        <FormMessage />
                      </FormItem>;
                    }}
                  />
                  <FormField
                    control={form.control}
                    name={`garmentItems.${index}.quantity`}
                    render={({ field }) => (
                      <FormItem className="min-w-0">
                        <FormLabel className="text-xs md:sr-only">{t('qty', 'Qty')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="1"
                            {...field}
                            onChange={e => field.onChange(Number(e.target.value))}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => removeGarment(index)}
                    data-testid={`button-remove-garment-${index}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
                </div>
              </div>

              {wizardStep===2&&<>
                {!correctionOrder&&<TransportFields value={logistics} rates={rates.data?.config??defaultTransport}
                  benefits={activeSub?.benefits} address={selectedCustomer?.address??""} day={watchedForm.pickupDate??""} entry={watchedForm.entryDate??""}
                  change={v=>{setLogistics(v);if(v.delivery){form.setValue("pickupDate",v.delivery.day);form.setValue("pickupTime","")}}}/>}
                {rates.isError&&<p role="alert" className="text-sm text-amber-700">{t("rates_error")}</p>}
                {!logistics.delivery&&<section data-testid="order-wizard-step-delivery" className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
                <FormField control={form.control} name="pickupDate" render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pickup_date")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        {...field}
                        value={field.value ?? ""}
                        // Capture date input immediately, including browsers that defer change until blur.
                        onInput={(event) => {
                          field.onChange(event.currentTarget.value);
                          if (!event.currentTarget.value) form.setValue("pickupTime", "");
                        }}
                        data-testid="input-order-pickup-date"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                {(!correctionOrder || (correctionOrder.intake && !correctionOrder.intake.trips.some((trip:any)=>trip.kind==="delivery"))) &&
                  <FormField control={form.control} name="pickupTime" render={({field})=>(
                    <FormItem className="min-w-0">
                      <FormLabel>{label("Heure de retrait (facultative)","Pickup time (optional)","Hora de retirada (opcional)")}</FormLabel>
                      <div className="flex gap-2">
                        <FormControl><Input type="time" step={60} {...field} value={field.value || ""}
                          disabled={!watchedForm.pickupDate} data-testid="input-order-pickup-time" /></FormControl>
                        {field.value && <Button type="button" variant="outline" onClick={()=>field.onChange("")}>
                          {label("Effacer","Clear","Limpar")}</Button>}
                      </div>
                      <FormMessage/>
                    </FormItem>
                  )}/>}
                </section>}
              </>}
              {wizardStep===3&&<section className="space-y-3 rounded-2xl border bg-card p-4" data-testid="order-wizard-review">
                <div className="flex items-center justify-between"><h3 className="font-semibold">{t("review_order")}</h3>
                  <Button size="sm" type="button" variant="ghost" className="text-primary" onClick={()=>setWizardStep(2)}>{t("edit")}</Button>
                </div>
                {price?.lines.map((line,i)=><div key={i} className="flex justify-between gap-2 text-sm">
                  <span>{line.quantity}{line.unit==="kg"?" kg · ":" × "}{line.name}
                    <small className="block text-muted-foreground">{money(line.price)} / {line.unit==="kg"?"kg":t("unit_piece")} {line.minimumApplied&&t("minimum_charge")} {line.express&&" · "+t("express")+" +"+money(line.fee)}</small>
                  </span><b>{money(line.total)}</b>
                </div>)}
                {(watchedGarmentItems || []).filter((garment: any) => garment.itemName?.trim()).length > 0 && <div className="space-y-1 border-t border-violet-200 pt-2"><p className="text-xs font-semibold">{t("garment_inventory")}</p>{(watchedGarmentItems || []).filter((garment: any) => garment.itemName?.trim()).map((garment: any, index: number) => <p key={index} className="text-xs text-muted-foreground">{garment.quantity} × {garment.itemName}{garment.color ? ` · ${garment.color}` : ""}{garment.textileReserve ? ` · ${garment.textileReserve}` : ""}</p>)}</div>}
                <p className="text-sm">{logistics.note}</p>
                <p className="text-sm">{t(logistics.delivery?"trip_delivery":"pickup_date")} · {formatPickup({pickupDate:watchedForm.pickupDate,intake:{pickupTime:logistics.delivery?undefined:watchedForm.pickupTime}})}</p>
              </section>}
              {wizardStep===3&&<div className="space-y-3 rounded-2xl border bg-card p-4">
               <h3 className="font-semibold">{t("payment")}</h3>
              {wizardStep === 3 && <div className="grid grid-cols-1 gap-4">
                <div className="space-y-2">
                  <fieldset className="space-y-1.5">
                    <legend className="text-xs font-medium text-muted-foreground">{t("discount_type")}</legend>
                    <div className="grid grid-cols-2 rounded-lg border bg-muted/60 p-1" role="group" aria-label={t("discount_type")}>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className={`min-h-9 rounded-md px-3 text-xs font-medium transition-colors ${
                          discountMode === "fixed"
                            ? "bg-background text-foreground shadow-sm hover:bg-background"
                            : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                        }`}
                        aria-pressed={discountMode === "fixed"}
                        onClick={() => {
                          form.setValue("discount", discountAmount);
                          form.setValue("discountPct", 0);
                          setDiscountMode("fixed");
                        }}
                        data-testid="button-discount-fixed"
                      >
                        {t("fixed_amount")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className={`min-h-9 rounded-md px-3 text-xs font-medium transition-colors ${
                          discountMode === "percentage"
                            ? "bg-background text-foreground shadow-sm hover:bg-background"
                            : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                        }`}
                        aria-pressed={discountMode === "percentage"}
                        onClick={() => {
                          form.setValue("discountPct", 0);
                          setDiscountMode("percentage");
                        }}
                        data-testid="button-discount-percentage"
                      >
                        {t("percentage")}
                      </Button>
                    </div>
                  </fieldset>
                  {discountMode === "fixed" ? (
                    <FormField
                      control={form.control}
                      name="discount"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-muted-foreground">{t("discount")} ({symbol})</FormLabel>
                          <FormControl>
                            <Input type="text" inputMode="decimal" className="h-8 text-right font-mono" {...field} value={String(field.value ?? "")} onChange={(event) => field.onChange(event.target.value.replace(",", "."))} data-testid="input-discount" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : (
                    <FormField
                      control={form.control}
                      name="discountPct"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-muted-foreground">{t("discount")} (%)</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              className="h-8 text-right font-mono"
                              name={field.name}
                              ref={field.ref}
                              onBlur={field.onBlur}
                              value={watchedDiscountPct ?? ""}
                              onFocus={(e) => e.target.select()}
                              onChange={(event) => {
                                const percentage = event.currentTarget.value;
                                field.onChange(percentage);
                              }}
                              data-testid="input-discount-percentage"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                  {customerDiscountPct > 0 && (
                    <p className="text-xs text-primary">{t("customer_default_discount", { percentage: customerDiscountPct })}</p>
                  )}
                </div>
              </div>}
              {!correctionOrder && canWrite("payments") && wizardStep === 3 && <div className="rounded-lg bg-muted/40 p-3 space-y-2">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">{t("advance_payment")} — {t("enter_advance")}</p>
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="advancePayment"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">{t("advance_payment")} ({symbol})</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" min="0" placeholder="0.00" className="h-8 text-right font-mono" {...field} data-testid="input-advance-payment" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="advancePaymentMethod"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">{t("advance_payment_method")}</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="h-8" data-testid="select-advance-method">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="Cash">{t("pay_cash")}</SelectItem>
                            <SelectItem value="Mobile Money">Mobile Money</SelectItem>
                            <SelectItem value="Card">{t("pay_card")}</SelectItem>
                            <SelectItem value="Bank Transfer">{t("pay_transfer")}</SelectItem>
                            <SelectItem value="Other">{t("pay_other")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                {selectedCustomerCredit>0&&<label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={useCredit} onChange={e=>setUseCredit(e.target.checked)}/>{t("use_credit")} ({money(selectedCustomerCredit)})
                </label>}
              </div>}
              </div>}
              {correctionOrder && wizardStep === 3 && <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="correction-reason-section">
                <FormLabel htmlFor="order-correction-reason">{t("correction_reason")}</FormLabel>
                <Textarea id="order-correction-reason" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} minLength={5} required />
                <p className="text-xs text-muted-foreground">{t("correction_audit_notice")}</p>
              </div>}
              </div>
              <aside data-testid="order-form-summary-column" className="min-w-0 space-y-4 rounded-2xl border bg-card p-4 text-sm shadow-sm lg:sticky lg:top-16">
                <h3 className="flex items-center justify-between text-base font-semibold">{t("order_recap")}<ClipboardList className="text-primary" size={19}/></h3>
                <button type="button" className="flex w-full items-center gap-3 border-y py-3 text-left font-semibold" onClick={()=>setWizardStep(1)}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">{selectedCustomer?.name.slice(0,2).toUpperCase()||"?"}</span>
                  <span className="min-w-0 break-words">{selectedCustomer?.name||t("select_customer")}<small className="block text-muted-foreground">{selectedCustomer?.phone}</small></span>
                </button>
                {wizardStep!==3&&price?.lines.map((line,i)=><div key={i} className="flex justify-between gap-2 text-xs">
                  <span>{line.quantity}{line.unit==="kg"?" kg · ":" × "}{line.name}</span><strong>{money(line.total)}</strong></div>)}
                {!!inventoryCount&&<div className="rounded-lg bg-primary/5 p-2 text-xs font-medium text-primary">{t("garment_inventory")} · {inventoryCount} · {t("inventory_free")}</div>}
                <div className="space-y-2">
                  <div className="flex justify-between"><span>{t("subtotal")}</span><b>{money(subtotal)}</b></div>
                  {activeSub&&price&&<div className="rounded-xl bg-emerald-50 p-3 text-emerald-800">
                    <div className="flex justify-between gap-2"><b>{activeSub.planName}</b><b>{money(-Number(price.benefit))}</b></div>
                    <span className="text-xs">{t("plan_after")} · {[price.remainingKg!=null?price.remainingKg+" kg":"",price.remainingPieces!=null?price.remainingPieces+" "+t("pieces"):"",price.remainingOrders!=null?price.remainingOrders+" "+t("orders"):""].filter(Boolean).join(" · ")}</span>
                  </div>}
                  {Number(discountAmount)>0&&<div className="flex justify-between"><span>{t("discount")}</span><b>− {formatExactMoney(discountAmount, symbol, i18n.language)}</b></div>}
                  {price?.trips.map(trip=><div className="flex items-center justify-between gap-2" key={trip.kind}>
                    <span><Truck className="mr-1 inline text-primary" size={15}/>{t("trip_"+trip.kind)}
                    <small className="block text-muted-foreground">{trip.day} · {trip.mode==="zone"?trip.zone:t("manual_rate")}</small></span><b>{trip.included?t("plan_included"):money(trip.amount)}</b>
                  </div>)}
                  {correctionOrder&&Number(watchedPickupCost)>0&&<div className="flex justify-between">{t("pickup_cost")}<b>{money(watchedPickupCost!)}</b></div>}
                  <div className="flex justify-between gap-2 border-t pt-3 text-lg font-bold">{t("total")}<span>{price?money(total):"—"}</span></div>
                  {Number(creditAmount)>0&&<div className="flex justify-between">{t("use_credit")}<b>− {money(creditAmount)}</b></div>}
                  {Number(advance)>0&&<div className="flex justify-between">{t("advance_payment")}<b>− {money(advance)}</b></div>}
                  {wizardStep===3&&<div className="flex justify-between gap-2 rounded-xl bg-orange-50 p-3 font-semibold text-orange-800">{t("remaining_balance")}<b>{invalidPayment?"—":money(remaining)}</b></div>}
                </div>
                {wizardStep===3&&!correctionOrder&&<label className="flex items-center gap-2"><input type="checkbox" checked={autoReceipt} onChange={e=>setAutoReceipt(e.target.checked)}/>{t("auto_receipt")}</label>}
                {wizardStep>1&&problem&&<p className="text-sm text-destructive" role="alert">{problem}</p>}
                {wizardStep===3&&invalidPayment&&<p className="text-sm text-destructive" role="alert">{t("invalid_payment")}</p>}
                {draftId&&!correctionOrder&&<div className="flex gap-2 text-xs text-muted-foreground"><Save size={14}/>{t(draftState==="saving"?"saving":draftState==="error"?"save_failed":"daily_report_status_draft")}</div>}
            <div className="flex gap-2 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] pt-3">
              {wizardStep > 1 && <Button type="button" variant="outline" size="lg" className="px-2 sm:px-4" disabled={finishing} onClick={()=>setWizardStep(step=>Math.max(1,step-1))}><ChevronLeft className="mr-2 h-4 w-4" />{t("back", "Retour")}</Button>}
              {wizardStep < 3 ? <Button type="button" className="flex-1" size="lg" disabled={wizardStep===2&&!!problem} onClick={goToNextStep}>{t("next", "Suivant")}</Button> : <Button type="submit" className="min-w-0 flex-1 px-2 text-xs sm:text-sm" size="lg" onClick={() => setSubmitExplicitlyRequested(true)} disabled={!!problem||invalidPayment||finishing||isOrderPending || isCorrecting || (!!correctionOrder && correctionReason.trim().length < 5)}>{isOrderPending || isCorrecting ? t("saving") : correctionOrder ? t("save_correction") : t("create_new_order")}</Button>}
            </div>
              </aside>
            </div>
          </form>
        </Form>
      )}
      {enrolling && selectedCustomer && !correctionOrder && <MembershipEnrollment key={selectedCustomer.id}
        customer={selectedCustomer}
        preview={member => {
          if (invalidItems || tripError) return null;
          const estimate = calculatePrice(member);
          return estimate && Number(estimate.discount) <= Number(estimate.laundry) ? estimate.total : null;
        }}
        onClose={()=>{setEnrolling(false); setEnrolled(undefined);}}
        onSaved={result=>{
          setEnrolling(false);
          setEnrolled(result);
          if (result.status === "active") void goToNextStep();
        }}
      />}
      <Dialog open={newService} onOpenChange={setNewService}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("add_new_service")}</DialogTitle></DialogHeader>
          <ServiceForm categories={Array.from(new Set((services??[]).map(s=>s.category?.trim()).filter(Boolean)))} onSuccess={addService}/>
        </DialogContent>
      </Dialog>
      </>}
    </div>
  );
}

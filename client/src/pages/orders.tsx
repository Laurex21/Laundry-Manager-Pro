import { isOverdue, isUnpaid } from "@/lib/owner-overview";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { CustomerReferrerField } from "@/components/customer-referrer-field";
import { OrderIdentity } from "@/components/order-identity";
import { historicalSite, accessCopy } from "@/lib/access-feedback";
import { orderReceiptMessages } from "@/lib/order-receipt-messages";
import { downloadReceiptDocument } from "@/lib/receipt-export";
import { useState, useMemo, useEffect } from "react";
import { useOrders, useCreateOrder, useUpdateOrderStatus } from "@/hooks/use-orders";
import { useCustomers, useCreateCustomer } from "@/hooks/use-customers";
import { useServices } from "@/hooks/use-services";
import { useAuth } from "@/hooks/use-auth";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { localizedZodResolver as zodResolver } from "@/lib/validation";
import { createOrderWithItemsSchema } from "@shared/routes";
import { insertCustomerSchema, type Service } from "@shared/schema";
import { PRODUCTION_STAGE_KEYS, normalizeProductionStatus } from "@shared/production-workflow";
import { z } from "zod";
import { Link, useSearch } from "wouter";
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
  CalendarDays,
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
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { useToast } from "@/hooks/use-toast";
import { GarmentColorPicker } from "@/components/garment-color-picker";
import { Textarea } from "@/components/ui/textarea";
import { queryClient } from "@/lib/queryClient";
import {
  addDecimals,
  compareDecimals,
  formatExactDecimal,
  formatExactMoney,
  isIntegerDecimal,
  multiplyDecimal,
  normalizeDecimalInput,
} from "@shared/exact-decimal";

type CreateOrderFormValues = z.infer<typeof createOrderWithItemsSchema>;
type CreateOrderFormInput = z.input<typeof createOrderWithItemsSchema>;

const ACTIVE_STATUSES = new Set(["pending", "received", "sorting", "washing", "drying", "ironing", "packaging", "stain_treatment"]);
const PIPELINE_STATUSES = new Set(["received", "washing", "ready", "delivered"]);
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
type OrderStatusFilter = "late" | "all" | "active" | "ready" | "unpaid" | "received" | "washing" | "delivered";
type OrderPeriodFilter = "all" | "today" | "week" | "month";

function dashboardOrderFilters(): { status: OrderStatusFilter; period: OrderPeriodFilter; discounted: boolean } {
  const params = new URLSearchParams(window.location.search);
  const statusParam = params.get("status") || "all";
  const periodParam = params.get("period") || "all";
  const status: OrderStatusFilter =
    statusParam === "active" || statusParam === "late" || statusParam === "unpaid" || PIPELINE_STATUSES.has(statusParam)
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

function normalizeWhatsAppPhone(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("237")) return digits;
  if (digits.startsWith("6")) return `237${digits}`;
  return digits;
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
  const displayId = orderDisplayId(order);
  const total = Number(order.totalAmount) || 0;
  const paid = paidAmount ?? (order.payments || []).reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0);
  const balance = Math.max(0, total - paid);

  if (language.startsWith("fr")) {
    return [
      `Bonjour ${firstName},`,
      "",
      `Votre commande ${businessName} #${displayId} a bien été enregistrée.`,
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
  const { data: orders, isLoading } = useOrders();
  const { currentSite, allSites, switchSite, isOwner, planSlug, canWrite } = useAuth() as any;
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
    setStatusFilter(initialDashboardFilters.status);
    setPeriodFilter(initialDashboardFilters.period);
    setDiscountedOnly(initialDashboardFilters.discounted);
    setSearch("");
  }, [initialDashboardFilters]);
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const { openWhatsApp } = useWhatsAppLauncher();
  const symbol = getSymbol();
  const formatListMoney = (value: unknown) => `${Number(value || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 })} ${symbol}`;
  const { data: settings } = useSettingsQuery<any>({ queryKey: ["/api/settings", planSlug] });
  const [createdOrder, setCreatedOrder] = useState<any | null>(null);
  const { toast } = useToast();
  const [notifyingCustomer, setNotifyingCustomer] = useState(false);
  const correctionOrderId = Number(new URLSearchParams(window.location.search).get("correct"));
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

  const createdOrderWhatsAppPhone = normalizeWhatsAppPhone(createdOrder?.customer?.phone);

  async function handleCreatedOrderWhatsApp() {
    if (!createdOrder || !createdOrderWhatsAppPhone) return;

    if (notifyingCustomer) return;
    setNotifyingCustomer(true);
    try {
      const receiptSettings = receiptSettingsForOrder(settings, i18n.language, createdOrder.siteId, currentSite, allSites, planSlug);
      await generateDepositReceipt(createdOrder, symbol, receiptSettings, "download");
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

  const summary = useMemo(() => {
    if (!orders) return { total: 0, active: 0, ready: 0, unpaid: 0 };
    return {
      total: orders.length,
      active: orders.filter((o: any) => ACTIVE_STATUSES.has(o.status)).length,
      ready: orders.filter((o: any) => o.status === "ready").length,
      unpaid: orders.filter(isUnpaid).length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (!orders) return [];
    let result = orders;
    if (search) {
      const q = search.toLowerCase();
      result = result.filter((o: any) =>
        o.id.toString().includes(q) ||
        String(orderDisplayLabel(o)).toLowerCase().includes(q) ||
        (o.customer?.name || "").toLowerCase().includes(q)
      );
    }
    if (statusFilter === "active") result = result.filter((o: any) => ACTIVE_STATUSES.has(o.status));
    if (statusFilter === "ready") result = result.filter((o: any) => o.status === "ready");
    if (statusFilter === "unpaid") result = result.filter(isUnpaid);
    if (statusFilter === "late") result = result.filter(o => isOverdue(o, dueDay, dayStart));
    if (PIPELINE_STATUSES.has(statusFilter) && statusFilter !== "ready") {
      result = result.filter((o: any) => o.status === statusFilter);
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
        return o.status !== "cancelled" && entryDate >= start && entryDate <= now;
      });
    }
    return result;
  }, [orders, search, statusFilter, periodFilter, discountedOnly, dueDay, dayStart]);

  const chips: { key: OrderStatusFilter; labelKey: string; count: number; color: string }[] = [
    { key: "all",    labelKey: "all",           count: summary.total,  color: "bg-muted text-foreground" },
    { key: "active", labelKey: "orders_active", count: summary.active, color: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300" },
    { key: "ready",  labelKey: "orders_ready",  count: summary.ready,  color: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300" },
    { key: "unpaid", labelKey: "orders_unpaid", count: summary.unpaid, color: "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300" },
  ];
  const emptySiteMessage = currentSite?.name
    ? t("no_orders_for_site", "Aucune commande trouvée pour le site {{site}}.", { site: currentSite.name })
    : t("no_orders_found");
  const canViewAllSites = isOwner && currentSite && allSites?.length > 1;
  if (initialDashboardFilters.status === "late") {
    chips.push({key:"late", labelKey:"owner_late_filter", count:orders?.filter(o=>isOverdue(o,dueDay,dayStart)).length ?? 0, color:"bg-red-50 text-red-700"});
  }
  if (PIPELINE_STATUSES.has(statusFilter) && !chips.some((chip) => chip.key === statusFilter)) {
    chips.push({
      key: statusFilter,
      labelKey: `stage_${statusFilter}`,
      count: orders?.filter((order: any) => order.status === statusFilter).length || 0,
      color: "bg-primary/10 text-primary",
    });
  }

  return (
    <div className="space-y-6 page-fade-in" data-testid="orders-page-redesign">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-primary/10 bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <Shirt className="h-4 w-4" aria-hidden="true" />
            {t("orders")}
          </div>
          <h1 className="text-2xl font-display font-bold text-[#082D5B] sm:text-3xl">{t('orders')}</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">{t("orders_subtitle")}</p>
        </div>
        <Dialog open={open && canWrite("orders")} onOpenChange={(next) => { setOpen(next); if (!next && correctionOrderId) window.history.replaceState({}, "", "/orders"); }}>
          <DialogContent data-testid="new-order-dialog" className="inset-0 top-0 left-0 h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 gap-3 overflow-x-hidden overflow-y-auto overscroll-contain border-0 bg-[#F8FAFC] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[94dvh] sm:w-full sm:max-w-[700px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:p-6 sm:[scrollbar-gutter:stable] lg:h-[calc(100dvh-1.5rem)] lg:max-h-none lg:max-w-[1080px] lg:gap-2 lg:overflow-y-auto lg:px-5 lg:py-3">
            <DialogHeader className="sticky top-0 z-20 -mx-2 rounded-xl border border-primary/10 bg-background/95 px-4 py-3 shadow-sm backdrop-blur-sm lg:mb-1">
              <DialogTitle className="text-[#082D5B]">{correctionOrder ? `${t("correct_order")} #${orderDisplayLabel(correctionOrder)}` : t("create_new_order")}</DialogTitle>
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
              <OrderForm correctionOrder={correctionOrder} onSuccess={(orderDetails) => {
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
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{t("order_registered")}</DialogTitle>
          </DialogHeader>
          {createdOrder && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="font-semibold">{createdOrder.customer?.name || t("unknown")}</div>
                <div className="text-muted-foreground">
                  #{orderDisplayLabel(createdOrder)} &bull; {symbol}{Number(createdOrder.totalAmount).toFixed(2)}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Link href={`/orders/${createdOrder.id}`}>
                  <Button variant="outline" className="w-full" onClick={() => setCreatedOrder(null)} data-testid="button-view-created-order">
                    <Eye className="w-4 h-4 mr-2" /> {t("view_order")}
                  </Button>
                </Link>
                <Button
                  className="w-full"
                  onClick={handleCreatedOrderWhatsApp}
                  disabled={!createdOrderWhatsAppPhone || notifyingCustomer}
                  title={!createdOrderWhatsAppPhone ? t("customer_phone_missing") : undefined}
                  data-testid="button-send-order-confirmation-whatsapp"
                >
                  <MessageCircle className="w-4 h-4 mr-2" /> {t("notify_customer")}
                </Button>
              </div>
              {createdOrder.subscriptionCoverage && <div className="rounded-xl border p-4"><div className="mb-3 flex items-center gap-2 font-semibold"><Star className="h-4 w-4 text-primary" />{t("subscription_coverage")}</div><div className="grid grid-cols-2 gap-2 text-sm"><div className="rounded-lg bg-green-50 p-3 dark:bg-green-950/30"><p className="text-xs text-muted-foreground">{t("covered_by_subscription")}</p><p className="font-bold text-green-700">{symbol}{Number(createdOrder.subscriptionCoverage.coveredAmount).toFixed(2)}</p></div><div className="rounded-lg bg-amber-50 p-3 dark:bg-amber-950/30"><p className="text-xs text-muted-foreground">{t("extra_charges")}</p><p className="font-bold text-amber-700">{symbol}{Number(createdOrder.subscriptionCoverage.extraAmount).toFixed(2)}</p></div></div><p className="mt-3 text-center text-xs text-muted-foreground">{t("remaining_balance")}: {createdOrder.subscriptionCoverage.remainingAfter.kg ?? "—"} kg · {createdOrder.subscriptionCoverage.remainingAfter.pieces ?? "—"} pcs</p></div>}
              <p className="text-xs text-muted-foreground">
                {t("whatsapp_confirmation_hint")}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Summary chips */}
      <div className="rounded-2xl border border-primary/10 bg-card p-3 shadow-sm" data-testid="onboarding-order-status">
        <div className="flex flex-wrap gap-2">
        {chips.map(chip => (
          <button
            key={chip.key}
            onClick={() => setStatusFilter(chip.key)}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all",
              statusFilter === chip.key
                ? "border-primary ring-1 ring-primary/30 shadow-sm"
                : "border-transparent hover:border-border",
              chip.color
            )}
          >
            {t(chip.labelKey)}
            <span className={cn(
              "inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold",
              statusFilter === chip.key ? "bg-primary/15 text-primary" : "bg-black/10 dark:bg-white/10"
            )}>
              {chip.count}
            </span>
          </button>
        ))}
        {periodFilter !== "all" && (
          <button
            type="button"
            onClick={() => setPeriodFilter("all")}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label={t("clear_period_filter")}
            data-testid="button-clear-dashboard-period"
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            {periodFilter === "today" ? t("today") : periodFilter === "week" ? t("this_week") : t("this_month")}
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        {discountedOnly && (
          <button
            type="button"
            onClick={() => setDiscountedOnly(false)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label={`${t("clear_filter")}: ${t("discounts")}`}
            data-testid="button-clear-discount-filter"
          >
            {t("discounts")}
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        </div>
      </div>

      {/* Operations toolbar */}
      <div className="flex flex-col gap-2 rounded-2xl border border-primary/10 bg-card p-3 shadow-sm sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder={t('search_orders')}
            className="h-10 rounded-xl border-primary/15 bg-background pl-9 text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button disabled={!canWrite("orders")} size="sm" className="h-10 rounded-xl px-4 shadow-sm shadow-primary/20 transition-all hover:-translate-y-px" data-testid="onboarding-new-order">
              <Plus className="w-3.5 h-3.5 mr-1.5" /> {t('new_order')}
            </Button>
          </DialogTrigger>
        </Dialog>
      </div>

      {/* Desktop table */}
      <Card className="hidden overflow-hidden rounded-2xl border-primary/10 shadow-sm md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#082D5B]/10 bg-[#082D5B] text-xs font-semibold uppercase tracking-wide text-white">
              <tr>
                <th className="px-3 py-2.5">{t("order_id_col")}</th>
                <th className="px-3 py-2.5">{t('customers')}</th>
                <th className="px-3 py-2.5">{t('date')}</th>
                <th className="px-3 py-2.5">{t('status')}</th>
                <th className="px-3 py-2.5">{t('payment')}</th>
                <th className="px-3 py-2.5 text-right">{t('amount')}</th>
                <th className="px-2 py-2.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">{t("loading_orders")}</td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-14 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <PackageOpen className="w-8 h-8 text-muted-foreground/40" />
                      <p className="text-muted-foreground text-sm">{emptySiteMessage}</p>
                      {canViewAllSites && <Button size="sm" variant="outline" onClick={() => switchSite(null)}>{t("view_all_sites", "Voir tous les sites")}</Button>}
                      {!search && statusFilter === "all" && (
                        <Dialog open={open} onOpenChange={setOpen}>
                          <DialogTrigger asChild>
                            <Button disabled={!canWrite("orders")} size="sm" variant="outline">{t('new_order')}</Button>
                          </DialogTrigger>
                        </Dialog>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order: any) => (
                  <tr key={order.id} className="group transition-colors hover:bg-primary/[0.035]">
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-muted-foreground">
                      <OrderIdentity order={order}/>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-foreground leading-tight">{order.customer?.name || t("unknown")}</div>
                      {order.customer?.phone && (
                        <div className="text-xs text-muted-foreground mt-0.5">{order.customer.phone}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground tabular-nums">
                      {format(new Date(order.entryDate || order.createdAt), "MMM d, yyyy")}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1">
                        <InlineOrderStatus order={order} />
                        {order.hasReturnedItems && (
                          <AlertTriangle className="w-3 h-3 text-orange-500 shrink-0" />
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={order.paymentStatus} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-sm font-semibold tabular-nums">
                      {formatListMoney(order.totalAmount)}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Link href={`/orders/${order.id}`}>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-primary">
                          <ChevronRight className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Mobile cards */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          <div className="space-y-2">
            {[1,2,3].map(i => <div key={i} className="h-20 bg-muted/40 rounded-xl animate-pulse" />)}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center gap-4 py-16 border-2 border-dashed border-border rounded-xl text-center">
            <PackageOpen className="w-10 h-10 text-muted-foreground/40" />
            <div>
              <p className="font-medium text-foreground">{emptySiteMessage}</p>
              {canViewAllSites && <Button size="sm" variant="outline" className="mt-3" onClick={() => switchSite(null)}>{t("view_all_sites", "Voir tous les sites")}</Button>}
              {!search && statusFilter === "all" && (
                <p className="text-sm text-muted-foreground mt-1">{t("orders_empty_hint")}</p>
              )}
            </div>
            {!search && statusFilter === "all" && (
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button disabled={!canWrite("orders")} size="sm">
                    <Plus className="w-4 h-4 mr-1.5" />{t('new_order')}
                  </Button>
                </DialogTrigger>
              </Dialog>
            )}
          </div>
        ) : (
          filteredOrders.map((order: any) => (
            <Card key={order.id} className="border-border/50 shadow-sm" data-testid={`card-order-${order.id}`}>
                <CardContent className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    {/* Left: customer + meta */}
                    <div className="flex-1 min-w-0">
                      <Link href={`/orders/${order.id}`} className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className="font-semibold text-foreground truncate text-sm">{order.customer?.name || t("unknown")}</span>
                          {order.hasReturnedItems && <AlertTriangle className="w-3 h-3 text-orange-500 shrink-0" />}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono font-medium"><OrderIdentity order={order}/></span>
                          <span>·</span>
                          <span>{format(new Date(order.entryDate || order.createdAt), "MMM d, yyyy")}</span>
                        </div>
                      </Link>
                    </div>
                    {/* Right: amount + chevron */}
                    <Link href={`/orders/${order.id}`} className="flex shrink-0 items-center gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      <span className="font-mono font-bold text-sm tabular-nums">{formatListMoney(order.totalAmount)}</span>
                      <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                    <InlineOrderStatus order={order} mobile />
                    <StatusBadge status={order.paymentStatus} />
                  </div>
                </CardContent>
              </Card>
          ))
        )}
      </div>
    </div>
  );
}

function InlineOrderStatus({ order, mobile = false }: { order: any; mobile?: boolean }) {
  const { t, i18n } = useTranslation();
  const { user, canWrite } = useAuth();
  const readOnly = !canWrite("orders") || historicalSite(user, order.siteId);
  const { mutate: updateStatus, isPending } = useUpdateOrderStatus();
  const [confirmationStatus, setConfirmationStatus] = useState<string | null>(null);
  const normalizedCurrentStatus = normalizeProductionStatus(order.status);
  const currentIndex = ORDER_PIPELINE.indexOf(normalizedCurrentStatus as typeof ORDER_PIPELINE[number]);

  function requestStatusChange(nextStatus: string) {
    if (nextStatus === normalizedCurrentStatus) return;
    const nextIndex = ORDER_PIPELINE.indexOf(nextStatus as typeof ORDER_PIPELINE[number]);
    const isBackward = currentIndex >= 0 && nextIndex >= 0 && nextIndex < currentIndex;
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
  const isCancelled = order.status === "cancelled" || order.status === "cancellation_requested";
  if (isDelivered || isCancelled) return <StatusBadge status={order.status} />;

  return (
    <>
      <Select value={normalizedCurrentStatus} onValueChange={requestStatusChange} disabled={isPending || readOnly}>
        <SelectTrigger
          className={cn(
            "h-9 rounded-full border px-2.5 text-xs font-semibold focus:ring-2 focus:ring-ring",
            mobile ? "w-[154px]" : "w-[142px]",
            STATUS_SELECT_COLORS[order.status] || "border-border bg-muted text-foreground",
          )}
          title={readOnly ? accessCopy(i18n.language).historical : undefined}
          aria-label={t("change_order_status", { order: orderDisplayId(order) })}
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
                ? order.paymentStatus === "paid"
                  ? t("confirm_delivery_description")
                  : t("confirm_delivery_unpaid_description")
                : t("confirm_status_change_description", { status: t(`stage_${confirmationStatus}`) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmStatusChange} disabled={isPending}>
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
  const { isOwner, currentSite, allSites, planSlug, canWrite, canAccess } = useAuth();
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
      entryDate: String(correctionOrder.entryDate || "").slice(0, 10),
      pickupDate: correctionOrder.pickupDate ? String(correctionOrder.pickupDate).slice(0, 10) : undefined,
      discount: String(correctionOrder.discountAmount || correctionOrder.discount || 0),
      discountPct: pct,
      pickupCost: String(correctionOrder.pickupCost || 0),
      advancePayment: "0",
      advancePaymentMethod: "Cash",
      items: (correctionOrder.items || []).map((item: any) => ({ serviceId: Number(item.serviceId), quantity: normalizeDecimalInput(item.quantity) })),
      garmentItems: (correctionOrder.garmentItems || []).map((garment: any) => ({ itemName: garment.itemName, quantity: Number(garment.quantity), color: garment.color || "", textileReserve: garment.textileReserve || "" })),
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
    fetch("/api/order-drafts/current", { credentials: "include" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((draft) => {
        if (cancelled || !draft?.payload) return;
        setDraftId(draft.id);
        setWizardStep(Math.min(5, Math.max(1, Number(draft.currentStep) || 1)));
        const payload = draft.payload as any;
        if (payload.form) form.reset({ ...form.getValues(), ...payload.form });
        if (payload.discountMode === "fixed" || payload.discountMode === "percentage") setDiscountMode(payload.discountMode);
        setDraftState("saved");
      })
      .catch(() => setDraftState("error"));
    return () => { cancelled = true; };
  }, [correctionOrder, form]);

  useEffect(() => {
    if (correctionOrder) return;
    const timer = window.setTimeout(async () => {
      setDraftState("saving");
      try {
        const response = await fetch("/api/order-drafts/current", {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentStep: wizardStep, payload: { form: watchedForm, discountMode } }),
        });
        if (!response.ok) throw new Error();
        const draft = await response.json();
        setDraftId(draft.id);
        setDraftState("saved");
      } catch {
        setDraftState("error");
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [correctionOrder, discountMode, watchedForm, wizardStep]);

  const wizardSteps = [
    { id: 1, label: t("customers") },
    { id: 2, label: t("order_services") },
    { id: 3, label: t("pickup_date") },
    { id: 4, label: t("pricing", "Tarification") },
    { id: 5, label: t("review", "Vérification") },
  ];

  async function goToNextStep() {
    const fieldsByStep: Record<number, any[]> = {
      1: ["customerId", "entryDate"],
      2: ["items", "garmentItems"],
      3: ["pickupDate", "pickupCost"],
      4: ["discount", "discountPct"],
    };
    const valid = await form.trigger(fieldsByStep[wizardStep] as any, { shouldFocus: true });
    if (valid) setWizardStep((step) => Math.min(5, step + 1));
  }
  const { data: subscriptionStatus } = useQuery<any>({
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
  const activeSub = subscriptionStatus?.status === "active" ? subscriptionStatus : null;
  const subscriptionLabel = (status: string) => status === "active" ? "Abonné" : t(`membership_status_${status}`);

  const selectedCustomer = customers?.find((c: any) => c.id === Number(watchedCustomerId));
  const customerDiscountPct = Number(selectedCustomer?.defaultDiscountPct || 0);
  const selectedCustomerCredit = Number((selectedCustomer as any)?.creditBalance ?? 0);

  const subtotal = useMemo(() => {
    return (watchedItems || []).reduce((acc, item) => {
      const service = services?.find(s => s.id === item.serviceId);
      if (!service) return acc;
      try {
        return addDecimals(acc, multiplyDecimal(service.price, normalizeDecimalInput(item.quantity || "0")));
      } catch {
        return acc;
      }
    }, "0");
  }, [watchedItems, services]);

  useEffect(() => {
    if (!watchedCustomerId || !customers) return;
    const customer = customers.find((c: any) => c.id === Number(watchedCustomerId));
    if (!customer || !Number(customer.defaultDiscountPct)) return;
    const pct = Number(customer.defaultDiscountPct);
    if (compareDecimals(subtotal, "0") > 0 && pct > 0) {
      setDiscountMode("percentage");
      form.setValue("discountPct", pct);
      form.setValue("discount", multiplyDecimal(multiplyDecimal(subtotal, String(pct)), "0.01"));
    }
  }, [watchedCustomerId, customers, subtotal]);

  const discountAmount = useMemo(() => {
    if (discountMode === "percentage") {
      const raw = Number(watchedDiscountPct);
      const pct = Math.min(100, Math.max(0, isNaN(raw) ? 0 : raw));
      const calculated = multiplyDecimal(multiplyDecimal(subtotal, String(pct)), "0.01");
      return compareDecimals(calculated, subtotal) > 0 ? subtotal : calculated;
    }
    try {
      const raw = normalizeDecimalInput(watchedDiscount || "0");
      if (compareDecimals(raw, "0") < 0) return "0";
      return compareDecimals(raw, subtotal) > 0 ? subtotal : raw;
    } catch { return "0"; }
  }, [discountMode, subtotal, watchedDiscount, watchedDiscountPct]);

  const total = useMemo(() => {
    let pickupVal = "0";
    try { pickupVal = normalizeDecimalInput(watchedPickupCost || "0"); } catch { pickupVal = "0"; }
    const value = addDecimals(subtotal, `-${discountAmount}`, pickupVal);
    return compareDecimals(value, "0") < 0 ? "0" : value;
  }, [subtotal, discountAmount, watchedPickupCost]);

  const totalRegisteredGarments = useMemo(() => {
    return (watchedGarmentItems || []).reduce((sum, garment) => {
      if (!garment?.itemName?.trim()) return sum;
      return sum + Math.max(0, Number(garment.quantity) || 0);
    }, 0);
  }, [watchedGarmentItems]);

  function onAddCustomerSubmit(data: z.infer<typeof insertCustomerSchema>) {
    createCustomer(data, {
      onSuccess: (newCustomer) => {
        form.setValue("customerId", newCustomer.id);
        setShowAddCustomer(false);
        customerForm.reset();
      }
    });
  }

  async function onSubmit(data: CreateOrderFormValues) {
    if (wizardStep !== 5 || !submitExplicitlyRequested) return;
    setSubmitExplicitlyRequested(false);
    const formattedData = {
      ...data,
      discount: discountAmount,
      discountPct: discountMode === "percentage" ? Number(data.discountPct || 0) : 0,
      customerId: Number(data.customerId),
      items: data.items.map(item => ({
        serviceId: Number(item.serviceId),
        quantity: normalizeDecimalInput(item.quantity)
      })),
      garmentItems: (data.garmentItems || []).filter(g => g.itemName.trim() !== "").map(g => ({
        itemName: g.itemName.trim(),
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
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: formattedData.customerId,
            entryDate: new Date(`${formattedData.entryDate}T00:00:00`).toISOString(),
            pickupDate: formattedData.pickupDate ? new Date(`${formattedData.pickupDate}T00:00:00`).toISOString() : null,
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
        toast({ title: "Unable to save subscribed order", description: error instanceof Error ? error.message : "Subscription coverage could not be calculated.", variant: "destructive" });
        return;
      }
    }

    createOrder(formattedData, {
      onSuccess: async (newOrder: any) => {
        let orderDetails = newOrder;
        let coverageFailed = false;
        try {
          if (activeSub?.id) {
            const apply = await fetch("/api/subscriptions/apply-to-order", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ customerSubscriptionId: activeSub.id, orderId: newOrder.id }) });
            const payload = await apply.json().catch(() => null);
            if (!apply.ok) throw new Error(payload?.message || "Order saved, but subscription coverage could not be applied");
            orderDetails.subscriptionCoverage = payload.coverage;
          }
        } catch {
          coverageFailed = true;
          const message = orderReceiptMessages(i18n.language);
          toast({ title: message.coverageTitle, description: message.coverageDescription, variant: "destructive" });
        }
        try {
          const res = await fetch(`/api/orders/${newOrder.id}`, { credentials: "include" });
          if (!res.ok) throw new Error("Order details unavailable");
          if (!coverageFailed) {
            orderDetails = { ...(await res.json()), subscriptionCoverage: orderDetails.subscriptionCoverage };
            if (activeSub?.id) {
              const subscriberReceipt = await fetch(`/api/orders/${newOrder.id}/subscriber-receipt?format=a4`, { credentials: "include" });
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
        form.reset();
        await fetch("/api/order-drafts/current", { method: "DELETE", credentials: "include" }).catch(() => undefined);
        setDraftId(null);
        setDraftState("idle");
        setWizardStep(1);
        onSuccess(orderDetails);
      }
    });
  }

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6 lg:space-y-3">
      <div className={cn("rounded-xl border p-3 sm:p-4", correctionOrder ? "border-amber-300 bg-amber-50 dark:bg-amber-950/20" : "border-primary/20 bg-primary/5")} data-testid="order-wizard-header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#082D5B] dark:text-white">{correctionOrder ? t("correct_order") : t("new_order")}</p>
            <p className="text-xs text-muted-foreground">{correctionOrder ? t("correction_audit_notice") : draftState === "saving" ? t("saving") : draftState === "error" ? t("save_failed", "Sauvegarde impossible") : draftId ? t("draft_saved", "Brouillon enregistré") : t("draft_auto_save", "Sauvegarde automatique activée")}</p>
          </div>
          {!correctionOrder && draftId && <Badge variant="secondary"><Save className="mr-1 h-3 w-3" />{t("daily_report_status_draft")}</Badge>}
        </div>
        <ol className="mt-4 grid grid-cols-5 gap-1" aria-label={t("new_order")}>
          {wizardSteps.map((step) => <li key={step.id}><button type="button" onClick={() => step.id <= wizardStep && setWizardStep(step.id)} className={cn("flex min-h-11 w-full flex-col items-center justify-center rounded-lg px-1 text-center text-[10px] font-medium sm:text-xs", step.id === wizardStep ? "bg-[#6B5CFF] text-white" : step.id < wizardStep ? "bg-violet-100 text-violet-800" : "bg-white text-muted-foreground dark:bg-card")} aria-current={step.id === wizardStep ? "step" : undefined}><span className="mb-0.5 font-bold">{step.id}</span><span className="hidden sm:block">{step.label}</span></button></li>)}
        </ol>
      </div>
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
          <form
            onSubmit={(event) => {
              if (wizardStep !== 5 || !submitExplicitlyRequested) {
                event.preventDefault();
                return;
              }
              void form.handleSubmit(onSubmit)(event);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.target instanceof HTMLElement && event.target.tagName !== "TEXTAREA") {
                event.preventDefault();
              }
            }}
            className="space-y-4 lg:space-y-2"
          >
            <div className={cn("grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 md:gap-6", wizardStep !== 1 && "hidden")} data-testid="order-wizard-step-client">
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
                                  value={customer.name}
                                  onSelect={() => {
                                    form.setValue("customerId", customer.id);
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

              <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-4">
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
            {wizardStep === 1 && subscriptionStatus && <div role="status" data-testid="selected-customer-subscription-status" className={cn("rounded-xl border p-3 sm:p-4", subscriptionStatus.status === "active" ? "border-blue-200 bg-blue-50 dark:bg-blue-950/20" : "border-amber-300 bg-amber-50 dark:bg-amber-950/20")}><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", subscriptionStatus.status === "active" ? "bg-primary" : "bg-amber-600")}><Star className="h-3.5 w-3.5 text-white" aria-hidden="true" /></span><span className="truncate text-sm font-semibold">Abonné · {subscriptionStatus.planName}</span><Badge variant={subscriptionStatus.status === "active" ? "default" : "secondary"}>{subscriptionLabel(subscriptionStatus.status)}</Badge><span className="shrink-0 text-xs text-muted-foreground">#{subscriptionStatus.membershipNumber}</span></div><span className="text-xs text-muted-foreground">{t("expires")} {subscriptionStatus.expiryDate}</span></div>{subscriptionStatus.status !== "active" && <p className="mb-3 text-sm font-medium text-amber-800 dark:text-amber-200">Cet abonnement ne peut pas couvrir la commande tant que son statut est {subscriptionLabel(subscriptionStatus.status).toLowerCase()}.</p>}<div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-3">{subscriptionStatus.remainingKg != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingKg} kg</p><p className="text-muted-foreground">{t("remaining_balance")}</p></div>}{subscriptionStatus.remainingPieces != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingPieces}</p><p className="text-muted-foreground">Pièces</p></div>}{subscriptionStatus.remainingOrders != null && <div className="rounded-lg bg-white p-2 dark:bg-card"><p className="font-bold text-primary">{subscriptionStatus.remainingOrders}</p><p className="text-muted-foreground">Commandes</p></div>}</div></div>}

            {wizardStep === 3 && <section className="space-y-4 rounded-xl border bg-muted/10 p-4" data-testid="order-wizard-step-delivery">
              <div>
                <h3 className="font-semibold text-[#082D5B] dark:text-white">{t("deadlines_delivery", "Délais et livraison")}</h3>
                <p className="text-sm text-muted-foreground">{t("deadlines_delivery_hint", "Confirmez la date promise et les éventuels frais de collecte ou livraison.")}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField control={form.control} name="pickupDate" render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("pickup_date")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        {...field}
                        value={field.value ?? ""}
                        // Capture date input immediately, including browsers that defer change until blur.
                        onInput={(event) => field.onChange(event.currentTarget.value)}
                        data-testid="input-order-pickup-date"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="pickupCost" render={({ field }) => <FormItem><FormLabel>{t("pickup_cost")} ({symbol})</FormLabel><FormControl><Input type="number" step="0.01" min="0" placeholder="0.00" {...field} /></FormControl><FormMessage /></FormItem>} />
              </div>
            </section>}

            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)] lg:items-start lg:gap-4">
              <div className={cn("min-w-0 space-y-4 lg:space-y-2", wizardStep !== 2 && "hidden")} data-testid="order-form-primary-column">
                <div className="space-y-3 lg:space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-muted-foreground">{t('order_services', 'Order Services')}</h3>
                    <Button type="button" variant="outline" size="sm" onClick={() => append({ serviceId: 0, quantity: "1" })}>
                      <Plus className="w-3 h-3 mr-1" /> {t('add_service', 'Add Service')}
                    </Button>
                  </div>

              {fields.map((field, index) => {
                const selectedService = services?.find(s => s.id === watchedItems[index]?.serviceId);
                let itemPrice = "0";
                try { itemPrice = selectedService ? multiplyDecimal(selectedService.price, normalizeDecimalInput(watchedItems[index]?.quantity || "0")) : "0"; } catch { itemPrice = "0"; }
                const isWeightService = String(selectedService?.unit || "").toLowerCase() === "kg";

                return (
                  <div key={field.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem_2.25rem] items-end gap-2 rounded-lg border border-border/50 bg-muted/20 p-2 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_2.25rem] sm:gap-3 sm:p-3 lg:p-2">
                    <FormField
                      control={form.control}
                      name={`items.${index}.serviceId`}
                      render={({ field }) => (
                        <FormItem className="min-w-0">
                          <FormLabel className="text-xs">{t("service")}</FormLabel>
                          <ServiceCombobox
                            services={activeServices}
                            value={Number(field.value) || 0}
                            onChange={field.onChange}
                            symbol={symbol}
                          />
                          {activeSub && Number(field.value) > 0 && <p className={cn("mt-1 text-xs font-medium", activeSub.serviceIds?.includes(Number(field.value)) ? "text-emerald-700" : "text-amber-700")}>{activeSub.serviceIds?.includes(Number(field.value)) ? "Couvert par le forfait" : "Non couvert par le forfait"}</p>}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`items.${index}.quantity`}
                      render={({ field }) => (
                        <FormItem className="min-w-0">
                          <FormLabel className="text-xs">{t("qty")}</FormLabel>
                          <FormControl>
                            <Input
                              type="text"
                              inputMode={isWeightService ? "decimal" : "numeric"}
                              className="h-9"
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
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="col-span-2 row-start-2 flex min-w-0 items-center justify-between px-1 pb-1 text-right sm:col-span-1 sm:row-start-auto sm:block sm:px-0 sm:pb-2">
                      <span className="text-xs text-muted-foreground block">{t("price")}</span>
                      <span className="font-mono text-sm font-medium">{formatExactMoney(itemPrice, symbol, i18n.language)}</span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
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

              <div className={cn("min-w-0 space-y-2 rounded-xl border bg-muted/10 p-4 lg:p-3 lg:space-y-2 lg:sticky lg:top-0", wizardStep < 4 && "hidden")} data-testid="order-form-summary-column">
              {wizardStep === 5 && <div className="mb-3 space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3 dark:border-violet-900/50 dark:bg-violet-950/20" data-testid="order-wizard-review">
                <p className="text-sm font-semibold text-[#082D5B] dark:text-white">{t("review_order", "Vérification de la commande")}</p>
                <p className="text-xs text-muted-foreground">{t("review_order_hint", "Vérifiez le client, les articles, les délais et le total avant confirmation.")}</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <span>{t("customers")}</span><strong className="text-right">{customers?.find((customer) => customer.id === watchedCustomerId)?.name || "—"}</strong>
                  <span>{t("garment_inventory")}</span><strong className="text-right">{totalRegisteredGarments}</strong>
                  <span>{t("pickup_date")}</span><strong className="text-right">{watchedForm.pickupDate ? new Intl.DateTimeFormat(i18n.language).format(new Date(`${watchedForm.pickupDate}T12:00:00`)) : "—"}</strong>
                </div>
                <div className="space-y-1 border-t border-violet-200 pt-2">
                  <div className="flex items-center justify-between"><p className="text-xs font-semibold">{t("order_services")}</p><Button type="button" variant="ghost" size="sm" className="h-auto p-0 text-xs text-primary" onClick={() => setWizardStep(2)}>{t("edit", "Modifier")}</Button></div>
                  {(watchedItems || []).map((item, index) => { const service = activeServices.find((candidate) => candidate.id === Number(item.serviceId)); return service ? <p key={`${item.serviceId}-${index}`} className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{service.name} · {formatExactDecimal(item.quantity || "0", i18n.language)} {service.unit}</span><strong>{formatExactMoney(multiplyDecimal(service.price, normalizeDecimalInput(item.quantity || "0")), symbol, i18n.language)}</strong></p> : null; })}
                </div>
                {(watchedGarmentItems || []).filter((garment: any) => garment.itemName?.trim()).length > 0 && <div className="space-y-1 border-t border-violet-200 pt-2"><p className="text-xs font-semibold">{t("garment_inventory")}</p>{(watchedGarmentItems || []).filter((garment: any) => garment.itemName?.trim()).map((garment: any, index: number) => <p key={index} className="text-xs text-muted-foreground">{garment.quantity} × {garment.itemName}{garment.color ? ` · ${garment.color}` : ""}{garment.textileReserve ? ` · ${garment.textileReserve}` : ""}</p>)}</div>}
              </div>}
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted-foreground">{t("subtotal")}:</span>
                <span className="font-mono font-semibold">{formatExactMoney(subtotal, symbol, i18n.language)}</span>
              </div>
              {wizardStep === 4 && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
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
              {(compareDecimals(watchedPickupCost || "0", "0") > 0 || compareDecimals(discountAmount, "0") > 0) && (
                <div className="text-xs text-muted-foreground space-y-1 px-1">
                  {compareDecimals(discountAmount, "0") > 0 && (
                    <div className="flex justify-between">
                      <span>- {t("discount")}:</span>
                      <span className="font-mono text-destructive">-{formatExactMoney(discountAmount, symbol, i18n.language)}</span>
                    </div>
                  )}
                  {compareDecimals(watchedPickupCost || "0", "0") > 0 && (
                    <div className="flex justify-between">
                      <span>+ {t("pickup_cost")}:</span>
                      <span className="font-mono text-primary">+{formatExactMoney(watchedPickupCost || "0", symbol, i18n.language)}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between items-center text-lg font-bold bg-primary/5 p-3 rounded-lg">
                <span>{t("total")}:</span>
                <span className="font-mono text-primary">{formatExactMoney(total, symbol, i18n.language)}</span>
              </div>

              {!correctionOrder && wizardStep === 4 && <div className="border border-dashed border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700 rounded-lg p-4 lg:p-3 space-y-2">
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
                            <SelectItem value="Cash">Cash</SelectItem>
                            <SelectItem value="Mobile Money">Mobile Money</SelectItem>
                            <SelectItem value="Card">Card</SelectItem>
                            <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                            <SelectItem value="Other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                {compareDecimals(watchedAdvancePayment || "0", "0") > 0 && (() => {
                  const remaining = addDecimals(total, `-${normalizeDecimalInput(watchedAdvancePayment || "0")}`);
                  const isPaid = compareDecimals(remaining, "0") <= 0;
                  return (
                  <div className="flex justify-between items-center pt-2 border-t border-amber-200 dark:border-amber-700">
                    <span className="text-sm font-semibold text-muted-foreground">{t("remaining_balance")}:</span>
                    <span className={`font-mono font-bold text-base ${isPaid ? "text-green-600" : "text-destructive"}`}>
                      {isPaid
                        ? `✓ ${t("fully_paid_label")}`
                        : formatExactMoney(remaining, symbol, i18n.language)}
                    </span>
                  </div>
                  );
                })()}
              </div>}
              {correctionOrder && wizardStep === 5 && <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="correction-reason-section">
                <FormLabel htmlFor="order-correction-reason">{t("correction_reason")}</FormLabel>
                <Textarea id="order-correction-reason" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} minLength={5} required />
                <p className="text-xs text-muted-foreground">{t("correction_audit_notice")}</p>
              </div>}
              </div>
            </div>

            <div className="flex gap-2 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] pt-3">
              {wizardStep > 1 && <Button type="button" variant="outline" size="lg" onClick={() => setWizardStep((step) => Math.max(1, step - 1))}><ChevronLeft className="mr-2 h-4 w-4" />{t("back", "Retour")}</Button>}
              {wizardStep < 5 ? <Button type="button" className="flex-1" size="lg" onClick={goToNextStep}>{t("next", "Suivant")}</Button> : <Button type="submit" className="flex-1" size="lg" onClick={() => setSubmitExplicitlyRequested(true)} disabled={isOrderPending || isCorrecting || (!!correctionOrder && correctionReason.trim().length < 5)}>{isOrderPending || isCorrecting ? t("saving") : correctionOrder ? t("save_correction") : t("create_new_order")}</Button>}
            </div>
          </form>
        </Form>
      )}
    </div>
  );
}

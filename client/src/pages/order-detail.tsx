import { formatExactMoney } from "@shared/exact-decimal";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { requestReceipt } from "@/lib/receipt-request";
import { OrderIdentity } from "@/components/order-identity";
import { formatExactDecimal, addDecimals, compareDecimals } from "@shared/exact-decimal";
import { accessCopy, failureKind, historicalSite } from "@/lib/access-feedback";
import { canDeliverGarments } from "@shared/garment-delivery";
import { OrderReceiptTools, exportOrderReceipt } from "@/components/order-receipt-tools";
import { ReceiptDownloadMenu } from "@/components/receipt-download-menu";
import { downloadReceiptDocument, type ReceiptFormat } from "@/lib/receipt-export";
import { useState, useEffect, useRef } from "react";
import { useRoute, useSearch, Link } from "wouter";
import { useOrder, useUpdateOrderStatus } from "@/hooks/use-orders";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import {
  ArrowLeft, CheckCircle2, Clock,
  AlertTriangle, RotateCcw, Printer, XCircle, CalendarCheck, MessageCircle, Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";
import { format } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { queryClient } from "@/lib/queryClient";
import { generateDepositReceipt, generateThermalDepositReceipt, renderReceiptInPrintWindow, reserveReceiptPrintWindow } from "@/lib/receipt";
import { receiptSettingsForOrder } from "@/lib/receipt-settings";
import { orderDisplayId, orderDisplayLabel } from "@/lib/order-display";
import { formatBusinessDateTime } from "@/lib/date-time";
import { PRODUCTION_STAGES, isMachineStage, normalizeProductionStatus } from "@shared/production-workflow";
import { OrderCorrectionActions } from "@/components/order-correction-actions";
import { garmentColorSwatch, GARMENT_COLOR_VALUES } from "@/lib/garment-colors";
import { PostDeliveryReturnPanel } from "@/components/post-delivery-return-panel";

const PIPELINE_STAGES = PRODUCTION_STAGES;

const dateLocaleFor = (language: string) => {
  if (language.startsWith("fr")) return fr;
  if (language.startsWith("pt")) return pt;
  return enUS;
};

function getStageIndex(status: string): number {
  const normalizedStatus = normalizeProductionStatus(status);
  const idx = PIPELINE_STAGES.findIndex(s => s.key === normalizedStatus);
  return idx >= 0 ? idx : 0;
}

function normalizeWhatsAppPhone(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("237")) return digits;
  if (digits.startsWith("6")) return `237${digits}`;
  return digits;
}

function correctionSummary(entry: any, t: (key: string, options?: any) => string, symbol: string): string[] {
  const before = entry.beforeSnapshot || {};
  const after = entry.afterSnapshot || {};
  const beforeOrder = before.order || {};
  const afterOrder = after.order || {};
  const changes: string[] = [];
  if (beforeOrder.customer_id !== afterOrder.customer_id) changes.push(t("correction_customer_changed"));
  if (String(beforeOrder.entry_date || "") !== String(afterOrder.entry_date || "")) changes.push(t("correction_entry_date_changed"));
  if (String(beforeOrder.pickup_date || "") !== String(afterOrder.pickup_date || "")) changes.push(t("correction_pickup_date_changed"));
  if (Number(beforeOrder.discount_amount || beforeOrder.discount || 0) !== Number(afterOrder.discount_amount || afterOrder.discount || 0)) {
    changes.push(t("correction_discount_changed", {
      before: `${symbol}${Number(beforeOrder.discount_amount || beforeOrder.discount || 0).toFixed(2)}`,
      after: `${symbol}${Number(afterOrder.discount_amount || afterOrder.discount || 0).toFixed(2)}`,
    }));
  }
  if (Number(beforeOrder.total_amount || 0) !== Number(afterOrder.total_amount || 0)) {
    changes.push(t("correction_total_changed", {
      before: `${symbol}${Number(beforeOrder.total_amount || 0).toFixed(2)}`,
      after: `${symbol}${Number(afterOrder.total_amount || 0).toFixed(2)}`,
    }));
  }
  if (JSON.stringify(before.items || []) !== JSON.stringify(after.items || [])) changes.push(t("correction_services_changed"));
  if (JSON.stringify(before.garments || []) !== JSON.stringify(after.garments || [])) changes.push(t("correction_garments_changed"));
  return changes.length ? changes : [t("correction_metadata_changed")];
}

export default function OrderDetail() {
  const { openWhatsApp } = useWhatsAppLauncher();
  const [, params] = useRoute("/orders/:id");
  const orderId = Number(params?.id);
  const handover = new URLSearchParams(useSearch()).get("handover") === "1";
  const { data: order, error, isLoading, isFetching } = useOrder(orderId, handover);
  const { mutate: updateStatus, isPending: isUpdating } = useUpdateOrderStatus();
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const { toast } = useToast();
  const { isOwner, userRole, user, hasFeature, canAccess, canWrite, currentSite, allSites, planSlug } = useAuth();
  const { data: settings } = useQuery<any>({ queryKey: ["/api/settings", planSlug] });
  const { data: machines } = useQuery<any[]>({ queryKey: ["/api/machines"], enabled: !!user && hasFeature("machines") && !historicalSite(user, order?.siteId) });
  const isManager = userRole === "manager" || isOwner;

  const [returnGarmentId, setReturnGarmentId] = useState<number | null>(null);
  const [checkingGarment, setCheckingGarment] = useState<string | null>(null);
  const [returnStage, setReturnStage] = useState("washing");
  const [returnNotes, setReturnNotes] = useState("");

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectionNote, setRejectionNote] = useState("");
  const [deliverDialogOpen, setDeliverDialogOpen] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const reviewed = useRef<number>();
  useEffect(() => {
    if (!handover || !order || order.id !== orderId || isFetching || error || reviewed.current === orderId) return;
    reviewed.current = orderId;
    if (order.status !== "ready" || order.siteId !== currentSite?.id || !canWrite("orders")
        || !canAccess("payments") || historicalSite(user, order.siteId)) return;
    const paid = addDecimals(...(order.payments ?? []).map((p: { amount: string }) => p.amount));
    if (compareDecimals(order.totalAmount, paid) <= 0 &&
        (!order.requiresGarmentVerification || canDeliverGarments(order.garmentItems ?? []))) {
      setDeliverDialogOpen(true);
    } else {
      toast({ title: t("desk_check") });
    }
  }, [handover, order, orderId, isFetching, error, canWrite, canAccess, currentSite, user, t, toast]);
  const [stageMachineId, setStageMachineId] = useState("");
  const [stageWeightKg, setStageWeightKg] = useState("");
  const [stageDurationMinutes, setStageDurationMinutes] = useState("");
  const [mobileStagesOpen, setMobileStagesOpen] = useState(false);
  const [isDownloadingReceipt, setIsDownloadingReceipt] = useState(false);
  const [isReviewingCancellation, setIsReviewingCancellation] = useState(false);
  const formatLocalDate = (date: Date | string, pattern: string) =>
    format(new Date(date), pattern, { locale: dateLocaleFor(i18n.language) });

  if (isLoading) {
    return <div className="flex items-center justify-center py-20 text-muted-foreground">{t("loading_order")}</div>;
  }

  const agencyAccessRevoked = failureKind(error) === "revoked";
  if (!order || agencyAccessRevoked) {
    return (
      <div className="text-center py-20">
        <p className="text-muted-foreground mb-4">{agencyAccessRevoked ? accessCopy(i18n.language).revoked : t("order_not_found")}</p>
        <Link href="/orders"><Button variant="outline">{t("back_to_orders")}</Button></Link>
      </div>
    );
  }

  const readOnly = !canWrite("orders") || historicalSite(user, order.siteId);
  const receiptSettings = receiptSettingsForOrder(settings, i18n.language, order.siteId, currentSite, allSites, planSlug);
  const currentStageIndex = getStageIndex(order.status);
  const nextPipelineStage = PIPELINE_STAGES[currentStageIndex + 1];
  const activeMachines = machines?.filter((machine: any) => machine.status !== "inactive") ?? [];
  const shouldShowMachineAssignment = !!nextPipelineStage && isMachineStage(nextPipelineStage.key) && activeMachines.length > 0;
  const hasReturnedItems = order.garmentItems?.some((g: any) => g.returnedForTreatment && !g.resolvedAt);
  const serviceQuantityTotals: Map<string, string> = (order.items || []).reduce((totals: Map<string, string>, item: any) => {
    const unit = item.service?.unit === "kg" ? "kg" : t("pieces", "pieces");
    totals.set(unit, addDecimals(totals.get(unit) || "0", item.quantity || "0"));
    return totals;
  }, new Map<string, string>());
  const serviceQuantitySummary = Array.from(serviceQuantityTotals.entries()).map(([unit, quantity]) => `${formatExactDecimal(quantity, i18n.language)} ${unit}`).join(" · ");
  const totalRegisteredGarments = (order.garmentItems || []).reduce((sum: number, garment: any) => {
    return sum + Math.max(0, Number(garment.quantity) || 0);
  }, 0);
  const qualityCheckedCount = (order.garmentItems || []).reduce((sum: number, g: any) => sum + Number(g.qualityCheckedQuantity || 0), 0);
  const handedOverCount = (order.garmentItems || []).reduce((sum: number, g: any) => sum + Number(g.handedOverQuantity || 0), 0);
  const deliveryAllowed = !order.requiresGarmentVerification || canDeliverGarments(order.garmentItems || []);
  const qualityCheckOpen = currentStageIndex >= getStageIndex("ironing") && !["delivered", "cancelled", "cancellation_requested"].includes(order.status);
  const customerHandoverOpen = order.status === "ready";
  const totalPaid = (order.payments || []).reduce((sum: number, payment: any) => sum + Number(payment.amount), 0);
  const balanceDue = Math.max(0, Number(order.totalAmount) - totalPaid);
  const readyWhatsAppPhone = normalizeWhatsAppPhone(order.customer?.phone);
  const canShowCustomerNotification = !["cancelled", "canceled", "cancellation_requested"].includes(order.status);
  const canNotifyCustomer = canShowCustomerNotification && readyWhatsAppPhone.length >= 8;

  function handleAdvanceStatus() {
    if (!nextPipelineStage) return;
    updateStatus({
      id: orderId,
      status: nextPipelineStage.key,
      machineId: stageMachineId ? Number(stageMachineId) : undefined,
      weightProcessed: stageWeightKg || undefined,
      cycleDurationMinutes: stageDurationMinutes ? Number(stageDurationMinutes) : undefined,
    });
  }

  function handleSetStatus(status: string) {
    updateStatus({ id: orderId, status });
  }

  async function handleGarmentVerification(garmentId: number, phase: "quality" | "handover", quantity: number) {
    const key = `${garmentId}-${phase}`;
    setCheckingGarment(key);
    try {
      const res = await fetch(`/api/garment-items/${garmentId}/verification`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ phase, quantity }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message || t("verification_failed", "Verification could not be saved"));
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message, variant: "destructive" });
    } finally {
      setCheckingGarment(null);
    }
  }

  async function handleMarkReturned() {
    if (!returnGarmentId) return;
    try {
      const res = await fetch(`/api/garment-items/${returnGarmentId}/return`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnStage, returnNotes }),
        credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("garment_flagged"), description: t("garment_flagged_desc") });
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
        setReturnGarmentId(null);
        setReturnNotes("");
      }
    } catch {
      toast({ title: t("error"), description: t("failed_flag_garment"), variant: "destructive" });
    }
  }

  async function handleResolveReturn(garmentId: number) {
    try {
      const res = await fetch(`/api/garment-items/${garmentId}/resolve`, {
        method: "PATCH",
        credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("resolved"), description: t("garment_return_resolved") });
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
      }
    } catch {
      toast({ title: t("error"), description: t("failed_resolve"), variant: "destructive" });
    }
  }

  async function handleDownloadReceipt(format: ReceiptFormat = "html") {
    if (isDownloadingReceipt) return;
    setIsDownloadingReceipt(true);
    try {
      const html = await requestReceipt(`/api/orders/${orderId}/subscriber-receipt?format=a4`, async response => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("Receipt unavailable");
        return response.text();
      });
      if (html !== null) {
        await downloadReceiptDocument(html, `subscriber-receipt-order-${orderDisplayId(order)}.html`, format, { orderId: order.id, kind: "subscriber" });
        return;
      }
      await generateDepositReceipt(order, symbol, receiptSettings, format);
    } catch (err) {
      console.error("Receipt download error:", err);
      throw err;
    } finally {
      setIsDownloadingReceipt(false);
    }
  }

  async function handlePrintThermalReceipt() {
    const receiptWindow = reserveReceiptPrintWindow();
    if (!receiptWindow) {
      toast({ title: t("error"), description: "Please allow pop-ups for XpressPro to print the thermal receipt.", variant: "destructive" });
      return;
    }
    try {
      const subscriberReceipt = await fetch(`/api/orders/${orderId}/subscriber-receipt?format=thermal80`, { credentials: "include" });
      if (subscriberReceipt.ok) {
        renderReceiptInPrintWindow(receiptWindow, await subscriberReceipt.text());
        return;
      }
      if (subscriberReceipt.status !== 404) throw new Error("Receipt unavailable");
      generateThermalDepositReceipt(order, symbol, receiptSettings, receiptWindow);
    } catch {
      receiptWindow.close();
      toast({ title: t("error"), description: "Could not prepare the thermal receipt.", variant: "destructive" });
    }
  }

  function buildCustomerWhatsAppMessage(): string {
    const firstName = String(order.customer?.name || "").trim().split(/\s+/)[0] || t("customer").toLowerCase();
    const displayId = orderDisplayId(order);
    const businessName = settings?.businessName || "Xpress Pro";
    const total = Number(order.totalAmount) || 0;
    const normalizedStatus = normalizeProductionStatus(order.status);
    const stageLabel = t(`stage_${normalizedStatus}`, String(normalizedStatus));
    const paidText = `${symbol}${totalPaid.toFixed(2)}`;
    const totalText = `${symbol}${total.toFixed(2)}`;
    const balanceText = balanceDue === 0 ? t("fully_paid_label") : `${symbol}${balanceDue.toFixed(2)}`;

    if (i18n.language.startsWith("fr")) {
      const statusLine = normalizedStatus === "ready"
        ? `Votre commande ${businessName} #${displayId} est prête à récupérer.`
        : normalizedStatus === "delivered"
          ? `Votre commande ${businessName} #${displayId} a été livrée.`
          : `Votre commande ${businessName} #${displayId} est actuellement à l'étape : ${stageLabel}.`;
      return [
        `Bonjour ${firstName},`,
        "",
        statusLine,
        `État facture : total ${totalText}, payé ${paidText}, solde ${balanceText}.`,
        "Votre reçu/facture est joint à ce message.",
        "",
        "Merci.",
      ].join("\n");
    }

    if (i18n.language.startsWith("pt")) {
      const statusLine = normalizedStatus === "ready"
        ? `A sua encomenda ${businessName} #${displayId} está pronta para recolha.`
        : normalizedStatus === "delivered"
          ? `A sua encomenda ${businessName} #${displayId} foi entregue.`
          : `A sua encomenda ${businessName} #${displayId} está atualmente na etapa: ${stageLabel}.`;
      return [
        `Olá ${firstName},`,
        "",
        statusLine,
        `Estado da fatura: total ${totalText}, pago ${paidText}, saldo ${balanceText}.`,
        "O recibo/fatura está anexado a esta mensagem.",
        "",
        "Obrigado.",
      ].join("\n");
    }

    const statusLine = normalizedStatus === "ready"
      ? `Your ${businessName} order #${displayId} is ready for pickup.`
      : normalizedStatus === "delivered"
        ? `Your ${businessName} order #${displayId} has been delivered.`
        : `Your ${businessName} order #${displayId} is currently at this stage: ${stageLabel}.`;
    return [
      `Hello ${firstName},`,
      "",
      statusLine,
      `Invoice status: total ${totalText}, paid ${paidText}, balance ${balanceText}.`,
      "Your receipt/invoice is attached to this message.",
      "",
      "Thank you.",
    ].join("\n");
  }

  async function handleNotifyCustomer() {
    if (!readyWhatsAppPhone) {
      toast({ title: t("phone_number"), description: t("customer_phone_missing"), variant: "destructive" });
      return;
    }

    if(order.intake)await exportOrderReceipt({order,symbol,settings:receiptSettings},"html");
    else await generateDepositReceipt(order, symbol, receiptSettings, "download");

    openWhatsApp({ phone: readyWhatsAppPhone, text: buildCustomerWhatsAppMessage() });
  }

  async function handleRequestCancellation() {
    if (!cancelReason.trim()) return;
    try {
      const res = await fetch(`/api/orders/${orderId}/request-cancellation`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason }), credentials: "include",
      });
      if (res.ok) {
        toast({ title: t("cancellation_requested"), description: t("cancellation_request_sent") });
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
        void invalidateFinancialQueries(queryClient);
        setCancelDialogOpen(false); setCancelReason("");
      }
    } catch { toast({ title: t("error"), variant: "destructive" }); }
  }

  async function handleApproveCancellation() {
    if (isReviewingCancellation) return;
    setIsReviewingCancellation(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/approve-cancellation`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || t("error"));
      queryClient.setQueryData(["/api/orders/:id", orderId], (current: any) => ({ ...(current || {}), ...payload }));
      toast({ title: t("approve_cancellation"), description: t("order_cancelled_desc") });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/customer-subscription-summaries"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription-dashboard"] }),
        invalidateFinancialQueries(queryClient),
      ]);
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message, variant: "destructive" });
    } finally {
      setIsReviewingCancellation(false);
    }
  }

  async function handleRejectCancellation() {
    if (isReviewingCancellation) return;
    setIsReviewingCancellation(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/reject-cancellation`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: rejectionNote }), credentials: "include",
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || t("error"));
      queryClient.setQueryData(["/api/orders/:id", orderId], (current: any) => ({ ...(current || {}), ...payload }));
      toast({ title: t("reject_cancellation"), description: t("cancellation_rejected_desc") });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] }),
        invalidateFinancialQueries(queryClient),
      ]);
      setRejectDialogOpen(false);
      setRejectionNote("");
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message, variant: "destructive" });
    } finally {
      setIsReviewingCancellation(false);
    }
  }

  async function handleMarkDelivered() {
    if (delivering || order?.status !== "ready" || readOnly || !deliveryAllowed) return;
    setDelivering(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/deliver`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message || t("verification_failed", "Verification could not be saved"));
      }
      if (res.ok) {
        toast({ title: t("mark_as_delivered"), description: t("order_delivered_on", { date: formatBusinessDateTime(new Date()) }) });
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
        void invalidateFinancialQueries(queryClient);
        setDeliverDialogOpen(false);
      }
    } catch (error: any) { toast({ title: t("error"), description: error?.message, variant: "destructive" }); }
    finally { setDelivering(false); }
  }

  return (
    <div className="space-y-4 md:space-y-6 page-fade-in">
      <div className="flex flex-wrap items-start gap-3 md:items-center md:gap-4">
        <Link href="/orders">
          <Button variant="ghost" size="icon" data-testid="button-back-orders">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-display font-bold"><OrderIdentity order={order}/></h1>
          <p className="text-muted-foreground text-sm">
            {order.customer?.name} &bull; {order.entryDate ? formatLocalDate(order.entryDate, "MMM d, yyyy") : t("not_available_short")}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:flex-wrap md:items-center md:justify-end" data-testid="order-mobile-actions-grid">
          {order.intake ? <OrderReceiptTools order={order} symbol={symbol} settings={receiptSettings}/> : <>
          <ReceiptDownloadMenu className="w-full min-w-0 md:w-auto" variant="outline" size="sm" onDownload={handleDownloadReceipt} disabled={isDownloadingReceipt} data-testid="button-download-deposit-receipt">
            <span className="md:hidden">{t("receipt_short")}</span>
            <span className="hidden md:inline">{t("download_receipt")}</span>
          </ReceiptDownloadMenu>
          <Button className="w-full min-w-0 md:w-auto" variant="outline" size="sm" onClick={handlePrintThermalReceipt} data-testid="button-print-thermal-receipt">
            <Printer className="w-4 h-4 mr-2" />
            <span className="md:hidden">{t("thermal_ticket_short")}</span>
            <span className="hidden md:inline">{t("print_thermal_receipt")}</span>
          </Button>
          </>}
          {canShowCustomerNotification && (
            <Button
              className="w-full min-w-0 md:w-auto"
              variant="outline"
              size="sm"
              onClick={handleNotifyCustomer}
              disabled={!canNotifyCustomer}
              title={!canNotifyCustomer ? t("customer_phone_missing") : undefined}
              data-testid="button-notify-customer-whatsapp"
            >
              <MessageCircle className="w-4 h-4 mr-2" />
              <span className="md:hidden">{t("notify_short")}</span>
              <span className="hidden md:inline">{t("notify_customer")}</span>
            </Button>
          )}
          <div className="flex min-w-0 md:contents">
            <OrderCorrectionActions order={order} isManager={isManager} compactMobile />
          </div>
          <div className="col-span-2 flex flex-wrap items-center justify-center gap-2 md:col-auto md:justify-end">
            <StatusBadge status={order.status} />
            <StatusBadge status={order.paymentStatus} />
          </div>
        </div>
      </div>

      {order.correctedFromOrderId && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/20 dark:text-blue-200" role="status">
          {t("corrected_from_order")}{" "}
          <Link href={`/orders/${order.correctedFromOrderId}`} className="font-semibold underline underline-offset-2">
            #{order.correctedFromOrderId}
          </Link>
        </div>
      )}

      {order.status === "cancellation_requested" && (
        <Card className="border-red-300 bg-red-50/50 dark:border-red-800 dark:bg-red-950/10" data-testid="cancellation-requested-alert">
          <CardContent className="p-4 flex items-center gap-3">
            <XCircle className="w-5 h-5 text-red-600" />
            <div className="flex-1">
              <p className="font-semibold text-red-800 dark:text-red-300">{t("cancellation_requested")}</p>
              {order.cancellationReason && <p className="text-sm text-red-700 dark:text-red-400">{t("cancellation_reason")}: {order.cancellationReason}</p>}
            </div>
            {isManager && (
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" onClick={handleApproveCancellation}>{t("approve")}</Button>
                <Button size="sm" variant="outline" onClick={() => setRejectDialogOpen(true)}>{t("reject")}</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {order.status === "delivered" && order.deliveredAt && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-green-50 dark:bg-green-950/10 border border-green-200 dark:border-green-900 text-green-800 dark:text-green-400 text-sm">
          <CalendarCheck className="w-4 h-4 flex-shrink-0" />
          <span>{t("delivered_at")}: <strong>{formatBusinessDateTime(order.deliveredAt)}</strong></span>
        </div>
      )}

      {hasReturnedItems && (
        <Card className="border-orange-300 bg-orange-50/50 dark:border-orange-800 dark:bg-orange-950/10" data-testid="returned-items-alert">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-orange-600" />
            <div>
              <p className="font-semibold text-orange-800 dark:text-orange-300">{t("incomplete_order")}</p>
              <p className="text-sm text-orange-700 dark:text-orange-400">{t("returned_garments_alert")}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden" data-testid="pipeline-stepper">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("order_pipeline")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="hidden md:flex items-center gap-0 overflow-x-auto pb-2" data-testid="pipeline-desktop-timeline">
            {PIPELINE_STAGES.map((stage, i) => {
              const isPast = i < currentStageIndex;
              const isCurrent = i === currentStageIndex;
              const Icon = stage.icon;
              return (
                <div key={stage.key} className="flex items-center flex-1 min-w-0">
                  <div className="flex flex-col items-center gap-1.5 flex-1">
                    <div
                      className={cn(
                        "w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all",
                        isPast ? "bg-green-100 border-green-500 text-green-600 dark:bg-green-900/30" :
                        isCurrent ? "bg-primary/10 border-primary text-primary ring-4 ring-primary/20" :
                        "bg-muted border-border text-muted-foreground"
                      )}
                    >
                      {isPast ? <CheckCircle2 className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
                    </div>
                    <span className={cn(
                      "text-[10px] font-medium text-center leading-tight",
                      isCurrent ? "text-primary font-bold" : isPast ? "text-green-600" : "text-muted-foreground"
                    )}>
                      {t("stage_" + stage.key)}
                    </span>
                    {isCurrent && (
                      <span className="text-[9px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full">{t("current_stage")}</span>
                    )}
                  </div>
                  {i < PIPELINE_STAGES.length - 1 && (
                    <div className={cn(
                      "h-0.5 flex-1 min-w-[20px] mx-1",
                      i < currentStageIndex ? "bg-green-500" : "bg-border"
                    )} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="md:hidden space-y-4" data-testid="pipeline-mobile-focus">
            <div className="flex items-center justify-between gap-3 text-xs font-medium text-muted-foreground">
              <span>{t("step", "Étape")} {currentStageIndex + 1} / {PIPELINE_STAGES.length}</span>
              <span>{Math.round(((currentStageIndex + 1) / PIPELINE_STAGES.length) * 100)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${((currentStageIndex + 1) / PIPELINE_STAGES.length) * 100}%` }}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
              <div className="min-w-0 text-left">
                {currentStageIndex > 0 && (
                  <>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-green-700">{t("completed", "Terminé")}</p>
                    <p className="truncate text-xs text-muted-foreground">{t("stage_" + PIPELINE_STAGES[currentStageIndex - 1].key)}</p>
                  </>
                )}
              </div>
              <div className="flex min-w-[132px] flex-col items-center gap-2 text-center">
                {(() => {
                  const ActiveIcon = PIPELINE_STAGES[currentStageIndex].icon;
                  return (
                    <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-primary bg-white text-primary shadow-sm ring-4 ring-primary/10">
                      <ActiveIcon className="h-7 w-7" />
                    </div>
                  );
                })()}
                <div>
                  <p className="font-bold text-primary">{t("stage_" + PIPELINE_STAGES[currentStageIndex].key)}</p>
                  <p className="text-xs text-muted-foreground">{t("current_stage")}</p>
                </div>
              </div>
              <div className="min-w-0 text-right">
                {nextPipelineStage && (
                  <>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("next", "Suivant")}</p>
                    <p className="truncate text-xs text-muted-foreground">{t("stage_" + nextPipelineStage.key)}</p>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 mt-4 pt-4 border-t md:flex-row md:flex-wrap">
            {order.status === "cancellation_requested" && isManager ? (
              <>
                <Button size="sm" variant="destructive" onClick={handleApproveCancellation} disabled={isUpdating || isReviewingCancellation} data-testid="button-approve-cancellation">
                  {isReviewingCancellation ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <XCircle className="w-4 h-4 mr-1" />} {t("approve_cancellation")}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRejectDialogOpen(true)} data-testid="button-reject-cancellation">
                  {t("reject_cancellation")}
                </Button>
              </>
            ) : order.status === "ready" ? (
              <>
                <Button size="sm" onClick={() => setDeliverDialogOpen(true)} disabled={!deliveryAllowed || isUpdating || readOnly} data-testid="button-mark-delivered">
                  <CalendarCheck className="w-4 h-4 mr-1" /> {t("mark_as_delivered")}
                </Button>
              </>
            ) : order.status !== "delivered" && order.status !== "cancelled" && order.status !== "cancellation_requested" ? (
              <>
                {currentStageIndex < PIPELINE_STAGES.length - 1 && (
                  <Button size="sm" className="w-full md:w-auto" onClick={handleAdvanceStatus} disabled={isUpdating || readOnly} data-testid="button-advance-status">
                    {t("advance_to", { stage: t("stage_" + PIPELINE_STAGES[currentStageIndex + 1]?.key) })}
                  </Button>
                )}
                <Button size="sm" variant="outline" className="hidden text-red-600 border-red-200 hover:bg-red-50 md:inline-flex" disabled={userRole === "custom"} onClick={() => setCancelDialogOpen(true)} data-testid="button-request-cancellation">
                  <XCircle className="w-4 h-4 mr-1" /> {t("request_cancellation")}
                </Button>
              </>
            ) : null}
            {order.status !== "delivered" && order.status !== "cancelled" && (
              <Select onValueChange={handleSetStatus} disabled={readOnly}>
                <SelectTrigger className="hidden w-[170px] h-9 md:flex" data-testid="select-set-status">
                  <SelectValue placeholder={t("jump_to_stage")} />
                </SelectTrigger>
                <SelectContent>
                  {PIPELINE_STAGES.map(s => (
                    <SelectItem key={s.key} value={s.key}>{t("stage_" + s.key)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {order.status !== "delivered" && order.status !== "cancelled" && (
              <Sheet open={mobileStagesOpen} onOpenChange={setMobileStagesOpen}>
                <SheetTrigger asChild>
                  <Button type="button" variant="ghost" className="w-full md:hidden" data-testid="button-mobile-all-stages">
                    {t("view_all_stages", "Voir toutes les étapes")}
                  </Button>
                </SheetTrigger>
                <SheetContent side="bottom" className="max-h-[82vh] overflow-y-auto rounded-t-2xl">
                  <SheetHeader className="text-left">
                    <SheetTitle>{t("order_pipeline")}</SheetTitle>
                    <SheetDescription>{t("choose_stage_carefully", "Consultez la progression ou choisissez une étape autorisée.")}</SheetDescription>
                  </SheetHeader>
                  <div className="mt-5 space-y-2">
                    {PIPELINE_STAGES.map((stage, index) => {
                      const StageIcon = stage.icon;
                      const isPast = index < currentStageIndex;
                      const isCurrent = index === currentStageIndex;
                      return (
                        <button
                          key={stage.key}
                          type="button"
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl border px-3 text-left",
                            isCurrent ? "min-h-16 border-primary bg-primary/5 py-3" :
                            isPast ? "min-h-14 border-green-200 bg-green-50/40 py-2" :
                            "min-h-14 border-border bg-muted/30 py-2 opacity-70"
                          )}
                          onClick={() => {
                            if (isPast) handleSetStatus(stage.key);
                            setMobileStagesOpen(false);
                          }}
                          disabled={isUpdating || !isPast}
                        >
                          <span className={cn(
                            "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2",
                            isPast ? "border-green-500 bg-green-50 text-green-600" :
                            isCurrent ? "border-primary bg-primary/10 text-primary" : "border-border bg-muted text-muted-foreground"
                          )}>
                            {isPast ? <CheckCircle2 className="h-5 w-5" /> : <StageIcon className="h-5 w-5" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{t("stage_" + stage.key)}</span>
                            <span className="block text-xs text-muted-foreground">
                              {isPast ? t("completed", "Terminé") : isCurrent ? t("current_stage") : t("upcoming", "À venir")}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-6 border-t pt-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-red-700">
                      {t("sensitive_actions", "Actions sensibles")}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full border-red-200 text-red-600 hover:bg-red-50"
                      onClick={() => {
                        setMobileStagesOpen(false);
                        setCancelDialogOpen(true);
                      }}
                      data-testid="button-mobile-request-cancellation"
                    >
                      <XCircle className="mr-2 h-4 w-4" /> {t("request_cancellation")}
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
            )}
          </div>
          {shouldShowMachineAssignment && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr] gap-3 rounded-lg border bg-muted/20 p-3" data-testid="stage-machine-assignment">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="stage-machine-select">{t("machine_name")}</label>
                <Select value={stageMachineId} onValueChange={setStageMachineId}>
                  <SelectTrigger id="stage-machine-select" className="h-9" data-testid="select-stage-machine">
                    <SelectValue placeholder={t("select_machine", "Select machine")} />
                  </SelectTrigger>
                  <SelectContent>
                    {activeMachines.map((machine: any) => (
                      <SelectItem key={machine.id} value={String(machine.id)}>
                        {machine.name} ({machine.capacityKg} kg)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="stage-weight-kg">{t("weight_kg", "Weight (kg)")}</label>
                <Input
                  id="stage-weight-kg"
                  type="number"
                  min="0"
                  step="0.01"
                  value={stageWeightKg}
                  onChange={(event) => setStageWeightKg(event.target.value)}
                  data-testid="input-stage-weight"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="stage-duration-minutes">{t("cycle_minutes", "Cycle min")}</label>
                <Input
                  id="stage-duration-minutes"
                  type="number"
                  min="0"
                  value={stageDurationMinutes}
                  onChange={(event) => setStageDurationMinutes(event.target.value)}
                  data-testid="input-stage-duration"
                />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-3" role="note" data-testid="stage-machine-save-hint">
                {t("machine_assignment_save_hint")}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">{t("services_card_title")}</CardTitle>
              <div className="rounded-md border bg-muted/30 px-3 py-1.5 text-xs font-semibold text-muted-foreground" data-testid="text-order-total-service-quantity">
                {t("service_quantity", "Service quantity")}: <span className="font-mono text-foreground">{serviceQuantitySummary || "0"}</span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {order.items?.map((item: any) => (
                <div key={item.id} className="flex justify-between items-center p-2 bg-muted/30 rounded-lg text-sm">
                  <div>
                    <span className="font-medium">{item.service?.name}</span>
                    <span className="text-muted-foreground ml-2">x{formatExactDecimal(item.quantity, i18n.language)}</span>
                  </div>
                  <span className="font-mono font-semibold">{symbol}{Number(item.lineTotal??Number(item.priceAtOrder)*item.quantity).toFixed(2)}</span>
                </div>
              ))}
              {order.intake?.benefit && Number(order.intake.benefit)!==0&&<div className="flex justify-between p-2 text-sm text-emerald-700"><span>{t("subscription_coverage")}</span><b>{formatExactMoney(-Number(order.intake.benefit),symbol,i18n.language)}</b></div>}
              {order.intake?.trips.map((trip:import("@shared/order-intake").IntakeSnapshot["trips"][number])=><div key={trip.kind} className="rounded-lg bg-muted/40 p-2 text-sm">
                <div className="flex justify-between"><b>{t("trip_"+trip.kind)} · {trip.day}</b><span>{trip.included?t("plan_included"):formatExactMoney(trip.amount,symbol,i18n.language)}</span></div>
                <span>{[trip.mode==="zone"?trip.zone:t("manual_rate"),trip.address,trip.driver,trip.memo].filter(Boolean).join(" · ")}</span>
              </div>)}
              {order.intake?.note&&<p className="break-words p-2 text-sm">{order.intake.note}</p>}
              {Number(order.discountAmount ?? order.discount ?? 0) > 0 && (
                <div className="flex justify-between items-center p-2 text-sm text-red-600">
                  <span>{t("discount")}</span>
                  <span className="font-mono">-{symbol}{Number(order.discountAmount ?? order.discount ?? 0).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between items-center p-3 bg-primary/5 rounded-lg font-bold">
                <span>{t("total")}</span>
                <span className="font-mono text-primary">{symbol}{Number(order.totalAmount).toFixed(2)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                {t("garment_checklist")}
                {hasReturnedItems && <Badge variant="outline" className="border-orange-300 text-orange-600">{t("returns_pending")}</Badge>}
              </CardTitle>
              <div className="rounded-md border bg-muted/30 px-3 py-1.5 text-xs font-semibold text-muted-foreground" data-testid="text-order-total-registered-garments">
                {t("total_registered_items", "Total registered items")}: <span className="font-mono text-foreground">{totalRegisteredGarments}</span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {order.garmentItems?.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">{t("no_garment_items")}</p>
            ) : (
              <div className="space-y-2">
                {order.requiresGarmentVerification && (
                  <div className="rounded-lg border bg-primary/5 p-3 text-sm" data-testid="garment-verification-summary">
                    <p className="font-semibold">{t("garment_internal_qc", "Internal quality and quantity control")}: {qualityCheckedCount}/{totalRegisteredGarments}</p>
                    <p className="text-muted-foreground">{t("garment_controls_optional")}</p>
                    <p>{t("garment_customer_handover", "Counted with customer")}: {handedOverCount}/{totalRegisteredGarments}</p>
                    {!qualityCheckOpen && <p className="text-muted-foreground">{t("garment_qc_wait", "Checks open at the ironing stage")}</p>}
                  </div>
                )}
                {order.garmentItems?.map((g: any) => (
                  <div key={g.id} className={cn(
                    "flex flex-col gap-2 p-2 rounded-lg text-sm lg:flex-row lg:items-center lg:justify-between",
                    g.returnedForTreatment && !g.resolvedAt ? "bg-orange-50 dark:bg-orange-950/10 border border-orange-200" : "bg-muted/30"
                  )} data-testid={`garment-item-${g.id}`}>
                    <div className="flex items-center gap-2">
                      {g.color && <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-border" style={{ background: garmentColorSwatch(g.color) || "transparent" }} aria-hidden="true" />}
                      <span>{formatExactDecimal(g.quantity, i18n.language)}x {g.itemName}{g.color ? ` · ${GARMENT_COLOR_VALUES.has(g.color) ? t(`color_${g.color}`) : g.color}` : ""}</span>
                      {g.returnedForTreatment && !g.resolvedAt && (
                        <Badge variant="outline" className="text-[10px] border-orange-300 text-orange-600">
                          <RotateCcw className="w-3 h-3 mr-1" /> {t("returned_label")} {g.returnStage}
                        </Badge>
                      )}
                      {g.resolvedAt && (
                        <Badge variant="outline" className="text-[10px] border-green-300 text-green-600">{t("resolved")}</Badge>
                      )}
                    </div>
                    {order.requiresGarmentVerification && (
                      <div className="flex flex-wrap gap-3" data-testid={`garment-verification-${g.id}`}>
                        {(["quality", "handover"] as const).map((phase) => {
                          const value = Number(phase === "quality" ? g.qualityCheckedQuantity : g.handedOverQuantity) || 0;
                          const enabled = phase === "quality" ? qualityCheckOpen : customerHandoverOpen;
                          const blocked = !enabled || checkingGarment !== null || (g.returnedForTreatment && !g.resolvedAt);
                          return <div key={phase} className="rounded-md border bg-background px-2 py-1" aria-label={phase === "quality" ? t("garment_internal_qc", "Internal QC") : t("garment_customer_handover", "With customer")}>
                            <span className="mr-2 text-xs font-medium">{phase === "quality" ? t("garment_internal_qc_short", "Internal QC") : t("garment_customer_handover_short", "With customer")}</span>
                            <Button size="icon" variant="outline" className="h-7 w-7" disabled={blocked || value === 0} onClick={() => handleGarmentVerification(g.id, phase, value - 1)} aria-label={`${phase} ${g.itemName}: -1`}>−</Button>
                            <span className="inline-block min-w-12 text-center font-mono">{value}/{formatExactDecimal(g.quantity, i18n.language)}</span>
                            <Button size="icon" variant="outline" className="h-7 w-7" disabled={blocked || value >= Number(g.quantity)} onClick={() => handleGarmentVerification(g.id, phase, value + 1)} aria-label={`${phase} ${g.itemName}: +1`}>+</Button>
                          </div>;
                        })}
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      {g.returnedForTreatment && !g.resolvedAt ? (
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleResolveReturn(g.id)} data-testid={`button-resolve-${g.id}`}>
                          {t("resolve_return")}
                        </Button>
                      ) : !g.resolvedAt && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-orange-600"
                          onClick={() => setReturnGarmentId(g.id)}
                          data-testid={`button-return-${g.id}`}
                        >
                          <RotateCcw className="w-3 h-3 mr-1" aria-hidden="true" /> {t("internal_return_to_production")}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {returnGarmentId && (
              <div className="mt-4 p-3 border rounded-lg bg-muted/20 space-y-3" data-testid="return-form">
                <p className="text-sm font-medium">{t("flag_for_return")}</p>
                <Select value={returnStage} onValueChange={setReturnStage}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="washing">{t("rewash")}</SelectItem>
                    <SelectItem value="stain_treatment">{t("stage_stain_treatment")}</SelectItem>
                    <SelectItem value="ironing">{t("reironing")}</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  placeholder={t("notes_optional")}
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  data-testid="input-return-notes"
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleMarkReturned} data-testid="button-confirm-return">{t("confirm_return")}</Button>
                  <Button size="sm" variant="outline" onClick={() => setReturnGarmentId(null)}>{t("cancel")}</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {order.status === "delivered" && (userRole !== "custom" || canAccess("qualityOperations")) && (
        <PostDeliveryReturnPanel
          orderId={orderId}
          garments={order.garmentItems || []}
          isManager={isManager || (userRole === "custom" && canWrite("qualityOperations"))}
          readOnly={userRole === "custom" && !canWrite("qualityOperations")}
        />
      )}

      {order.statusHistory && order.statusHistory.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t("status_history_title")}</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {order.statusHistory.map((entry: any) => (
                <div key={entry.id} className="flex items-center gap-3 text-sm p-2 bg-muted/20 rounded">
                  <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
                  <StatusBadge status={entry.status} />
                  <span className="text-muted-foreground">{entry.changedAt ? formatBusinessDateTime(entry.changedAt) : ""}</span>
                  {entry.notes && <span className="text-muted-foreground italic">- {entry.notes === "Order created" ? t("order_created_history") : entry.notes}</span>}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {order.corrections && order.corrections.length > 0 && (
        <Card data-testid="order-correction-history">
          <CardHeader><CardTitle className="text-base">{t("correction_history")}</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {order.corrections.map((entry: any) => (
                <li key={entry.id} className="rounded-lg border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{entry.reason}</p>
                    <time className="text-xs text-muted-foreground" dateTime={entry.createdAt || undefined}>
                      {entry.createdAt ? formatBusinessDateTime(entry.createdAt) : ""}
                    </time>
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                    {correctionSummary(entry, t, symbol).map((change) => <li key={change}>{change}</li>)}
                  </ul>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      {(() => {
        const pickupCost = Number(order.pickupCost || 0);
        const discount = Number(order.discountAmount ?? order.discount ?? 0);
        const originalSubtotal = Number(order.originalPrice || 0) || (Number(order.totalAmount) + discount - pickupCost);
        return (
          <Card className="border-primary/20 bg-primary/2">
            <CardHeader className="pb-3"><CardTitle className="text-base">{t("balance_due")}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {originalSubtotal > 0 && (
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{t("subtotal")}</span>
                  <span className="font-mono">{symbol}{originalSubtotal.toFixed(2)}</span>
                </div>
              )}
              {discount > 0 && (
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{t("discount")}</span>
                  <span className="font-mono text-destructive">-{symbol}{discount.toFixed(2)}</span>
                </div>
              )}
              {pickupCost > 0 && (
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{t("transport")}</span>
                  <span className="font-mono text-blue-600">+{symbol}{pickupCost.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold border-t pt-2">
                <span>{t("total")}</span>
                <span className="font-mono">{symbol}{Number(order.totalAmount).toFixed(2)}</span>
              </div>
              {totalPaid > 0 && (
                <div className="flex justify-between text-sm text-green-700 dark:text-green-400">
                  <span>{t("advance_payment_made")}</span>
                  <span className="font-mono font-semibold">-{symbol}{totalPaid.toFixed(2)}</span>
                </div>
              )}
              <div className={`flex justify-between text-base font-bold border-t pt-2 ${balanceDue === 0 ? "text-green-600" : "text-destructive"}`}>
                <span>{t("balance_due")}</span>
                <span className="font-mono">{balanceDue === 0 ? `✓ ${t("fully_paid_label")}` : `${symbol}${balanceDue.toFixed(2)}`}</span>
              </div>
            </CardContent>
          </Card>
        );
      })()}

      <Card>
        <CardHeader><CardTitle className="text-base">{t("payment_history_title")}</CardTitle></CardHeader>
        <CardContent>
          {order.payments?.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">{t("no_payments_recorded")}</p>
          ) : (
            <div className="space-y-2">
              {order.payments?.map((p: any) => (
                <div key={p.id} className="flex items-center justify-between p-2 bg-muted/30 rounded-lg text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{t(p.method, { defaultValue: p.method })}</span>
                    {p.isAdvance && (
                      <span className="text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                        {t("advance_badge")}
                      </span>
                    )}
                    {p.reference && <span className="text-xs text-muted-foreground">{t("ref_label")} {p.reference}</span>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-green-600">{symbol}{Number(p.amount).toFixed(2)}</span>
                    <span className="text-xs text-muted-foreground">{p.date ? formatLocalDate(p.date, "MMM d") : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("request_cancellation")}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">{t("cancellation_review_note")}</p>
            <Textarea
              placeholder={t("cancellation_reason_placeholder")}
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              rows={3}
              data-testid="textarea-cancel-reason"
            />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setCancelDialogOpen(false)}>{t("cancel")}</Button>
              <Button variant="destructive" onClick={handleRequestCancellation} disabled={!cancelReason.trim()} data-testid="button-submit-cancellation">
                {t("submit_request")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("reject_cancellation")}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">{t("rejection_review_note")}</p>
            <Textarea
              placeholder={t("rejection_note_placeholder")}
              value={rejectionNote}
              onChange={e => setRejectionNote(e.target.value)}
              rows={3}
              data-testid="textarea-rejection-note"
            />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setRejectDialogOpen(false)}>{t("cancel")}</Button>
              <Button onClick={handleRejectCancellation} data-testid="button-submit-rejection">{t("reject_cancellation")}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deliverDialogOpen} onOpenChange={setDeliverDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("mark_as_delivered")}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="break-words font-semibold">{order.customer?.name} · {orderDisplayId(order)}</p>
            <p className="text-sm text-muted-foreground">{t("desk_confirm")}</p>

            {order.pickupDate && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-lg px-3 py-2">
                <CalendarCheck className="w-4 h-4 flex-shrink-0" />
                <span>{t("expected_by")}: <strong>{formatBusinessDateTime(order.pickupDate)}</strong></span>
              </div>
            )}

            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setDeliverDialogOpen(false)}>{t("cancel")}</Button>
              <Button onClick={handleMarkDelivered} disabled={!deliveryAllowed || isUpdating || delivering || readOnly} data-testid="button-confirm-deliver">
                <CalendarCheck className="w-4 h-4 mr-1" /> {t("confirm_delivery")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

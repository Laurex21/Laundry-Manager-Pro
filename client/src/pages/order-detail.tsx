import { orderWhatsAppPhone, type WhatsAppAction } from "@shared/order-whatsapp";
import { authorizeWhatsApp, contactError, phoneProblem, statusMessage } from "@/lib/order-whatsapp";
import { classicOrderNumber, orderIdentity } from "@shared/order-identifiers";
import { Initials, MoreActions, useOrderAccess, useOrderLabels } from "@/components/order-workspace";
import { outstanding } from "@/lib/order-workspace";
import { PackageCheck, HandCoins, ReceiptText, Check, Shirt, NotebookPen } from "lucide-react";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { requestReceipt } from "@/lib/receipt-request";
import { OrderIdentity } from "@/components/order-identity";
import { formatExactDecimal, addDecimals, formatExactMoney, multiplyDecimal } from "@shared/exact-decimal";
import { accessCopy, failureKind, historicalSite } from "@/lib/access-feedback";
import { checkGarments } from "@/lib/check-garments";
import { canDeliverGarments } from "@shared/garment-delivery";
import { OrderReceiptTools, exportOrderReceipt } from "@/components/order-receipt-tools";
import { ReceiptDownloadMenu } from "@/components/receipt-download-menu";
import { downloadReceiptDocument, type ReceiptFormat } from "@/lib/receipt-export";
import { useState, useEffect, useRef } from "react";
import { useLocation, useRoute, useSearch, Link } from "wouter";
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
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { clientTimeZoneHeaders, queryClient } from "@/lib/queryClient";
import { downloadRecordedPaymentReceipt, generateDepositReceipt, generateThermalDepositReceipt, renderReceiptInPrintWindow, reserveReceiptPrintWindow } from "@/lib/receipt";
import { receiptSettingsForOrder } from "@/lib/receipt-settings";
import { orderDisplayId, orderDisplayLabel } from "@/lib/order-display";
import { compatibleMachine } from "@shared/workshop";
import { formatPickup, formatDeposit, formatPayment, formatOrderInstant } from "@shared/order-dates";

import { PRODUCTION_STAGES, isMachineStage, normalizeProductionStatus } from "@shared/production-workflow";
import { garmentColorSwatch, GARMENT_COLOR_VALUES } from "@/lib/garment-colors";
import { PostDeliveryReturnPanel } from "@/components/post-delivery-return-panel";

const PIPELINE_STAGES = PRODUCTION_STAGES;

function getStageIndex(status: string): number {
  const normalizedStatus = normalizeProductionStatus(status);
  const idx = PIPELINE_STAGES.findIndex(s => s.key === normalizedStatus);
  return idx >= 0 ? idx : 0;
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
  const searchParams=new URLSearchParams(useSearch());
  const handover = searchParams.get("handover") === "1";
  const target=searchParams.get("target")||"";
  const [machineStage,setMachineStage]=useState("");
  const tab=searchParams.get("panel") || (handover?"handover":"services");
  const [,navigate]=useLocation();
  const label=useOrderLabels();
  const access=useOrderAccess();

  const [invoiceOpen,setInvoiceOpen]=useState(false);
  const [notification,setNotification]=useState<WhatsAppAction|null>(null);
  const [preparing,setPreparing]=useState(false);
  const [backward,setBackward]=useState("");
  const [bulk,setBulk]=useState(false);
  const [returning,setReturning]=useState(false);
  const [phase,setPhase]=useState<"quality"|"handover">("handover");
  const actionLock=useRef(false);
  const { data: order, error, isLoading, isFetching } = useOrder(orderId, true);
  const { mutate: updateStatus, isPending: isUpdating } = useUpdateOrderStatus();
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const { toast } = useToast();
  const { isOwner, userRole, user, hasFeature, canAccess, canWrite, currentSite, allSites, planSlug } = useAuth();
  const { data: settings } = useQuery<any>({ queryKey: ["/api/settings", planSlug] });
  const { data: machines } = useQuery<any[]>({ queryKey: ["/api/machines"], refetchOnMount: "always", enabled: !!user && canAccess("machines") && hasFeature("machines") && !historicalSite(user, order?.siteId) });
  const isManager = userRole === "manager" || isOwner;

  const [returnGarmentId, setReturnGarmentId] = useState<number | null>(null);
  const [checkingGarment, setCheckingGarment] = useState<string | null>(null);
  const [returnStage, setReturnStage] = useState("washing");
  const [returnNotes, setReturnNotes] = useState("");

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectionNote, setRejectionNote] = useState("");
  const [deliverDialogOpen, setDeliverDialogOpen] = useState(false);
  const [delivering, setDelivering] = useState(false);

  const [stageMachineId, setStageMachineId] = useState("");
  const [stageWeightKg, setStageWeightKg] = useState("");
  const [stageDurationMinutes, setStageDurationMinutes] = useState("");
  const [mobileStagesOpen, setMobileStagesOpen] = useState(false);
  const [isDownloadingReceipt, setIsDownloadingReceipt] = useState(false);
  const [isReviewingCancellation, setIsReviewingCancellation] = useState(false);
  useEffect(()=>{
    setPhase(tab==="handover"?"handover":"quality");
    setInvoiceOpen(tab==="invoice");
    setNotification(tab==="notify" ? "contactCustomer" : tab==="send-invoice" ? "sendInvoice" : null);
    setCancelDialogOpen(tab==="cancel");
    const withTarget=tab==="stage"&&isMachineStage(target);
    setMachineStage(withTarget?target:"");
    setMobileStagesOpen(!withTarget&&tab==="stage");
    setDeliverDialogOpen(false);
    setReturnGarmentId(null);
    setStageMachineId("");
    setCancelReason("");
    setApproveDialogOpen(false);
    setRejectDialogOpen(false);
    setBackward("");
    setReturnNotes("");
    setRejectionNote("");
    setStageWeightKg("");
    setStageDurationMinutes("");
  },[tab,orderId,target]);
  useEffect(()=>{
    setStageMachineId("");
    setStageWeightKg("");
    setStageDurationMinutes("");
  },[order?.status]);
  useEffect(()=>{
    setApproveDialogOpen(false);
    setRejectDialogOpen(false);
    setRejectionNote("");
    if (tab === "review" && order?.status === "cancellation_requested") {
      document.querySelector('[data-testid="cancellation-requested-alert"]')?.scrollIntoView({block:"center"});
    }
  },[order?.cancellationRequestedAt,order?.status,tab]);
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

  const rights=access(order);
  const formatBusinessDateTime = (value: Date|string) => formatOrderInstant(value, order.intake?.timeZone);
  const readOnly = !canWrite("orders") || historicalSite(user, order.siteId);
  const receiptSettings = receiptSettingsForOrder(settings, i18n.language, order.siteId, currentSite, allSites, planSlug);
  const currentStageIndex = getStageIndex(order.status);
  const nextPipelineStage = PIPELINE_STAGES[currentStageIndex + 1];
  const activeMachines = machines?.filter((machine: any) => machine.status === "active" && !machine.cycleReserved && machine.siteId === order.siteId && compatibleMachine(machineStage || nextPipelineStage?.key, machine.type)) ?? [];
  const canAssignMachine = rights.process && canAccess("machines") && canWrite("machines") && hasFeature("machines");
  const shouldShowMachineAssignment = canAssignMachine && isMachineStage(machineStage||nextPipelineStage?.key) && activeMachines.length>0;
  const machineInvalid = shouldShowMachineAssignment && (
    (stageMachineId && !activeMachines.some((m:any)=>String(m.id)===stageMachineId)) ||
    ((stageWeightKg!==""||stageDurationMinutes!=="")&&!stageMachineId) ||
    Number(stageWeightKg)<0 || Number(stageDurationMinutes)<0 || !Number.isInteger(Number(stageDurationMinutes))
  );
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
  const deliveryAllowed = canDeliverGarments(order.garmentItems || []);
  const qualityCheckOpen = currentStageIndex >= getStageIndex("ironing") && !["delivered", "cancelled", "cancellation_requested"].includes(order.status);
  const customerHandoverOpen = order.status === "ready";
  const totalPaid = (order.payments || []).reduce((sum: number, payment: any) => sum + Number(payment.amount), 0);
  const balanceDue = Math.max(0, Number(order.totalAmount) - totalPaid);

  const balance=outstanding(order);
  const inHandover=tab==="handover" && rights.deliver;
  const checking=checkingGarment!==null||bulk||returning;
  const activePhase=inHandover?phase:"quality";
  const checked=activePhase==="quality"?qualityCheckedCount:handedOverCount;
  const mayCheck=rights.check && (activePhase==="quality"?qualityCheckOpen:customerHandoverOpen);
  const screen=["services","garments","history"].includes(tab)?tab:tab==="receipts"?"history":"services";
  const showReturns=tab==="returns" && rights.returns;
  function action(key:string){
    if(key==="invoice")setInvoiceOpen(true);
    else if(key==="notify")setNotification("contactCustomer");
    else if(key==="send-invoice")setNotification("sendInvoice");
    else if(key==="cancel")setCancelDialogOpen(true);
    else if(key==="stage")setMobileStagesOpen(true);
    else if(key==="review")document.querySelector('[data-testid="cancellation-requested-alert"]')?.scrollIntoView({block:"center"});
    else navigate("/orders/"+orderId+"?panel="+key);
  }

  const readyWhatsAppPhone = orderWhatsAppPhone(order.customer?.phone);
  const problem = phoneProblem(order.customer?.phone,i18n.language);
  const mayNotify = notification==="contactCustomer" ? rights.contact : notification==="sendInvoice" && rights.sendInvoice;
  const statusText = () => statusMessage(i18n.language,order.customer?.name,settings?.businessName || "Xpress Pro",
    orderDisplayLabel(order,i18n.language), t("stage_"+normalizeProductionStatus(order.status)));
  const contactLabel = label("Contacter sur WhatsApp","Contact on WhatsApp","Contactar pelo WhatsApp");
  const invoiceLabel = label("Envoyer la facture sur WhatsApp","Send invoice on WhatsApp","Enviar fatura pelo WhatsApp");

  function handleAdvanceStatus() {
    const stage = (canAssignMachine && machineStage) || nextPipelineStage?.key;
    if (machineInvalid || !stage || !rights.process || stage === "delivered" || stage===order.status || isUpdating) return;
    updateStatus({
      id: orderId,
      status: stage,
      machineId: shouldShowMachineAssignment && stageMachineId ? Number(stageMachineId) : undefined,
      weightProcessed: shouldShowMachineAssignment && stageWeightKg || undefined,
      cycleDurationMinutes: shouldShowMachineAssignment && stageDurationMinutes ? Number(stageDurationMinutes) : undefined,
    });
  }

  function handleSetStatus(status: string) {
    if(!rights.process||isUpdating||status===order.status) return;
    if(status==="delivered"){
      if(rights.deliver)action("handover");
      return;
    }
    if(isMachineStage(status)&&canAssignMachine){if(status!==nextPipelineStage?.key){setStageMachineId("");setStageWeightKg("");setStageDurationMinutes("")}setMachineStage(status);return;}
    if(getStageIndex(status)<currentStageIndex){setBackward(status);return;}
    if(status===nextPipelineStage?.key)handleAdvanceStatus();
    else updateStatus({ id:orderId,status });
  }

  function refreshWorkshop(){
    void queryClient.invalidateQueries({queryKey:["/api/workshop"]});
    void queryClient.invalidateQueries({queryKey:["/api/production-cycles/candidates"]});
  }
  async function verifyAll(){
    if(!mayCheck||checking||hasReturnedItems||actionLock.current)return;
    actionLock.current=true;
    setBulk(true);
    try {
      await checkGarments(orderId,order.siteId,activePhase,order.garmentItems??[]);
    }catch(err){
      toast({title:t("error"),description:err instanceof Error?err.message:t("verification_failed"),variant:"destructive"});
    }finally{
      await queryClient.invalidateQueries({ queryKey:["/api/orders/:id",orderId] });
      refreshWorkshop();
      setBulk(false);actionLock.current=false;
    }
  }
  async function saveVerification(garmentId:number,phase:"quality"|"handover",quantity:number){
    const item=order.garmentItems.find((g:{id:number})=>g.id===garmentId);
    const expectedQuantity=phase==="quality"?item.qualityCheckedQuantity:item.handedOverQuantity;
    const res=await fetch("/api/garment-items/"+garmentId+"/verification",{
      method:"PATCH",headers:{"Content-Type":"application/json"},credentials:"include",body:JSON.stringify({phase,quantity,expectedQuantity}),
    });
    if(!res.ok)throw new Error((await res.json().catch(()=>null))?.message||t("verification_failed"));
  }
  async function handleGarmentVerification(garmentId:number,phase:"quality"|"handover",quantity:number){
    if(!rights.check||checking||actionLock.current)return;
    actionLock.current=true;
    setCheckingGarment(garmentId+"-"+phase);
    try{
      await saveVerification(garmentId,phase,quantity);
    }catch(err){
      toast({title:t("error"),description:err instanceof Error?err.message:t("verification_failed"),variant:"destructive"});
    }finally{
      await queryClient.invalidateQueries({queryKey:["/api/orders/:id",orderId]});
      refreshWorkshop();actionLock.current=false;setCheckingGarment(null);
    }
  }
  async function handleMarkReturned() {
    if (!returnGarmentId || checking || !rights.check) return;
    setReturning(true);
    try {
      const res = await fetch(`/api/garment-items/${returnGarmentId}/return`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnStage, returnNotes }),
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      queryClient.invalidateQueries({queryKey:["/api/orders"]});
      toast({ title: t("garment_flagged"), description: t("garment_flagged_desc") });
      queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
      setReturnGarmentId(null);
      setReturnNotes("");
    } catch {
      toast({ title: t("error"), description: t("failed_flag_garment"), variant: "destructive" });
    } finally {refreshWorkshop();setReturning(false)}
  }

  async function handleResolveReturn(garmentId: number) {
    if(checking||!rights.check)return;
    setReturning(true);
    try {
      const res = await fetch(`/api/garment-items/${garmentId}/resolve`, {
        method: "PATCH",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      queryClient.invalidateQueries({queryKey:["/api/orders"]});
      toast({ title: t("resolved"), description: t("garment_return_resolved") });
      queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] });
    } catch {
      toast({ title: t("error"), description: t("failed_resolve"), variant: "destructive" });
    } finally {refreshWorkshop();setReturning(false)}
  }

  async function handleDownloadReceipt(format: ReceiptFormat = "html") {
    if (isDownloadingReceipt) return;
    setIsDownloadingReceipt(true);
    try {
      const html = await requestReceipt(`/api/orders/${orderId}/subscriber-receipt?format=a4`, async response => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("Receipt unavailable");
        return response.text();
      }, {headers:clientTimeZoneHeaders()});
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
      const subscriberReceipt = await fetch(`/api/orders/${orderId}/subscriber-receipt?format=thermal80`, { credentials: "include", headers:clientTimeZoneHeaders() });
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
    const { reference } = orderIdentity(order);
    const displayId = classicOrderNumber(order) || orderDisplayId(order);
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
        ...(reference ? [reference] : []),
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
        ...(reference ? [reference] : []),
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
      ...(reference ? [reference] : []),
      `Invoice status: total ${totalText}, paid ${paidText}, balance ${balanceText}.`,
      "Your receipt/invoice is attached to this message.",
      "",
      "Thank you.",
    ].join("\n");
  }

  async function handleNotifyCustomer() {
    if (!notification || !mayNotify || preparing || !readyWhatsAppPhone) return;
    setPreparing(true);
    try {
      if (!await authorizeWhatsApp(order,notification)) throw new Error("Unavailable");
      if (notification==="sendInvoice") {
        try {
          if(order.intake)await exportOrderReceipt({order,symbol,settings:receiptSettings},"html");
          else await generateDepositReceipt(order, symbol, receiptSettings, "download");
        } catch {
          toast({title:t("error"),description:t("receipt_failed"),variant:"destructive"});
          return;
        }
      }
      setNotification(null);
      openWhatsApp({phone:readyWhatsAppPhone,text:notification==="sendInvoice" ? buildCustomerWhatsAppMessage() : statusText()});
    } catch {
      toast({title:t("error"),description:contactError(i18n.language),variant:"destructive"});
    } finally { setPreparing(false); }
  }

  async function processCancellation(action: "request" | "approve" | "reject") {
    const requesting = action === "request";
    if (isReviewingCancellation || isUpdating || (requesting ? !rights.request || !cancelReason.trim() : !rights.review)) return;
    setIsReviewingCancellation(true);
    try {
      const body = requesting ? { reason: cancelReason.trim() } : {
        requestedAt: order?.cancellationRequestedAt || undefined,
        ...(action === "reject" ? { note: rejectionNote.trim() } : {}),
      };
      const res = await fetch(`/api/orders/${orderId}/${action}-cancellation`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), credentials: "include",
      });
      const payload = await res.json().catch(() => null);
      if (res.status === 409) {
        setApproveDialogOpen(false);
        setRejectDialogOpen(false);
      }
      if (!res.ok) throw new Error(res.status === 409 ? t("cancellation_conflict") : payload?.message || t("error"));
      queryClient.setQueryData(["/api/orders/:id", orderId], (current: any) => ({ ...(current || {}), ...payload }));
      toast({
        title: t(requesting ? "cancellation_requested" : action === "approve" ? "approve_cancellation" : "reject_cancellation"),
        description: t(requesting ? "cancellation_request_sent" : action === "approve" ? "order_cancelled_desc" : "cancellation_rejected_desc"),
      });
      setCancelDialogOpen(false);
      setCancelReason("");
      setApproveDialogOpen(false);
      setRejectDialogOpen(false);
      setRejectionNote("");
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message, variant: "destructive" });
    } finally {
      // Another reviewer may already have processed this request.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/orders/:id", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/orders"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/customer-subscription-summaries"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription-dashboard"] }),
        invalidateFinancialQueries(queryClient),
      ]);
      setIsReviewingCancellation(false);
    }
  }

  async function handleMarkDelivered() {
    if (checking || isFetching || error || delivering || order?.status !== "ready" || readOnly || !deliveryAllowed) return;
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
        navigate("/orders/"+orderId,{replace:true});
      }
    } catch (error: any) { toast({ title: t("error"), description: error?.message, variant: "destructive" }); }
    finally { setDelivering(false); }
  }


  const machineFields=shouldShowMachineAssignment && (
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
                {machineInvalid?label("Sélectionnez une machine et vérifiez le poids et la durée en minutes entières.","Choose a machine and check weight and whole minutes.","Escolha a máquina e verifique o peso e os minutos inteiros."):t("machine_assignment_save_hint")}
              </p>
            </div>
          );
  const collect = rights.charge && balance!==null && Number(balance)>0;
  const receiptActions=(
    <Dialog open={invoiceOpen&&rights.finance} onOpenChange={setInvoiceOpen}>
      <DialogContent className="max-h-[90dvh] w-[95vw] overflow-y-auto rounded-2xl sm:max-w-lg">
        <DialogHeader><DialogTitle>{label("Facture et impression","Invoice and printing","Fatura e impressão")} <OrderIdentity order={order} /></DialogTitle></DialogHeader>
        <div className="flex w-full flex-wrap items-center gap-2" data-testid="order-mobile-actions-grid">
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

        </div>
      </DialogContent>
    </Dialog>
  );
  const person=<Card className="xp-person xp-customer">
    <div className="flex items-center gap-3">
      <Initials name={order.customer?.name}/>
      <div className="min-w-0 flex-1 break-words"><h2>{order.customer?.name||t("unknown")}</h2><p>{order.customer?.phone}</p></div>
      {(rights.contact||rights.sendInvoice)&&<Button variant="outline" className="text-emerald-700 bg-emerald-50 disabled:bg-muted disabled:text-muted-foreground" size="icon" disabled={!!problem}
        title={problem || (rights.contact?contactLabel:invoiceLabel)} aria-label={rights.contact?contactLabel:invoiceLabel}
        aria-describedby={problem?"order-phone-problem":undefined}
        onClick={()=>setNotification(rights.contact?"contactCustomer":"sendInvoice")} data-testid="button-notify-customer-whatsapp"><MessageCircle size={19}/></Button>}
    </div>
    {(rights.contact||rights.sendInvoice)&&problem&&<p id="order-phone-problem">{problem}</p>}
    <div className="xp-pair"><span>{order.intake?.trips?.some((v:any)=>v.kind==="delivery")?label("Livraison prévue","Delivery due","Entrega prevista"):label("Retrait prévu","Collection due","Retirada prevista")}</span><b>{order.pickupDate?formatPickup(order):"—"}</b></div>
    <div className="xp-pair"><span>{label("Dépôt","Intake","Entrada")} · {allSites?.find(s=>s.id===order.siteId)?.name}</span><b>{formatDeposit(order)}</b></div>
    {order.intake?.member&&canAccess("memberships")&&<div className="xp-note text-primary"><Check size={16}/>{label("Abonnement au dépôt","Membership at intake","Assinatura no depósito")}</div>}
    {order.intake?.note&&<div className="xp-note"><NotebookPen size={16}/>{order.intake.note}</div>}
  </Card>;
  const requester = rights.review && <p className="break-words text-sm" data-testid="cancellation-requester">
    {label("Demandée par","Requested by","Solicitado por")} <strong>{order.cancellationRequesterName ||
      label("un compte non identifié","an unidentified account","uma conta não identificada")}</strong>
    {order.cancellationRequestedAt && <> · {formatBusinessDateTime(order.cancellationRequestedAt)}</>}
  </p>;
  const controls=<div className="xp-cta">
    {collect&&<Button variant={inHandover?"outline":"default"} asChild><Link href={"/payments?orderId="+orderId}><HandCoins size={18}/>{label("Encaisser","Collect","Receber")} {formatExactMoney(balance!,symbol,i18n.language)}</Link></Button>}
    {rights.deliver&&(inHandover?
      <Button onClick={()=>setDeliverDialogOpen(true)} disabled={!!returnGarmentId||!deliveryAllowed||checking||isFetching||!!error||isUpdating||delivering} data-testid="button-mark-delivered"><PackageCheck size={17}/>{label("Confirmer la remise","Confirm handover","Confirmar entrega")}</Button>
      :<Button variant={collect?"outline":"default"} onClick={()=>action("handover")} data-testid="open-handover"><PackageCheck size={18}/>{label("Remise","Hand over","Entrega")}</Button>)}
    {rights.process&&!rights.deliver&&nextPipelineStage&&<Button variant={collect?"outline":"default"} disabled={!!machineInvalid||isUpdating} onClick={handleAdvanceStatus} data-testid="button-advance-status">{t("stage_"+nextPipelineStage.key)} →</Button>}
  </div>;
  const garments=(
        <Card>
          <CardHeader className={inHandover&&order.requiresGarmentVerification?"sr-only":""}>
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

                {order.requiresGarmentVerification&&<div className="xp-verification" data-testid="garment-verification-summary">
                  <div className="flex flex-wrap items-center justify-between gap-2"><strong>{checked} / {totalRegisteredGarments} · {activePhase==="quality"?t("garment_internal_qc_short"):t("garment_customer_handover_short")}</strong>
                    {mayCheck&&<Button type="button" variant="ghost" disabled={checking||hasReturnedItems||checked===totalRegisteredGarments} onClick={verifyAll}>{label("Tout cocher","Check all","Conferir tudo")}</Button>}</div>
                  <progress value={checked} max={totalRegisteredGarments||1}/>
                  <p>{t("garment_controls_optional")}</p>
                  {!qualityCheckOpen&&!inHandover&&<p>{t("garment_qc_wait")}</p>}
                </div>}
                {order.garmentItems?.map((g: any, index:number) => (
                  <div key={g.id} className={cn(
                    "flex flex-col gap-2 p-2 rounded-lg text-sm lg:flex-row lg:flex-wrap lg:items-center lg:justify-between",
                    g.returnedForTreatment && !g.resolvedAt ? "bg-orange-50 dark:bg-orange-950/10 border border-orange-200" : "bg-muted/30"
                  )} data-testid={`garment-item-${g.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      {g.color && <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-border" style={{ background: garmentColorSwatch(g.color) || "transparent" }} aria-hidden="true" />}
                      <span>{formatExactDecimal(g.quantity, i18n.language)}x {g.itemName}{g.color ? ` · ${GARMENT_COLOR_VALUES.has(g.color) ? t(`color_${g.color}`) : g.color}` : ""}</span>
                      {g.textileReserve&&<small className="w-full text-muted-foreground">{g.textileReserve}</small>}
                      {order.intake?.lots?.[index]!=null&&<small className="w-full text-muted-foreground">{order.intake.lines?.find((l:any)=>l.serviceId===order.intake.lots[index])?.name} · kg</small>}
                      {g.returnNotes&&<small className="w-full text-muted-foreground">{g.returnNotes}</small>}
                      {g.returnedForTreatment && !g.resolvedAt && (
                        <Badge variant="outline" className="text-[10px] border-orange-300 text-orange-600">
                          <RotateCcw className="w-3 h-3 mr-1" /> {t("returned_label")} {g.returnStage}
                        </Badge>
                      )}
                      {g.resolvedAt && (
                        <Badge variant="outline" className="text-[10px] border-green-300 text-green-600">{t("resolved")}</Badge>
                      )}
                    </div>

                    {order.requiresGarmentVerification&&(()=>{
                      const phase=activePhase;
                      const value=Number((phase==="quality"?g.qualityCheckedQuantity:g.handedOverQuantity)||0);
                      const blocked=!mayCheck||checking||(g.returnedForTreatment&&!g.resolvedAt);
                      const change=(next:number)=>handleGarmentVerification(g.id,phase,next);
                      return <div className="xp-counter" data-testid={"garment-verification-"+g.id}>
                        <Button variant="outline" size="icon" aria-label={"− "+g.itemName} disabled={blocked||value===0} onClick={()=>change(value-1)}>−</Button>
                        <b>{value} / {g.quantity}</b>
                        <Button variant="outline" size="icon" aria-label={"+ "+g.itemName} disabled={blocked||value>=g.quantity} onClick={()=>change(value+1)}>+</Button>
                        <Button size="icon" aria-label={t("garment_checklist")+" · "+g.itemName} aria-pressed={value===g.quantity} variant="outline" disabled={blocked} onClick={()=>change(value===g.quantity?0:g.quantity)}><Check size={16}/></Button>
                      </div>
                    })()}
                    {rights.check&&<div className="flex items-center gap-1">
                      {g.returnedForTreatment && !g.resolvedAt ? (
                        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={checking} onClick={() => handleResolveReturn(g.id)} data-testid={`button-resolve-${g.id}`}>
                          {t("resolve_return")}
                        </Button>
                      ) : !g.resolvedAt && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-orange-600"
                          onClick={() => {setReturnNotes("");setReturnGarmentId(g.id)}}
                          data-testid={`button-return-${g.id}`}
                        >
                          <RotateCcw className="w-3 h-3 mr-1" aria-hidden="true" /> {t("internal_return_to_production")}
                        </Button>
                      )}
                    </div>}
                    </div>
                ))}
              </div>
            )}

            {rights.check&&returnGarmentId && (
              <Dialog open onOpenChange={()=>setReturnGarmentId(null)}><DialogContent data-testid="return-form">
                <DialogHeader><DialogTitle>{order.garmentItems?.find((g:any)=>g.id===returnGarmentId)?.itemName}</DialogTitle></DialogHeader>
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
                  <Button size="sm" disabled={checking} onClick={handleMarkReturned} data-testid="button-confirm-return">{t("confirm_return")}</Button>
                  <Button size="sm" variant="outline" onClick={() => setReturnGarmentId(null)}>{t("cancel")}</Button>
                </div>
              </DialogContent></Dialog>
            )}
          </CardContent>
        </Card>
  );
  const returns=(<>
      {order.status === "delivered" && (userRole !== "custom" || canAccess("qualityOperations")) && (
        <PostDeliveryReturnPanel
          orderId={orderId}
          garments={order.garmentItems || []}
          isManager={!historicalSite(user,order.siteId) && (isManager || (userRole === "custom" && canWrite("qualityOperations")))}
          readOnly={historicalSite(user,order.siteId) || !canWrite("qualityOperations")}
        />
      )}
</>);
  const history=(<>
      {order.statusHistory && order.statusHistory.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t("status_history_title")}</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {order.statusHistory.map((entry: any) => (
                <div key={entry.id} className="flex flex-wrap items-center gap-3 text-sm p-2 bg-muted/20 rounded">
                  <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
                  <StatusBadge status={entry.status} />
                  <span className="text-muted-foreground">{entry.changedAt ? formatBusinessDateTime(entry.changedAt) : ""}</span>
                  {entry.actorName && <strong className="break-words">{entry.actorName}</strong>}
                  {entry.notes && <span className="min-w-0 break-words text-muted-foreground italic">{
                    entry.notes === "Order created" ? t("order_created_history")
                    : entry.notes === "Cancellation approved" ? label("Annulation approuvée","Cancellation approved","Cancelamento aprovado")
                    : entry.notes.replace(/^Cancellation requested: /, t("cancellation_reason")+" · ")
                      .replace(/^Cancellation rejected: /, label("Annulation refusée","Cancellation rejected","Cancelamento recusado")+" · ")
                  }</span>}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {canAccess("machines")&&hasFeature("machines")&&order.machineHistory?.length>0&&<Card className="xp-person">
        <h2>{t("machines")}</h2>
        {order.machineHistory.map((usage:any)=><div className="xp-pair" key={usage.id}>
          <div><b>{usage.name}</b><p>{usage.date&&formatBusinessDateTime(usage.date)}</p></div>
          <b>{formatExactDecimal(usage.weight||0,i18n.language)} kg · {usage.minutes||0} min</b>
        </div>)}
      </Card>}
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
</>);
  const paymentHistory=(
      <Card>
        <CardHeader><CardTitle className="text-base">{t("payment_history_title")}</CardTitle></CardHeader>
        <CardContent>
          {order.payments?.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">{t("no_payments_recorded")}</p>
          ) : (
            <div className="space-y-2">
              {order.payments?.map((p: any) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-2 bg-muted/30 rounded-lg text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t(p.method, { defaultValue: p.method })}</span>
                    {p.isAdvance && (
                      <span className="text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                        {t("advance_badge")}
                      </span>
                    )}
                    {p.collectedByEmployee?.name&&<small>{p.collectedByEmployee.name}</small>}
                    {p.date&&<ReceiptDownloadMenu size="sm" variant="outline" onDownload={async fmt=>downloadRecordedPaymentReceipt(order,p.id,symbol,receiptSettings,fmt)}>{t("receipt_short")}</ReceiptDownloadMenu>}
                    {p.reference && <span className="text-xs text-muted-foreground">{t("ref_label")} {p.reference}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold text-green-600">{symbol}{Number(p.amount).toFixed(2)}</span>
                    <span className="text-xs text-muted-foreground">{p.date ? formatPayment(p,order) : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
  );
  const services=(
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
                    <span className="text-muted-foreground ml-2">{formatExactDecimal(item.quantity, i18n.language)} {item.service?.unit==="kg"?"kg":label("pce(s)","pcs","un.")}</span>
                  </div>
                  <span className="font-mono font-semibold">{formatExactMoney(item.lineTotal??multiplyDecimal(item.priceAtOrder,item.quantity),symbol,i18n.language)}</span>
                </div>
              ))}
              {order.intake?.benefit && Number(order.intake.benefit)!==0&&<div className="flex justify-between p-2 text-sm text-emerald-700"><span>{t("subscription_coverage")}</span><b>{formatExactMoney(-Number(order.intake.benefit),symbol,i18n.language)}</b></div>}
              {order.intake?.trips.map((trip:import("@shared/order-intake").IntakeSnapshot["trips"][number])=><div key={trip.kind} className="rounded-lg bg-muted/40 p-2 text-sm">
                <div className="flex justify-between"><b>{t("trip_"+trip.kind)} · {trip.day}</b><span>{trip.included?t("plan_included"):formatExactMoney(trip.amount,symbol,i18n.language)}</span></div>
                <span>{[trip.mode==="zone"?trip.zone:t("manual_rate"),trip.address,trip.driver,trip.memo].filter(Boolean).join(" · ")}</span>
              </div>)}

              {Number(order.discountAmount ?? order.discount ?? 0) > 0 && (
                <div className="flex justify-between items-center p-2 text-sm text-red-600">
                  <span>{t("discount")}</span>
                  <span className="font-mono">−{formatExactMoney(order.discountAmount ?? order.discount ?? 0,symbol,i18n.language)}</span>
                </div>
              )}
              <div className="flex justify-between items-center p-3 bg-primary/5 rounded-lg font-bold">
                <span>{t("total")}</span>
                <span className="font-mono text-primary">{formatExactMoney(order.totalAmount,symbol,i18n.language)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
  );

  const money=(amount:string|number)=>formatExactMoney(amount,symbol,i18n.language);
  const summary=<Card className="xp-person">
    <div className="flex items-center justify-between gap-2"><h2>{label("Règlement","Payment","Pagamento")}</h2>{rights.active&&<StatusBadge status={order.paymentStatus}/>}</div>
    {!order.intake&&Number(order.pickupCost)>0&&<div className="xp-pair"><span>{t("transport")}</span><b>{money(order.pickupCost)}</b></div>}
    <div className="xp-pair"><span>{t("total")}</span><b>{money(order.totalAmount)}</b></div>
    <div className="xp-pair"><span>{label("Déjà versé","Already paid","Já pago")}</span><b>{money(addDecimals(...(order.payments??[]).map((p:any)=>p.amount)))}</b></div>
    {balance!==null&&<div className="xp-due" data-testid="order-balance"><span>{t("balance_due")}</span><strong>{money(balance)}</strong></div>}
    {collect&&!inHandover&&<p>{label("Paiement partiel ou total","Partial or full payment","Pagamento parcial ou total")}</p>}
  </Card>;
  return (<div className={inHandover?"xp-space xp-detail xp-handover":"xp-space xp-detail"}>
    <Link className="xp-back" href={inHandover?"/orders/"+orderId:"/orders"} data-testid="button-back-orders"><ArrowLeft size={16}/>{inHandover?label("Fiche de commande","Order details","Detalhes do pedido"):t("orders")}</Link>
    <div className="xp-title">
      <div className="flex flex-wrap items-center gap-2"><h1>{inHandover?label("Remise des vêtements","Garment handover","Entrega das roupas"):<OrderIdentity order={order}/>}</h1>{inHandover&&<OrderIdentity order={order} />}<StatusBadge status={order.status}/></div>
      <div className="flex gap-2">{rights.finance&&<Button variant="outline" className="hidden md:flex" onClick={()=>action("invoice")}><ReceiptText size={16}/>{label("Facture","Invoice","Fatura")}</Button>}<MoreActions order={order} detail onAction={action}/></div>
    </div>
    {receiptActions}
    <Dialog open={mayNotify} onOpenChange={open=>{if(!open)setNotification(null)}}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{notification==="sendInvoice"?invoiceLabel:contactLabel}</DialogTitle></DialogHeader>
        <p>{order.customer?.name} · {order.customer?.phone}</p>
        {problem ? <p role="status">{problem}</p> : mayNotify && <>
          <p className="whitespace-pre-line break-words rounded-lg bg-muted p-3 text-sm">{notification==="sendInvoice"?buildCustomerWhatsAppMessage():statusText()}</p>
          {notification==="sendInvoice"&&<p className="text-sm">{t("whatsapp_confirmation_hint")}</p>}
        </>}
        <Button disabled={!!problem||preparing} onClick={handleNotifyCustomer}><MessageCircle size={16}/> {label("Ouvrir WhatsApp","Open WhatsApp","Abrir WhatsApp")}</Button>
      </DialogContent>
    </Dialog>
    <Dialog open={!!backward&&rights.process} onOpenChange={()=>setBackward("")}>
      <DialogContent><DialogHeader><DialogTitle>{label("Revenir à une étape précédente ?","Return to a previous stage?","Voltar a uma etapa anterior?")}</DialogTitle></DialogHeader>
        {backward&&<p>{t("stage_"+PIPELINE_STAGES[currentStageIndex].key)} → {t("stage_"+backward)}</p>}
        <Button disabled={isUpdating} onClick={()=>{updateStatus({id:orderId,status:backward});setBackward("")}}>{t("confirm")}</Button>
      </DialogContent>
    </Dialog>
      {order.correctedFromOrderId && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/20 dark:text-blue-200" role="status">
          {t("corrected_from_order")}{" "}
          <Link href={`/orders/${order.correctedFromOrderId}`} className="font-semibold hover:underline underline-offset-2">
            {order.correctedFrom ? <OrderIdentity order={order.correctedFrom} /> : t("view_order")}
          </Link>
        </div>
      )}

      {order.status === "cancellation_requested" && (
        <Card className="border-red-300 bg-red-50/50 dark:border-red-800 dark:bg-red-950/10" data-testid="cancellation-requested-alert">
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <XCircle className="w-5 h-5 text-red-600" />
            <div className="min-w-0 flex-auto break-words">
              <p className="font-semibold text-red-800 dark:text-red-300">{t("cancellation_requested")}</p>
              {requester}
              {order.cancellationReason && <p className="text-sm text-red-700 dark:text-red-400">{t("cancellation_reason")}: {order.cancellationReason}</p>}
            </div>

            {rights.review&&<div className="flex flex-wrap gap-2">
                <Button size="sm" variant="destructive" onClick={() => setApproveDialogOpen(true)} disabled={isUpdating || isReviewingCancellation} data-testid="button-approve-cancellation">
                  {isReviewingCancellation ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <XCircle className="w-4 h-4 mr-1" />} {t("approve_cancellation")}
                </Button>
                <Button size="sm" variant="outline" disabled={isReviewingCancellation || isUpdating} onClick={() => setRejectDialogOpen(true)} data-testid="button-reject-cancellation">
                  {t("reject_cancellation")}
                </Button>
</div>}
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
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-orange-600" />
            <div>
              <p className="font-semibold text-orange-800 dark:text-orange-300">{t("incomplete_order")}</p>
              <p className="text-sm text-orange-700 dark:text-orange-400">{t("returned_garments_alert")}</p>
            </div>
          </CardContent>
        </Card>
      )}
    {!inHandover&&rights.active&&<>
      <Card className="overflow-hidden" data-testid="pipeline-stepper">
        <CardContent className="xp-progress">
          <div className="flex items-center justify-between gap-2">
            <h2>{label("Suivi du traitement","Progress","Progresso")}</h2>
            {rights.process&&<Button variant="ghost" className="text-xs text-primary px-1" data-testid="button-mobile-all-stages" onClick={()=>setMobileStagesOpen(true)}>{label("Changer d’étape","Change stage","Alterar etapa")} ▾</Button>}
          </div>
          <ol data-testid="pipeline-desktop-timeline">
            {PIPELINE_STAGES.map((stage,index)=><li key={stage.key} className={index<currentStageIndex?"done":index===currentStageIndex?"current":""} aria-current={index===currentStageIndex?"step":undefined}>
              <span>{index<currentStageIndex?<Check size={16}/>:index+1}</span><small>{t("stage_"+stage.key)}</small>
            </li>)}
          </ol>
          <p className="md:hidden text-xs" data-testid="pipeline-mobile-focus">{currentStageIndex+1} / {PIPELINE_STAGES.length} · {t("stage_"+PIPELINE_STAGES[currentStageIndex].key)}</p>
          {rights.process&&<>
              <Sheet open={mobileStagesOpen} onOpenChange={setMobileStagesOpen}>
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
                            handleSetStatus(stage.key);
                            setMobileStagesOpen(false);
                          }}
                          disabled={isUpdating || isCurrent || index>currentStageIndex+1}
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
                </SheetContent>
              </Sheet>
</>}
          {machineStage&&canAssignMachine?<Dialog open onOpenChange={()=>{setMachineStage("");setStageMachineId("");setStageWeightKg("");setStageDurationMinutes("")}}>
            <DialogContent className="w-[95vw] max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader><DialogTitle>{t("stage_"+machineStage)}</DialogTitle></DialogHeader>
              {getStageIndex(machineStage)<currentStageIndex&&<p className="xp-warning">{t("confirm_status_change_title")} · {t("stage_"+PIPELINE_STAGES[currentStageIndex].key)} → {t("stage_"+machineStage)}</p>}
              {machineFields}
              <Button disabled={!!machineInvalid||isUpdating||machineStage===order.status} onClick={()=>{handleAdvanceStatus();setMachineStage("")}}>{t("confirm")}</Button>
            </DialogContent>
          </Dialog>:machineFields}
        </CardContent>
      </Card>
</>}
    <div className="xp-columns">
      <section className="xp-stack">
        {!inHandover&&person}
        {inHandover?<><div className="xp-tabs">
          <button aria-pressed={phase==="quality"} disabled={checking} onClick={()=>setPhase("quality")}>{label("Contrôle qualité","Quality check","Controle de qualidade")} · {qualityCheckedCount}</button>
          <button aria-pressed={phase==="handover"} disabled={checking} onClick={()=>setPhase("handover")}>{label("Remise au client","Handover","Entrega")} · {handedOverCount}</button>
        </div>{garments}</>:<>
          <div className="xp-tabs">
            {[["services",t("services")],["garments",label("Vêtements","Garments","Roupas")+" ("+totalRegisteredGarments+")"],["history",label("Historique","History","Histórico")]].map(([key,name])=><button key={key} aria-pressed={screen===key&&!showReturns} onClick={()=>action(key)}>{name}</button>)}
          </div>
          {showReturns?returns:screen==="services"?services:screen==="garments"?garments:<>{rights.finance&&paymentHistory}{history}</>}
        </>}
      </section>
      <aside className="xp-stack">
        {inHandover&&person}
        {rights.finance&&summary}
        {(collect||rights.process)&&controls}
        {rights.finance&&<Button variant="outline" onClick={()=>action("invoice")}><ReceiptText size={16}/>{label("Facture et impression","Invoice and printing","Fatura e impressão")}</Button>}
        {rights.finance&&<Button variant="ghost" onClick={()=>action("receipts")}><ReceiptText size={16}/>{label("Reçus","Receipts","Recibos")} ({order.payments?.length||0})</Button>}
        {!inHandover&&<Card className="xp-person">
          <h2>{label("Contrôle des vêtements","Garment checks","Verificação das roupas")}</h2>
          {order.requiresGarmentVerification&&<>
            <div className="xp-pair"><span>{t("garment_internal_qc_short")}</span><b>{qualityCheckedCount} / {totalRegisteredGarments}</b></div>
            <div className="xp-pair"><span>{t("garment_customer_handover_short")}</span><b>{handedOverCount} / {totalRegisteredGarments}</b></div>
          </>}
          <Button variant="outline" onClick={()=>action("garments")}><Shirt size={16}/>{label("Vêtements","Garments","Roupas")} · {totalRegisteredGarments}</Button>
        </Card>}
        {rights.returns&&!showReturns&&<Button variant="outline" onClick={()=>action("returns")}><RotateCcw size={16}/>{label("Retour après livraison","After-delivery return","Devolução após entrega")}</Button>}
      </aside>
    </div>
      <Dialog open={rights.request&&cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("request_cancellation")}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">{t("cancellation_review_note")}</p>
            <Textarea
              placeholder={t("cancellation_reason_placeholder")}
              value={cancelReason}
              maxLength={500}
              disabled={isReviewingCancellation}
              onChange={e => setCancelReason(e.target.value)}
              rows={3}
              data-testid="textarea-cancel-reason"
            />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setCancelDialogOpen(false)}>{t("cancel")}</Button>
              <Button variant="destructive" onClick={() => processCancellation("request")} disabled={isUpdating || isReviewingCancellation || !cancelReason.trim()} data-testid="button-submit-cancellation">
                {isReviewingCancellation && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{t("submit_request")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={rights.review && approveDialogOpen} onOpenChange={setApproveDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("approve_cancellation")} <OrderIdentity order={order} /></DialogTitle>
          </DialogHeader>
          <p className="text-sm">{label(
            "La commande sera annulée définitivement. Les versements resteront au journal, sans remboursement automatique.",
            "This permanently cancels the order. Payments stay in the ledger and are not automatically refunded.",
            "O pedido será cancelado definitivamente. Os pagamentos permanecem no diário, sem reembolso automático."
          )}</p>
          {requester}
          {order.cancellationReason && <p className="break-words rounded-md bg-muted p-3 text-sm">{order.cancellationReason}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" disabled={isReviewingCancellation} onClick={() => setApproveDialogOpen(false)}>
              {label("Retour", "Back", "Voltar")}
            </Button>
            <Button variant="destructive" data-testid="confirm-approve-cancellation" disabled={isReviewingCancellation || isUpdating}
              onClick={() => processCancellation("approve")}>
              {t("approve_cancellation")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={rights.review&&rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("reject_cancellation")} <OrderIdentity order={order}/></DialogTitle></DialogHeader>
          {requester}
          {order.cancellationReason && <p className="break-words rounded-md bg-muted p-3 text-sm">{order.cancellationReason}</p>}
          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">{t("rejection_review_note")}</p>
            <Textarea
              placeholder={t("rejection_note_placeholder")}
              value={rejectionNote}
              maxLength={500}
              disabled={isReviewingCancellation}
              onChange={e => setRejectionNote(e.target.value)}
              rows={3}
              data-testid="textarea-rejection-note"
            />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setRejectDialogOpen(false)}>{t("cancel")}</Button>
              <Button disabled={isReviewingCancellation || isUpdating} onClick={() => processCancellation("reject")} data-testid="button-submit-rejection">{t("reject_cancellation")}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={rights.deliver&&deliverDialogOpen} onOpenChange={setDeliverDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("mark_as_delivered")}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <p className="break-words font-semibold">{order.customer?.name} · <OrderIdentity order={order} /></p>
            <p className="text-sm text-muted-foreground">{t("desk_confirm")}</p>

            {order.pickupDate && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-lg px-3 py-2">
                <CalendarCheck className="w-4 h-4 flex-shrink-0" />
                <span>{t("expected_by")}: <strong>{formatPickup(order)}</strong></span>
              </div>
            )}


            {order.requiresGarmentVerification&&handedOverCount<totalRegisteredGarments&&<p>{label("Pointage incomplet","Count incomplete","Contagem incompleta")} · {handedOverCount} / {totalRegisteredGarments}</p>}
            {rights.finance&&balance!==null&&Number(balance)>0&&<div className="xp-warning">{label("La remise laissera un solde impayé de","Handover will leave an unpaid balance of","A entrega deixará um saldo de")} <b>{money(balance)}</b></div>}
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setDeliverDialogOpen(false)}>{t("cancel")}</Button>
              <Button onClick={handleMarkDelivered} disabled={checking || isFetching || !!error || !deliveryAllowed || isUpdating || delivering || readOnly} data-testid="button-confirm-deliver">
                <CalendarCheck className="w-4 h-4 mr-1" /> {t("confirm_delivery")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

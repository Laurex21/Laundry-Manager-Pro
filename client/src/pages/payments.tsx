import { OrderIdentity } from "@/components/order-identity";
import { Initials, useOrderLabels, useOrderAccess } from "@/components/order-workspace";
import { ArrowLeft, Smartphone } from "lucide-react";
import { FinancialRefresh } from "@/components/financial-refresh";
import { financialRefresh } from "@/lib/financial-queries";
import { clientTimeZoneHeaders } from "@/lib/queryClient";
import { requestReceipt } from "@/lib/receipt-request";
import { ReceiptDownloadMenu } from "@/components/receipt-download-menu";
import type { ReceiptFormat } from "@/lib/receipt-export";
import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrders } from "@/hooks/use-orders";
import { usePaymentsByOrder, useCreatePayment } from "@/hooks/use-payments";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { PAYMENT_METHODS, PAYMENT_REGIONS, getMethodDef } from "@/lib/payment-methods";
import {
  downloadRecordedPaymentReceipt,
  generatePaymentReceipt,
  generateThermalPaymentReceipt,
  reserveReceiptPrintWindow,
  type PaymentReceiptOrder,
} from "@/lib/receipt";
import { receiptSettingsForOrder, type ReceiptSettings } from "@/lib/receipt-settings";
import { orderDisplayId, orderDisplayLabel } from "@/lib/order-display";
import { paymentDateWithRegistrationTime } from "@/lib/payment-date";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Link, useSearch } from "wouter";
import {
  Ban,
  CreditCard,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  Banknote,
  Calendar,
  ClipboardList,
  ArrowRight,
  Search,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";

function dateLocaleFor(language: string) {
  if (language.startsWith("fr")) return fr;
  if (language.startsWith("pt")) return pt;
  return enUS;
}

function todayInputDate() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

const NON_PAYABLE_ORDER_STATUSES = new Set(["cancelled", "canceled", "cancellation_requested"]);

type LedgerPayment = {
  id: number;
  orderId: number;
  orderNumber: number | string;
  legacyOrderNumber?: number;
  customerName: string;
  siteId: number;
  siteName: string;
  date: string;
  method: string;
  reference: string | null;
  paymentStatus: string;
  dateOnly?: boolean;
  revenueCategory: "revenue" | "cancelled" | "credit";
  employeeName: string | null;
  amount: string;
};

type LedgerResponse = {
  from: string;
  to: string;
  timeZone: string;
  pageSize: number;
  page: number;
  payments: LedgerPayment[];
  totals: {
    amount: number;
    count: number;
    revenue: number;
    cancelledAmount: number;
    cancelledCount: number;
    creditAmount: number;
    creditCount: number;
    byMethod: Record<string, number>;
  };
};

function PaymentLedger() {
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const { allSites, currentSite, isOwner, planSlug, user } = useAuth();
  const { toast } = useToast();
  const [period, setPeriod] = useState<{ from: string; to: string }>();
  const [siteId, setSiteId] = useState(String(currentSite?.id ?? ""));
  const [method, setMethod] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [downloadingPayment, setDownloadingPayment] = useState<number | null>(null);
  const receiptDownloadLock = useRef(false);
  const query = new URLSearchParams({ page: String(page), ...period });
  if (siteId) query.set("siteId", siteId);
  if (method) query.set("method", method);
  if (search.trim()) query.set("search", search.trim());
  const valid = !period || Boolean(period.from && period.to && period.from <= period.to);
  const ledger = useQuery<LedgerResponse>({
    ...financialRefresh,
    queryKey: ["/api/payments/ledger", user?.id, query.toString()],
    enabled: valid,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/payments/ledger?${query}`, {
        credentials: "include", headers: clientTimeZoneHeaders(), signal,
      });
      if (!response.ok) throw new Error("Payment ledger unavailable");
      return response.json();
    },
  });
  const { data } = ledger;
  const rows = data?.payments ?? [];
  const count = data?.totals?.count ?? 0;
  const lastPage = data?.pageSize ? Math.max(1, Math.ceil(count / data.pageSize)) : 1;
  const [defaults, setDefaults] = useState({ from: "", to: "" });
  useEffect(() => {
    if (data?.from && !period) setDefaults({ from: data.from, to: data.to });
  }, [data?.from, data?.to, period]);
  useEffect(() => {
    if (data && page > lastPage) setPage(lastPage);
  }, [data, page, lastPage]);
  const { from, to } = period ?? (data?.from ? data : defaults);
  const dayFormat = new Intl.DateTimeFormat(i18n.language, {timeZone:data?.timeZone, dateStyle:"short"});
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    timeZone: data?.timeZone, dateStyle: "short", timeStyle: "medium",
  });

  async function exportCsv() {
    if (!data?.totals?.count || exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams(query);
      params.delete("page");
      params.set("from", data.from);
      params.set("to", data.to);
      params.set("format", "csv");
      const language = i18n.language.split("-")[0];
      params.set("lang", ["en", "pt"].includes(language) ? language : "fr");
      const response = await fetch(`/api/payments/ledger?${params}`, {
        credentials: "include", headers: clientTimeZoneHeaders(),
      });
      if (!response.ok || !response.headers.get("Content-Type")?.includes("text/csv")) throw new Error("CSV unavailable");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = `payments-${data.from}-${data.to}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      toast({ title: t("ledger_export_failed"), variant: "destructive" });
    } finally {
      setExporting(false);
    }
  }

  async function downloadFrenchReceipt(payment: LedgerPayment) {
    if (receiptDownloadLock.current) return;
    receiptDownloadLock.current = true;
    setDownloadingPayment(payment.id);
    try {
      const [order, settings] = await Promise.all([
        requestReceipt<PaymentReceiptOrder>(`/api/orders/${payment.orderId}`, response => {
          if (!response.ok) throw new Error("Receipt order unavailable");
          return response.json();
        }),
        requestReceipt<Partial<ReceiptSettings>>("/api/settings", response => {
          if (!response.ok) throw new Error("Receipt settings unavailable");
          return response.json();
        }),
      ]);
      if (order.id !== payment.orderId || order.siteId !== payment.siteId) throw new Error("Receipt order mismatch");
      const site = { id: payment.siteId, name: payment.siteName };
      const receiptSettings = receiptSettingsForOrder(settings, "fr", order.siteId, site, [], planSlug);
      await downloadRecordedPaymentReceipt(order, payment.id, symbol, receiptSettings);
    } catch {
      toast({ title: t("payment_receipt_download_error"), variant: "destructive" });
    } finally {
      receiptDownloadLock.current = false;
      setDownloadingPayment(null);
    }
  }

  const money = (amount: number) => `${symbol}${amount.toLocaleString(i18n.language)}`;
  const paymentStatusLabel = (status: string) => status === "paid" ? t("paid") : status === "partial" ? t("partial") : t("unpaid");
  return <div className="space-y-5" data-testid="payment-ledger-redesign">
    <div className="grid gap-4 rounded-2xl border border-primary/10 bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-xs font-medium">{t("start_date")}
        <Input type="date" value={from} onChange={e => { setPage(1); setPeriod({ from: e.target.value, to }); }} />
      </label>
      <label className="text-xs font-medium">{t("end_date")}
        <Input type="date" value={to} onChange={e => { setPage(1); setPeriod({ from, to: e.target.value }); }} />
      </label>
      {(isOwner || allSites.length > 1) && <div>
        <label id="ledger-site" className="text-xs font-medium">{t("site")}</label>
        <Select value={siteId || "all"} onValueChange={v => { setPage(1); setSiteId(v === "all" ? "" : v); }}>
          <SelectTrigger aria-labelledby="ledger-site"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("all_sites")}</SelectItem>
            {allSites.map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>}
      <div>
        <label id="ledger-method" className="text-xs font-medium">{t("payment_method")}</label>
        <Select value={method || "all"} onValueChange={v => { setPage(1); setMethod(v === "all" ? "" : v); }}>
          <SelectTrigger aria-labelledby="ledger-method"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("all")}</SelectItem>
            {PAYMENT_METHODS.map(m => <SelectItem key={m.value} value={m.value}>{t(m.label, { defaultValue: m.label })}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <label className="text-xs font-medium">{t("search")}
        <Input value={search} maxLength={100} onChange={e => { setPage(1); setSearch(e.target.value); }} placeholder={t("search_order_placeholder")} />
      </label>
    </div>
    {!valid ? <p role="alert" className="text-destructive">{t("ledger_invalid_period")}</p> :
      <FinancialRefresh updatedAt={ledger.dataUpdatedAt} timeZone={data?.timeZone} busy={ledger.isFetching}
        failed={ledger.isError} refresh={() => void ledger.refetch()} />}
    {ledger.isLoading && <p role="status">{t("loading")}</p>}
    {valid && data?.totals && <>
    <div className={data.totals.creditCount ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-4" : "grid gap-3 md:grid-cols-3"}>
      <div className="min-w-0 rounded-2xl border border-primary/10 bg-card p-4 shadow-sm" data-testid="ledger-gross">
        <p className="text-sm font-medium">{t("ledger_gross")}</p>
        <p className="my-1 break-words text-xl font-bold tabular-nums">{money(data.totals.amount)}</p>
        <p className="text-xs text-muted-foreground">{t("ledger_count", { count })}</p>
      </div>
      <div className="min-w-0 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100" data-testid="ledger-cancelled">
        <p className="flex items-start gap-2 text-sm font-medium">
          <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t("ledger_cancelled")}
        </p>
        <p className="my-1 break-words text-xl font-bold tabular-nums">{money(data.totals.cancelledAmount)}</p>
        <p className="text-xs">{t("ledger_count", { count: data.totals.cancelledCount })} · {t("ledger_excluded")}</p>
      </div>
      {data.totals.creditCount > 0 && (
        <div className="min-w-0 rounded-2xl border bg-muted/40 p-4" data-testid="ledger-credits">
          <p className="text-sm font-medium">{t("ledger_credits")}</p>
          <p className="my-1 break-words text-xl font-bold tabular-nums">{money(data.totals.creditAmount)}</p>
          <p className="text-xs text-muted-foreground">{t("ledger_count", { count: data.totals.creditCount })} · {t("ledger_excluded")}</p>
        </div>
      )}
      <div className="min-w-0 rounded-2xl border border-primary/20 bg-primary/5 p-4" data-testid="ledger-revenue">
        <p className="text-sm font-medium">{t("ledger_revenue")}</p>
        <p className="my-1 break-words text-xl font-bold tabular-nums">{money(data.totals.revenue)}</p>
        <p className="text-xs text-muted-foreground">
          {t("ledger_count", { count: count - data.totals.cancelledCount - data.totals.creditCount })}
        </p>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {count > 0 && <span className="text-xs text-muted-foreground">{t("ledger_by_method")}</span>}
        {Object.entries(data.totals.byMethod).map(([key, value]) => (
          <Badge key={key} variant="secondary">{t(key, { defaultValue: key })} · {money(value)}</Badge>
        ))}
      </div>
      <Button variant="outline" onClick={exportCsv} disabled={!count || exporting}>
        {exporting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Download className="mr-2 size-4" />}
        {t("export_csv")} ({count})
      </Button>
    </div>
    {lastPage > 1 && <div className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("ui_previous")}</Button>
      <span role="status" className="text-sm">{t("ledger_range", {
        start: (page - 1) * data.pageSize + 1, end: Math.min(count, page * data.pageSize), count,
      })}</span>
      <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>{t("ui_next")}</Button>
    </div>}
    <div className="overflow-x-auto rounded-2xl border border-primary/10 bg-card shadow-sm">
      <table className="w-full min-w-[1000px] text-sm">
        <thead className="bg-[#082D5B] text-white">
          <tr>
            {[t("date"), t("order"), t("customer"), t("site"), t("payment_method"), t("transaction_reference"), t("current_payment_status"), t("employee"), t("amount")].map(heading => (
              <th key={heading} className="p-3 text-left text-xs">{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(p => (
            <tr key={p.id} className={p.revenueCategory === "cancelled"
              ? "border-t bg-amber-50 dark:bg-amber-950/30" : "border-t"}>
              <td className="p-3">
                {p.revenueCategory === "cancelled" && (
                  <Badge className="mb-1 flex w-fit gap-1 whitespace-nowrap bg-amber-200 text-amber-950 hover:bg-amber-200">
                    <Ban className="size-3.5" aria-hidden="true" />{t("ledger_cancelled_badge")}
                  </Badge>
                )}
                {(p.dateOnly ? dayFormat : dateFormat).format(new Date(p.date))}
              </td>
              <td className="p-3">
                <OrderIdentity order={p} />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-1 gap-1.5 whitespace-nowrap"
                  aria-label={`${t("payment_receipt_pdf_fr")} — ${orderDisplayLabel(p, i18n.language)}`}
                  aria-busy={downloadingPayment === p.id}
                  disabled={downloadingPayment !== null}
                  onClick={() => void downloadFrenchReceipt(p)}
                  data-testid={`payment-receipt-fr-${p.id}`}
                >
                  {downloadingPayment === p.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {t("payment_receipt_pdf_fr")}
                </Button>
              </td>
              <td className="p-3">{p.customerName}</td>
              <td className="p-3">{p.siteName}</td>
              <td className="p-3">{t(p.method, { defaultValue: p.method })}</td>
              <td className="p-3">{p.reference || "—"}</td>
              <td className="p-3"><Badge variant={p.paymentStatus === "paid" ? "default" : "secondary"}>{paymentStatusLabel(p.paymentStatus)}</Badge></td>
              <td className="p-3">{p.employeeName || "—"}</td>
              <td className="p-3">
                <span className="whitespace-nowrap font-mono font-semibold">{money(Number(p.amount))}</span>
                {p.revenueCategory !== "revenue" && (
                  <span className="mt-1 block text-xs font-medium">{t("ledger_excluded")}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-8 text-center text-muted-foreground">{t("no_payments")}</p>}
    </div>
    </>}
  </div>;
}

export default function Payments() {
  const { data: allOrders, isLoading: ordersLoading, isFetching: refreshingOrders, isError: ordersFailed } = useOrders();
  const { currentSite, allSites, planSlug, canWrite, canAccess } = useAuth();

  const label=useOrderLabels();
  const access=useOrderAccess();
  const canRecord = canWrite("payments");
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const formatMoney = (value: unknown) => `${Number(value || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 })} ${symbol}`;
  const { data: settings } = useQuery<any>({ queryKey: ["/api/settings", planSlug] });

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [orderSearch, setOrderSearch] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [paymentDate, setPaymentDate] = useState(todayInputDate);
  const [reference, setReference] = useState("");
  const [creditToApply, setCreditToApply] = useState("0");
  const [showSurplusConfirmation, setShowSurplusConfirmation] = useState(false);
  const paymentSubmissionLock = useRef(false);
  const [successPayment, setSuccessPayment] = useState<{
    orderId: number;
    orderNumber: number | string;
    legacyOrderNumber?: number;
    paymentId?: number;
    amount: string;
    method: string;
    date: string;
    customerName: string;
    totalAmount: string;
    newStatus: string;
    creditApplied?: string;
    creditAdded?: string;
    creditBalance?: string;
    amountReceived?: string;
    changeReturned?: string;
  } | null>(null);
  const searchParams = new URLSearchParams(useSearch());
  const requestedView = searchParams.get("view");
  const requestedCustomerId = Number(searchParams.get("customerId"));
  const requestedOrderId = Number(searchParams.get("orderId"));
  const handledOrder = useRef<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [view, setView] = useState<"register" | "history">(!canRecord || requestedView === "history" ? "history" : "register");

  useEffect(() => {
    setView(!canRecord || requestedView === "history" ? "history" : "register");
  }, [requestedView, canRecord]);

  useEffect(() => {
    if (!canRecord || !requestedOrderId || refreshingOrders || ordersFailed || !allOrders || requestedOrderId === handledOrder.current) return;
    handledOrder.current = requestedOrderId;
    const target = allOrders.find(o => o.id === requestedOrderId && (!currentSite || o.siteId === currentSite.id));
    if (target && target.paymentStatus !== "paid" && !NON_PAYABLE_ORDER_STATUSES.has(target.status)) {
      setUnavailable(false);
      setSelectedOrderId(target.id);
      setOrderSearch(orderDisplayLabel(target, i18n.language));
    } else {
      setUnavailable(true);
      setSelectedOrderId(null);
    }
  }, [allOrders, requestedOrderId, currentSite?.id, canRecord, refreshingOrders, ordersFailed, i18n.language]);

  useEffect(() => {
    if (requestedOrderId || !Number.isInteger(requestedCustomerId) || requestedCustomerId <= 0 || !allOrders) return;
    const customerOrder = allOrders.find((order: any) => Number(order.customerId ?? order.customer?.id) === requestedCustomerId && order.paymentStatus !== "paid" && !NON_PAYABLE_ORDER_STATUSES.has(order.status));
    if (customerOrder) {
      setOrderSearch(customerOrder.customer?.name || customerOrder.customer?.phone || "");
      setSelectedOrderId(customerOrder.id);
    }
  }, [allOrders, requestedCustomerId, requestedOrderId]);

  const { data: orderPayments, isFetching: checkingPayments, isError: paymentsFailed } = usePaymentsByOrder(selectedOrderId || 0);
  const { mutate: createPayment, isPending } = useCreatePayment();

  const unpaidOrders = useMemo(() => {
    if (!allOrders) return [];
    const q = orderSearch.trim().toLowerCase();
    return allOrders
      .filter((o: any) => o.paymentStatus !== "paid" && !NON_PAYABLE_ORDER_STATUSES.has(o.status))
      .filter((o: any) => {
        if (!q) return true;
        return (
          o.id.toString().includes(q) ||
          orderDisplayLabel(o, i18n.language).toLowerCase().includes(q) ||
          (o.customer?.name || "").toLowerCase().includes(q) ||
          (o.customer?.phone || "").toLowerCase().includes(q)
        );
      });
  }, [allOrders, orderSearch, i18n.language]);

  const selectedOrder = useMemo(() => {
    if (!selectedOrderId || !allOrders) return null;
    return allOrders.find((o: any) => o.id === selectedOrderId) || null;
  }, [selectedOrderId, allOrders]);
  const selectedCustomerId = (selectedOrder as any)?.customer?.id ?? (selectedOrder as any)?.customerId ?? 0;
  const { data: creditData } = useQuery<any>({
    queryKey: ["/api/customers", selectedCustomerId, "credit"],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${selectedCustomerId}/credit`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load customer credit");
      return res.json();
    },
    enabled: !!selectedCustomerId,
  });

  const totalPaid = useMemo(() => {
    if (!orderPayments) return 0;
    return orderPayments.reduce((sum: number, p: any) => sum + Number(p.amount), 0);
  }, [orderPayments]);

  const totalAmount = selectedOrder ? Number(selectedOrder.totalAmount) : 0;
  const remainingBalance = Math.max(0, totalAmount - totalPaid);
  const availableCredit = Number(creditData?.creditBalance ?? (selectedOrder as any)?.customer?.creditBalance ?? 0);
  const maxCreditApplicable = Math.min(availableCredit, remainingBalance);
  const appliedCredit = Math.min(Math.max(Number(creditToApply) || 0, 0), maxCreditApplicable);
  const remainingAfterCredit = Math.max(0, remainingBalance - appliedCredit);
  const amountReceived = Math.max(0, Number(amount) || 0);
  const surplus = Math.max(0, amountReceived - remainingAfterCredit);


  // Follow the refreshed balance and credits only until the cashier types a custom amount.
  const [autoFill,setAutoFill]=useState(true);
  const canCollect=!!selectedOrder&&access(selectedOrder).charge;
  const orderLink="/orders/"+selectedOrderId;
  useEffect(()=>{
    if(!selectedOrderId||!canCollect||!orderPayments||checkingPayments||paymentsFailed||!autoFill)return;
    setAmount(remainingAfterCredit>0?remainingAfterCredit.toFixed(2):"");
  },[selectedOrderId,canCollect,orderPayments,checkingPayments,paymentsFailed,autoFill,remainingAfterCredit]);
  useEffect(()=>{
    setReference("");
    setMethod("Cash");
    setCreditToApply("0");
    setAmount("");
    setAutoFill(true);
    setShowSurplusConfirmation(false);
  },[selectedOrderId]);
  const lastOrder=allOrders?.find(o=>o.id===successPayment?.orderId);
  const handleSelectOrder = useCallback((orderId: number) => {
    setUnavailable(false);
    setSelectedOrderId(orderId);
    setAmount("");
    setCreditToApply("0");
    setPaymentDate(todayInputDate());
    setSuccessPayment(null);
  }, []);

  const amountError = useMemo(() => {
    const val = Number(amount);
    if (amount && val <= 0) return t("amount_gt_zero");
    return null;
  }, [amount, t]);

  function recordPayment(disposition: "return" | "credit") {
    if (!canCollect || !remainingBalance || ordersFailed || refreshingOrders || !orderPayments || checkingPayments || paymentsFailed || !selectedOrderId || !selectedOrder || NON_PAYABLE_ORDER_STATUSES.has(selectedOrder.status) || amountError || !paymentDate) return;
    if (amountReceived <= 0 && appliedCredit <= 0) return;
    if (paymentSubmissionLock.current || isPending) return;
    paymentSubmissionLock.current = true;

    const paidAmount = Math.min(amountReceived, remainingAfterCredit);
    const newTotalPaid = totalPaid + paidAmount + appliedCredit;
    const newStatus = newTotalPaid >= totalAmount ? "paid" : "partial";
    const idempotencyKey = `payment-${selectedOrderId}-${crypto.randomUUID()}`;

    createPayment(
      {
        orderId: selectedOrderId,
        amount: amount || "0",
        method,
        date: paymentDateWithRegistrationTime(paymentDate),
        reference: reference || undefined,
        creditToApply: appliedCredit.toFixed(2),
        surplusDisposition: disposition,
        idempotencyKey,
      },
      {
        onSuccess: (createdPayment: any) => {
          paymentSubmissionLock.current = false;
          setSuccessPayment({
            orderId: selectedOrderId,
            orderNumber: orderDisplayId(selectedOrder) || selectedOrderId,
            legacyOrderNumber: selectedOrder.legacyOrderNumber,
            paymentId: createdPayment?.id,
            amount: createdPayment?.cashApplied ?? paidAmount.toFixed(2),
            method,
            date: createdPayment?.date || new Date().toISOString(),
            customerName: (selectedOrder as any)?.customer?.name || t("order_number", { id: orderDisplayId(selectedOrder as any) || selectedOrderId }),
            totalAmount: totalAmount.toFixed(2),
            newStatus,
            creditApplied: createdPayment?.creditApplied,
            creditAdded: createdPayment?.creditAdded,
            creditBalance: createdPayment?.creditBalance,
            amountReceived: createdPayment?.amountReceived,
            changeReturned: createdPayment?.changeReturned,
          });
          setAmount("");
          setCreditToApply("0");
          setPaymentDate(todayInputDate());
          setReference("");
          setSelectedOrderId(null);
        },
        onError: () => {
          paymentSubmissionLock.current = false;
          if (surplus > 0) setShowSurplusConfirmation(true);
        },
      }
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (surplus > 0) {
      setShowSurplusConfirmation(true);
      return;
    }
    recordPayment("return");
  }

  const [receiptLoading, setReceiptLoading] = useState(false);

  async function handleReceipt(action: "download" | "thermal" | ReceiptFormat) {
    if (!successPayment) return;
    const receiptWindow = action === "thermal" ? reserveReceiptPrintWindow() : null;
    if (action === "thermal" && !receiptWindow) {
      alert("Please allow pop-ups for XpressPro to print the thermal receipt.");
      return;
    }
    setReceiptLoading(true);
    try {
      let orderDetails: any = null;
      try {
        orderDetails = await requestReceipt(`/api/orders/${successPayment.orderId}`, async response => {
          if (!response.ok) throw new Error("Receipt order unavailable");
          return response.json();
        });
      } catch (error) {
        // Downloaded receipts must retain the full order details and amounts.
        if (action !== "thermal") throw error;
        // Preserve the existing thermal-print fallback.
      }

      const items = orderDetails?.items || [];
      const garments = orderDetails?.garmentItems || [];
      const customer = orderDetails?.customer || {};
      const pickupDate = orderDetails?.pickupDate || "";
      const entryDate = orderDetails?.entryDate || successPayment.date;
      const displayOrderId = orderDisplayId(orderDetails) || successPayment.orderNumber;

      const siteId = orderDetails?.siteId ?? allOrders?.find(order => order.id === successPayment.orderId)?.siteId;
      const mergedSettings = receiptSettingsForOrder(settings, i18n.language, siteId, currentSite, allSites, planSlug);
      const allPayments = orderDetails?.payments || [];
      const currentPayment = successPayment.paymentId
        ? allPayments.find((p: any) => p.id === successPayment.paymentId)
        : null;
      const discount = Number(orderDetails?.discount || 0);
      const pickupCost = Number(orderDetails?.pickupCost || 0);

      const paymentReceiptData = {
        orderDates: orderDetails,
        delivery: orderDetails?.intake?.trips?.some((trip:any)=>trip.kind==="delivery"),
        isAdvance: currentPayment?.isAdvance,
        amount: successPayment.amount,
        method: successPayment.method,
        date: successPayment.date,
        newStatus: successPayment.newStatus,
        legacyOrderNumber: orderDetails?.legacyOrderNumber ?? successPayment.legacyOrderNumber,
        orderStatus: orderDetails?.status ?? allOrders?.find(order => order.id === successPayment.orderId)?.status,
        agentName: currentPayment?.collectedByEmployee?.name,
        creditApplied: successPayment.creditApplied,
        creditAdded: successPayment.creditAdded,
        creditBalance: successPayment.creditBalance,
        amountReceived: successPayment.amountReceived,
        changeReturned: successPayment.changeReturned,
      };

      if (action === "thermal") {
        generateThermalPaymentReceipt(
          displayOrderId,
          customer,
          items,
          garments,
          paymentReceiptData,
          allPayments,
          entryDate,
          discount,
          symbol,
          mergedSettings,
          pickupCost,
          receiptWindow
        );
      } else {
        await generatePaymentReceipt(
          displayOrderId,
          customer,
          items,
          garments,
          paymentReceiptData,
          allPayments,
          entryDate,
          pickupDate,
          discount,
          symbol,
          mergedSettings,
          pickupCost,
          action === "download" ? "html" : action,
          successPayment.paymentId ? { orderId: successPayment.orderId, paymentId: successPayment.paymentId } : undefined
        );
      }
    } catch (error) {
      receiptWindow?.close();
      throw error;
    } finally {
      setReceiptLoading(false);
    }
  }

  const presets = useMemo(() => {
    if (remainingAfterCredit <= 0) return [];
    return [
      { label: "25%", value: (remainingAfterCredit * 0.25).toFixed(2) },
      { label: "50%", value: (remainingAfterCredit * 0.5).toFixed(2) },
      { label: "75%", value: (remainingAfterCredit * 0.75).toFixed(2) },
      { label: t("pay_full_balance"), value: remainingAfterCredit.toFixed(2) },
    ];
  }, [remainingAfterCredit, t]);


  return (
    <div className="xp-space xp-payments" data-testid="payments-page-redesign">
      {selectedOrder&&view==="register"&&<Link className="xp-back" href={orderLink}><ArrowLeft size={16}/>{t("order")} <OrderIdentity order={selectedOrder} /></Link>}
      <div className="xp-title"><h1>{view==="register"?label("Encaissement","Collect payment","Recebimento"):t("payments")}</h1>
      <div className="grid grid-cols-2 rounded-xl border border-primary/10 bg-card p-1.5 shadow-sm">
        <Button disabled={!canRecord} data-testid="onboarding-register-payment" className="min-w-0 px-2 sm:px-4" variant={view === "register" ? "default" : "ghost"} onClick={() => setView("register")}>
          <span className="sm:hidden">{t("collect_payment_short")}</span><span className="hidden sm:inline">{t("register_payment")}</span>
        </Button>
        <Button className="min-w-0 px-2 sm:px-4" variant={view === "history" ? "default" : "ghost"} onClick={() => setView("history")}>
          <span className="sm:hidden">{t("history_short")}</span><span className="hidden sm:inline">{t("payment_history")}</span>
        </Button>
      </div>
</div>
      {canAccess("cashControl") && <Button asChild variant="outline"><Link href="/pilotage?view=treasury&section=cash">{t("cashControl")}</Link></Button>}
      {!canRecord || view === "history" ? <PaymentLedger key={currentSite?.id ?? "all"} /> : <>

      {unavailable && <p role="status" className="rounded-xl border bg-muted p-3">{t("desk_unavailable")}</p>}
      {successPayment && (
        <div
          className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-4 rounded-lg border border-green-200 dark:border-green-900/40 bg-green-50/60 dark:bg-green-950/10"
          data-testid="payment-success-card"
        >
          <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-green-900 dark:text-green-300 text-sm leading-snug">
              {t("payment_recorded_success")}
            </p>
            <p className="text-green-700 dark:text-green-400 text-xs mt-0.5">
              {formatMoney(Number(successPayment.amount)+Number(successPayment.creditApplied||0))} {t("paid_for_order")} <OrderIdentity order={successPayment} /> {Number(successPayment.amount)>0&&<>{t("via")} {t(successPayment.method, { defaultValue: successPayment.method })}</>}{" "}
              <Badge
                variant="outline"
                className={
                  successPayment.newStatus === "paid"
                    ? "border-green-400 text-green-700 dark:border-green-700 dark:text-green-400 text-[10px] py-0"
                    : "border-yellow-400 text-yellow-700 dark:border-yellow-700 dark:text-yellow-400 text-[10px] py-0"
                }
              >
                {successPayment.newStatus === "paid" ? t("fully_paid") : t("partially_paid")}
              </Badge>
            </p>
            {Number(successPayment.creditApplied)>0&&<p>{t("credit_applied")} · {formatMoney(successPayment.creditApplied)}</p>}
            {Number(successPayment.changeReturned)>0&&<p>{label("Monnaie à rendre","Change due","Troco")} · {formatMoney(successPayment.changeReturned)}</p>}
            {Number(successPayment.creditAdded)>0&&<p>{label("Avoir ajouté","Credit added","Crédito adicionado")} · {formatMoney(successPayment.creditAdded)}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <ReceiptDownloadMenu
              onDownload={handleReceipt} variant="outline" size="sm"
              className="shrink-0 gap-1.5 border-green-300 dark:border-green-800 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950/20"
              disabled={receiptLoading} data-testid="button-download-receipt">
              {receiptLoading ? t("preparing") : t("download_receipt")}
            </ReceiptDownloadMenu>
            <Button
              onClick={() => handleReceipt("thermal")}
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5 border-green-300 dark:border-green-800 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950/20"
              disabled={receiptLoading}
              data-testid="button-print-thermal-receipt"
            >
              <Printer className="w-3.5 h-3.5" />
              {receiptLoading ? t("preparing") : t("print_thermal_receipt")}
            </Button>

            <Button variant="outline" asChild size="sm"><Link href={"/orders/"+successPayment.orderId+"?panel=invoice"}>{label("Facture","Invoice","Fatura")}</Link></Button>
            {lastOrder&&access(lastOrder).deliver&&<Button asChild size="sm"><Link href={"/orders/"+successPayment.orderId+"?panel=handover"}>{label("Remise","Hand over","Entrega")}</Link></Button>}
          </div>
        </div>
      )}


      <div className={selectedOrder?"xp-stack":"grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start"}>
        {paymentsFailed && <p role="alert" className="text-destructive lg:col-span-3">{t("financial_refresh_failed")}</p>}

        <div className={selectedOrder?"":"order-2 lg:order-1 lg:col-span-2"}>
          <form onSubmit={handleSubmit} className={selectedOrder?"xp-columns":"xp-person"}>
            {!selectedOrder && (
              <div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-primary/15 bg-muted/15 p-6 text-center">
                <div className="max-w-sm space-y-2">
                  <CreditCard className="mx-auto h-7 w-7 text-primary/70" aria-hidden="true" />
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {t("select_order")}
                </label>
                <p className="text-sm text-muted-foreground">
                  {ordersLoading
                    ? t("loading_orders")
                    : unpaidOrders.length === 0
                    ? t("no_unpaid_orders")
                    : t("select_order_from_queue")}
                </p>
                </div>
              </div>
            )}


            {selectedOrder&&<>
              <section className="xp-person xp-fields space-y-5">
                <h2 className="flex gap-2 items-center"><Banknote className="text-primary" size={20}/>{t("register_payment")}</h2>
                <div className="space-y-2">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    {t("amount")}
                  </label>
                  <div className="flex gap-2">
                    <div className="flex flex-1 rounded-md border border-input overflow-hidden focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0">
                      <span className="flex items-center px-3 bg-muted text-muted-foreground text-sm font-medium border-r border-input whitespace-nowrap select-none">
                        {symbol}
                      </span>
                      <Input
                        inputMode="decimal" type="number" aria-label={t("amount")}
                        step="0.01"
                        min="0"
                        placeholder={remainingAfterCredit.toFixed(2)}
                        value={amount}
                        onChange={(e) => {setAutoFill(false);setAmount(e.target.value)}}
                        className={`border-0 rounded-none focus-visible:ring-0 focus-visible:ring-offset-0 font-mono flex-1 ${amountError ? "border-destructive" : ""}`}
                        data-testid="input-amount"
                      />
                    </div>
                  </div>
                  {remainingBalance > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {presets.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {setAutoFill(false);setAmount(p.value)}}
                          className={`flex-1 min-h-10 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
                            amount === p.value
                              ? "bg-primary text-primary-foreground border-primary"
                              : "border-border bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {amountError && <p className="text-xs text-destructive">{amountError}</p>}
                </div>

                {availableCredit > 0 && (
                  <div
                    className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                    role="status"
                    aria-live="polite"
                    data-testid="customer-credit-panel"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Wallet className="h-4 w-4 text-emerald-600" />
                        <div>
                          <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t("credit_available")}</p>
                          <p className="text-xs text-emerald-700 dark:text-emerald-400">
                            {formatMoney(availableCredit)} {t("on_account")}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCreditToApply(maxCreditApplicable.toFixed(2))}
                        data-testid="button-use-max-credit"
                      >
                        {t("use_all")}
                      </Button>
                    </div>
                    <div className="mt-3">
                      <label className="text-xs font-medium text-emerald-800 dark:text-emerald-300">{t("credit_to_apply")}</label>
                      <Input
                        type="number"
                        min="0"
                        max={maxCreditApplicable}
                        step="0.01"
                        value={creditToApply}
                        onChange={(event) => setCreditToApply(event.target.value)}
                        className="mt-1 bg-background"
                        data-testid="input-credit-to-apply"
                      />
                    </div>
                  </div>
                )}

                {appliedCredit > 0 && (
                  <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-1">
                    <div className="flex justify-between"><span>{t("credit_applied")}</span><strong>-{formatMoney(appliedCredit)}</strong></div>
                    <div className="flex justify-between"><span>{t("remaining_to_pay")}</span><strong>{formatMoney(remainingAfterCredit)}</strong></div>
                  </div>
                )}


                <div className="xp-methods">
                  {["Cash","MTN Mobile Money","Orange Money"].map(v=><button type="button" aria-pressed={method===v} key={v} onClick={()=>{setMethod(v);setReference("")}}>
                    {v==="Cash"?<Banknote size={18}/>:<Smartphone size={18}/>}{v==="MTN Mobile Money"?"MTN MoMo":t(v,{defaultValue:v})}
                  </button>)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {t("payment_method")}
                    </label>
                    <Select value={method} onValueChange={(v) => { setMethod(v); setReference(""); }}>
                      <SelectTrigger data-testid="select-payment-method">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="max-h-[300px]">
                        {PAYMENT_REGIONS.map((region) => (
                          <div key={region}>
                            <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              {region}
                            </div>
                            {PAYMENT_METHODS.filter((m) => m.region === region).map((m) => (
                              <SelectItem key={m.value} value={m.value}>{t(m.label, { defaultValue: m.label })}</SelectItem>
                            ))}
                          </div>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {t("payment_date")}
                    </label>
                    <Input
                      type="date"
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      required
                      data-testid="input-payment-date"
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("payment_date_hint")}
                    </p>
                  </div>

                </div>

                {/* Reference - conditional */}
                {getMethodDef(method).requiresReference && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {t("transaction_reference")}
                    </label>
                    <Input
                      placeholder={t("reference_placeholder")}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      data-testid="input-reference"
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("ref_from_method", { method: getMethodDef(method).label })}
                    </p>
                  </div>
                )}


              </section>
              <aside className="xp-stack xp-payment-summary">
                <div className="xp-person">
                  <div className="flex gap-3 items-center">
                    <Initials name={selectedOrder.customer?.name}/>
                    <div className="flex-1"><h2>{selectedOrder.customer?.name}</h2><p>{selectedOrder.customer?.phone} · <OrderIdentity order={selectedOrder} /></p></div>
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors"
                  onClick={() => { setOrderSearch("");setSelectedOrderId(null); setAmount(""); setCreditToApply("0"); }}
                >
                  {t("change")}
                </button>
              </div>

                  <div className="xp-pair"><span>{t("order_total")}</span><b data-testid="text-order-total">{formatMoney(totalAmount)}</b></div>
                  <div className="xp-pair"><span>{label("Déjà versé","Paid","Pago")}</span><b data-testid="text-already-paid">{orderPayments?formatMoney(totalPaid):"—"}</b></div>
                  <div className="xp-due"><span>{label("Solde initial","Balance","Saldo inicial")}</span><strong data-testid="text-remaining-balance">{orderPayments?formatMoney(remainingBalance):"—"}</strong></div>
                  <div className="xp-pair" aria-live="polite"><span>{label("Solde après paiement","Balance after payment","Saldo após pagamento")}</span><b className="text-emerald-600">{orderPayments?formatMoney(Math.max(0,remainingAfterCredit-amountReceived)):"—"}</b></div>
                  {surplus>0&&<div className="xp-warning">{label("Excédent","Surplus","Excedente")} · {formatMoney(surplus)}</div>}
                  {!canCollect&&<p role="alert">{t("desk_unavailable")}</p>}
                  <div className="xp-cta">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!canCollect || !remainingBalance || ordersFailed || refreshingOrders || !orderPayments || checkingPayments || paymentsFailed || isPending || (amountReceived <= 0 && appliedCredit <= 0) || !paymentDate || !!amountError}
                  data-testid="button-submit-payment"
                >
                  {isPending
                    ? t("saving")
                    : `${t("record_payment_of")} ${formatMoney(Math.min(amountReceived, remainingAfterCredit) + appliedCredit)}`}
                </Button>

                  </div>
                </div>
                <AlertDialog open={showSurplusConfirmation} onOpenChange={setShowSurplusConfirmation}>
                  <AlertDialogContent
                    className="w-[calc(100%_-_2rem)] max-w-xl overflow-hidden"
                    data-testid="payment-surplus-dialog"
                  >
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("overpayment_detected")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("overpayment_credit_question", {
                          surplus: formatMoney(surplus),
                          customer: (selectedOrder as any)?.customer?.name || t("customer"),
                        })}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="min-w-0 rounded-md border bg-muted/40 p-3 text-sm" aria-live="polite">
                      <div className="flex justify-between gap-4">
                        <span>{t("amount_due")}</span>
                        <strong>{formatMoney(remainingAfterCredit)}</strong>
                      </div>
                      <div className="mt-1 flex justify-between gap-4">
                        <span>{t("amount_received")}</span>
                        <strong>{formatMoney(amountReceived)}</strong>
                      </div>
                      <div className="mt-1 flex justify-between gap-4 text-emerald-700 dark:text-emerald-300">
                        <span>{t("credit_to_add")}</span>
                        <strong>{formatMoney(surplus)}</strong>
                      </div>
                    </div>
                    <AlertDialogFooter className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3 sm:space-x-0">
                      <AlertDialogCancel
                        className="mt-0 h-auto min-h-10 whitespace-normal px-3 py-2 text-center leading-tight"
                        disabled={isPending}
                        data-testid="button-correct-payment-amount"
                      >
                        {t("correct_payment_amount")}
                      </AlertDialogCancel>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-auto min-h-10 whitespace-normal px-3 py-2 text-center leading-tight"
                        disabled={isPending}
                        onClick={() => {
                          setShowSurplusConfirmation(false);
                          recordPayment("return");
                        }}
                        data-testid="button-return-surplus"
                      >
                        {t("return_change")}
                      </Button>
                      <AlertDialogAction
                        className="h-auto min-h-10 whitespace-normal px-3 py-2 text-center leading-tight"
                        disabled={isPending}
                        onClick={() => {
                          recordPayment("credit");
                        }}
                        data-testid="button-credit-surplus"
                      >
                        {t("credit_to_account")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                {orderPayments && orderPayments.length > 0 && (
                  <div className="xp-person space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {t("payment_history_title")}
                    </p>
                    {orderPayments.map((p: any) => (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between px-3 py-2 rounded-md bg-muted/30 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Banknote className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="text-muted-foreground">{t(p.method, { defaultValue: p.method })}</span>
                          {p.reference && (
                            <span className="text-muted-foreground/60">
                              {t("ref_label")} {p.reference}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-mono font-medium text-green-600 dark:text-green-400">
                            {formatMoney(p.amount)}
                          </span>
                          <span className="text-muted-foreground flex flex-wrap items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {format(new Date(p.date), "MMM d", { locale: dateLocaleFor(i18n.language) })}
                          </span>
                          <Link className="text-primary underline" href={orderLink+"?panel=receipts"}>{t("receipt_short")}</Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              </aside>
              </>
            }
          </form>
        </div>

        {!selectedOrder&&<>
        {/* Unpaid queue - 1/3 */}
        <div className="order-1 overflow-hidden rounded-2xl border border-primary/10 bg-card shadow-sm lg:order-2">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-[#082D5B] text-white">
            <ClipboardList className="w-4 h-4 text-violet-200" />
            <span className="font-semibold text-sm">{t("unpaid_queue")}</span>
            {unpaidOrders.length > 0 && (
              <span className="ml-auto rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold text-white">
                {unpaidOrders.length}
              </span>
            )}
          </div>
          <div className="p-3 border-b border-border bg-background">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder={t("search_order_placeholder")}
                className="h-8 pl-8 text-sm"
                data-testid="input-payment-order-search"
              />
            </div>
          </div>

          <div className="max-h-[360px] overflow-y-auto lg:max-h-[560px]">
            {ordersLoading ? (
              <div className="divide-y divide-border">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="px-4 py-3 space-y-1.5">
                    <div className="h-3 bg-muted rounded w-24 animate-pulse" />
                    <div className="h-3 bg-muted rounded w-16 animate-pulse" />
                  </div>
                ))}
              </div>
            ) : unpaidOrders.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">{t("no_unpaid_orders")}</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {unpaidOrders.map((order: any) => (
                  <button
                    key={order.id}
                    type="button"
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors group ${
                      selectedOrderId === order.id
                        ? "bg-primary/5 border-l-2 border-l-primary"
                        : "hover:bg-muted/40"
                    }`}
                    onClick={() => handleSelectOrder(order.id)}
                    data-testid={`order-option-${order.id}`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium leading-snug">
                        <OrderIdentity order={order} />
                        {order.customer?.name && (
                          <span className="font-normal text-muted-foreground"> - {order.customer.name}</span>
                        )}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] py-0 px-1.5 ${
                            order.paymentStatus === "partial"
                              ? "border-yellow-300 text-yellow-700 dark:border-yellow-700 dark:text-yellow-400"
                              : "border-red-300 text-red-700 dark:border-red-700 dark:text-red-400"
                          }`}
                        >
                          {order.paymentStatus === "partial" ? t("partial") : t("unpaid")}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {formatMoney(order.totalAmount)}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/40 shrink-0 group-hover:text-muted-foreground transition-colors" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        </>}
      </div></>}
    </div>
  );
}

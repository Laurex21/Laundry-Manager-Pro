import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { phoneProblem } from "@/lib/order-whatsapp";
import { useAuth } from "@/hooks/use-auth";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Crown, Download, RefreshCw, Share2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

export function CustomerMembershipTab({ customerId }: { customerId: number }) {
  const { canWrite, canAccess, canContactCustomers } = useAuth();
  const manage = canWrite("memberships");
  const canRecordPayment = manage && canWrite("payments");

  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMode, setPaymentMode] = useState<"activate" | "renew" | "add">(
    "activate",
  );
  const [selectedPlan, setSelectedPlan] = useState<any>(null);
  const [payment, setPayment] = useState({
    amount: "",
    method: "cash",
    date: new Date().toISOString().slice(0, 16),
    reference: "",
    notes: "",
  });
  const key = ["customer-subscription", customerId];
  const { data: subscription, isLoading } = useQuery<any>({
    queryKey: key,
    queryFn: async () => {
      const r = await fetch(`/api/customers/${customerId}/subscription`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error("Unable to load subscription");
      return r.json();
    },
  });
  const { data: plans = [] } = useQuery<any[]>({
    queryKey: ["/api/subscription-plans"],
  });
  const history = useQuery<any>({
    queryKey: ["subscription-history", subscription?.id],
    queryFn: async () => {
      const r = await fetch(`/api/subscriptions/${subscription.id}/history`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error("Unable to load history");
      return r.json();
    },
    enabled: !!subscription?.id,
  });
  const card = useQuery<any>({
    queryKey: ["membership-card", subscription?.id],
    queryFn: async () => {
      const r = await fetch(`/api/subscriptions/${subscription.id}/card`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error("Unable to load membership card");
      return r.json();
    },
    enabled: !!subscription?.id,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({queryKey: ["subscription-dashboard"]});
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
    queryClient.invalidateQueries({
      queryKey: ["/api/customer-subscription-summaries"],
    });
    queryClient.invalidateQueries({
      queryKey: ["customer-subscription-status", customerId],
    });
    if (subscription?.id)
      queryClient.invalidateQueries({
        queryKey: ["subscription-history", subscription.id],
      });
  };
  const printPaymentReceipt = async (
    subscriptionId: number,
    paymentId: number,
  ) => {
    const receiptWindow = window.open("", "_blank", "width=820,height=900");
    if (!receiptWindow) {
      toast({
        title: t("membership_unable_to_open_receipt"),
        description: t("membership_allow_popups"),
        variant: "destructive",
      });
      return;
    }
    receiptWindow.document.title = t("download_receipt");
    receiptWindow.document.body.textContent = t("loading");
    receiptWindow.document.close();
    try {
      const response = await fetch(
        `/api/subscriptions/${subscriptionId}/payments/${paymentId}/receipt`,
        { credentials: "include" },
      );
      if (!response.ok) throw new Error("Unable to load receipt");
      const html = await response.text();
      receiptWindow.document.open();
      receiptWindow.document.write(html);
      receiptWindow.document.close();
      receiptWindow.focus();
    } catch (error) {
      receiptWindow.close();
      toast({
        title: t("payment_receipt_download_error"),
        variant: "destructive",
      });
    }
  };
  const action = useMutation({
    mutationFn: async ({ url, method, body }: any) => {
      const response = await apiRequest(method, url, body);
      return response.json();
    },
    onSuccess: (data: any) => {
      refresh();
      setPaymentOpen(false);
      toast({
        title:
          data?.renewed === false && Number(data?.amountDue ?? 0) > 0
            ? t("membership_payment_remaining", { amount: Number(data.amountDue).toLocaleString(i18n.language) })
            : t("settings_saved"),
      });
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });
  const regenerateCard = useMutation({
    mutationFn: async () => {
      const response = await apiRequest(
        "POST",
        `/api/subscriptions/${subscription.id}/card/regenerate`,
      );
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["membership-card", subscription.id], data);
      toast({ title: t("regenerate_card") });
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });
  const openPayment = (mode: "activate" | "renew" | "add", plan: any) => {
    const currentPaymentDue = Number(subscription?.currentPaymentDue ?? 0);
    const isSettlingCurrentCycle = mode === "renew" && currentPaymentDue > 0;
    const fullDue =
      Number(plan.recurringPrice) +
      (mode === "activate" || subscription?.status === "pending"
        ? Number(plan.activationFee ?? 0)
        : 0);
    const due =
      mode === "activate"
        ? fullDue
        : isSettlingCurrentCycle
          ? currentPaymentDue
        : Math.max(0, fullDue - Number(subscription?.availableAdvance ?? 0));
    setPaymentMode(mode);
    setSelectedPlan(plan);
    setPayment({
      amount: mode === "add" ? "" : String(due),
      method: "cash",
      date: new Date().toISOString().slice(0, 16),
      reference: "",
      notes:
        mode === "add" || isSettlingCurrentCycle
          ? Number(subscription?.currentPaymentDue ?? 0) > 0
            ? t("membership_subscription_balance_payment")
            : t("membership_advance_subscription_payment")
          : "",
    });
    setPaymentOpen(true);
  };
  const submitPayment = () => {
    if (!selectedPlan) return;
    const common = {
      paymentMethod: payment.method,
      paymentDate: payment.date,
      paymentReference: payment.reference || null,
      notes: payment.notes || null,
    };
    action.mutate(
      paymentMode === "activate"
        ? {
            method: "POST",
            url: `/api/customers/${customerId}/subscription`,
            body: {
              ...common,
              subscriptionPlanId: selectedPlan.id,
              startDate: new Date().toISOString().slice(0, 10),
              paymentAmount: Number(payment.amount),
            },
          }
        : paymentMode === "add"
          ? {
              method: "POST",
              url: `/api/subscriptions/${subscription.id}/payments`,
              body: { ...common, amount: Number(payment.amount) },
            }
          : {
              method: "POST",
              url: `/api/subscriptions/${subscription.id}/renew`,
              body: { ...common, amount: Number(payment.amount) },
            },
    );
  };
  const addPaymentDue = Number(
    subscription?.currentPaymentDue ?? selectedPlan?.recurringPrice ?? 0,
  );
  const isSettlingCurrentCycle =
    paymentMode === "add" ||
    (paymentMode === "renew" && Number(subscription?.currentPaymentDue ?? 0) > 0);
  const automaticPaymentStatus = (() => {
    const amount = Number(payment.amount || 0);
    if (amount <= 0) return "pending";
    if (paymentMode === "add" && Number(subscription?.currentPaymentDue ?? 0) <= 0) {
      return "advance_available";
    }
    const due = isSettlingCurrentCycle
      ? addPaymentDue
      : Math.max(
          0,
          Number(selectedPlan?.recurringPrice ?? 0) +
            (paymentMode === "activate" || subscription?.status === "pending"
              ? Number(selectedPlan?.activationFee ?? 0)
              : 0) -
            (paymentMode === "activate"
              ? 0
              : Number(subscription?.availableAdvance ?? 0)),
        );
    const isRenewalPayment = isSettlingCurrentCycle
      ? subscription?.currentPaymentCycle === "renewal"
      : paymentMode === "renew";
    if (amount < due) return isRenewalPayment ? "renewal_partial" : "partial";
    return isRenewalPayment ? "renewal_completed" : "completed";
  })();
  const paymentDialog = (
    <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {paymentMode === "activate"
              ? t("membership_register_subscription_payment")
              : paymentMode === "add"
                ? t("membership_add_subscription_payment")
                : t("membership_register_renewal_payment")}
          </DialogTitle>
        </DialogHeader>
        {selectedPlan && (
          <div className="space-y-4">
            <div className="rounded-lg bg-muted p-4 text-sm">
              <div className="flex justify-between">
                <span>{t("membership_plan_price")}</span>
                <b>
                  {Number(selectedPlan.recurringPrice).toLocaleString(i18n.language)} FCFA
                </b>
              </div>
              {(paymentMode === "activate" ||
                subscription?.status === "pending") && (
                <div className="mt-2 flex justify-between">
                  <span>{t("activation_fee")}</span>
                  <b>
                    {Number(selectedPlan.activationFee ?? 0).toLocaleString(i18n.language)}{" "}
                    FCFA
                  </b>
                </div>
              )}
              {paymentMode !== "activate" && (
                <div className="mt-2 flex justify-between">
                  <span>{t("membership_available_advance")}</span>
                  <b>
                    {Number(
                      subscription?.availableAdvance ?? 0,
                    ).toLocaleString(i18n.language)}{" "}
                    FCFA
                  </b>
                </div>
              )}
              <div className="mt-3 flex justify-between border-t pt-3 text-base">
                <span>
                  {isSettlingCurrentCycle
                    ? Number(subscription?.currentPaymentDue ?? 0) > 0
                      ? t("membership_current_balance_due")
                      : t("membership_maximum_advance")
                    : t("amount_due")}
                </span>
                <b>
                  {(isSettlingCurrentCycle && Number(subscription?.currentPaymentDue ?? 0) > 0
                    ? Number(subscription.currentPaymentDue)
                    : Math.max(
                        0,
                        Number(selectedPlan.recurringPrice) +
                          (paymentMode === "activate" || subscription?.status === "pending"
                            ? Number(selectedPlan.activationFee ?? 0)
                            : 0) -
                          (paymentMode === "activate" ? 0 : Number(subscription?.availableAdvance ?? 0)),
                      )
                  ).toLocaleString(i18n.language)}{" "}
                  FCFA
                </b>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{t("amount_paid")}</Label>
                <Input
                  type="number"
                  min="0"
                  value={payment.amount}
                  onChange={(e) =>
                    setPayment({ ...payment, amount: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>{t("payment_method")}</Label>
                <Select
                  value={payment.method}
                  onValueChange={(method) => setPayment({ ...payment, method })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">{t("membership_cash")}</SelectItem>
                    <SelectItem value="card">{t("membership_payment_card")}</SelectItem>
                    <SelectItem value="mobile_money">{t("membership_mobile_money")}</SelectItem>
                    <SelectItem value="bank_transfer">{t("membership_bank_transfer")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("payment_date")}</Label>
                <Input
                  type="datetime-local"
                  value={payment.date}
                  onChange={(e) =>
                    setPayment({ ...payment, date: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>{t("membership_status_automatic")}</Label>
                <Select value={automaticPaymentStatus} disabled>
                  <SelectTrigger aria-label={t("membership_automatic_payment_status")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">{t("membership_payment_pending")}</SelectItem>
                    <SelectItem value="partial">{t("membership_payment_partial")}</SelectItem>
                    <SelectItem value="completed">{t("membership_payment_completed")}</SelectItem>
                      <SelectItem value="renewal_partial">{t("membership_payment_renewal_partial")}</SelectItem>
                      <SelectItem value="renewal_completed">{t("membership_payment_renewal_completed")}</SelectItem>
                      <SelectItem value="advance_available">{t("membership_payment_advance_available")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label>{t("membership_reference")}</Label>
                <Input
                  value={payment.reference}
                  onChange={(e) =>
                    setPayment({ ...payment, reference: e.target.value })
                  }
                  placeholder={t("membership_optional_transaction_reference")}
                />
              </div>
              <div className="sm:col-span-2">
                <Label>{t("notes")}</Label>
                <Input
                  value={payment.notes}
                  onChange={(e) =>
                    setPayment({ ...payment, notes: e.target.value })
                  }
                  placeholder={t("membership_optional_notes")}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {paymentMode === "add"
                ? Number(subscription?.currentPaymentDue ?? 0) > 0
                  ? t("membership_settle_cycle_help")
                  : t("membership_advance_help")
                : paymentMode === "activate"
                  ? t("membership_activation_help")
                  : t("membership_renewal_help")}
            </p>
            <Button
              className="w-full"
              disabled={!canRecordPayment || action.isPending || payment.amount === ""}
              onClick={submitPayment}
            >
              {action.isPending ? t("saving") : t("register_payment")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
  if (isLoading)
    return (
      <Card>
        <CardContent className="p-8 text-center text-muted-foreground">
          {t("loading")}
        </CardContent>
      </Card>
    );
  if (!subscription)
    return (
      <>
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="text-center">
              <Crown className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
              <h3 className="font-semibold">{t("no_subscription")}</h3>
              <p className="text-sm text-muted-foreground">
                {t("membership_choose_plan_help")}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {plans
                .filter((p) => p.status === "active")
                .map((plan) => (
                  <button
                    key={plan.id}
                    className="rounded-lg border p-4 text-left hover:bg-muted"
                    disabled={!canRecordPayment}
                    onClick={() => openPayment("activate", plan)}
                  >
                    <p className="font-medium">{plan.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {Number(plan.recurringPrice).toLocaleString(i18n.language)} FCFA /{" "}
                      {t(plan.billingCycle)}
                    </p>
                  </button>
                ))}
            </div>
          </CardContent>
        </Card>
        {paymentDialog}
      </>
    );
  const limits = [
    {
      key: t("remaining_kg"),
      remaining: subscription.remainingKg,
      total: subscription.plan.includedWeightKg,
    },
    {
      key: t("remaining_pieces"),
      remaining: subscription.remainingPieces,
      total: subscription.plan.includedPieces,
    },
    {
      key: t("remaining_orders"),
      remaining: subscription.remainingOrders,
      total: subscription.plan.maxOrders,
    },
  ].filter((x) => x.total != null);
  const phone = orderWhatsAppPhone(subscription.customerPhone);
  const shareCard = () => {
    if (!phone || !canContactCustomers) return;
    const firstName =
      String(subscription.customerName ?? "").split(" ")[0] || t("customer");
    const message = encodeURIComponent(
      t("membership_card_message", {
        name: firstName, plan: subscription.plan.name, number: subscription.membershipNumber,
        expiry: new Date(`${subscription.expiryDate}T00:00:00`).toLocaleDateString(i18n.language),
      }),
    );

    window.open(
      `https://wa.me/${phone}?text=${message}`,
      "_blank",
      "noopener,noreferrer",
    );
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{subscription.plan.name}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {subscription.membershipNumber}
              </p>
              {Number(subscription.availableAdvance ?? 0) > 0 && (
                <p className="mt-1 text-sm font-medium text-green-700">
                  {t("membership_available_advance")}{" "}
                  {Number(subscription.availableAdvance).toLocaleString(i18n.language)} FCFA
                </p>
              )}
              {Number(subscription.currentPaymentDue ?? 0) > 0 && (
                <p className="mt-1 text-sm font-medium text-amber-700">
                  {t("membership_current_balance_due")}{" "}
                  {Number(subscription.currentPaymentDue).toLocaleString(i18n.language)} FCFA
                </p>
              )}
            </div>
            <Badge>{t(`membership_status_${subscription.status}`, { defaultValue: subscription.status })}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {limits.map((x) => (
            <div key={x.key}>
              <div className="mb-2 flex justify-between text-sm">
                <span>{x.key}</span>
                <span>
                  {x.remaining} / {x.total}
                </span>
              </div>
              <Progress
                value={
                  Number(x.total)
                    ? (Number(x.remaining) / Number(x.total)) * 100
                    : 0
                }
              />
            </div>
          ))}
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ["pickupIncluded", t("pickup_included")],
              ["deliveryIncluded", t("delivery_included")],
              ["expressIncluded", t("express_included")],
              ["priorityQueue", t("priority_queue")],
            ]
              .filter(([k]) => subscription.plan[k])
              .map(([k, label]) => (
                <div
                  key={String(k)}
                  className="flex items-center gap-2 text-sm"
                >
                  <Check
                    className="h-4 w-4 text-green-600"
                    aria-hidden="true"
                  />
                  {label}
                </div>
              ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!canRecordPayment}
              onClick={() =>
                openPayment(
                  Number(subscription.currentPaymentDue ?? 0) > 0 &&
                    subscription.currentPaymentCycle !== "renewal"
                    ? "add"
                    : "renew",
                  subscription.plan,
                )
              }
            >
              {Number(subscription.currentPaymentDue ?? 0) > 0
                ? subscription.currentPaymentCycle === "renewal"
                  ? t("membership_complete_renewal_payment")
                  : t("membership_complete_payment")
                : t("renew_subscription")}
            </Button>
            <Button
              variant="outline"
              disabled={!canRecordPayment}
              onClick={() => openPayment("add", subscription.plan)}
            >
              {t("membership_add_payment")}
            </Button>
            <Button
              variant="outline"
              disabled={!manage}
              onClick={() =>
                action.mutate({
                  method: "PATCH",
                  url: `/api/subscriptions/${subscription.id}/status`,
                  body: {
                    status:
                      subscription.status === "suspended"
                        ? "active"
                        : "suspended",
                  },
                })
              }
            >
              {subscription.status === "suspended"
                ? t("membership_reactivate")
                : t("suspend_subscription")}
            </Button>
            <Button
              variant="destructive"
              disabled={!manage}
              onClick={() =>
                action.mutate({
                  method: "PATCH",
                  url: `/api/subscriptions/${subscription.id}/status`,
                  body: { status: "cancelled" },
                })
              }
            >
              {t("cancel_subscription")}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("membership_card")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {card.isLoading ? (
            <div
              className="aspect-[324/204] w-full max-w-sm animate-pulse rounded-xl bg-muted mx-auto"
              aria-label={t("membership_loading_membership_card")}
            />
          ) : card.data?.digitalCardImage ? (
            <img
              src={card.data.digitalCardImage}
              alt={`${t("membership_card")} ${subscription.membershipNumber}`}
              className="w-full max-w-sm rounded-xl shadow-xl mx-auto"
            />
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              {t("membership_card_unavailable")}
            </p>
          )}
          <div className="flex flex-wrap gap-2 justify-center">
            <Button size="sm" variant="outline" asChild>
              <a
                href={`/api/subscriptions/${subscription.id}/card/download`}
                download
              >
                <Download className="w-4 h-4 mr-2" aria-hidden="true" />
                {t("download_card")}
              </a>
            </Button>
            {canContactCustomers&&<div className="grid gap-1"><Button disabled={!phone} size="sm" variant="outline" onClick={shareCard}>
              <Share2 className="w-4 h-4 mr-2" aria-hidden="true" />
              {t("share_card")}
            </Button>
            {!phone&&<small>{phoneProblem(subscription.customerPhone,i18n.language)}</small>}</div>}
            <Button
              size="sm"
              variant="outline"
              disabled={!manage || regenerateCard.isPending}
              onClick={() => regenerateCard.mutate()}
            >
              <RefreshCw
                className={`w-4 h-4 mr-2 ${regenerateCard.isPending ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {t("regenerate_card")}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Tabs defaultValue="usage">
        <TabsList>
          <TabsTrigger value="usage">{t("membership_usage")}</TabsTrigger>
          <TabsTrigger value="payments">{t("payments")}</TabsTrigger>
        </TabsList>
        <TabsContent value="usage">
          <Card>
            <CardContent className="p-4 text-sm">
              {history.data?.transactions?.length
                ? history.data.transactions.map((x: any) => (
                    <div key={x.id} className="border-b py-2">
                      {x.transactionDate} · {x.kgConsumed || 0} kg ·{" "}
                      {x.piecesConsumed || 0} {t("pieces")}
                    </div>
                  ))
                : t("membership_no_usage_recorded")}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="payments">
          <Card>
            <CardContent className="p-4 text-sm">
              {(history.data?.payments || subscription.payments || []).map(
                (x: any) => (
                  <div
                    key={x.id}
                    className="flex items-center justify-between gap-3 border-b py-2"
                  >
                    <div>
                      <div>
                        {new Date(x.paymentDate).toLocaleString(i18n.language)} ·{" "}
                        {x.paymentMethod ? t(({ cash: "membership_cash", card: "membership_payment_card", bank_transfer: "membership_bank_transfer", mobile_money: "membership_mobile_money" } as Record<string, string>)[x.paymentMethod] ?? x.paymentMethod) : "—"}
                      </div>
                      <div className="text-xs capitalize text-muted-foreground">
                        {x.reference || t("membership_no_reference")} ·{" "}
                        {t(`membership_payment_${x.status}`, { defaultValue: String(x.status ?? "—") })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <b>{Number(x.amount).toLocaleString(i18n.language)} FCFA</b>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!canAccess("payments")}
                        onClick={() => printPaymentReceipt(subscription.id, x.id)}
                        aria-label={`${t("download_receipt")} · ${Number(x.amount).toLocaleString(i18n.language)} FCFA`}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">{t("download_receipt")}</span>
                      </Button>
                    </div>
                  </div>
                ),
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      {paymentDialog}
    </div>
  );
}

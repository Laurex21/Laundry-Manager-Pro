import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { format, addDays } from "date-fns";
import { ArrowLeft, Check, CircleCheck, Layers, Wallet } from "lucide-react";
import type { Customer, subscriptionPlans } from "@shared/schema";
import type { MemberTerms } from "@shared/order-intake";
import { addDecimals, compareDecimals, formatExactMoney } from "@shared/exact-decimal";
import { useCurrency } from "@/hooks/use-currency";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { ApiResponseError, historicalSite } from "@/lib/access-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerMembershipTab } from "./customer-membership-tab";

export type EnrollmentPlan = typeof subscriptionPlans.$inferSelect & { services: {id: number; name: string}[] };
type Client = Pick<Customer, "name" | "id" | "phone">;
export type EnrollmentResult = { customerId: number; status: string; name: string; paid: string; balance: string };

export function useCanEnroll() {
  const { canAccess, canWrite, user, hasFeature } = useAuth();
  return canAccess("customers") && canAccess("memberships") && canWrite("memberships") &&
    canWrite("payments") && (!user?.saas || hasFeature("memberships")) && !historicalSite(user);
}

export function enrollmentTerms(plan: EnrollmentPlan): MemberTerms {
  return {
    serviceIds: plan.services.map(s => s.id),
    remainingKg: plan.includedWeightKg,
    remainingPieces: plan.includedPieces,
    remainingOrders: plan.maxOrders,
    benefits: plan,
  };
}

export function enrollmentAmounts(plan: Pick<EnrollmentPlan, "recurringPrice" | "activationFee">, amount: string) {
  const total = addDecimals(plan.recurringPrice, plan.activationFee ?? 0);
  const paid = amount.trim().replace(",", ".");
  const valid = /^\d{1,12}(?:\.\d{1,2})?$/.test(paid) && compareDecimals(paid, total) <= 0;
  return { total, paid, valid, balance: valid ? addDecimals(total, "-" + paid) : null };
}

const methods = { cash: "membership_cash", mobile_money: "membership_mobile_money", card: "membership_payment_card", bank_transfer: "membership_bank_transfer" };

type Props = {
  customer?: Client;
  customers?: Client[];
  onClose: () => void;
  onSaved: (result: EnrollmentResult) => void;
  preview?: (member: MemberTerms) => string | null;
};

export function MembershipEnrollment({ customer, customers = [], onClose, onSaved, preview }: Props) {
  const { t, i18n } = useTranslation();
  const allowed = useCanEnroll();
  const { toast } = useToast();
  const cache = useQueryClient();
  const symbol = useCurrency(state => state.getSymbol());
  const money = (value: string | number) => formatExactMoney(value, symbol, i18n.language);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(30);
  const [client, setClient] = useState(customer);
  const [chosen, setChosen] = useState<EnrollmentPlan>();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [paymentDate, setPaymentDate] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const start = new Date();
  const current = useQuery({
    queryKey: ["customer-subscription", client?.id],
    queryFn: async () => (await apiRequest("GET", `/api/customers/${client!.id}/subscription`)).json(),
    enabled: allowed && !!client,
    staleTime: 0,
  });
  const plans = useQuery<EnrollmentPlan[]>({
    queryKey: ["/api/subscription-plans"], enabled: allowed, staleTime: 0,
  });
  const active = plans.data?.filter(p => p.status === "active") ?? [];
  const amounts = chosen && enrollmentAmounts(chosen, amount);
  const pending = amounts?.valid && Number(amounts.paid) === 0;
  const estimate = chosen && preview?.(enrollmentTerms(chosen));
  const refresh = async (id: number) => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ["customer-subscription-status", id] }),
      cache.invalidateQueries({ queryKey: ["customer-subscription", id] }),
      cache.invalidateQueries({ queryKey: ["/api/customer-subscription-summaries"] }),
      cache.invalidateQueries({ queryKey: ["subscription-dashboard"] }),
      cache.invalidateQueries({ queryKey: ["/api/subscription-plans"] }),
      invalidateFinancialQueries(cache),
    ]);
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!client || !chosen || !amounts?.valid || amounts.balance === null || current.data || !allowed)
        throw new Error(t("invalid_payment"));
      const response = await apiRequest("POST", `/api/customers/${client.id}/subscription`, {
        subscriptionPlanId: chosen.id, expectedPlanVersion: chosen.updatedAt ?? undefined,
        startDate: format(start, "yyyy-MM-dd"), paymentAmount: Number(amounts.paid),
        paymentDate: !pending && paymentDate ? new Date(paymentDate).toISOString() : undefined,
        paymentMethod: method, paymentReference: pending ? null : reference.trim() || null, notes: notes.trim() || null,
      });
      const created = await response.json();
      return { customerId: client.id, name: chosen.name, status: created.status, paid: amounts.paid, balance: amounts.balance };
    },
    onSuccess: async result => {
      await refresh(result.customerId);
      toast({ title: t(result.status === "active" ? "member_applied" : "member_pending_recorded") });
      onSaved(result);
    },
    onError: async (error: Error) => {
      toast({ title: t(error instanceof ApiResponseError && error.status === 409 ? "member_conflict" : "save_failed"), variant: "destructive" });
      setChosen(undefined);
      if (client) await refresh(client.id);
    },
  });
  if (!allowed) return null;
  const find = search.trim().toLocaleLowerCase();
  const matches = customers.filter(c => (c.name+" "+c.phone).toLocaleLowerCase().includes(find));
  const date = (value: Date) => value.toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" });
  const back = () => {
    if (save.isPending) return;
    if (customer || !client) onClose();
    else { setClient(undefined); setChosen(undefined); setReference(""); setNotes(""); setPaymentDate(""); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent data-testid="membership-enrollment" className="max-h-[94dvh] w-[calc(100%-1rem)] max-w-4xl gap-3 overflow-y-auto overscroll-contain rounded-2xl bg-muted p-4 sm:p-6">
      <DialogHeader className="text-left">
        <button type="button" disabled={save.isPending} className="mb-2 flex min-h-9 items-center gap-2 text-sm font-medium text-primary" onClick={back}>
          <ArrowLeft size={16}/>{t(preview ? "member_back" : "customers")}
        </button>
        <DialogTitle>{t(current.data ? "view_membership" : "member_subscribe")}</DialogTitle>
      </DialogHeader>
      {!client ? <>
        <Input value={search} onChange={e=>{setSearch(e.target.value); setLimit(30);}} aria-label={t("member_search_client")} placeholder={t("member_search_client")}/>
        <div className="divide-y rounded-xl bg-card">
          {matches.slice(0,limit).map(c=>
            <button type="button" key={c.id} className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 p-3 text-left text-sm hover:bg-primary/5" onClick={()=>setClient(c)}>
              <strong>{c.name}</strong><span>{c.phone}</span>
            </button>)}
          {matches.length > limit && <Button type="button" className="w-full" variant="ghost" onClick={()=>setLimit(n=>n+30)}>{t("member_more")}</Button>}
          {!matches.length && <p className="p-4">{t("no_customers_found")}</p>}
        </div>
      </> : <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <strong>{client.name}</strong><span className="text-muted-foreground">{client.phone}</span>
        </div>
        {save.isPending ? <p role="status">{t("saving")}</p> :
          current.isError || plans.isError ? <Button onClick={() => { void current.refetch(); void plans.refetch(); }}>{t("member_unavailable")} · {t("retry")}</Button> :
          current.isFetching || plans.isFetching ? <p role="status">{t("loading")}</p> :
          current.data ? <CustomerMembershipTab customerId={client.id}/> :
          !active.length ? <p className="rounded-xl border bg-card p-4">{t("member_no_plans")}</p> :
          <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <section className="min-w-0 space-y-2 sm:space-y-3">
              <h3 className="font-semibold">{t("member_choose")}</h3>
              {active.map(p => {
                const selected = p.id === chosen?.id;
                const benefits = [
                  p.includedWeightKg && Number(p.includedWeightKg)+" kg", p.includedPieces && p.includedPieces+" "+t("pieces"),
                  p.maxOrders && p.maxOrders+" "+t("orders"), p.pickupIncluded && t("pickup_included"), p.deliveryIncluded && t("delivery_included"),
                  p.expressIncluded && t("express_included"), Number(p.discountPercentage)>0 && "−"+Number(p.discountPercentage)+"%",
                ].filter(Boolean);
                return <button type="button" key={p.id} aria-pressed={selected} data-testid={`choose-formula-${p.id}`}
                  onClick={() => { if (!selected) { setChosen(p); setAmount(enrollmentAmounts(p, "").total); } }}
                  className={`block w-full rounded-xl border bg-card p-3 text-left text-sm ${selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary"}`}>
                  <span className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span className="flex min-w-0 items-center gap-2 break-words">{selected ? <CircleCheck className="shrink-0 text-primary" size={18}/> : <Layers size={18} className="shrink-0 text-primary"/>}{p.name}</span>
                    <span>{money(p.recurringPrice)} / {t("member_duration",{count:p.durationDays})}</span>
                  </span>
                  <span className="mt-1 block break-words text-xs text-muted-foreground">{p.services.map(s=>s.name).join(", ") || t("member_service_empty")}</span>
                  <span className="mt-1 block text-xs">{benefits.join(" · ")}</span>
                  {Number(p.activationFee)>0 && <span className="text-xs">{t("activation_fee")} · {money(p.activationFee!)}</span>}
                </button>;
              })}
              {estimate != null && !pending && <div className="rounded-xl bg-primary/10 p-3 text-sm text-indigo-900 dark:text-indigo-100" data-testid="membership-order-estimate">
                {t("member_order_due")} · <strong>{money(estimate)}</strong>
              </div>}
            </section>
            <section className="min-w-0 space-y-2 self-start sm:space-y-3 rounded-xl border bg-card p-4 text-sm">
              <h3 className="flex items-center justify-between text-base font-bold">{t("member_payment")}<Wallet size={18}/></h3>
              {chosen && amounts ? <>
                <p className="text-xs text-muted-foreground">{date(start)} → {date(addDays(start, chosen.durationDays))}</p>
                <p className="flex flex-wrap justify-between gap-1 border-t pt-3 text-base font-bold"><span>{t("member_full_amount")}</span>{money(amounts.total)}</p>
                <div className="grid gap-3 min-[375px]:grid-cols-2">
                  <label className="grid gap-1 text-xs">{t("payment_method")}
                    <select className="h-10 min-w-0 rounded-md border bg-background px-2 text-sm" disabled={pending} value={method} onChange={e=>setMethod(e.target.value)}>
                      {Object.entries(methods).map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs">{t("amount_paid")} ({symbol.trim()})
                    <Input data-testid="membership-paid" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} aria-invalid={!amounts.valid}/>
                  </label>
                </div>
                <details><summary className="cursor-pointer text-xs font-medium">{t("payment_date")} · {t("membership_reference")} · {t("membership_optional_notes")}</summary>
                  <Input className="mt-2 min-w-0" type="datetime-local" aria-label={t("payment_date")} disabled={pending} value={paymentDate} onChange={e=>setPaymentDate(e.target.value)}/>
                  <Input className="mt-2" disabled={pending} maxLength={100} aria-label={t("membership_reference")} placeholder={t("membership_reference")} value={reference} onChange={e=>setReference(e.target.value)}/>
                  <Input className="mt-2" aria-label={t("membership_optional_notes")} placeholder={t("membership_optional_notes")} value={notes} maxLength={500} onChange={e=>setNotes(e.target.value)}/>
                </details>
                <div aria-live="polite">{amounts.balance == null ? <span role="alert" className="text-destructive">{t("invalid_payment")}</span> :
                  <p className="flex flex-wrap justify-between gap-1 border-t pt-3">{t("member_balance")}<b>{money(amounts.balance)}</b></p>}</div>
                {pending && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{t("member_pending_info")}</p>}
                {preview && !pending && <p className="text-xs text-muted-foreground">{t("member_separate")}</p>}
                <Button type="button" data-testid="confirm-enrollment" className="h-auto min-h-11 w-full whitespace-normal" disabled={!amounts.valid || save.isPending} onClick={()=>save.mutate()}>
                  <Check size={16}/>{t(pending ? "member_save_pending" : preview ? "member_return" : "member_activate")}
                </Button>
              </> : <p className="text-muted-foreground">{t("member_choose_action")}</p>}
            </section>
          </div>}
      </>}
    </DialogContent>
  </Dialog>;
}

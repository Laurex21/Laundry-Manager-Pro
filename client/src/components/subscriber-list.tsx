import { useState } from "react";
import { useTranslation } from "react-i18next";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { CalendarClock, ChevronRight, Search, Users, Wallet } from "lucide-react";
import { Link, useSearch } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Input } from "./ui/input";

export type Subscriber = {
  subscriptionId: number;
  clientId: number;
  clientName: string;
  membershipNumber: string;
  planName: string;
  planId?: number;
  status: string;
  expiryDate: string;
  utilizationPct: number;
  subscriptionCost: number;
  amountPaid: number;
  paymentDue: number;
  remainingKg?: string | null;
  remainingPieces?: number | null;
  remainingOrders?: number | null;
  includedWeightKg?: string | null;
  includedPieces?: number | null;
  maxOrders?: number | null;
};

function daysLeft(s: Subscriber) {
  return s.expiryDate ? differenceInCalendarDays(parseISO(s.expiryDate), new Date()) : NaN;
}

function Quota({ item }: { item: Subscriber }) {
  const { t, i18n } = useTranslation();
  const quotas = [
    {limit: item.includedWeightKg, left: item.remainingKg, unit: "kg"},
    {limit: item.includedPieces, left: item.remainingPieces, unit: t("pieces")},
    {limit: item.maxOrders, left: item.remainingOrders, unit: t("orders")},
  ].filter(q => Number(q.limit) > 0 && q.left != null);
  const pct = Math.min(100, Math.max(0, quotas.length ?
    100 * (1 - Number(quotas[0].left) / Number(quotas[0].limit)) : item.utilizationPct));
  return <div className="space-y-1 text-xs">
    {!quotas.length && <span>{Math.round(pct)} %</span>}
    {quotas.map(({limit,left,unit})=>{
      const used = Math.max(0, Number(limit) - Number(left));
      return <p key={unit}>{used.toLocaleString(i18n.language)} / {Number(limit).toLocaleString(i18n.language)} {unit}</p>;
    })}
    <div role="progressbar" aria-label={t("quota_used")} aria-valuenow={Math.round(pct)} className="h-1.5 max-w-40 overflow-hidden rounded-full bg-muted">
      <div className={pct>=90 ? "h-full bg-amber-500" : "h-full bg-primary"} style={{width: pct+"%"}}/>
    </div>
  </div>;
}

export function SubscriberList({ subscribers, money, searchLabel }: {
  subscribers: Subscriber[]; money: (n: number) => string; searchLabel: string;
}) {
  const { t, i18n } = useTranslation();
  const { canAccess } = useAuth();
  const requested = new URLSearchParams(useSearch()).get("plan");
  const [plan, setPlan] = useState(requested ?? "");
  const [activeOnly, setActiveOnly] = useState(!!requested);
  const [query, setQuery] = useState("");
  const plans = new Map(subscribers.map(s => [String(s.planId ?? s.planName), s.planName]));
  const active = subscribers.filter(s=>s.status==="active");
  const due = subscribers.filter(s=>s.paymentDue>0);
  const soon = active.filter(s=>daysLeft(s)>=0 && daysLeft(s)<=7);
  const visible = (activeOnly ? active : subscribers).filter(s=>(!plan || String(s.planId ?? s.planName)===plan)
    && [s.clientName,s.membershipNumber,s.planName].join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="space-y-4" data-testid="subscriber-list">
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {([
        [Users,"active_subscribers",active.length,"bg-primary/10 text-primary"],
        [CalendarClock,"member_soon",soon.length,"bg-amber-50 text-amber-800"],
        [Wallet,"member_due",due.length,"bg-rose-50 text-rose-800"],
      ] as const).map(([Icon,label,n,style])=>
        <div key={label} className="flex min-w-0 flex-col items-start gap-2 rounded-xl border bg-card p-2.5 shadow-sm sm:flex-row sm:items-center sm:p-4">
          <span className={`rounded-xl p-2 sm:p-3 ${style}`}><Icon size={19}/></span>
          <div><p className="text-[11px] font-medium text-muted-foreground sm:text-sm">{t(label)}</p><b className="text-xl sm:text-2xl">{n}</b></div>
        </div>)}
    </div>
    <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="grid gap-2 p-3 min-[375px]:grid-cols-[1fr_45%] sm:grid-cols-[1fr_13rem]">
        <label className="relative min-w-0"><Search size={16} className="absolute left-3 top-3 text-muted-foreground"/>
          <Input type="search" value={query} onChange={e=>setQuery(e.target.value)} className="h-10 pl-9 text-xs sm:text-sm" aria-label={searchLabel} placeholder={t("search")}/>
        </label>
        <select aria-label={t("subscription_plan")} value={plan} onChange={e=>{setPlan(e.target.value); setActiveOnly(false);}} className="h-10 min-w-0 rounded-lg border bg-background px-2 text-xs sm:text-sm">
          <option value="">{t("all_plans")}</option>
          {plan && !plans.has(plan) && <option value={plan}>#{plan}</option>}
          {Array.from(plans, ([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
      </div>
      {activeOnly && <button type="button" onClick={()=>setActiveOnly(false)} className="mx-3 mb-2 rounded-full bg-primary/10 px-3 py-2 text-xs text-primary">{t("active_subscribers")} ×</button>}
      <div className="hidden grid-cols-[1.35fr_1fr_1fr_1fr_1fr_1rem] gap-3 bg-[#082D5B] px-4 py-3 text-xs font-semibold text-white lg:grid">
        {["customers","subscription_plan","quota_used","member_deadline","payment"].map(key=><span key={key}>{t(key)}</span>)}
      </div>
      {!visible.length && <p className="p-6 text-center text-sm text-muted-foreground">{t("no_subscribers_found")}</p>}
      {visible.map(s=>{
        const days = daysLeft(s);
        const soon = s.status==="active" && days>=0 && days<=7;
        const label = s.paymentDue > 0 ? (s.amountPaid > 0 ? "member_partial" : "member_unpaid") : "member_paid";
        const row = <>
          <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {s.clientName.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join("")}
            </span>
            <div className="min-w-0 break-words"><strong>{s.clientName}</strong><p className="text-xs text-muted-foreground"><span className="lg:hidden">{s.planName} · </span>{s.membershipNumber}</p></div>
          </div>
          <div className="hidden break-words lg:block"><b>{s.planName}</b><p className="text-xs text-muted-foreground">{t("membership_status_"+s.status, s.status)}</p></div>
          <div className="col-start-1 row-start-2 lg:col-start-auto lg:row-start-auto"><Quota item={s}/></div>
          <div className="text-right text-xs lg:text-left">
            <p className="font-semibold">{s.expiryDate ? parseISO(s.expiryDate).toLocaleDateString(i18n.language,{day:"numeric",month:"short",year:"numeric"}) : "—"}</p>
            {!soon && <span className="text-muted-foreground lg:hidden">{t("membership_status_"+s.status, s.status)}</span>}
            {soon && <b className="text-amber-700 dark:text-amber-400">{days===0 ? t("today") : t("member_due_in",{days})}</b>}
          </div>
          <div className="col-start-2 row-start-1 space-y-1 text-right text-xs lg:col-start-auto lg:row-start-auto lg:text-left">
            <span className={`inline-block rounded-full px-2 py-1 font-semibold ${s.paymentDue>0 ? s.amountPaid ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{t(label)}</span>
            <p className="hidden lg:block">{money(s.amountPaid)} / {money(s.subscriptionCost)}</p>
            {!s.paymentDue && <p className="lg:hidden">{money(s.amountPaid)}</p>}
            {s.paymentDue>0 && <p>{t("payment_due")} · {money(s.paymentDue)}</p>}
          </div>
        </>;
        const classes="grid grid-cols-[1.2fr_1fr] items-center gap-2 border-t p-3 sm:gap-3 sm:p-4 text-sm lg:grid-cols-[1.35fr_1fr_1fr_1fr_1fr_1rem]";
        return canAccess("customers") ?
          <Link key={s.subscriptionId} href={`/customers/${s.clientId}?tab=membership`} className={classes+" hover:bg-primary/5"}>
            {row}<span className="hidden items-center justify-end text-xs font-semibold text-primary lg:flex"><span className="lg:sr-only">{t("view_membership")}</span><ChevronRight size={16}/></span>
          </Link> : <div key={s.subscriptionId} className={classes}>{row}</div>;
      })}
    </div>
  </section>;
}

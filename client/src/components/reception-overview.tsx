import { orderDisplayLabel } from "@/lib/order-display";
import { OrderIdentity } from "@/components/order-identity";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Banknote, CheckCircle2, ChevronRight, ClockAlert, PackageCheck, Plus, RefreshCw, ShoppingBag, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { formatExactDecimal } from "@shared/exact-decimal";
import type { Pickup, ReceptionOverview } from "@shared/reception";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { financialRefresh } from "@/lib/financial-queries";
import { cn } from "@/lib/utils";
import { ReceptionSearch } from "./reception-search";

const panel = "min-w-0 rounded-2xl border bg-card shadow-sm";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border bg-card px-3 text-sm font-semibold hover:bg-muted";
const link = "inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary hover:underline";
const readyPath = "/orders?status=ready";
const avatar = ["bg-violet-100 text-violet-700","bg-blue-100 text-blue-700","bg-emerald-100 text-emerald-700","bg-orange-100 text-orange-700"];

function Actions() {
  const { canWrite } = useAuth();
  const { t } = useTranslation();
  const deposit = canWrite("orders");
  const collect = canWrite("payments");
  return <section className={cn("grid gap-3 xl:gap-5", collect && "grid-cols-2",
    deposit && (collect ? "lg:grid-cols-[1.34fr_1fr_1fr]" : "lg:grid-cols-2"))}>
    {deposit && <Link href="/orders?create=true" data-testid="reception-deposit"
      className="group relative isolate col-span-full flex min-h-24 items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-br from-[#5846dc] to-[#7966ff] p-4 pr-[34%] text-white lg:col-span-1 lg:min-h-36 lg:flex-col-reverse lg:items-start lg:justify-center lg:p-5 lg:pr-[33%]">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-primary"><Plus className="size-6" /></span>
      <span><strong className="block text-lg leading-tight tracking-tight xl:text-2xl">{t("desk_deposit")}</strong>
        <span className="mt-1 block text-xs text-white/95 sm:text-sm">{t("desk_create")}</span></span>
      <img alt="" src="/images/reception.webp" className="absolute -right-[8%] bottom-0 -z-10 h-full w-[49%] object-contain object-bottom transition-transform group-hover:scale-105 motion-reduce:transition-none lg:-right-[10%] lg:w-[60%]" />
    </Link>}
    {[
      { path: readyPath, label: "desk_pickup", hint: "desk_handover", Icon: PackageCheck, tone: "bg-teal-100 text-teal-700" },
      ...(collect ? [{ path: "/payments", label: "nav_collect", hint: "desk_register", Icon: Banknote, tone: "bg-blue-100 text-blue-600" }] : []),
    ].map(({path, label, hint, Icon, tone}) => <Link key={path} href={path}
      className={cn(panel,"flex min-h-16 items-center gap-2 p-2 transition-colors hover:border-primary/50 min-[365px]:p-3 sm:gap-4 sm:p-4 xl:p-6")}>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl min-[365px]:size-10 xl:size-14",tone)}><Icon className="size-5 xl:size-6" /></span>
      <span className="min-w-0"><strong className="block break-words text-sm tracking-tight min-[380px]:text-base sm:text-lg xl:text-2xl">{t(label)}</strong>
        <span className="mt-1 hidden text-sm text-muted-foreground sm:block">{t(hint)}</span></span>
      <ChevronRight className="ml-auto hidden size-4 shrink-0 text-muted-foreground xl:block" />
    </Link>)}
  </section>;
}

function PickupRow({ row, index }: { row: Pickup; index: number }) {
  const { t, i18n } = useTranslation();
  const { canWrite, canAccess } = useAuth();
  const symbol = useCurrency(state => state.getSymbol());
  const money = (v: string) => formatExactDecimal(v,i18n.language);
  const show = canAccess("payments") && row.balance !== null;
  const settled = show && Number(row.balance) === 0;
  const payment = show && !settled && canWrite("payments");
  const deliver = settled && canWrite("orders");
  const ticket = { orderNumber: row.reference, legacyOrderNumber: row.legacyOrderNumber };
  const identity = <OrderIdentity order={ticket} />;
  const detail = "/orders/" + row.id;
  const action = payment ? "/payments?orderId=" + row.id : deliver ? detail + "?handover=1" : detail;
  const actionLabel = t(payment ? "nav_collect" : deliver ? "desk_give" : "desk_view");
  const initials = row.customer.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
  const quantities = [
    Number(row.pieces) > 0 && t("desk_items",{ count:Number(row.pieces), value: money(row.pieces) }),
    Number(row.kg) > 0 && money(row.kg)+" kg",
  ].filter(Boolean).join(" · ");
  const pickup = row.pickupDay ? new Date(row.pickupDay+"T12:00:00Z").toLocaleDateString(i18n.language,
    { timeZone:"UTC", day:"numeric", month:"short" }) + (row.pickupTime ? " · "+row.pickupTime : "") : t("desk_no_date");
  return <li className={cn("flex min-h-20 items-center gap-2 px-2 py-3 min-[380px]:px-3 sm:gap-4 sm:px-5",
    index === 3 && "hidden sm:flex")}>
    <Link href={detail} className="flex min-w-0 flex-1 items-center gap-2 hover:text-primary sm:gap-3">
      <span className={cn("hidden size-8 shrink-0 place-items-center rounded-full text-xs font-bold min-[370px]:grid sm:size-10",avatar[index])}>{initials}</span>
      <span className="min-w-0 flex-1">
        <strong className="block truncate text-sm" title={row.customer}>{row.customer}</strong>
        <span className="hidden text-xs text-muted-foreground sm:block">{quantities}</span>
        <span className="block text-sm sm:hidden">{identity}<span className="block text-xs text-muted-foreground">{pickup}</span></span>
      </span>
      <span className="hidden w-[32%] break-words text-sm font-medium sm:block">{identity}</span>
      <span className="hidden w-[24%] text-sm sm:block">{pickup}</span>
    </Link>
    {show && <span className={cn("w-[24%] break-words text-center text-xs font-semibold tabular-nums sm:w-[19%] sm:text-left sm:text-sm",settled && "text-emerald-700 dark:text-emerald-400")}>
      {settled ? <><CheckCircle2 className="mr-1 hidden size-4 min-[380px]:inline" />{t("desk_paid")}</> : money(row.balance!)+" "+symbol}
    </span>}
    <Link href={action} aria-label={actionLabel+" · "+orderDisplayLabel(ticket, i18n.language)} className={cn(button,"w-[80px] shrink-0 px-1 text-xs min-[380px]:w-[90px] sm:w-[100px]",
      payment && "border-violet-200 bg-violet-100 text-violet-700 hover:bg-violet-200")}>{actionLabel}</Link>
  </li>;
}

function MyDay({ data }: { data: ReceptionOverview }) {
  const { t, i18n } = useTranslation();
  const symbol = useCurrency(state => state.getSymbol());
  const { canAccess } = useAuth();
  const show = canAccess("payments") && data.receipts !== null;
  return <section className={cn(panel,"flex flex-col px-5 py-2")} data-testid="reception-day">
    <h2 className="py-3 text-lg font-bold">{t("desk_day")}</h2>
    <dl className="grid flex-1 divide-y">{[
      { Icon: ShoppingBag, label: "desk_deposits", value: data.deposits, tone: avatar[0] },
      { Icon: PackageCheck, label: "desk_pickups", value: data.withdrawals, tone: avatar[2] },
      ...(show ? [{ Icon: Banknote, label: "desk_receipts", value: formatExactDecimal(data.receipts!,i18n.language)+" "+symbol, tone: avatar[1] }] : []),
    ].map(({ Icon, label, value, tone }) => <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <dt className="flex items-center gap-2 text-sm"><span className={cn("grid size-9 place-items-center rounded-xl",tone)}><Icon className="size-4" /></span>{t(label)}</dt>
      <dd className="ml-auto break-words font-bold tabular-nums">{value}</dd>
    </div>)}</dl>
    {show && <Link href="/payments?view=history" className={cn(link,"justify-between border-t py-3")}>{t("desk_journal")} <ArrowRight className="size-4" /></Link>}
  </section>;
}

export function ReceptionSitePicker() {
  const { allSites, user, switchSite, isSwitchingSite } = useAuth();
  const { t } = useTranslation();
  const active = allSites.filter(site => !user?.saas || user.saas.activeSiteIds.includes(site.id));
  return <section className={cn(panel, "mx-auto max-w-xl space-y-3 p-5")}>
    <h1 className="text-xl font-bold">{t("desk_choose")}</h1>
    {active.map(site => <button key={site.id} className={cn(button, "w-full justify-between")}
      disabled={isSwitchingSite} onClick={() => switchSite(site.id)}>
      {site.name}<ChevronRight className="size-4" />
    </button>)}
    {!active.length && <p role="alert">{t("desk_no_site")}</p>}
  </section>;
}

export function ReceptionDashboard() {
  const { user, currentSite, canAccess, canWrite } = useAuth();
  const { t, i18n } = useTranslation();
  const query = useQuery<ReceptionOverview>({
    ...financialRefresh, queryKey: ["/api/reception", user?.id, currentSite.id, user?.accessProfile],
  });
  const data = query.data?.siteId === currentSite.id && !query.isError ? query.data : undefined;
  const name = user?.firstName?.trim().split(/\s+/)[0];
  const newClient = canWrite("customers");
  const customerLink = <Link href="/customers?create=true" className={button}><UserPlus className="size-4" />{t("register_new_customer")}</Link>;
  const refresh = t("financial_refresh");
  return <div className="space-y-3 text-foreground md:space-y-5" data-testid="reception-dashboard">
    <header className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{name ? t("desk_hello",{name}) : t("desk_welcome")}</h1>
        {data && <p className="mt-1 hidden text-sm text-muted-foreground first-letter:uppercase sm:block">{new Date(data.today+"T12:00:00Z").toLocaleDateString(i18n.language,{timeZone:"UTC",dateStyle:"full"})}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <button onClick={()=>void query.refetch()} disabled={query.isFetching} aria-label={refresh} title={refresh}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-xs text-muted-foreground hover:text-primary">
          <RefreshCw className={cn("size-4",query.isFetching && "animate-spin")} />
          {data && <span className="hidden md:inline">{t("financial_updated",{time:new Date(query.dataUpdatedAt).toLocaleTimeString(i18n.language,{hour:"2-digit",minute:"2-digit",timeZone:data.timeZone})})}</span>}
        </button>
        {newClient && <div className="hidden sm:block">{customerLink}</div>}
      </div>
    </header>
    <ReceptionSearch />
    <Actions />
    {!data ? query.isLoading ? <div className={cn(panel,"animate-pulse p-5")} role="status">{t("loading")}</div> :
      <div role="alert" className={cn(panel,"p-5")}>{t("financial_refresh_failed")} <button className={link} onClick={()=>void query.refetch()}>{t("retry")}</button></div> :
    <>
      {data.late > 0 && <Link data-testid="reception-late" href={"/orders?status=late&day="+data.today+"&before="+data.dayStart}
        className="flex min-h-12 items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-amber-800 sm:px-5">
        <ClockAlert className="size-5 shrink-0" />{t("desk_late",{count:data.late})}
        <span className="hidden border-l border-orange-200 pl-3 font-normal md:block">{t("desk_overdue")}</span>
        <span className="ml-auto hidden sm:block">{t("desk_orders")}</span><ArrowRight className="ml-auto size-4 sm:ml-0" />
      </Link>}
      <div className="grid items-stretch gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(290px,29%)]">
        <section className={cn(panel,"overflow-hidden")} data-testid="reception-ready">
          <div className="flex items-center justify-between gap-1 px-3 py-2 sm:px-5">
            <h2 className="text-base font-bold sm:text-lg">{t("desk_ready")} <span className="ml-1 rounded-md bg-violet-100 px-2 py-1 text-xs text-violet-700">{data.ready}</span></h2>
            <Link href={readyPath} className={cn(link,"shrink-0 text-xs sm:text-sm")}>{t("desk_all")} <ArrowRight className="size-4" /></Link>
          </div>
          {data.ready === 0 ? <p className="border-t p-6 text-sm text-muted-foreground">{t("desk_empty")}</p> :
          <>
            <div className="hidden items-center gap-4 border-t bg-muted/60 px-5 py-3 text-xs font-semibold text-muted-foreground sm:flex">
              <div className="flex flex-1 gap-3"><span className="flex-1">{t("desk_customer")}</span>
                <span className="w-[32%]">{t("desk_order")}</span><span className="w-[24%]">{t("desk_expected")}</span></div>
              {canAccess("payments") && <span className="w-[19%]">{t("balance_due")}</span>}
              <span className="w-[100px] text-center">{t("desk_action")}</span>
            </div>
            <ul className="divide-y border-t">{data.queue.map((row,index)=><PickupRow key={row.id} row={row} index={index} />)}</ul>
          </>}
        </section>
        <MyDay data={data} />
      </div>
    </>}
    {newClient && <div className="sm:hidden">{customerLink}</div>}
  </div>;
}

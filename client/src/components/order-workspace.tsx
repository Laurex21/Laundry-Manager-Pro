import { OrderIdentity } from "@/components/order-identity";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearch } from "wouter";
import { ClipboardList, History, Route, RefreshCcw, ShieldCheck, PackageCheck, FileText, MessageCircle, Ellipsis, HandCoins, ReceiptText, CircleAlert, ChevronRight, type LucideIcon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { historicalSite } from "@/lib/access-feedback";
import { labelForStatus } from "@/lib/display-labels";
import { orderDisplayLabel } from "@/lib/order-display";
import { phoneProblem } from "@/lib/order-whatsapp";
import { orderRights, outstanding } from "@/lib/order-workspace";
import { OrderCorrectionActions } from "./order-correction-actions";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { useCurrency } from "@/hooks/use-currency";
import { formatExactMoney } from "@shared/exact-decimal";
import "./order-workspace.css";

export function useOrderLabels(){
  const { i18n }=useTranslation();
  return (fr:string,en:string,pt:string)=>i18n.language.startsWith("fr") ? fr : i18n.language.startsWith("pt") ? pt : en;
}
export function useOrderAccess(){
  const {user,currentSite,canWrite,canAccess,userRole,isOwner,allSites}=useAuth();
  return (order:any)=>orderRights(order,{
    profile:user?.accessProfile, suspended:!!(user?.agencyAccessRevoked || user?.saasSuspended),
    role:userRole || "",manager:isOwner||(userRole==="manager" && (allSites.find(s=>s.id===order.siteId)?.role ?? userRole)==="manager"),historical:historicalSite(user,order.siteId),
    currentSiteId:currentSite?.id,orders:canAccess("orders")&&canWrite("orders"),viewPayments:canAccess("payments"),
    payments:canWrite("payments"),quality:canAccess("qualityOperations")
  });
}
export function Initials({name}:{name?:string}){
  return <span className="xp-initials" aria-hidden="true">{name?.trim().split(/\s+/).slice(0,2).map(a=>a[0]).join("").toUpperCase()||"?"}</span>
}
export function MoreActions({order,detail=false,onAction}:{order:any;detail?:boolean;onAction?:(action:string)=>void}){
  const [open,setOpen]=useState(false);
  const search=useSearch();
  useEffect(()=>setOpen(false),[search,order.id]);
  const access=useOrderAccess()(order);
  const {t,i18n}=useTranslation();
  const label=useOrderLabels();
  const {getSymbol}=useCurrency();
  const due=access.finance?outstanding(order):null;
  const more=label("Autres actions","More actions","Mais ações");
  const path="/orders/"+order.id;
  const problem=phoneProblem(order.customer?.phone,i18n.language);
  function row(Icon: LucideIcon, text:string, action:string){
    const inner=<><Icon size={18}/><span>{text}</span><ChevronRight size={16}/></>;
    if (problem && (action==="notify" || action==="send-invoice")) return <button disabled type="button" className="cursor-not-allowed text-muted-foreground opacity-50" title={problem}>{inner}</button>;
    if(onAction && !action.startsWith("/"))return <button type="button" onClick={()=>{setOpen(false);onAction(action)}}>{inner}</button>;
    return <Link onClick={()=>setOpen(false)} href={action.startsWith("/")?action:path+"?panel="+action}>{inner}</Link>
  }
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button type="button" variant={detail?"outline":"ghost"} size="sm" className="min-h-10 shrink-0 px-2" data-testid={"order-more-"+order.id}
      aria-label={more+" · "+orderDisplayLabel(order,i18n.language)} title={more} onClick={()=>setOpen(true)}><Ellipsis size={19}/>{detail&&<span className="hidden sm:inline">{more}</span>}</Button>
    <DialogContent className="max-h-[90dvh] w-[94vw] max-w-md overflow-y-auto rounded-2xl p-5">
      <DialogHeader><DialogTitle>{more}</DialogTitle></DialogHeader>
      <div className="flex items-center gap-3 rounded-xl bg-muted p-3"><Initials name={order.customer?.name}/><div className="min-w-0 break-words"><b>{order.customer?.name}</b><p className="text-sm"><OrderIdentity order={order} /> · {labelForStatus(order.status,t)}</p></div></div>
      <div className="xp-actions">
        {!detail&&row(ClipboardList,label("Fiche détaillée","Order details","Detalhes do pedido"),path)}
        {row(History,label("Historique","History","Histórico"),"history")}
        {access.process&&row(Route,label("Changer d’étape","Change stage","Alterar etapa"),"stage")}
        {access.process&&row(ClipboardList,label("Contrôler les vêtements","Check garments","Verificar roupas"),"garments")}
        {access.deliver&&row(PackageCheck,label("Remise au client","Customer handover","Entrega ao cliente"),"handover")}
        {access.returns&&row(RefreshCcw,label("Retours et réclamations","Returns and complaints","Devoluções e reclamações"),"returns")}
        {access.contact&&row(MessageCircle,label("Contacter sur WhatsApp","Contact on WhatsApp","Contactar pelo WhatsApp"),"notify")}
        {access.sendInvoice&&row(FileText,label("Envoyer la facture sur WhatsApp","Send invoice on WhatsApp","Enviar fatura pelo WhatsApp"),"send-invoice")}
        {(access.contact||access.sendInvoice)&&problem&&<p className="px-3 pb-2 text-xs text-muted-foreground">{problem}</p>}
        {access.finance&&<><h3>{label("Règlement et documents","Payment and documents","Pagamento e documentos")}</h3>
        {access.charge&&due&&Number(due)>0&&row(HandCoins,label("Encaisser","Collect","Receber")+" · "+formatExactMoney(due,getSymbol(),i18n.language),"/payments?orderId="+order.id)}
        {row(FileText,label("Facture et impression","Invoice and printing","Fatura e impressão"),"invoice")}
        {row(ReceiptText,label("Reçus des versements","Payment receipts","Recibos de pagamento"),"receipts")}</>}
        {access.review&&row(ShieldCheck,label("Examiner l’annulation","Review cancellation","Rever cancelamento"),"review")}
        {access.request&&row(CircleAlert,t("request_cancellation"),"cancel")}
      </div>
      {open&&access.correct&&<OrderCorrectionActions order={order} isManager compactMobile/>}
    </DialogContent>
  </Dialog>
}

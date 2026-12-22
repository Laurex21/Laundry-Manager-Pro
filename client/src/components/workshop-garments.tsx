import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Check, CheckCheck, RotateCcw, Shirt, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useOrder } from "@/hooks/use-orders";
import { useOrderAccess, useOrderLabels } from "./order-workspace";
import { garmentColorSwatch, GARMENT_COLOR_VALUES } from "@/lib/garment-colors";
import { checkGarments } from "@/lib/check-garments";
import { apiRequest } from "@/lib/queryClient";
import { orderIdentity } from "@shared/order-identifiers";
import { canDeliverGarments } from "@shared/garment-delivery";
import type { GarmentItem } from "@shared/schema";
import type { WorkshopOrder } from "@shared/workshop";
import type { Phase } from "./workshop-follow-up";

const steps=["sorting","stain_treatment","washing","drying","ironing","packaging","quality_check"];
const inRework=(item:GarmentItem)=>item.returnedForTreatment && !item.resolvedAt;

export function GarmentDialog({job,initial,close}:{job:WorkshopOrder;initial:Phase;close:()=>void}){
  const {t,i18n}=useTranslation();
  const l=useOrderLabels();
  const client=useQueryClient();
  const {data:order,isError,isFetching,isFetchedAfterMount}=useOrder(job.id,true);
  const rights=useOrderAccess()(order??job);
  const [phase,setPhase]=useState(initial);
  const [issue,setIssue]=useState<number|null>(null);
  const [step,setStep]=useState("washing");
  const [notes,setNotes]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [failure,setFailure]=useState("");
  const [confirmResolve,setConfirmResolve]=useState<number|null>(null);
  const identity=orderIdentity(job,i18n.language);
  const items:GarmentItem[]=order?.garmentItems??[];
  const blocked=!canDeliverGarments(items);
  const valid=order?.siteId===job.siteId && order?.id===job.id && isFetchedAfterMount && !isError;
  const editable=valid && rights.check && !job.cycleId;
  const ready=order?.status==="ready";
  const handover=phase==="handover";
  const open=handover?ready:["ironing","packaging","ready"].includes(order?.status);
  const canCheck=editable&&order?.requiresGarmentVerification&&open;
  const disabled=busy||isFetching;
  const value=(item:GarmentItem)=>handover?item.handedOverQuantity:item.qualityCheckedQuantity;
  const total=items.reduce((sum,g)=>sum+g.quantity,0);
  const done=items.reduce((sum,g)=>sum+value(g),0);
  const stageLabel=(stage:string)=>stage==="quality_check"?t("customer_return_status_quality_check"):t("stage_"+stage);
  const reset=()=>{setIssue(null);setConfirmResolve(null);setStep("washing");setNotes("")};
  const detail="/orders/"+job.id;
  async function save(action:()=>Promise<unknown>){
    if(!editable || disabled || lock.current)return;
    lock.current=true;
    setBusy(true);setFailure("");
    try{
      await action();
      reset();
    } catch {
      setFailure(l("Enregistrement interrompu. Vérifiez les quantités actualisées avant de réessayer.","Save interrupted. Check the refreshed counts before retrying.","Gravação interrompida. Verifique as quantidades atualizadas antes de repetir."));
    } finally {
      try {
        await Promise.all([["/api/orders/:id",job.id],["/api/workshop"],["/api/orders"],["/api/production-cycles/candidates"],
          ["/api/reception"],["/api/reports/garment-controls"],["/api/employees/performance"]].map(queryKey=>client.invalidateQueries({queryKey})));
      } finally {lock.current=false;setBusy(false)}
    }
  }
  const path=(id:number)=>"/api/garment-items/"+id;
  const check=(g:GarmentItem,quantity:number)=>apiRequest("PATCH",path(g.id)+"/verification",{phase,quantity,expectedQuantity:value(g)});
  const all=()=>save(()=>checkGarments(job.id,job.siteId,phase,items));
  const report=l("Signaler une reprise","Report rework","Sinalizar retrabalho");
  const resolve=l("Résoudre la reprise","Resolve rework","Resolver retrabalho");
  const quality=t("customer_return_status_quality_check");
  const delivery=l("Pointage de remise","Handover check","Conferência da entrega");
  return <Dialog open onOpenChange={v=>{if(!v&&!lock.current)close()}}>
    <DialogContent className="ws-garments w-[96vw] max-w-xl rounded-2xl" aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle className="pr-6 text-left">{identity.primary} · {job.name}</DialogTitle>
        <p className="text-left text-xs text-muted-foreground">{identity.reference} · {stageLabel(job.status)}</p>
      </DialogHeader>
      {!valid?<p role="status">{isFetching?t("loading"):l("Commande indisponible. Fermez et actualisez l’atelier.","Order unavailable. Close and refresh the workshop.","Pedido indisponível. Feche e atualize a oficina.")}</p>:<>
        {ready&&<div className="ws-phases">
          <button disabled={busy} aria-pressed={!handover} onClick={()=>{reset();setPhase("quality")}}>{quality}</button>
          <button disabled={busy} aria-pressed={handover} onClick={()=>{reset();setPhase("handover")}}>{delivery}</button>
        </div>}
        {blocked&&<p className="ws-notice" role="status"><TriangleAlert size={16}/>{l("Remise bloquée jusqu’à la résolution des reprises.","Resolve rework before handing over the order.","Resolva o retrabalho antes de entregar o pedido.")}</p>}
        {failure&&<p role="alert" className="ws-notice">{failure}</p>}
        {!items.length?<p>{l("Aucun vêtement enregistré.","No garments recorded.","Nenhuma peça registada.")}</p>:
          <div className="ws-total">
            <div><strong>{handover?delivery:quality} · {order.requiresGarmentVerification?done+" / "+total:total}</strong>
              {canCheck&&<Button size="sm" variant="ghost" disabled={disabled||blocked||done===total||!!issue||!!confirmResolve} onClick={all}><CheckCheck size={16}/>{l("Tout cocher","Check all","Conferir tudo")}</Button>}</div>
            {order.requiresGarmentVerification&&<progress value={done} max={total} aria-label={handover?delivery:quality}/>}
            <p>{!editable?l("Consultation seule","Read only","Apenas leitura"):
              !order.requiresGarmentVerification?l("Pointage indisponible pour cet ancien inventaire.","Checks are unavailable for this legacy inventory.","Conferência indisponível para este inventário antigo."):
              !open?t("garment_qc_wait"):t("garment_controls_optional")}</p>
          </div>}
        <div className="ws-items">
          {items.map((g,index)=>{
            const n=value(g);
            const active=inRework(g);
            const off=disabled||!!active||!!issue||!!confirmResolve;
            const service=order.intake?.lines?.find((s:{serviceId:number})=>s.serviceId===order.intake?.lots?.[index]);
            return <article key={g.id} data-testid={"workshop-garment-"+g.id}>
              <div className="ws-piece">
                <Shirt size={26} fill={garmentColorSwatch(g.color||"")||"transparent"} strokeWidth={1.5}/>
                <div><b>{g.itemName} × {g.quantity}</b>
                  <p>{[g.color&&(GARMENT_COLOR_VALUES.has(g.color)?t("color_"+g.color):g.color),service&&service.name+" · kg"].filter(Boolean).join(" · ")}</p>
                  {g.textileReserve&&<p>{g.textileReserve}</p>}
                </div>
                {order.requiresGarmentVerification&&<div className="ws-stepper">
                  {canCheck&&<button disabled={off||n<=0} aria-label={"− "+g.itemName} onClick={()=>save(()=>check(g,n-1))}>−</button>}
                  <strong>{n} / {g.quantity}</strong>
                  {canCheck&&<><button disabled={off||n>=g.quantity} aria-label={"+ "+g.itemName} onClick={()=>save(()=>check(g,n+1))}>+</button>
                    <button aria-pressed={n===g.quantity} aria-label={t("garment_checklist")+" · "+g.itemName} disabled={off} onClick={()=>save(()=>check(g,n===g.quantity?0:g.quantity))}><Check size={18}/></button></>}
                </div>}
              </div>
              {(active||g.resolvedAt)&&<p className={active?"ws-notice":"ws-resolved"}>{[g.resolvedAt?t("resolved"):l("Reprise en cours","In rework","Em retrabalho"),g.returnStage&&stageLabel(g.returnStage),g.returnNotes].filter(Boolean).join(" · ")}</p>}
              {editable && (issue===g.id?<form className="ws-issue-form" onSubmit={e=>{
                e.preventDefault();if(notes.trim())void save(()=>apiRequest("PATCH",path(g.id)+"/return",{returnStage:step,returnNotes:notes.trim()}));
              }}>
                <label>{l("Retour à l’étape","Return to","Voltar à etapa")}
                  <select disabled={busy} value={step} onChange={e=>setStep(e.target.value)}>{steps.map(key=><option key={key} value={key}>{stageLabel(key)}</option>)}</select>
                </label>
                <label>{l("Motif","Reason","Motivo")}<textarea required maxLength={1000} rows={2} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)}/></label>
                <p>{l("Les deux pointages de cette ligne seront remis à zéro. La remise sera bloquée.","Both counts on this line will reset. Handover will be blocked.","As duas contagens desta linha serão zeradas. A entrega ficará bloqueada.")}</p>
                <div><Button type="button" variant="ghost" disabled={busy} onClick={reset}>{t("cancel")}</Button><Button disabled={disabled||!notes.trim()} type="submit">{report}</Button></div>
              </form>:confirmResolve===g.id?<div className="ws-issue-form">
                <strong>{l("Le traitement est-il terminé ?","Is treatment complete?","O tratamento terminou?")}</strong>
                <div><Button variant="ghost" disabled={busy} onClick={reset}>{t("cancel")}</Button>
                  <Button disabled={disabled} onClick={()=>save(()=>apiRequest("PATCH",path(g.id)+"/resolve",{}))}>{t("confirm")}</Button></div>
              </div>:<button className="ws-rework-action" disabled={disabled||!!issue||!!confirmResolve} onClick={()=>active?setConfirmResolve(g.id):setIssue(g.id)}>
                {active?<Check size={15}/>:<RotateCcw size={14}/>}{active?resolve:report}
              </button>)}
            </article>;
          })}
        </div>
        <div className="ws-links">
          <Button asChild variant="outline"><Link href={detail+"?panel=garments"}>{l("Fiche commande","Order details","Ver pedido")}</Link></Button>
          {rights.deliver&&!blocked&&<Button asChild><Link href={detail+"?panel=handover"}>{l("Passer à la remise","Go to handover","Ir para a entrega")}</Link></Button>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}

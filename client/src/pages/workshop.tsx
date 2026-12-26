import { lazy, Suspense, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useSearch } from "wouter";
import { ClipboardCheck, Users, LayoutGrid, AlarmClock, CheckCircle2, ChevronRight, Droplets, Inbox, Layers, Package, Plus, RefreshCw, Search, Shirt, TriangleAlert, UserPlus, UserRound, WashingMachine, Wind, Zap } from "lucide-react";
import { normalizeProductionStatus } from "@shared/production-workflow";
import { orderIdentity } from "@shared/order-identifiers";
import { formatPickup, local, pickupDay } from "@shared/order-dates";
import type { WorkshopBoard, WorkshopOrder } from "@shared/workshop";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { historicalSite } from "@/lib/access-feedback";
import { useOrderAccess, useOrderLabels } from "@/components/order-workspace";
import { ProductionCycleBoard, type ProductionCycle } from "@/components/production-cycle-board";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GarmentDialog } from "@/components/workshop-garments";
import { normalizeSearch as normalize, WorkshopChecks, Workload, type Phase } from "@/components/workshop-follow-up";
import "./workshop.css";
import "./workshop-follow-up.css";

const CycleDosing=lazy(()=>import("./cycle-dosing"));
const stages = [
  ["received",Inbox],["sorting",Layers],["washing",Droplets],["drying",Wind],
  ["ironing",Shirt],["packaging",Package],["ready",CheckCircle2],
] as const;

export default function Workshop(){
  const {currentSite,allSites,user,userRole}=useAuth();
  const label=useOrderLabels();
  const site=currentSite ?? (allSites.length===1 ? allSites[0] : null);
  if(!site) return <p className="p-6">{label("Sélectionnez une agence pour ouvrir l’atelier.","Select a branch to open the workshop.","Selecione uma agência para abrir a oficina.")}</p>;
  const scope=JSON.stringify([site.id,user?.id,userRole,user?.accessProfile]);
  return <Production key={scope} site={site.id} branch={site.name} scope={scope}/>;
}

function Production({site,branch,scope}:{site:number;branch:string;scope:string}){
  const {t,i18n}=useTranslation();
  const label=useOrderLabels();
  const {user,userRole,canAccess,canWrite,hasFeature}=useAuth();
  const access=useOrderAccess();
  const client=useQueryClient();
  const {toast}=useToast();
  const readOnly=historicalSite(user,site)||user?.saasSuspended||user?.agencyAccessRevoked;
  const machines=!readOnly && (userRole==="owner"||userRole==="manager") && canAccess("machines") && canWrite("machines") && hasFeature("machines");
  const [,navigate]=useLocation();
  const params=new URLSearchParams(useSearch());
  const target=Number(params.get("dosing"));
  const linkedCycle=Number.isInteger(target) && target>0 && target<=2147483647 && params.get("site")===String(site) ? target : null;
  const [chosenCycle,setDosing]=useState<number|null>(null);
  const dosing=linkedCycle??chosenCycle;
  const exitDosing=()=>{setDosing(null);if(linkedCycle)navigate("/atelier",{replace:true})};
  const doseAccess=!readOnly && !!user?.currentSite && canAccess("inventory") && hasFeature("machines") &&
    (userRole==="operator" || canAccess("machines"));
  const doseLabel=label("Dosages","Dosing","Dosagens");
  const board=useQuery<WorkshopBoard>({
    queryKey:["/api/workshop",scope],
    queryFn:async({signal})=>{
      const response=await fetch("/api/workshop?site="+site,{credentials:"include",signal});
      if(!response.ok) throw new Error(String(response.status));
      return response.json();
    },
    refetchOnMount:"always",refetchInterval:30000, retry:1,
  });
  const cycles=useQuery<ProductionCycle[]>({queryKey:["/api/production-cycles"],enabled:machines,refetchInterval:30000,refetchOnMount:"always"});
  const [cycle,setCycle]=useState<number|null>(null);
  const [section,setSection]=useState<"production"|"controls"|"team">("production");
  const [detail,setDetail]=useState<{id:number;phase:Phase}|null>(null);
  const [stage,setStage]=useState("");
  const [filter,setFilter]=useState("all");
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(30);
  const [selected,setSelected]=useState<WorkshopOrder[]>([]);
  const [batch,setBatch]=useState<WorkshopOrder[]>([]);
  const [employee,setEmployee]=useState("");
  const [failure,setFailure]=useState("");
  const {orders=[],employees=[],canAssign=false}=board.data??{};
  const editable=canAssign && !readOnly;
  const showTeam=userRole!=="custom" && (canAssign || employees.length>0);
  const showChecks=userRole!=="custom";
  const current=(section==="team"&&!showTeam) || (section==="controls"&&!showChecks)?"production":section;
  const selectedJob=detail&&orders.find(o=>o.id===detail.id);
  const openItems=(o:WorkshopOrder,phase:Phase="quality")=>setDetail({id:o.id,phase});
  const assignLabel=label("Attribuer","Assign","Atribuir");
  const unassigned=label("À attribuer","Unassigned","Sem responsável");
  const refresh=()=>{
    void board.refetch();
    if(machines) void cycles.refetch();
  };
  const resetSelection=()=>{setBatch([]);setSelected([]);setFailure("")};
  const save=useMutation({
    mutationFn:()=>apiRequest("POST","/api/workshop/assignments",{
      siteId:site,employeeId:employee==="none"?null:Number(employee),
      orders:batch.map(({id,version})=>({id,version}))
    }),
    onSuccess:()=>{
      resetSelection();
      toast({title:label("Attribution mise à jour","Assignment updated","Atribuição atualizada")});
    },
    onError:()=>setFailure(label("Attribution non confirmée. Fermez et vérifiez la file actualisée.","Assignment not confirmed. Close and check the refreshed queue.","Atribuição não confirmada. Feche e confira a fila atualizada.")),
    onSettled:()=>client.invalidateQueries({queryKey:["/api/workshop"]}),
  });
  function choose(list:WorkshopOrder[]){
    setEmployee("");setFailure("");setBatch(list);
  }
  function resetPage(){
    setLimit(30);setSelected([]);
  }
  function changeFilter(value:string){
    setFilter(value);resetPage();
  }
  const now=new Date();
  const clocks=new Map<string,ReturnType<typeof local>>();
  const rows=orders.map(o=>{
    const day=pickupDay(o);
    const time=o.intake?.pickupTime;
    const zone=o.intake?.timeZone||"";
    const current=clocks.get(zone)??local(now,zone);
    clocks.set(zone,current);
    const late=o.status!=="ready" && !!day && (day<current.day || (day===current.day && !!time && time<current.time));
    return {o,late,day,time,identity:orderIdentity(o,i18n.language),stage:normalizeProductionStatus(o.status)};
  }).sort((a,b)=>(a.day||"9999").localeCompare(b.day||"9999") || (a.time||"24:00").localeCompare(b.time||"24:00"));
  const mine=employees.find(e=>e.mine);
  const filters=[
    {key:"all",text:label("Toutes","All","Todas")},
    {key:"late",text:label("En retard","Overdue","Em atraso")+" · "+rows.filter(r=>r.late).length,Icon:AlarmClock},
    {key:"express",text:"Express",Icon:Zap},
    ...(showTeam?[{key:"free",text:unassigned,Icon:UserPlus}]:[]),
    ...(mine?[{key:String(mine.id),text:label("Mes commandes","My orders","Meus pedidos"),Icon:UserRound}]:[])
  ];
  const search=normalize(query);
  const visible=rows.filter(({o,late,identity,stage:s})=>{
    if(stage && s!==stage) return false;
    if(search && !normalize([identity.primary,identity.reference,o.name].join(" ")).includes(search))return false;
    if(filter==="late")return late;
    if(filter==="express")return o.express;
    if(filter==="free")return !o.employeeId && o.status!=="ready";
    return filter==="all" || (o.status!=="ready" && String(o.employeeId)===filter);
  });
  const rework=orders.filter(o=>o.rework);
  const active=(cycles.data??[]).filter(c=>c.siteId===site);
  const team=employees.map(e=>({...e,count:orders.filter(o=>o.employeeId===e.id && o.status!=="ready").length}));
  const cycleLabel=label("Nouveau cycle","New cycle","Novo ciclo");
  const clear=()=>{setStage("");setQuery("");changeFilter("all")};
  const reload=label("Actualiser","Refresh","Atualizar");
  if(doseAccess&&dosing!==null)return <Suspense fallback={<p>{t("loading")}</p>}>
    <CycleDosing site={site} scope={scope} branch={branch} cycle={dosing||undefined} costs={!!linkedCycle && machines} exit={exitDosing}/>
  </Suspense>;
  if(board.isError) return <div className="p-6" role="alert">{label("Atelier indisponible.","Workshop unavailable.","Oficina indisponível.")} <Button onClick={refresh}>{reload}</Button></div>;
  if(!board.data)return <div className="m-6 h-32 animate-pulse rounded-xl bg-muted" role="status" aria-label={t("loading")}/>;
  return <div className="workshop">
    <div className="ws-heading">
      <div><h1>{t("workshop")}</h1><p>{current==="team"?label("Équipe","Team","Equipe"):current==="controls"?label("Contrôles","Checks","Controlos"):label("Production","Production","Produção")} · {branch}</p></div>
      <button aria-label={reload} title={reload} onClick={refresh}><RefreshCw size={18} className={board.isFetching?"animate-spin":""}/></button>
      {doseAccess && current==="production" && <Button variant="outline" data-testid="workshop-dosing" onClick={()=>setDosing(0)}><Droplets size={16}/>{machines?label("Dosages et coûts","Dosing and costs","Dosagens e custos"):doseLabel}</Button>}
      {machines && current==="production" && <Button onClick={()=>setCycle(0)}><Plus size={16}/>{cycleLabel}</Button>}
    </div>
    {showChecks&&<nav className="ws-nav" aria-label={t("workshop")}>
      <button aria-pressed={current==="production"} onClick={()=>setSection("production")}><LayoutGrid/>{label("Production","Production","Produção")}</button>
      <button aria-pressed={current==="controls"} onClick={()=>{resetPage();setSection("controls")}}><ClipboardCheck/>{label("Contrôles","Checks","Controlos")}{rework.length>0&&<small>{rework.length}</small>}</button>
      {showTeam&&<button aria-pressed={current==="team"} onClick={()=>{resetPage();setSection("team")}}><Users/>{label("Équipe","Team","Equipe")}</button>}
    </nav>}
    {current==="controls"?<WorkshopChecks rows={rows} open={openItems} claims={canAccess("qualityOperations")}/>:
     current==="team"?<Workload rows={rows} employees={employees} editable={!!editable} assign={choose}
       view={key=>{clear();changeFilter(key);setSection("production");window.scrollTo({top:0})}}/>:<>
    <div className="ws-stages ws-card">
      {stages.map(([key,Icon])=><button key={key} className={"ws-"+key} aria-pressed={stage===key} onClick={()=>{setStage(key===stage?"":key);resetPage()}}>
        <span><Icon/>{rows.filter(r=>r.stage===key).length}</span>
        {key==="received"?label("Réception","Intake","Receção"):key==="ready"?label("Prêtes","Ready","Prontos"):t("stage_"+key)}
      </button>)}
    </div>
    <div className={"ws-layout"+(!machines && !team.length && !rework.length?" ws-wide":"")}>
      <section className="ws-card ws-queue">
        <div className="ws-tools">
          <h2>{label("File de travail","Work queue","Fila de trabalho")} <small>{visible.length}</small></h2>
          <label><Search size={17}/><input type="search" aria-label={t("search")} placeholder={label("Nom, numéro, référence…","Name, number, reference…","Nome, número, referência…")} value={query} onChange={e=>{setQuery(e.target.value);resetPage()}}/></label>
          <div className="ws-filters">
            {filters.map(({key,text,Icon})=><button key={key} aria-pressed={key===filter} onClick={()=>changeFilter(key)}>{Icon && <Icon size={15}/>}{text}</button>)}
            {team.filter(e=>String(e.id)===filter && !e.mine).map(e=><button key={e.id} aria-pressed onClick={()=>changeFilter("all")}>{e.name} ×</button>)}
          </div>
        </div>
        {editable && selected.length>0 && <div className="ws-selection">
          <Button variant="ghost" onClick={()=>setSelected([])}>{t("cancel")}</Button>
          <Button onClick={()=>choose(selected)}>{assignLabel} · {selected.length}</Button>
        </div>}
        <div className="ws-row ws-labels"><span>{label("Commande","Order","Pedido")}</span><span>{label("Étape","Stage","Etapa")}</span><span>{label("Retrait","Pickup","Retirada")}</span><span>{label("Action","Action","Ação")}</span></div>
        {visible.slice(0,limit).map(({o,identity,late,stage:s})=>{
          const row="/orders/"+o.id;
          const member=team.find(e=>e.id===o.employeeId);
          const checked=selected.some(item=>item.id===o.id);
          const ready=o.status==="ready";
          const rights=access(o);
          const amount=[Number(o.kg)>0 && Number(o.kg).toLocaleString(i18n.language)+" kg",Number(o.pieces)>0 && Number(o.pieces)+" "+(Number(o.pieces)===1?label("article","item","item"):label("articles","items","itens"))].filter(Boolean).join(" + ");
          const control=o.rework||s==="ironing"||s==="packaging";
          const action=control ? (o.rework?label("Reprise","Rework","Retratar"):label("Contrôler","Check","Conferir")) : rights.deliver?label("Remettre","Hand over","Entregar"):label("Ouvrir","Open","Abrir");
          return <article key={o.id} className={"ws-row ws-"+s} data-testid={"workshop-order-"+o.id}>
            <div className="ws-person">
              {editable && !ready && <label><input type="checkbox" aria-label={identity.primary+" "+o.name} checked={checked} disabled={!checked && selected.length>=50} onChange={()=>setSelected(checked?selected.filter(item=>item.id!==o.id):[...selected,o])}/></label>}
              <Link href={row}><b>{identity.primary}</b> {o.express && <Zap size={15} color="#d97706" aria-label="Express"/>} {o.name}
                <span>{[identity.reference,amount].filter(Boolean).join(" · ")}</span>
              </Link>
            </div>
            <div className="ws-state">
              <strong>{o.waitingForDryer && !o.cycleId ? label("À sécher","Awaiting dryer","A secar"):t("stage_"+(o.status==="stain_treatment"?o.status:s))}</strong>
              {showChecks && o.garmentCount>0 && <button className="ws-line-check" onClick={()=>openItems(o)}><Shirt size={13}/>{o.requiresGarmentVerification?o.qualityCount+" / ":""}{o.garmentCount}</button>}
              {editable&&!ready?<button disabled={selected.length>0} onClick={()=>choose([o])}><UserRound size={14}/>{member?.name||unassigned}</button>:member && <span>{member.name}</span>}
            </div>
            <div className={late?"ws-due ws-late":"ws-due"}>{o.pickupDate?formatPickup(o):"—"}{late&&<span>{label("En retard","Overdue","Em atraso")}</span>}</div>
            {o.cycleId && machines ? <button className="ws-action" onClick={()=>setCycle(o.cycleId)}>{label("Cycle","Cycle","Ciclo")} <ChevronRight size={14}/></button>:
              control && showChecks?<button className="ws-action" onClick={()=>openItems(o)}>{action}<ChevronRight size={14}/></button>:
              <Link className="ws-action" href={row+(control?"?panel=garments":rights.deliver?"?panel=handover":"")}>{action}<ChevronRight size={14}/></Link>}
          </article>;
        })}
        {!visible.length && <div className="p-6 text-center"><p>{label("Aucune commande","No orders","Nenhum pedido")}</p><Button variant="ghost" onClick={clear}>{label("Effacer les filtres","Clear filters","Limpar filtros")}</Button></div>}
        {visible.length>limit && <Button variant="ghost" className="w-full" onClick={()=>setLimit(limit+30)}>{label("Afficher plus","Show more","Mostrar mais")}</Button>}
      </section>
      <aside>
        {machines && <section className="ws-card"><h2>{label("Cycles machine","Machine cycles","Ciclos")}<Link href="/machines">{label("Voir tout","See all","Ver tudo")} →</Link></h2>
          {active.map(c=>{
            const left=c.startedAt ? Math.ceil(c.plannedDurationMinutes-(now.getTime()-Date.parse(c.startedAt))/60000):null;
            return <div className="ws-cycle-links" key={c.id}><button onClick={()=>setCycle(c.id)} className="ws-machine">
              <WashingMachine size={34}/><span><b>{c.machineName}</b>
                {Number(c.totalWeightKg)} / {Number(c.capacityKg)} kg · {c.orders.length} {label("cmd.","ord.","ped.")}
                <progress value={Number(c.totalWeightKg)} max={Number(c.capacityKg)}/>
                {left===null?label("En préparation","Preparing","Em preparação"):left>0?left+" min":label("Durée atteinte","Time elapsed","Tempo esgotado")}
              </span><ChevronRight size={15}/>
            </button>
            {doseAccess&&<button className="ws-dose" onClick={()=>{setDosing(c.id);window.scrollTo({top:0})}}><Droplets size={15}/>{doseLabel} · № {c.id}</button>}</div>;
          })}
          {!active.length&&<p>{cycles.isError?t("error"):cycles.isLoading?t("loading"):t("no_active_cycles")}</p>}
        </section>}
        {rework.length>0 && <section className="ws-card"><h2>{label("À surveiller","Watch list","A observar")} <small>{rework.length}</small></h2>
          {rework.map(o=><Link key={o.id} href={"/orders/"+o.id+"?panel=garments"}><TriangleAlert size={16}/>{orderIdentity(o,i18n.language).primary} · {o.name}</Link>)}
        </section>}
        {!!team.length && <section className="ws-card"><h2>{label("Équipe","Team","Equipe")}</h2>
          {team.map(e=><button key={e.id} aria-pressed={filter===String(e.id)} onClick={()=>{changeFilter(filter===String(e.id)?"all":String(e.id));document.querySelector(".ws-queue")?.scrollIntoView({block:"start"})}}><UserRound size={16}/>{e.name}<small>{e.count}</small></button>)}
        </section>}
      </aside>
    </div>
    </>}
    {selectedJob && detail && showChecks && <GarmentDialog job={selectedJob} initial={detail.phase} close={()=>setDetail(null)}/>}
    {editable && <Dialog open={!!batch.length} onOpenChange={open=>{if(!open&&!save.isPending)resetSelection()}}>
      <DialogContent className="w-[94vw] rounded-xl">
        <DialogHeader><DialogTitle>{assignLabel} · {batch.length}</DialogTitle></DialogHeader>
        <p className="max-h-32 overflow-auto">{batch.map(o=>orderIdentity(o,i18n.language).primary+" "+o.name).join(", ")}</p>
        <label>{label("Employé de l’agence","Branch employee","Funcionário da agência")}
          <select className="mt-2 block h-12 w-full rounded-lg border bg-background px-2" value={employee} onChange={e=>setEmployee(e.target.value)}>
            <option value="" disabled>{label("Choisir un employé","Select employee","Escolher funcionário")}</option>
            {team.map(e=><option key={e.id} value={e.id}>{e.name} · {e.count} {label("en cours","in progress","em andamento")}</option>)}
            {batch.some(o=>o.employeeId) && <option value="none">{label("Retirer l’attribution","Unassign","Remover atribuição")}</option>}
          </select>
        </label>
        {!team.length && <p>{label("Aucun employé actif dans cette agence.","No active staff at this branch.","Nenhum funcionário ativo.")}</p>}
        {failure && <p role="alert">{failure}</p>}
        <Button disabled={!!failure||save.isPending||!employee} onClick={()=>save.mutate()}>{t("confirm")}</Button>
      </DialogContent>
    </Dialog>}
    {machines && <Dialog open={cycle!==null} onOpenChange={open=>{if(!open)setCycle(null)}}>
      <DialogContent className="max-h-[90dvh] w-[96vw] max-w-5xl overflow-y-auto rounded-xl p-3 pt-8 sm:p-6">
        <DialogHeader className="sr-only"><DialogTitle>{t("production_cycles")}</DialogTitle></DialogHeader>
        <ProductionCycleBoard focusCycleId={cycle||undefined} onFocusChange={setCycle}/>
      </DialogContent>
    </Dialog>}
  </div>;
}

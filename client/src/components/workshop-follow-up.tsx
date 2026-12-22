import { lazy, Suspense, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowRight, ChevronRight, Clock3, RotateCcw, Search, UserPlus, Users, Zap } from "lucide-react";
import type { WorkshopBoard, WorkshopOrder } from "@shared/workshop";
import { formatPickup } from "@shared/order-dates";
import { useOrderLabels } from "./order-workspace";

const Claims = lazy(()=>import("@/pages/quality-operations"));
type Row = {
  o: WorkshopOrder; stage:string; late:boolean;
  identity:{primary:string;reference:string};
};
export type Phase="quality"|"handover";
type Group="quality"|"rework"|"handover"|"claims";
export const normalizeSearch=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const matches=({identity,o}:Row,q:string)=>normalizeSearch([identity.primary,identity.reference,o.name].join(" ")).includes(q);

function Lot({row}:{row:Row}) {
  const {o,identity,stage,late}=row;
  const {t}=useTranslation();
  return <span className="ws-lot">
    <span><b>{identity.primary}</b> {o.express&&<Zap size={14} aria-label="Express"/>} {o.name}</span>
    <span>{[identity.reference,t("stage_"+(o.status==="stain_treatment"?o.status:stage))].filter(Boolean).join(" · ")}</span>
    {o.pickupDate&&<span className={late?"ws-late":""}><Clock3 size={12}/> {formatPickup(o)}</span>}
  </span>;
}

export function WorkshopChecks({rows,open,claims}:{rows:Row[];open:(o:WorkshopOrder,phase:Phase)=>void;claims:boolean}){
  const {t}=useTranslation();
  const l=useOrderLabels();
  const [group,setGroup]=useState<Group>("quality");
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(30);
  const quality=rows.filter(({o,stage})=>!o.rework && o.garmentCount>0 && ["ironing","packaging","ready"].includes(stage));
  const rework=rows.filter(({o})=>o.rework);
  const ready=rows.filter(({o})=>o.status==="ready");
  const lists={quality,rework,handover:ready,claims:[]};
  const titles={
    quality:l("Qualité","Quality","Qualidade"), rework:l("Reprises","Rework","Retrabalho"),
    handover:l("Remise","Handover","Entrega"),claims:l("Réclamations","Claims","Reclamações")
  };
  const change=(v:Group)=>{setGroup(v);setLimit(30);setQuery("")};
  const q=normalizeSearch(query);
  const items=lists[group].filter(row=>!q||matches(row,q));
  const handover=group==="handover";
  const remaining=quality.filter(({o})=>o.requiresGarmentVerification && o.qualityCount<o.garmentCount).length;
  const search=l("Nom, numéro, référence…","Name, number, reference…","Nome, número, referência…");
  return <div className="ws-layout" data-testid="workshop-controls">
    <section className="ws-card ws-queue">
      <div className="ws-tools">
        <h2>{l("Suivi des lots","Batch tracking","Acompanhar lotes")}</h2>
        {group!=="claims"&&<label><Search size={17}/><input aria-label={search} placeholder={search} type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(30)}}/></label>}
        <div className="ws-filters">
          {(Object.keys(titles) as Group[]).filter(k=>k!=="claims"||claims).map(k=>
            <button key={k} aria-pressed={group===k} onClick={()=>change(k)} data-testid={"checks-"+k}>
              {titles[k]} {k!=="claims"&&<small>{lists[k].length}</small>}
            </button>)}
        </div>
      </div>
      {group==="claims" && claims ? <div className="p-3"><Suspense fallback={t("loading")}><Claims embedded/></Suspense></div>:<>
        {!items.length&&<p className="ws-empty">{l("Aucun lot à afficher.","No batches to display.","Nenhum lote para exibir.")}</p>}
        {items.slice(0,limit).map(row=>{
          const o=row.o;
          const count=handover?o.handoverCount:o.qualityCount;
          return <button key={o.id} className="ws-check-row" data-testid={"check-order-"+o.id} onClick={()=>open(o,handover?"handover":"quality")}>
            <Lot row={row}/>
            <span className="ws-progress">
              {o.rework?<span className="ws-issue"><RotateCcw size={14}/> {o.reworkCount} · {titles.rework}</span>:
                !o.garmentCount?l("Sans inventaire","No inventory","Sem inventário"):
                !o.requiresGarmentVerification?l("Ancien inventaire","Legacy inventory","Inventário antigo"):
                <><span>{count} / {o.garmentCount} {l("vêtements","garments","peças")}</span>
                  <progress aria-label={titles[group]} value={count} max={o.garmentCount}/></>}
            </span>
            <ChevronRight size={16}/>
          </button>;
        })}
        {items.length>limit&&<button className="ws-view-all" onClick={()=>setLimit(limit+30)}>{l("Afficher plus","Show more","Mostrar mais")}</button>}
      </>}
    </section>
    <aside>
      <section className="ws-card">
        <h2>{l("À surveiller","Watch list","A observar")}</h2>
        <button onClick={()=>change("quality")}>{l("Contrôles incomplets","Incomplete checks","Controlos incompletos")}<small>{remaining}</small></button>
        <button onClick={()=>change("rework")}>{l("Lots en reprise","Batches in rework","Lotes em retrabalho")}<small>{rework.length}</small></button>
        <p>{l("Le pointage est facultatif. Toute reprise ouverte bloque la remise au client.","Checks are optional. Open rework blocks delivery.","A conferência é opcional. O retrabalho em aberto impede a entrega.")}</p>
      </section>
    </aside>
  </div>;
}

export function Workload({rows,employees,editable,assign,view}:{
  rows:Row[];employees:WorkshopBoard["employees"];editable:boolean;
  assign:(orders:WorkshopOrder[])=>void;view:(filter:string)=>void;
}){
  const l=useOrderLabels();
  const {i18n}=useTranslation();
  const [q,setQ]=useState("");
  const people=[{id:0,name:l("À attribuer","Unassigned","Sem responsável"),mine:false},...employees];
  const active=rows.filter(({o})=>o.status!=="ready");
  const groups=new Map<number,Row[]>();
  for(const row of active){
    const id=row.o.employeeId??0;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(row);
  }
  const filtered=people.filter(e=>normalizeSearch(e.name).includes(normalizeSearch(q)));
  const search=l("Rechercher un employé","Search staff","Procurar funcionário");
  const all=l("Voir les commandes","View orders","Ver pedidos");
  return <section data-testid="workshop-team">
    <div className="ws-tools ws-card">
      <h2>{l("Charge de travail","Workload","Carga de trabalho")} <small>{active.length} {l("en cours","in progress","em andamento")}</small></h2>
      <label><Search size={17}/><input type="search" placeholder={search} aria-label={search} value={q} onChange={e=>setQ(e.target.value)}/></label>
    </div>
    <div className="ws-team-grid">
      {!filtered.length&&<p className="ws-empty">{l("Aucun résultat","No results","Nenhum resultado")}</p>}
      {filtered.map(e=>{
        const jobs=groups.get(e.id)??[];
        const late=jobs.filter(r=>r.late).length;
        const rework=jobs.filter(r=>r.o.rework).length;
        const express=jobs.filter(r=>r.o.express).length;
        const amount=(unit:"kg"|"pieces")=>jobs.reduce((sum,r)=>sum+Number(r.o[unit]),0).toLocaleString(i18n.language);
        return <article className="ws-card ws-member" key={e.id} data-testid={"workload-"+e.id}>
          <header>
            <span className="ws-avatar">{e.id?e.name.split(/\s+/).slice(0,2).map(n=>n[0]).join("").toUpperCase()||<Users/>:<UserPlus size={20}/>}</span>
            <div><h2>{e.name}</h2>
              <span>{amount("kg")} kg · {amount("pieces")} {l("à la pièce","by item","por peça")}</span>
            </div>
            <small>{jobs.length} {l("en cours","in progress","em andamento")}</small>
          </header>
          {jobs.length>0?<><div className="ws-metrics">
            <span className={late?"ws-late":""}><Clock3 size={14}/>{late} {l("en retard","overdue","em atraso")}</span>
            <span><Zap size={14}/>{express} Express</span>
            <span><RotateCcw size={14}/>{rework} {l("en reprise","in rework","em retrabalho")}</span>
          </div>
          {jobs.slice(0,4).map(row=><div className="ws-job" key={row.o.id}>
            <Link href={"/orders/"+row.o.id}><Lot row={row}/></Link>
            {editable?<button onClick={()=>assign([row.o])}>{e.id?l("Réattribuer","Reassign","Reatribuir"):l("Attribuer","Assign","Atribuir")}</button>:<ChevronRight size={16}/>}
          </div>)}
          <button className="ws-view-all" onClick={()=>view(e.id?String(e.id):"free")}>{all} ({jobs.length}) <ArrowRight size={15}/></button>
          </>:<p className="ws-empty">{l("Aucune commande en cours","No orders in progress","Nenhum pedido em andamento")}</p>}
        </article>;
      })}
    </div>
  </section>;
}

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Trash2, Truck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { transportSchema, type TransportConfig, type Trip } from "@shared/order-intake";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type RateSheet = {siteId:number; revision:number; config:TransportConfig};
const path = "/api/transport-rates";
export function useTransportRates() {
  const {currentSite}=useAuth();
  return useQuery<RateSheet>({
    queryKey:[path,currentSite?.id], staleTime:0,
    queryFn:async()=>{
      const r=await fetch(path,{credentials:"include"});
      if (!r.ok) throw new Error("Transport");
      const result = await r.json();
      if (currentSite?.id && result.siteId !== currentSite.id) throw new Error("Site");
      return result;
    }
  });
}

export function TransportRates(){
  const {t}=useTranslation();
  const {currentSite,canWrite}=useAuth();
  const rates=useTransportRates();
  const {getSymbol}=useCurrency();
  const [draft,set]=useState<RateSheet>();
  const {toast}=useToast();
  const cache=useQueryClient();
  useEffect(()=>set(undefined),[currentSite?.id]);
  const sheet=draft??rates.data;
  const save=useMutation({
    mutationFn:async(value:RateSheet)=>{
      const r=await fetch(path,{method:"PUT",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
      const result=await r.json();
      if(!r.ok)throw new Error(result.message);
      return result as RateSheet;
    },
    onSuccess:result=>{cache.setQueryData([path,currentSite?.id],result);set(undefined);toast({title:t("rates_saved")})},
    onError:e=>{toast({title:e.message,variant:"destructive"});void rates.refetch()}
  });
  if(!sheet)return <p>{t(rates.isError?"rates_error":"loading")}</p>;
  const {zones,mode}=sheet.config;
  const change=(config:TransportConfig)=>set({...sheet,config});
  const valid=transportSchema.safeParse(sheet.config).success && (mode==="manual"||zones.length>0);
  return <fieldset disabled={!canWrite("services")||save.isPending} className="min-w-0 space-y-5 rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">{t("transport_rates")} · {currentSite?.name}</h2>
      <span className="text-sm text-muted-foreground">{t("transport_hint")}</span></div>
      <select aria-label={t("default_mode")} className="rounded-lg border bg-background p-2 text-sm" value={mode}
        onChange={e=>change({zones,mode:e.target.value as Trip["mode"]})}>
        <option value="zone">{t("zone_default")}</option><option value="manual">{t("manual_default")}</option>
      </select>
    </div>
    {zones.map((zone,i)=><div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 border-t pt-3 text-xs font-medium sm:grid-cols-[2fr_1fr_1fr_auto]">
      {(["name","pickup","delivery"] as const).map(k=><label key={k} className={k==="name"?"col-span-3 sm:col-span-1":""}>
        {t(k==="name"?"zone":"trip_"+k)} {k!=="name"&&getSymbol()}
        <Input className="mt-1" value={zone[k]} inputMode={k==="name"?"text":"decimal"} maxLength={k==="name"?80:18}
          onChange={e=>change({mode,zones:zones.map((z,j)=>i===j?{...z,[k]:e.target.value}:z)})}/>
      </label>)}
      <Button type="button" variant="ghost" aria-label={t("delete")+" "+zone.name} size="icon" onClick={()=>change({mode,zones:zones.filter((_,j)=>j!==i)})}><Trash2 size={16}/></Button>
    </div>)}
    {!valid&&<p role="alert" className="text-sm text-destructive">{t("rates_invalid")}</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={()=>change({mode,zones:[...zones,{name:"",pickup:"0",delivery:"0"}]})}><Plus size={16}/>{t("new_zone")}</Button>
      {draft&&<Button variant="ghost" onClick={()=>set(undefined)}>{t("cancel")}</Button>}
      <Button className="ml-auto" onClick={()=>save.mutate(sheet)} disabled={!draft||!valid}>{t("save")}</Button>
    </div>
  </fieldset>
}

export type Logistics={pickup?:Trip;delivery?:Trip;note:string};
export function TransportFields({value,change,rates,benefits,day,entry,address}:{
  value:Logistics;change:(v:Logistics)=>void;rates:TransportConfig;benefits?:{pickupIncluded?:boolean;deliveryIncluded?:boolean};
  day:string;entry:string;address:string;
}){
  const {t}=useTranslation();
  const {getSymbol}=useCurrency();
  return <div className="space-y-3 rounded-2xl border bg-card p-4">
    <h3 className="flex items-center gap-2 font-semibold"><Truck size={18} className="text-primary"/>{t("transport_section")}</h3>
    {(["pickup","delivery"] as const).map(k=>{
      const trip=value[k],included=!!benefits?.[k==="pickup"?"pickupIncluded":"deliveryIncluded"];
      const zone=rates.zones.find(z=>z.name===trip?.zone);
      const update=(changes:Partial<Trip>)=>change({...value,[k]:{...trip!,...changes}});
      return <div key={k} className="space-y-3 border-t pt-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input className="size-4 accent-violet-600" type="checkbox" checked={!!trip} onChange={e=>change({...value,[k]:e.target.checked?{
            mode:rates.zones.length?rates.mode:"manual",zone:rates.zones[0]?.name??"",amount:"0",day:k==="pickup"?entry:day,
            address,driver:"",memo:""}:undefined})}/>
          {t("trip_"+k)}
          <b className="ml-auto text-xs text-emerald-700">{included?t("plan_included"):trip?(trip.mode==="manual"?trip.amount:zone?.[k]??"—")+" "+getSymbol():""}</b>
        </label>
        {trip&&<div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/40 p-3 text-xs font-medium sm:grid-cols-2">
          {!included&&<>
          <label>{t("price_mode")}<select className="mt-1 h-10 w-full rounded-md border bg-background px-2" value={trip.mode}
            onChange={e=>update({mode:e.target.value as Trip["mode"],zone:zone?.name??rates.zones[0]?.name??""})}>
            <option value="zone" disabled={!rates.zones.length}>{t("zone_rate")}</option><option value="manual">{t("manual_rate")}</option>
          </select></label>
          {trip.mode==="zone"?<label>{t("zone")}<select required className="mt-1 h-10 w-full rounded-md border bg-background px-2" value={zone?.name??""}
            onChange={e=>update({zone:e.target.value})}><option value="" disabled>—</option>
            {rates.zones.map(z=><option key={z.name} value={z.name}>{z.name} · {z[k]} {getSymbol()}</option>)}</select></label>:
            <label>{t("price")} ({getSymbol()})<Input className="mt-1" inputMode="decimal" value={trip.amount} onChange={e=>update({amount:e.target.value})}/></label>}
          </>}
          {(["day","address","driver","memo"] as const).map(f=><label key={f}>{t("trip_"+f)}
            <Input className="mt-1" type={f==="day"?"date":"text"} maxLength={f==="driver"?100:f==="address"?240:300}
            value={trip[f]} onChange={e=>update({[f]:e.target.value})}/>
          </label>)}
        </div>}
      </div>
    })}
    <label className="block border-t pt-3 text-sm">{t("order_note")}<Input maxLength={500} value={value.note} className="mt-2" onChange={e=>change({...value,note:e.target.value})}/></label>
  </div>
}

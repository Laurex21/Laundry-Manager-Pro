import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConsultingPromosAdmin } from "../components/consulting-promos-admin";
import { ConsultingPurchasesAdmin } from "../components/consulting-purchases-admin";
import { consultingErrorMessage } from "./consulting-errors";
Object.assign(globalThis,{React});
globalThis.fetch=async()=>{throw Error("NETWORK_FORBIDDEN");};

test("admin displays active and disabled codes, scoped offers and audited purchase discount",()=>{
  const cache=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  try {
    cache.setQueryData(["/api/platform-admin/consulting-promos",1],{mode:"sandbox",hasNext:false,items:[
      {id:"fixture",code:"FORMATION20",kind:"percentage",value:20,products:["course","coaching"],active:true,version:1},
      {id:"fixture2",code:"CONSEIL5000",kind:"fixed",value:5000,products:["coaching"],active:false,version:2},
    ]});
    const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ConsultingPromosAdmin/></QueryClientProvider>);
    assert.match(html,/Désactiver FORMATION20/);assert.match(html,/Activer CONSEIL5000/);
    assert.match(html,/Activer dès la création/);assert.match(html,/jusqu’à leur expiration/);
    assert.match(html,/Environnement de test/);assert.match(html,/Accompagnement standard/);
    cache.setQueryData(["/api/platform-admin/consulting-purchases?product=&status=&search=&page=1"],{mode:"live",hasNext:false,items:[
      {checkout_id:"fictional",email:"learner@example.invalid",product:"course",status:"COMPLETED",created_at:"2026-12-03T10:00:00Z",confirmed_at:"2026-12-03T10:01:00Z",
        amount_xaf:120000,original_amount_xaf:150000,discount_xaf:30000,promo_code:"FORMATION20",settlement:{country:"KEN",currency:"KES",amount:"24000"}},
    ]});
    const purchases=renderToStaticMarkup(<QueryClientProvider client={cache}><ConsultingPurchasesAdmin/></QueryClientProvider>);
    assert.match(purchases,/FORMATION20/);assert.match(purchases,/150\s000/);assert.match(purchases,/120\s000/);assert.match(purchases,/30\s000/);assert.match(purchases,/24\s000 KES/);
  } finally {cache.clear();}
});
test("customer errors are readable and hide technical envelopes",()=>{
  assert.equal(consultingErrorMessage(new Error('400: {"code":"PROMO_UNAVAILABLE","message":"Code désactivé."}')),"Code désactivé.");
  assert.equal(consultingErrorMessage(Object.assign(new Error("401"),{status:401})),"Votre session a expiré. Reconnectez-vous avant de réessayer.");
  assert.doesNotMatch(consultingErrorMessage(new Error("Database password rejected")),/password|Database/);
});

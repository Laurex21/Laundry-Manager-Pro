import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { priceIntake, defaultTransport, type Trip } from "@shared/order-intake";
import { enrollmentAmounts, enrollmentTerms, useCanEnroll, type EnrollmentPlan } from "../components/membership-enrollment";
import { SubscriberList } from "../components/subscriber-list";
import i18n from "./i18n";

Object.assign(globalThis, { React });
await i18n.changeLanguage("fr");
const plan = {
  id: 8, name: "Confort", includedWeightKg: "15", includedPieces: 5, maxOrders: 10, pickupIncluded: true,
  recurringPrice: "25000", activationFee: "1000", services: [{id:1,name:"Lavage"},{id:2,name:"Chemise"}],
} as EnrollmentPlan;
assert.equal(enrollmentAmounts(plan,"0").balance,"26000");
assert.equal(enrollmentAmounts(plan,"25000,50").balance,"999.5");
assert.equal(enrollmentAmounts(plan,"26000").balance,"0");
for (const amount of ["", "26000.01", "0,001", "1e4", "-100"]) assert.equal(enrollmentAmounts(plan,amount).valid,false);
const trip: Trip = {mode:"manual",address:"A",amount:"1000",day:"2026-12-22",driver:"",memo:"",zone:""};
const items = plan.services.map((s,i)=>({
  service:{...s,unit:i?"piece":"kg",price:i?"1500":"800",expressAvailable:false,minimumCharge:null,expressSurcharge:null},
  quantity:i?"1":"4.5",
}));
const draft = {items,garmentCount:0,pickup:trip,delivery:{...trip,amount:"1500"},rates:defaultTransport};
const standard = priceIntake(draft);
const covered = priceIntake({...draft,member:enrollmentTerms(plan)});
assert.equal(standard.total,"7600");
assert.equal(covered.total,"1500");
assert.equal(covered.remainingKg,"10.5");
assert.equal(covered.remainingPieces,4);
assert.equal(covered.remainingOrders,9);
assert.equal(priceIntake(draft).total,"7600");

const cache = new QueryClient();
function Probe() { return <span>{String(useCanEnroll())}</span>; }
const auth = {role:"owner",currentSite:{id:1},saas:{plan:"business",activeSiteIds:[1]}};
function canEnroll(user:object) {
  cache.setQueryData(["/api/auth/user"],user);
  return renderToStaticMarkup(<QueryClientProvider client={cache}><Probe/></QueryClientProvider>) === "<span>true</span>";
}
assert.equal(canEnroll({...auth,saas:{plan:"starter",activeSiteIds:[1]}}),false);
assert.equal(canEnroll({...auth,currentSite:{id:2}}),false);
assert.equal(canEnroll({...auth,role:"custom",accessProfile:{title:"Lecture",permissions:{memberships:"read",customers:"read",payments:"read"}}}),false);
assert.equal(canEnroll({...auth,role:"operator"}),true);
assert.equal(canEnroll(auth),true);
const subscriber = {clientId:7,clientName:"Marie",subscriptionId:2,membershipNumber:"DEMO",status:"active",expiryDate:"2026-12-25",
  planId:8,planName:"Confort",paymentDue:21000,subscriptionCost:26000,amountPaid:5000,utilizationPct:30,includedWeightKg:"15",remainingKg:"10.5"};
const html = renderToStaticMarkup(<QueryClientProvider client={cache}><Router ssrPath="/customers?view=subscribers">
  <SubscriberList subscribers={[subscriber]} searchLabel="Recherche" money={value=>value+" FCFA"}/>
</Router></QueryClientProvider>);
assert.match(html,/\/customers\/7\?tab=membership/);
assert.match(html,/Partiel/);
assert.match(html,/21000 FCFA/);
assert.match(html,/4,5 \/ 15 kg/);
assert.match(html,/Paiement/);
cache.clear();
console.log("Membership eligibility, pricing, payment validation and subscriber display passed.");

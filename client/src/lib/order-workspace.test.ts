import assert from "node:assert/strict";
import { test } from "node:test";
import { orderRights, outstanding, quantities } from "./order-workspace";

const ready = { siteId: 1, status: "ready", paymentStatus: "partial", totalAmount: "8000" };
const staff = {
  currentSiteId: 1, historical: false, role: "operator", manager: false,
  orders: true, viewPayments: true, payments: true, quality: true,
};

test("Ready orders allow collection and handover, with manager-only corrections", () => {
  const actions = orderRights(ready, staff);
  assert.ok(actions.deliver && actions.charge && actions.check && actions.request);
  assert.ok(!actions.review && !actions.correct);
  assert.ok(orderRights(ready, { ...staff, role: "manager", manager: true }).correct);
  assert.ok(!orderRights(ready, { ...staff, currentSiteId: 2 }).charge);
  const historical = orderRights(ready, { ...staff, manager: true, historical: true });
  assert.ok(historical.finance && !historical.correct && !historical.charge && !historical.process);
});

test("Custom order and payment permissions remain independent", () => {
  const custom = { ...staff, role: "custom", orders: false, payments: false };
  const read = orderRights(ready, custom);
  assert.ok(read.finance && !read.deliver && !read.process && !read.charge);
  const cashier = orderRights(ready, { ...custom, payments: true });
  assert.ok(cashier.charge && !cashier.process);
  const worker = orderRights(ready, { ...custom, orders: true, viewPayments: false });
  assert.ok(worker.process && !worker.finance && !worker.request && !worker.check);
  assert.ok(!orderRights({ ...ready, paymentsRestricted: true }, staff).finance);
});

test("Delivered orders keep unpaid balances and authorized returns", () => {
  const delivered = { ...ready, status: "delivered" };
  const actions = orderRights(delivered, staff);
  assert.ok(actions.returns && actions.charge && !actions.process && !actions.request);
  assert.ok(!orderRights(delivered, { ...staff, quality: false }).returns);
  assert.equal(outstanding({ ...delivered, paidToDate: "3000" }), "5000");
});

test("Pending cancellation requires review, cancelled balances are never collectible", () => {
  for (const status of ["cancelled", "canceled", "cancellation_requested"]) {
    const order = { ...ready, status, paidToDate: "3000" };
    const actions = orderRights(order, { ...staff, manager: true, role: "owner" });
    assert.equal(actions.review, status === "cancellation_requested");
    assert.ok(!actions.charge && !actions.deliver && !actions.process && !actions.correct);
    assert.equal(outstanding(order), null);
    assert.ok(!orderRights(order, staff).review);
  }
});

test("Exact balances match between list totals and individual payment records", () => {
  const order = { ...ready, totalAmount: "12.350001" };
  assert.equal(outstanding({ ...order, paidToDate: "12.3" }), "0.050001");
  assert.equal(outstanding({ ...order, payments: [{ amount: "12.1" }, { amount: "0.2" }] }), "0.050001");
  assert.equal(outstanding({ ...order, paidToDate: "14" }), "0");
  assert.equal(outstanding({ ...order, paymentsRestricted: true, payments: [] }), null);
  assert.equal(outstanding(order), null);
});

test("The original mixed service snapshot takes priority over later catalogue changes", () => {
  const serviceQuantities = { kg: "0", pieces: "5" };
  assert.equal(quantities({ serviceQuantities }).kind, "piece");
  const intake = { lines: [{ unit: "kg", quantity: "2.5" }, { unit: "kg", quantity: "0.4" }, { unit: "piece", quantity: 2 }] };
  assert.deepEqual(quantities({ intake, serviceQuantities }), { kg: "2.9", pieces: "2", kind: "mixed" });
});

import { noOrderActions, profileSchema } from "@shared/team-access";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { statusMessage, phoneProblem, authorizeWhatsApp } from "./order-whatsapp";

test("Each custom action is independently revocable, never grants review or stage changes",()=>{
  for (let mask=0;mask<8;mask++) {
    const actions={requestCancellation:!!(mask&1),contactCustomer:!!(mask&2),sendInvoice:!!(mask&4)};
    const profile=profileSchema.parse({title:"Test",permissions:{orders:"read",customers:"read",payments:"read"},actions});
    const access={...staff,role:"custom",orders:false,payments:false,profile};
    const rights=orderRights(ready,access);
    assert.deepEqual([rights.request,rights.contact,rights.sendInvoice],[actions.requestCancellation,actions.contactCustomer,actions.sendInvoice]);
    assert.ok(!rights.process && !rights.charge);
    const pending=orderRights({...ready,status:"cancellation_requested"},access);
    assert.ok(!pending.request && !pending.review && !pending.contact && !pending.sendInvoice);
    assert.equal(orderRights({...ready,status:"delivered"},access).request,false);
    assert.equal(orderRights(ready,{...access,historical:true}).request,false);
  }
  const actions={...noOrderActions,sendInvoice:true};
  assert.ok(!profileSchema.safeParse({title:"Test",permissions:{orders:"read",customers:"read"},actions}).success);
  const profile=profileSchema.parse({title:"Test",permissions:{orders:"read",customers:"read",payments:"read"}});
  const old=orderRights(ready,{...staff,role:"custom",profile});
  assert.ok(old.contact && old.sendInvoice && !old.request);
  const limited=orderRights(ready,{...staff,role:"custom",viewPayments:false,profile:{...profile,
    permissions:{orders:"read",customers:"read"},actions:{...noOrderActions,contactCustomer:true}}});
  assert.ok(limited.contact && !limited.finance && !limited.sendInvoice);
});

test("WhatsApp validates destinations and does not expose amounts in status messages",async t=>{
  for (const phone of ["600 000 000","00237 600 000 000","+237600000000"])
    assert.equal(orderWhatsAppPhone(phone),"237600000000");
  assert.equal(orderWhatsAppPhone("+33 6 10 20 30 40"),"33610203040");
  for (const phone of [undefined,null," ","600","60000000","23760000000","+237600000","00237600000","+237666666666","000000000","client600000000","1234567890123456"])
    assert.equal(orderWhatsAppPhone(phone),null);
  assert.match(phoneProblem("","fr"),/Aucun numéro/);
  assert.match(phoneProblem("600","fr"),/invalide/);
  const message=statusMessage("fr","Alice Test","Pressing","N° 85","Reçu");
  assert.match(message,/Alice/);
  assert.match(message,/N° 85/);
  assert.doesNotMatch(message,/payé|solde|total|facture|FCFA/i);
  const order={id:1,customerId:2,customer:{phone:"600000000"},status:"ready"};
  let result={status:"ready",customerId:2,phone:"237600000000"};
  t.mock.method(globalThis,"fetch",async()=>Response.json(result));
  assert.ok(await authorizeWhatsApp(order,"contactCustomer"));
  result={...result,phone:"237600000001"};
  assert.equal(await authorizeWhatsApp(order,"contactCustomer"),false);
});

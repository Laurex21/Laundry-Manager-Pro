import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { api, createOrderWithItemsSchema } from "../../shared/routes";
import { priceIntake, priceSignature, type Trip } from "../../shared/order-intake";
import { depositDate } from "./deposit-date";
import { formatDeposit, formatPickup, formatPayment } from "@shared/order-dates";
import { saveIntake } from "./order-intake";
import { generateSubscriberReceiptHTML } from "./subscription-receipt";
import { depositDocument,thermalDocument } from "../../client/src/lib/receipt";
import { DEFAULT_SETTINGS } from "../../client/src/lib/receipt-settings";
import { customTeamRoute } from "./team-access-policy";

const pg = new PGlite();
const db=drizzle(pg,{schema});
try {
  for(const q of await generateMigration(generateDrizzleJson({}),generateDrizzleJson(schema)))await pg.exec(q);
  await pg.exec("ALTER TABLE orders DROP COLUMN intake; DROP TABLE site_transport_rates");
  const sql=readFileSync("migrations/20261221_order_intake.sql","utf8");
  await pg.exec(sql);await pg.exec(sql);
  await db.insert(schema.users).values({id:"owner",organisationId:1});
  await db.insert(schema.organisations).values({id:1,name:"XP",ownerId:"owner"});
  await db.insert(schema.sites).values([{id:1,name:"A",organisationId:1},{id:2,name:"B",organisationId:1}]);
  await db.insert(schema.customers).values({id:1,siteId:1,name:"Alice",phone:"000",address:"A",creditBalance:"1000"});
  const [piece,kg]=await db.insert(schema.services).values([
    api.services.create.input.parse({siteId:2,name:"Chemise",price:"1500",unit:"piece",expressAvailable:true,expressSurcharge:"50"}),
    api.services.create.input.parse({siteId:1,name:"Lavage",category:"   ",price:"800",unit:"kg",minimumCharge:"2000"})
  ]).returning();
  assert.equal(piece.category, "");
  assert.equal(kg.category, "");
  assert.deepEqual(api.services.update.input.parse({active:false}), {active:false});
  assert.equal(api.services.update.input.parse({category:"  "}).category, "");
  assert.equal(api.services.update.input.parse({category:" Lavage "}).category, "Lavage");
  const [plan]=await db.insert(schema.subscriptionPlans).values({organisationId:1,name:"Essentiel",billingCycle:"monthly",
    durationDays:30,recurringPrice:"8000",includedWeightKg:"10",includedPieces:20,pickupIncluded:true}).returning();
  await db.insert(schema.subscriptionPlanServices).values({subscriptionPlanId:plan.id,serviceId:kg.id});
  const [sub]=await db.insert(schema.customerSubscriptions).values({organisationId:1,customerId:1,
    subscriptionPlanId:plan.id,membershipNumber:"DEMO",startDate:"2025-01-01",expiryDate:"2099-01-01",remainingKg:"3",remainingPieces:15}).returning();
  const rates={mode:"zone" as const,zones:[{name:"A",pickup:"1000",delivery:"1500"}]};
  await db.insert(schema.siteTransportRates).values({siteId:1,config:rates});
  const pickup:Trip={mode:"zone",amount:"0",zone:"A",day:"2026-12-20",address:"A",driver:"",memo:""};
  const delivery:Trip={...pickup,mode:"manual",amount:"1800",day:"2026-12-22"};
  const items=[{service:piece,quantity:"2",express:true},{service:kg,quantity:"4.5"}];
  const common={items,garmentCount:3,lotCount:3,rates,pickup,delivery,discount:"500"};
  const standard=priceIntake(common);
  assert.equal(standard.gross,"8100");assert.equal(standard.total,"10400");
  assert.equal(priceIntake({...common,items:[{service:kg,quantity:"1,5"}]}).gross,"2000");
  const member={...sub,serviceIds:[kg.id],benefits:plan};
  const price=priceIntake({...common,member});
  assert.equal(price.total,"7000");assert.equal(price.remainingPieces,12);
  assert.equal(priceIntake({...common,member,garmentCount:0}).total,price.total);
  const data=createOrderWithItemsSchema.parse({customerId:1,entryDate:pickup.day,pickupDate:delivery.day,discount:"500",
    advancePayment:"2000",items:items.map(i=>({...i,serviceId:i.service.id})),garmentItems:[{itemName:"Robe",lot:kg.id,quantity:3}],
    intake:{note:"<test>",pickup,delivery,subscriptionId:sub.id,credit:"1000",expectedTotal:price.total,expectedPricing:priceSignature(price)}});
  const zone="Africa/Douala";
  const stamp=new Date("2026-12-21T23:18:00.000Z");
  const timed=depositDate("2026-12-22",zone,stamp);
  assert.equal(timed.entryDate,stamp);
  assert.equal(formatDeposit({entryDate:stamp,intake:timed}),"22/12/2026 • 00h18");
  assert.equal(formatPayment({date:stamp,isAdvance:true},{entryDate:stamp,intake:timed}),"22/12/2026 • 00h18");
  const past=depositDate("2026-12-21",zone,stamp);
  assert.equal(formatDeposit({entryDate:past.entryDate,intake:past}),"21/12/2026");
  assert.equal(formatPayment({date:past.entryDate,isAdvance:true},{entryDate:past.entryDate,intake:past}),"21/12/2026");
  assert.equal(formatPickup({pickupDate:"2026-12-23T00:00:00.000Z"}),"23/12/2026");
  assert.equal(formatPickup({pickupDate:"2026-12-23",intake:{pickupTime:"00:00"}}),"23/12/2026 • 00h00");
  assert.equal(createOrderWithItemsSchema.safeParse({...data,pickupTime:"24:00"}).success,false);
  const actor={timeZone:zone,siteId:1,organisationId:1,userId:"owner",employeeId:null};
  const save=(value=data,siteId=1)=>db.transaction(tx=>saveIntake(tx as any,value,{...actor,siteId}));
  await assert.rejects(save({...data,pickupTime:"13:20"}),/dates/);
  await assert.rejects(save(data,2),/zone/);
  await assert.rejects(save({...data,entryDate:"2026-02-30"}),/dates/);
  await assert.rejects(save({...data,discount:"-100"}),/Remise invalide/);
  await assert.rejects(save({...data,advancePaymentMethod:"Client Credit"}),/acompte invalide/);
  await assert.rejects(save({...data,intake:{...data.intake!,expectedTotal:"0"}}),/Tarifs/);
  await assert.rejects(save({...data,advancePayment:"6001"}),/invalide/);
  assert.equal((await db.select().from(schema.orders)).length,0);
  const {order}=await save();
  assert.equal(Number(order.totalAmount),7000);assert.equal(order.paymentStatus,"partial");
  assert.equal((await db.select().from(schema.payments)).length,2);
  assert.equal((await db.select().from(schema.creditTransactions)).length,1);
  assert.equal(Number((await db.select().from(schema.customers))[0].creditBalance),0);
  const [subscription]=await db.select().from(schema.customerSubscriptions);
  assert.equal(Number(subscription.remainingKg),0);assert.equal(subscription.remainingPieces,12);
  await assert.rejects(save(),/Tarifs/);
  assert.equal((await db.select().from(schema.orders)).length,1);
  const normal=await save({...data,intake:{...data.intake!,subscriptionId:undefined,credit:"0",expectedTotal:standard.total,expectedPricing:priceSignature(standard)}});
  const opts={...DEFAULT_SETTINGS,receiptLanguage:"fr" as const,showPickupDate:true};
  const noDelivery=priceIntake({...common,delivery:undefined});
  const timedOrder=await save({...data,pickupTime:"16:35",intake:{...data.intake!,delivery:undefined,subscriptionId:undefined,
    credit:"0",expectedTotal:noDelivery.total,expectedPricing:priceSignature(noDelivery)}});
  const withTime={...timedOrder.order,items:[],customer:{name:"Alice"},garmentItems:[],payments:[]};
  assert.equal(formatPickup(withTime),"22/12/2026 • 16h35");
  for (const html of [depositDocument(withTime,"FCFA ",opts),thermalDocument(withTime,"FCFA ",opts,58),thermalDocument(withTime,"FCFA ",opts,80)]) {
    assert.match(html,/22\/12\/2026 • 16h35/);
  }
  const example={...normal.order,customer:{name:"Alice"},items:items.map((item,i)=>({...item,priceAtOrder:item.service.price,lineTotal:standard.lines[i].total})),garmentItems:[],payments:[]};
  for(const html of [depositDocument(example,"FCFA ",opts),thermalDocument(example,"FCFA ",opts,58),thermalDocument(example,"FCFA ",opts,80)]){
    assert.match(html,/Ramassage/);assert.match(html,/Livraison/);assert.doesNotMatch(html,/<test>/);
    assert.match(html,/10\s?400/);
  }
  for(const width of [undefined,80,58] as const){
    const html=generateSubscriberReceiptHTML({order,subscription,customer:{name:"Alice"},plan,items:[],garments:[],coverage:{kgConsumed:3,piecesConsumed:3},settings:opts,settlements:[{amount:1000,method:"Client Credit"},{amount:2000,method:"Cash"}]},width);
    const timedHtml=generateSubscriberReceiptHTML({order:withTime,subscription,customer:{name:"Alice"},plan,items:[],garments:[],coverage:{kgConsumed:3,piecesConsumed:3},settings:opts,settlements:[]},width);
    assert.match(timedHtml,/22\/12\/2026 • 16h35/);
    assert.match(html,/4\s?000,00 FCFA/);assert.match(html,/Avoir utilisé/);assert.match(html,/Situation de l’abonnement/);
    assert.match(html,/Ramassage/);assert.match(html,/Livraison/);assert.doesNotMatch(html,/<test>/);
  }
  const role={title:"Réception",permissions:{orders:"write",services:"read",customers:"read"}};
  assert.equal(customTeamRoute(role,"POST","/api/orders",{}),true);
  assert.equal(customTeamRoute(role,"GET","/api/transport-rates",{}),true);
  assert.equal(customTeamRoute(role,"PUT","/api/transport-rates",{}),false);
  assert.equal(customTeamRoute(role,"POST","/api/orders",{intake:{credit:"100"}}),false);
  assert.equal(customTeamRoute(role,"POST","/api/orders",{intake:{subscriptionId:1}}),false);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const todayPrice=priceIntake({...common,pickup:undefined,delivery:undefined});
  const before=Date.now();
  const actual=await save({...data,entryDate:today,pickupDate:today,intake:{...data.intake!,pickup:undefined,delivery:undefined,subscriptionId:undefined,
    credit:"0",expectedTotal:todayPrice.total,expectedPricing:priceSignature(todayPrice)}});
  assert.ok(actual.order.entryDate!.getTime() >= before && actual.order.entryDate!.getTime() <= Date.now());
  const advance=(await db.select().from(schema.payments)).find(p=>p.orderId===actual.order.id)!;
  assert.equal(advance.date!.getTime(),actual.order.entryDate!.getTime());
  assert.equal(formatPayment(advance,actual.order),formatDeposit(actual.order));
  assert.ok(!formatPickup(actual.order).includes("•"));
  console.log("Order intake, membership, transport, credit and receipt checks passed.");
}finally{await pg.close()}

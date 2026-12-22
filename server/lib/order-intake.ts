import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../db";
import type { createOrderWithItemsSchema } from "@shared/routes";
import { customers, services, sites, siteTransportRates, customerSubscriptions, subscriptionPlans,
  subscriptionPlanServices, subscriptionTransactions, orders, payments, creditTransactions } from "@shared/schema";
import { priceIntake, priceSignature, defaultTransport, type MemberTerms } from "@shared/order-intake";
import { addDecimals, compareDecimals, normalizeDecimalInput, isIntegerDecimal } from "@shared/exact-decimal";
import { depositDate } from "./deposit-date";
import { clockPattern } from "@shared/order-dates";
import { insertOrderRecords } from "./order-creation";

export class IntakeError extends Error {}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type OrderInput = z.infer<typeof createOrderWithItemsSchema>;
export async function saveIntake(tx: Tx, input: OrderInput, actor: {
  organisationId: number; siteId: number; userId: string; timeZone?: string; employeeId: number | null;
}) {
  const { organisationId, siteId, employeeId, userId } = actor;
  const options = input.intake!;
  if (input.discount && !/^\d{1,12}(?:[.,]\d{1,6})?$/.test(input.discount))
    throw new IntakeError("Remise invalide.");
  if (Number(normalizeDecimalInput(input.advancePayment)) > 0 &&
      !["Cash", "Mobile Money", "Card", "Bank Transfer", "Other"].includes(input.advancePaymentMethod))
    throw new IntakeError("Mode de paiement de l’acompte invalide.");
  const ids = input.items.map(i => i.serviceId);
  if (!ids.length || ids.length > 500 || new Set(ids).size !== ids.length)
    throw new IntakeError("Sélectionnez chaque service une seule fois et ajustez sa quantité.");
  const [customer] = await tx.select({id:customers.id, credit:customers.creditBalance}).from(customers)
    .innerJoin(sites, eq(customers.siteId, sites.id))
    .where(and(eq(customers.id,input.customerId),eq(sites.organisationId,organisationId))).for("update",{of: customers});
  if (!customer) throw new IntakeError("Client indisponible.");
  const catalog = await tx.select({ service:services }).from(services)
    .innerJoin(sites,eq(services.siteId,sites.id))
    .where(and(inArray(services.id,ids),eq(services.active,true),eq(sites.organisationId,organisationId))).for("share",{of:services});
  const items = input.items.map(item => {
    const service = catalog.find(x => x.service.id === item.serviceId)?.service;
    const quantity = normalizeDecimalInput(item.quantity);
    if (!service || (item.express && !service.expressAvailable)) throw new IntakeError("Service indisponible.");
    if (service.unit !== "kg" && !isIntegerDecimal(quantity)) throw new IntakeError("Quantité entière requise.");
    if (Number(quantity) > 100000) throw new IntakeError("Quantité trop élevée.");
    return { serviceId: service.id, service, quantity, express:item.express };
  });
  const garments = input.garmentItems.filter(g=>g.itemName.trim());
  for (const g of garments) {
    if (g.lot != null && !items.some(i => i.service.id === g.lot && i.service.unit === "kg"))
      throw new IntakeError("Lot de vêtements introuvable.");
  }
  const [rates] = await tx.select().from(siteTransportRates).where(eq(siteTransportRates.siteId,siteId)).for("share");
  const [membership] = options.subscriptionId ? await tx.select({ subscription:customerSubscriptions, plan:subscriptionPlans })
    .from(customerSubscriptions).innerJoin(subscriptionPlans,eq(subscriptionPlans.id,customerSubscriptions.subscriptionPlanId))
    .where(and(eq(customerSubscriptions.id,options.subscriptionId),eq(customerSubscriptions.customerId,customer.id),
      eq(customerSubscriptions.status,"active"),eq(customerSubscriptions.organisationId,organisationId),
      eq(subscriptionPlans.organisationId,organisationId))).for("update",{of:customerSubscriptions}) : [];
  let member: MemberTerms | undefined;
  if (options.subscriptionId) {
    if (!membership || new Date(membership.subscription.expiryDate+"T23:59:59Z") < new Date() ||
      (membership.subscription.remainingOrders != null && membership.subscription.remainingOrders <= 0))
      throw new IntakeError("Abonnement indisponible ou épuisé. Actualisez la commande.");
    const links = await tx.select().from(subscriptionPlanServices).where(eq(subscriptionPlanServices.subscriptionPlanId,membership.plan.id));
    member = {...membership.subscription,serviceIds:links.map(s=>s.serviceId),benefits:membership.plan};
  }
  if (!input.entryDate || !z.iso.date().safeParse(input.entryDate).success ||
      (input.pickupDate && (!z.iso.date().safeParse(input.pickupDate).success || input.pickupDate < input.entryDate)) ||
      (input.pickupTime && (!input.pickupDate || options.delivery || !clockPattern.test(input.pickupTime))) ||
      (options.pickup && !options.pickup.day) ||
      (options.delivery && (!options.delivery.day || options.delivery.day !== input.pickupDate)) ||
      (options.pickup && input.pickupDate && options.pickup.day > input.pickupDate))
    throw new IntakeError("Vérifiez les dates du dépôt, du ramassage et de la livraison.");
  for (const trip of [options.pickup, options.delivery]) {
    if (trip?.mode==="zone" && !rates?.config.zones.some(z=>z.name===trip.zone)) throw new IntakeError("Vérifiez la zone de transport.");
  }
  const price = priceIntake({items, member, rates:rates?.config ?? defaultTransport,
    lotCount:garments.reduce((n,g)=>n+(g.lot?g.quantity:0),0),garmentCount:garments.reduce((n,g)=>n+g.quantity,0),pickup:options.pickup,delivery:options.delivery,
    discount:input.discount,discountPct:input.discountPct});
  if (priceSignature(price)!==options.expectedPricing || compareDecimals(price.total,options.expectedTotal)!==0)
    throw new IntakeError("Tarifs ou quotas modifiés. Actualisez et vérifiez le récapitulatif.");
  const credit = normalizeDecimalInput(options.credit);
  const advance = normalizeDecimalInput(input.advancePayment);
  const paid = addDecimals(credit,advance);
  if (compareDecimals(price.discount,"0")<0 || compareDecimals(price.discount,price.laundry)>0 ||
      compareDecimals(paid,price.total)>0 || compareDecimals(credit,customer.credit)>0 ||
      (credit.split(".")[1]?.length ?? 0)>2) throw new IntakeError("Remise, acompte ou avoir invalide.");
  const {entryDate, ...timing} = depositDate(input.entryDate, actor.timeZone ?? "UTC");
  const snapshot = {...timing, pickupTime:input.pickupTime || undefined, lines:price.lines, trips:price.trips, laundry:price.laundry, benefit:price.benefit,
    member:!!membership, note:options.note, lots:garments.map(g=>g.lot??null)};
  const orderData = {siteId, customerId:customer.id, createdByEmployeeId:employeeId, status:"received", entryDate,
    pickupDate: input.pickupDate ? new Date(input.pickupDate) : null, originalPrice:price.gross, discount:price.discount,
    discountAmount:price.discount, discountPct:String(input.discountPct), pickupCost:price.transport,
    totalAmount:price.total, intake:snapshot};
  const order = await insertOrderRecords(tx,orderData,items,garments,{
    employeeId,actorUserId:userId,machineUsages:input.machineUsages,
    initialPayment: Number(advance)>0 ? {amount:advance,method:input.advancePaymentMethod,
      collectedByEmployeeId:employeeId,date:entryDate,isAdvance:true} : undefined,
    activities:[{ actionType:"order_created",amount:price.total,weightKg:addDecimals(...items.filter(i=>i.service.unit==="kg").map(i=>i.quantity)),
      metadata:{itemCount:items.length,garmentCount:garments.length}},
      ...(Number(price.discount)>0?[{actionType:"discount_applied",amount:price.discount,metadata:{subtotal:price.laundry,totalAmount:price.total}}]:[]),
      ...(Number(advance)>0?[{actionType:"payment_collected",amount:advance,metadata:{method:input.advancePaymentMethod,isAdvance:true}}]:[])],
  });
  if(Number(credit)>0){
    const after=addDecimals(customer.credit,"-"+credit);
    await tx.update(customers).set({creditBalance:after,totalCreditUsed:sql`${customers.totalCreditUsed} + ${credit}`}).where(eq(customers.id,customer.id));
    const key="intake:"+order.id;
    const [payment]=await tx.insert(payments).values({orderId:order.id,collectedByEmployeeId:employeeId,amount:credit,
      method:"Client Credit",date:entryDate,isAdvance:false,idempotencyKey:key+":credit"}).returning();
    await tx.insert(creditTransactions).values({organisationId,siteId,customerId:customer.id,orderId:order.id,paymentId:payment.id,
      type:"debit",amount:credit,reason:"order_applied",balanceBefore:customer.credit,balanceAfter:after,createdBy:userId,idempotencyKey:key+":debit"});
    order.paymentStatus = compareDecimals(paid,price.total)===0?"paid":"partial";
    await tx.update(orders).set({paymentStatus:order.paymentStatus}).where(eq(orders.id,order.id));
  }
  if(membership){
    const sub=membership.subscription;
    await tx.insert(subscriptionTransactions).values({customerSubscriptionId:sub.id,orderId:order.id,
      kgConsumed:price.coveredKg,piecesConsumed:price.coveredPieces,amountCovered:price.benefit,extraAmountCharged:price.total});
    const [subscription]=await tx.update(customerSubscriptions).set({
      remainingKg:price.remainingKg,remainingPieces:price.remainingPieces,remainingOrders:price.remainingOrders,
      totalConsumedKg:addDecimals(sub.totalConsumedKg??"0",price.coveredKg),
      totalConsumedPieces:(sub.totalConsumedPieces??0)+price.coveredPieces,totalOrdersUsed:(sub.totalOrdersUsed??0)+1,updatedAt:new Date()
    }).where(and(eq(customerSubscriptions.id,sub.id),eq(customerSubscriptions.organisationId,organisationId))).returning();
    return {order, usage:{coverage:membership,subscription}};
  }
  return {order};
}

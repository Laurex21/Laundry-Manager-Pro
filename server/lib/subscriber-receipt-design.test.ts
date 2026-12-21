import assert from "node:assert/strict";
import { cancelledMembershipMarker, generateSubscriberReceiptHTML, subscriberReceiptPaymentSummary } from "./subscription-receipt";

const base = {
  order: { id: 211, legacyOrderNumber: 43, orderReference: "QA-26-7654321", createdAt: "2026-08-10T16:06:00Z" },
  customer: { name: "M Omer", phone: "+237675088116" },
  subscription: { membershipNumber: "XP-276", remainingPieces: 175, remainingOrders: 199, expiryDate: "2028-08-09" },
  plan: { name: "Premium", billingCycle: "annual", recurringPrice: 36000, includedPieces: 200, maxOrders: 200 },
  settings: { businessName: "Monsieur propre pressing" },
  items: [{ serviceName: "T-shirt", quantity: 2, unitPrice: 5000 }],
  garments: [{ itemName: "T-shirt", quantity: 2, color: "white" }],
  coverage: { coveredAmount: 10000, extraAmount: 0, savingsAchieved: 10000, piecesConsumed: 2, kgConsumed: 0 },
  paymentSummary: { status: "paid", subscriptionCost: 36000, amountPaid: 36000, paymentDue: 0 },
};

const subscription = { ...base.subscription, status: "cancelled" };
const cancelledPlan = { ...base.plan, recurringPrice: 15000 };
const noPayment = subscriberReceiptPaymentSummary(subscription, cancelledPlan, [
  { id: 1, status: "pending", amount: 15000 },
  { id: 2, status: "failed", amount: 15000 },
  { id: 3, status: "completed", amount: 0 },
]);
assert.deepEqual(noPayment, { subscriptionCost: 15000, amountPaid: 0, paymentDue: 0, status: "none" });
assert.deepEqual(subscriberReceiptPaymentSummary(subscription, cancelledPlan, []), noPayment);

const partialCycle = subscriberReceiptPaymentSummary(subscription, cancelledPlan, [{ status: "partial", amount: 5000 }]);
assert.deepEqual(partialCycle, { subscriptionCost: 15000, amountPaid: 5000, paymentDue: 0, status: "partial" });
const paid = subscriberReceiptPaymentSummary(subscription, cancelledPlan, [{ status: "completed", amount: 15000 }]);
assert.deepEqual(paid, { subscriptionCost: 15000, amountPaid: 15000, paymentDue: 0, status: "paid" });
assert.deepEqual(subscriberReceiptPaymentSummary(subscription, { ...cancelledPlan, activationFee: 1000 }, [
  { id: 2, status: "renewal_partial", amount: 5000 },
  { id: 1, status: "completed", amount: 16000 },
]), partialCycle, "The previous fully paid cycle cannot settle a partial renewal");

for (const width of [undefined, 58, 80] as const) {
  const receipt = (paymentSummary: typeof noPayment) =>
    generateSubscriberReceiptHTML({ ...base, subscription, plan: cancelledPlan, paymentSummary }, width);
  for (const summary of [noPayment, { ...noPayment, status: "paid" }]) {
    const html = receipt(summary);
    assert.ok(html.includes(cancelledMembershipMarker));
    assert.match(html, /N° 43<[^]*class="order-reference"[^>]*>QA-26-7654321</);
    assert.match(html, /Abonnement<\/span><strong>Annulé/);
    assert.match(html, /Montant payé<\/span><strong>0,00 FCFA/);
    assert.match(html, /Aucun versement/);
    assert.doesNotMatch(html, />Payé<|payment-status paid"|Solde restant|COMMANDE ANNULÉE|renouvellement/);
  }
  assert.match(receipt(partialCycle), /Partiellement payé/);
  assert.match(receipt(paid), /payment-status paid">Payé/);
  const restricted = generateSubscriberReceiptHTML({ ...base, subscription, orderOnly: true, paymentSummary: partialCycle }, width);
  assert.doesNotMatch(restricted, /Partiellement payé|Situation de l’abonnement|data-subscription-status/);

  const intake = {
    lines: [{ name: "Lavage", unit: "kg", quantity: "2", covered: "2" }],
    laundry: "0", trips: [{ kind: "pickup", included: true }], lots: [],
  };
  const current = (totalAmount: number, amount: number) => generateSubscriberReceiptHTML({
    ...base, subscription, paymentSummary: noPayment, order: { ...base.order, intake, totalAmount },
    settlements: amount ? [{ method: "Cash", amount }] : [],
  }, width);
  for (const html of [receipt(noPayment), receipt(partialCycle), receipt(paid), restricted, current(0, 0)]) {
    assert.doesNotMatch(html, /Entièrement couvert|Aucun supplément à payer|Services pris en charge|coverage covered|Supplément à payer/);
    assert.match(html, /Services du dépôt/);
  }
  assert.match(current(0, 0), /Inclus au dépôt/);
  assert.match(current(1500, 500), /Supplément à payer<\/strong><span>1[\s\u202f]?000,00 FCFA/);
  assert.match(current(1500, 1500), /Commande soldée/);
  assert.match(current(1500, 1500), /Aucun versement/);
  const legacyExtra = generateSubscriberReceiptHTML({
    ...base, subscription, coverage: { ...base.coverage, extraAmount: 1500 },
  }, width);
  assert.match(legacyExtra, /Supplément à payer<\/strong><span>1[\s\u202f]?500,00 FCFA/);
  const bothCancelled = generateSubscriberReceiptHTML({
    ...base, subscription, order: { ...base.order, status: "cancelled" },
  }, width);
  assert.match(bothCancelled, /COMMANDE ANNULÉE/);
  assert.doesNotMatch(bothCancelled, /Entièrement couvert|Supplément à payer|Commande soldée/);
}

const covered = generateSubscriberReceiptHTML(base);
assert.match(covered, /renouvellement/);
assert.doesNotMatch(covered, /Aucun versement|data-subscription-status/);
assert.match(covered, /Services pris en charge/);
assert.match(covered, /Entièrement couvert par votre abonnement/);
assert.match(covered, /T-shirt · white/);
assert.doesNotMatch(covered, /5[\s\u202f]?000/);
assert.doesNotMatch(covered, /10[\s\u202f]?000/);
assert.match(covered, /Montant de l’abonnement/);
assert.match(covered, /36[\s\u202f]?000,00 FCFA/);
assert.match(covered, /Statut du paiement/);
assert.match(covered, /Payé/);
assert.match(covered, /width:12\.50%/);
assert.match(covered, /Cette commande/);
assert.match(covered, /2 pièces/);
assert.match(covered, /Utilisation cumulée/);

const extra = generateSubscriberReceiptHTML({ ...base, coverage: { ...base.coverage, extraAmount: 1500 } }, 80);
assert.match(extra, /Supplément à payer/);
assert.match(extra, /1[\s\u202f]?500,00 FCFA/);
assert.doesNotMatch(extra, /Entièrement couvert par votre abonnement/);

for (const width of [undefined, 80] as const) {
  const limited = generateSubscriberReceiptHTML({ ...base, orderOnly: true, customer: { name: base.customer.name } }, width);
  assert.match(limited, /Services pris en charge/);
  assert.match(limited, /Entièrement couvert/);
  assert.doesNotMatch(limited, /Situation de l’abonnement|Solde de votre abonnement|QR membre|XP-276|675088116/);
}

for (const width of [undefined, 58, 80] as const) {
  const cancelled = generateSubscriberReceiptHTML({
    ...base, order: { ...base.order, status: "cancelled" },
    coverage: { ...base.coverage, extraAmount: 1500 },
    paymentSummary: { status: "partial", subscriptionCost: 36000, amountPaid: 10000, paymentDue: 26000 },
  }, width);
  assert.match(cancelled, /COMMANDE ANNULÉE/);
  assert.match(cancelled, /Aucun montant à régler pour cette commande/);
  assert.doesNotMatch(cancelled, /Solde restant|Partiellement payé|Supplément à payer/);
}

const pending = generateSubscriberReceiptHTML({ ...base, paymentSummary: { status: "pending" } }, 58);
assert.match(pending, /En attente/);

const unpaid = generateSubscriberReceiptHTML({ ...base, paymentSummary: { status: "unpaid" } });
assert.match(unpaid, /Impayé/);

const partial = generateSubscriberReceiptHTML({
  ...base,
  subscription: { ...base.subscription, remainingPieces: 125 },
  paymentSummary: { status: "partial", subscriptionCost: 36000, amountPaid: 10000, paymentDue: 26000 },
});
assert.match(partial, /Partiellement payé/);
assert.match(partial, /Montant payé/);
assert.match(partial, /10[\s\u202f]?000,00 FCFA/);
assert.match(partial, /Solde restant/);
assert.match(partial, /26[\s\u202f]?000,00 FCFA/);

const exhaustedWeight = generateSubscriberReceiptHTML({
  ...base,
  subscription: { ...base.subscription, remainingPieces: 125, remainingKg: 0 },
  plan: { ...base.plan, includedWeightKg: 30 },
  coverage: { ...base.coverage, piecesConsumed: 7, kgConsumed: 10 },
});
assert.match(exhaustedWeight, /Cette commande[^]*7 pièces · 10 kg/);
assert.match(exhaustedWeight, /Utilisation cumulée/);
assert.match(exhaustedWeight, /Kg : 30\/30 \(100 %\)/);
assert.match(exhaustedWeight, /Pièces : 75\/200 \(37,5 %\)/);
assert.match(exhaustedWeight, /Quota poids épuisé/);
assert.match(exhaustedWeight, /width:100\.00%/);

console.log("subscriber receipt design regression tests passed");

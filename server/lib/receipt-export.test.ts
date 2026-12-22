import assert from 'node:assert/strict';
import { receiptExportSize } from '../../client/src/lib/receipt-export';

for (const [width, height] of [[680, 900], [680, 1800], [794, 2400], [680, 4500]]) {
  const result = receiptExportSize(width, height);
  assert.equal(result.width, width);
  assert.equal(result.height, height); // No truncation of long invoices.
  assert.ok(result.scale >= 2 && result.scale <= 4);
  assert.ok(width * height * result.scale ** 2 <= 16_000_001);
  assert.ok(Math.max(width, height) * result.scale <= 16384);
}
assert.equal(receiptExportSize(680, 900).scale, 4);
assert.equal(receiptExportSize(680, 1400, true).scale, 2);
assert.equal(receiptExportSize(680, 1400, true).height, 1400);
assert.ok(680 * 1400 * receiptExportSize(680, 1400, true).scale ** 2 < 4_000_000);
for (const dimensions of [[0, 100], [-1, 100], [NaN, 50], [680, Infinity]]) {
  assert.throws(() => receiptExportSize(...dimensions as [number, number]), /Invalid receipt dimensions/);
}
assert.throws(() => receiptExportSize(680, 10000), /RECEIPT_TOO_LARGE/);
assert.throws(() => receiptExportSize(680, 10000, true), /RECEIPT_TOO_LARGE/);
console.log('Receipt export resolution and overflow checks passed');

// Preserve six-decimal weights while removing storage-only trailing zeros.
const { receiptQuantity } = await import('../../client/src/lib/receipt-quantity');
assert.equal(receiptQuantity('1.000000','fr'), '1');
assert.equal(receiptQuantity('5.000000','en'), '5');
assert.equal(receiptQuantity('2.125000','fr'), '2,125');
assert.equal(receiptQuantity('2.125000','en'), '2.125');
assert.equal(receiptQuantity('0.000001','fr'), '0,000001');
assert.equal(receiptQuantity('0.000000','fr'), '0');
const { downloadRecordedPaymentReceipt, generateDepositReceipt, generatePaymentReceipt, generateThermalDepositReceipt, generateThermalPaymentReceipt } = await import('../../client/src/lib/receipt');
const { DEFAULT_SETTINGS, receiptSettingsForOrder } = await import('../../client/src/lib/receipt-settings');
const xpressSite = { id: 14, name: 'Xpress 0' };
const otherSite = { id: 15, name: 'Autre agence' };
const companySettings = { businessName: 'Xpress Clean' };
assert.equal(receiptSettingsForOrder(companySettings, 'fr', 14, xpressSite, []).businessName, 'Xpress 0');
assert.equal(receiptSettingsForOrder(companySettings, 'fr', 14, otherSite, [xpressSite]).businessName, 'Xpress 0');
assert.equal(receiptSettingsForOrder(companySettings, 'fr', 14, otherSite, []).businessName, 'Xpress Clean');
const starter = receiptSettingsForOrder({ businessName: 'XpressPro', starterServiceProvider: '' }, 'fr', 14, xpressSite, []);
assert.equal(starter.businessName, 'XpressPro');
assert.equal(starter.starterServiceProvider, '');
let receiptHtml = '';
let receiptFilename = '';
(globalThis as any).__captureReceiptHtml = (html: string, filename: string) => {
  receiptHtml = html;
  receiptFilename = filename;
};
const items = [{quantity:'2.125000',priceAtOrder:'1000',service:{name:'Lavage',unit:'kg'}}];
try {
  for(const receiptLanguage of ['fr','en']) {
    const settings = receiptSettingsForOrder({ ...DEFAULT_SETTINGS, ...companySettings, receiptLanguage }, 'fr', 14, xpressSite, []);
    const payment = { amount: '100', method: 'Cash', date: '2026-10-26', newStatus: 'partial' };
    const payments = [payment, { ...payment, method: 'Chipper Cash' }];
    await generateDepositReceipt({id:1,items,garmentItems:[{quantity:'1.000000',itemName:'Chemise'}],payments,customer:{}},'FCFA',settings,'html');
    assert.ok(receiptHtml.includes(receiptLanguage==='fr'?'2,125 kg':'2.125 kg'));
    assert.ok(receiptHtml.includes('1 x Chemise'));
    assert.ok(!receiptHtml.includes('1.000000'));
    assert.ok(receiptHtml.includes(`&bull; ${receiptLanguage === 'fr' ? 'Espèces' : 'Cash'}<`));
    await generatePaymentReceipt('DP-26-TEST',{},items,[],{ ...payment, method: 'cash' },payments,'2026-10-26','2026-10-29',0,'FCFA',settings,0,'html');
    assert.ok(receiptHtml.includes(receiptLanguage==='fr'?'2,125 kg':'2.125 kg'));
    assert.ok(!receiptHtml.includes('2.125000'));
    assert.match(receiptHtml, /<h1[^>]*>Xpress 0<\/h1>/);
    assert.ok(!receiptHtml.includes('Xpress Clean'));
    assert.ok(receiptHtml.includes(receiptLanguage === 'fr' ? 'Méthode: Espèces' : 'Method: Cash'));
    assert.ok(receiptHtml.includes(`&bull; ${receiptLanguage === 'fr' ? 'Espèces' : 'Cash'}<`));
    assert.ok(receiptHtml.includes('Chipper Cash'));
  }

  const order = {
    id: 42,
    status: 'received',
    orderReference: 'LP-26-3429JM2', legacyOrderNumber: 17,
    siteId: 14,
    customer: { name: 'Client fictif' },
    items: [],
    garmentItems: [],
    totalAmount: '15.000000',
    discount: null,
    pickupCost: null,
    entryDate: '2026-11-21T10:38:00Z',
    pickupDate: null,
    payments: [
      { id: 100, orderId: 42, method: 'Cash', date: '2026-11-21T10:39:00Z', amount: '5.000000', reference: null },
      { id: 101, orderId: 42, method: 'Bank Transfer', date: '2026-11-20T09:00:00Z', amount: '10.000000', reference: 'VIR-101' },
    ],
  } as import('../../client/src/lib/receipt').PaymentReceiptOrder;
  const englishSettings = { ...DEFAULT_SETTINGS, businessName: 'Laurepressing' };
  downloadRecordedPaymentReceipt(order, 100, 'FCFA ', englishSettings, 'html');
  assert.equal(receiptFilename, 'recu-paiement-LP-26-3429JM2-100-fr.html');
  assert.match(receiptHtml, /<h1[^>]*>Laurepressing<\/h1>/);
  assert.match(receiptHtml, /Copie du reçu de paiement · Paiement n° 100/);
  assert.match(receiptHtml, /N° 17<[^]*class="order-reference"[^>]*>LP-26-3429JM2</);
  assert.match(receiptHtml, /Méthode: Espèces/);
  assert.match(receiptHtml, /PARTIEL/);
  assert.match(receiptHtml, /Solde dû<\/span><span[^>]*>FCFA 10\.00/);
  assert.doesNotMatch(receiptHtml, /VIR-101|ENTIÈREMENT PAYÉ|\bCash\b/);
  assert.equal(englishSettings.receiptLanguage, 'en');
  downloadRecordedPaymentReceipt(order, 101, 'FCFA ', englishSettings, 'html');
  assert.equal(receiptFilename, 'recu-paiement-LP-26-3429JM2-101-fr.html');
  assert.match(receiptHtml, /Méthode: Virement bancaire/);
  assert.match(receiptHtml, /Réf : VIR-101/);
  assert.match(receiptHtml, /ENTIÈREMENT PAYÉ/);
  assert.doesNotMatch(receiptHtml, /COMMANDE ANNULÉE/);
  downloadRecordedPaymentReceipt({ ...order, status: 'cancellation_requested' }, 100, 'FCFA ', englishSettings, 'html');
  assert.match(receiptHtml, /Solde dû/);
  assert.doesNotMatch(receiptHtml, /COMMANDE ANNULÉE/);

  const cancelled = {
    ...order, status: 'cancelled', paymentStatus: 'partial', totalAmount: '10500',
    items: [{quantity: 7, priceAtOrder: '1500', service: { name: 'Lavage', unit: 'kg' }}],
    payments: [{ ...order.payments[0], amount: '500' }],
  };
  const payment = { ...cancelled.payments[0], legacyOrderNumber: order.legacyOrderNumber, newStatus: 'partial', orderStatus: cancelled.status };
  const settings = { ...englishSettings, receiptLanguage: 'fr', showPickupDate: true, showPaymentHistory: true };
  const timedReceipt = {...order, entryDate:'2026-11-21T00:00:00Z', pickupDate:'2026-11-23T00:00:00Z',
    intake:{lines:[], trips:[], laundry:"15", benefit:"0", note:"", lots:[], member:false, pickupTime:"16:35", timeZone:"Africa/Douala"},
    payments:[{...order.payments[0],isAdvance:true,date:'2026-11-21T00:00:00Z'}]};
  downloadRecordedPaymentReceipt(timedReceipt,100,'FCFA ',settings,'html');
  assert.match(receiptHtml,/23\/11\/2026 • 16h35/);
  assert.match(receiptHtml,/21\/11\/2026 • 01h00/); // A genuine instant for a new order is preserved.
  downloadRecordedPaymentReceipt({...timedReceipt,intake:null},100,'FCFA ',settings,'html');
  assert.doesNotMatch(receiptHtml,/21\/11\/2026 • 01h00/); // Old date-only advance.
  function checkCancellation() {
    assert.equal(receiptHtml.match(/COMMANDE ANNULÉE/g)?.length, 1);
    assert.match(receiptHtml, /Aucun montant à régler pour cette commande\./);
    assert.doesNotMatch(receiptHtml, /Solde dû|Solde restant|PARTIEL|IMPAYÉ|ENTIÈREMENT PAYÉ|Retrait prévu|BALANCE DUE|PAID IN FULL|REMBOURSÉ/);
    assert.match(receiptHtml, /N° 17<[^]*class="order-reference"[^>]*>LP-26-3429JM2</);
    receiptHtml = '';
  }
  downloadRecordedPaymentReceipt(cancelled, 100, 'FCFA ', settings, 'html');
  assert.match(receiptHtml, /Paiement n° 100/);
  assert.match(receiptHtml, /Historique des paiements[^]*FCFA 500\.00/);
  assert.doesNotMatch(receiptHtml, /FCFA 10000\.00/);
  checkCancellation();
  downloadRecordedPaymentReceipt({ ...order, status: 'cancelled' }, 101, 'FCFA ', settings, 'html');
  assert.match(receiptHtml, /VIR-101/);
  checkCancellation();
  await generateDepositReceipt(cancelled, 'FCFA ', settings, 'html');
  assert.match(receiptHtml, /FCFA 500\.00/);
  checkCancellation();
  const printWindow = { document: { open() {}, write(value: string) { receiptHtml = value; }, close() {}, getElementById: () => null }, focus() {} } as unknown as Window;
  generateThermalDepositReceipt(cancelled, 'FCFA ', settings, printWindow);
  checkCancellation();
  generateThermalPaymentReceipt(cancelled.orderReference!, {}, cancelled.items, [], payment, cancelled.payments, order.entryDate!, 0, 'FCFA ', settings, 0, printWindow);
  checkCancellation();
  await generatePaymentReceipt(cancelled.orderReference!, {}, cancelled.items, [], payment, cancelled.payments, order.entryDate!, '', 0, 'FCFA ', englishSettings, 0, 'html');
  assert.match(receiptHtml, /ORDER CANCELLED/);
  assert.doesNotMatch(receiptHtml, /Balance Due|Remaining balance|PARTIAL/);
  assert.throws(() => downloadRecordedPaymentReceipt(order, 102, 'FCFA ', englishSettings, 'html'), /Recorded payment unavailable/);
} finally {delete (globalThis as any).__captureReceiptHtml;}
console.log('Receipt quantities: integer and fractional precision preserved in FR/EN deposit and payment HTML.');

// A reprint may add the local sequence to the header but never reuse live
// customer, amount, date or branding data in place of the archived values.
const { JSDOM } = await import("jsdom");
const { presentArchivedOrder } = await import("../../client/src/lib/archived-order-identity");
const { receiptOrderIdentity } = await import("../../shared/receipt-order-identity");
const dom = new JSDOM();
const previous = globalThis.DOMParser;
try {
  globalThis.DOMParser = dom.window.DOMParser;
  const code = "QA-26-7654321";
  const current = receiptOrderIdentity({ orderReference: code, legacyOrderNumber: 41 }, "fr") + "<p>Today 999</p>";
  for (const header of [
    `<div class="receipt"><div class="header"><div class="order-id-inline"><div class="id">#${code}</div></div></div></div>`,
    `<main class="ticket"><div class="line"><span>Order No.</span><span>#${code}</span></div></main>`,
    `<main><header><div>Reçu #${code} · 2026-11-01</div></header></main>`,
  ]) {
    const saved = header + "<p>Archive 500</p>";
    const result = presentArchivedOrder(saved, current);
    assert.match(result, /N° 41<[^]*QA-26-7654321<[^]*Archive 500/);
    assert.doesNotMatch(result, /Today 999/);
    if (saved.includes("2026-11-01")) assert.ok(result.includes("2026-11-01"));
    assert.equal(presentArchivedOrder(saved, current.replace(code, "OTHER")), saved);
    assert.equal(presentArchivedOrder(result, current), result);
  }
  const old = receiptOrderIdentity({ id: 98765, orderNumber: 94 }, "fr");
  assert.match(old, />N° 94</);
  assert.doesNotMatch(old, /order-reference|98765/);
  assert.doesNotMatch(receiptOrderIdentity({ id: 98765, orderReference: code }, "fr"), /98765/);
} finally {
  dom.window.close();
  if (previous) globalThis.DOMParser = previous;
  else Reflect.deleteProperty(globalThis, "DOMParser");
}

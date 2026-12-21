import type { IntakeSnapshot } from "@shared/order-intake";
import { cancellationBanner } from "@shared/receipt-cancellation";
import { safeReceiptDocument } from "./receipt-safety";
import { receiptQuantity } from "./receipt-quantity";
import { downloadReceiptDocument, type ReceiptFormat } from "./receipt-export";
import { format } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";
import { type ReceiptSettings, DEFAULT_SETTINGS, label, getDefaultTerms } from "./receipt-settings";
import { garmentColorSwatch } from "./garment-colors";
import { orderDisplayId } from "./order-display";
import { addDecimals, compareDecimals, formatExactMoney } from "@shared/exact-decimal";
import type { OrderWithDetails, PaymentWithEmployee } from "@shared/schema";

const PIPELINE_LABELS: Record<string, { en: string; fr: string }> = {
  received: { en: "Received", fr: "Reçu" },
  sorting: { en: "Sorting", fr: "Tri" },
  washing: { en: "Washing", fr: "Lavage" },
  stain_treatment: { en: "Stain Treatment", fr: "Traitement des taches" },
  drying: { en: "Drying", fr: "Séchage" },
  ironing: { en: "Ironing", fr: "Repassage" },
  packaging: { en: "Packaging", fr: "Emballage" },
  ready: { en: "Ready for Pickup", fr: "Prêt à récupérer" },
  delivered: { en: "Delivered", fr: "Livré" },
};

const PIPELINE_ORDER = ["received", "sorting", "washing", "drying", "ironing", "packaging", "ready", "delivered"];

function dateLocaleFor(lang: string) {
  if (lang.startsWith("fr") || lang === "both" || lang === "all") return fr;
  if (lang.startsWith("pt")) return pt;
  return enUS;
}

function formatReceiptDate(date: Date | string | null | undefined, pattern: string, lang: string): string {
  if (!date) return label("N/A", "N/D", lang);
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return label("N/A", "N/D", lang);
  return format(value, pattern, { locale: dateLocaleFor(lang) });
}

function dateOnlyParts(date: Date | string | null | undefined): [number, number, number] | null {
  if (typeof date !== "string") return null;
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z?)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function formatReceiptDateOnly(date: Date | string | null | undefined, lang: string): string {
  const parts = dateOnlyParts(date);
  if (parts) {
    const [year, month, day] = parts;
    return format(new Date(year, month - 1, day, 12), "dd/MM/yyyy", { locale: dateLocaleFor(lang) });
  }
  return formatReceiptDate(date, "dd/MM/yyyy", lang);
}

function formatReceiptDateTime(date: Date | string | null | undefined, lang: string): string {
  return formatReceiptDate(date, "dd/MM/yyyy • HH'h'mm", lang);
}

function paymentReference(reference: string | null | undefined, lang: string): string {
  return reference ? ` (${label("Ref:", "Réf :", lang)} ${reference})` : "";
}

function receiptPaymentMethod(method: string | null | undefined, lang: string): string {
  switch (method?.trim().toLowerCase()) {
    case "cash": return label("Cash", "Espèces", lang);
    case "bank transfer": return label("Bank Transfer", "Virement bancaire", lang);
    case "client credit": return label("Client Credit", "Avoir client", lang);
    default: return method ?? "";
  }
}

function serviceUnitLabel(unit: string | null | undefined, lang: string): string {
  return unit === "kg" ? "kg" : label("Pieces", "Pièces", lang);
}

function orderSubtotal(items: any[]): number {
  return items.reduce((sum: number, item: any) => sum + Number(item.lineTotal ?? (Number(item.priceAtOrder) * Number(item.quantity || 0))), 0);
}

function garmentItemTotal(garments: any[]): number {
  return garments.reduce((sum: number, garment: any) => sum + Math.max(0, Number(garment.quantity) || 0), 0);
}

function serviceItemTotal(items: any[]): number {
  return items.reduce((sum: number, item: any) => sum + Math.max(0, Number(item.quantity) || 0), 0);
}

function receiptRegisteredItemTotal(garments: any[], items: any[]): number {
  return garments.length > 0 ? garmentItemTotal(garments) : serviceItemTotal(items);
}

function receiptGarmentColor(color?: string | null, size = 14): string {
  if (!color) return "";
  const swatch = garmentColorSwatch(color);
  if (!swatch) return ` <span style="color:#64748b;">· ${escapeHtml(color)}</span>`;

  // The title preserves a text equivalent while the receipt visually matches the order-page palette.
  return ` <span title="${escapeHtml(color)}" style="display:inline-block;width:${size}px;height:${size}px;margin-left:6px;vertical-align:-2px;border-radius:999px;border:1px solid #94a3b8;background:${swatch};-webkit-print-color-adjust:exact;print-color-adjust:exact;"></span>`;
}

function orderTotalFromParts(subtotal: number, discount: number, pickupCost: number): number {
  return Math.max(0, subtotal - discount + pickupCost);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function agentFirstName(agent: any, fallback = "Staff"): string {
  const rawName = typeof agent === "string"
    ? agent
    : agent?.name || agent?.firstName || agent?.email || "";
  return String(rawName).trim().split(/\s+/)[0] || fallback;
}

function buildPipelineHtml(currentStatus: string, lang: string): string {
  const normalizedStatus = currentStatus === "stain_treatment" ? "sorting" : currentStatus;
  const currentIdx = PIPELINE_ORDER.indexOf(normalizedStatus);
  return PIPELINE_ORDER.map((stage, i) => {
    const isPast = i < currentIdx;
    const isCurrent = i === currentIdx;
    const bg = isCurrent ? "#2563eb" : isPast ? "#16a34a" : "#e2e8f0";
    const fg = isCurrent || isPast ? "#fff" : "#94a3b8";
    const border = isCurrent ? "3px solid #2563eb" : isPast ? "2px solid #16a34a" : "2px solid #e2e8f0";
    const stageLabel = PIPELINE_LABELS[stage] || { en: stage, fr: stage };
    return `<div style="display:flex;align-items:center;gap:6px;flex:1;">
      <div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1;">
        <div style="width:28px;height:28px;border-radius:50%;background:${bg};border:${border};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:${fg};line-height:1;flex-shrink:0;">${i + 1}</div>
        <span style="font-size:9px;font-weight:600;color:${isCurrent ? '#2563eb' : isPast ? '#16a34a' : '#94a3b8'};text-align:center;line-height:1.2;">${escapeHtml(label(stageLabel.en, stageLabel.fr, lang))}</span>
      </div>
      ${i < PIPELINE_ORDER.length - 1 ? `<div style="height:2px;flex:1;min-width:12px;background:${isPast ? '#16a34a' : '#e2e8f0'};"></div>` : ''}
    </div>`;
  }).join("");
}

function buildHeader(businessName: string, subtitle: string, contactLines: string[], headerColor: string, logoBase64: string | null | undefined, showLogo: boolean): string {
  const logoHtml = showLogo && logoBase64
    ? `<img src="${logoBase64}" style="height:50px;margin-bottom:8px;display:block;border-radius:4px;" />`
    : "";
  return `
    ${logoHtml}
    <h1 style="font-size:24px;font-weight:700;">${escapeHtml(businessName)}</h1>
    ${subtitle ? `<p style="font-size:12px;opacity:0.8;margin-top:4px;">${escapeHtml(subtitle)}</p>` : ""}
    ${contactLines.length > 0 ? `<p style="font-size:11px;opacity:0.75;margin-top:6px;line-height:1.6;">${contactLines.map(escapeHtml).join(" &bull; ")}</p>` : ""}
  `;
}

function buildTermsHtml(settings: ReceiptSettings, lang: string): string {
  const rawTerms = settings.termsOfService || getDefaultTerms(lang);
  const lines = rawTerms.split("\n").filter(l => l.trim());
  return `<ol style="padding-left:18px;margin:0;">${lines.map(line => `<li style="font-size:10.5px;color:#64748b;line-height:1.6;margin-bottom:8px;">${escapeHtml(line.trim())}</li>`).join("")}</ol>`;
}

function buildReceiptQrHtml(settings: ReceiptSettings, thermal = false): string {
  if (!settings.receiptQrCodeBase64) return "";
  const size = thermal ? "26mm" : "92px";
  const caption = settings.receiptQrCodeLabel
    ? `<div style="margin-top:5px;font-size:${thermal ? "9px" : "11px"};line-height:1.3;color:#475569;">${escapeHtml(settings.receiptQrCodeLabel)}</div>`
    : "";
  return `<div class="business-qr" style="margin:${thermal ? "7px" : "12px"} auto 0;text-align:center;break-inside:avoid;">
    <img src="${escapeHtml(settings.receiptQrCodeBase64)}" alt="Business QR code" style="display:block;width:${size};height:${size};object-fit:contain;margin:0 auto;background:#fff;padding:3px;border:1px solid #e2e8f0;border-radius:4px;" />
    ${caption}
  </div>`;
}

function getContactLines(settings: ReceiptSettings): string[] {
  const addressPart = [settings.address, settings.city].filter(Boolean).join(", ");
  const registrationLine = settings.companyRegistrationNumber
    ? `${label("Registration No.", "N° d'immatriculation", settings.receiptLanguage || "en")} ${settings.companyRegistrationNumber}`
    : null;
  return [addressPart, settings.country, registrationLine, settings.phone, settings.phone2, settings.email, settings.website].filter(Boolean) as string[];
}

function getReceiptContactLines(settings: ReceiptSettings, receiptNumber: number | string, lang: string): string[] {
  const receiptLine = `${label("Receipt No.", "N° Reçu", lang)} #${receiptNumber}`;
  const lines = getContactLines(settings);
  const phoneIndex = lines.findIndex((line) => line === settings.phone);
  if (phoneIndex >= 0) {
    return [...lines.slice(0, phoneIndex + 1), receiptLine, ...lines.slice(phoneIndex + 1)];
  }
  return [...lines, receiptLine];
}

function chronologicalPayments(payments: any[]): any[] {
  return [...payments].sort((a: any, b: any) => {
    const aTime = new Date(a.date || a.createdAt || 0).getTime();
    const bTime = new Date(b.date || b.createdAt || 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return Number(a.id || 0) - Number(b.id || 0);
  });
}

function buildPaymentHistoryLines(payments: any[], orderTotal: number, symbol: string, lang: string, fallbackDate?: string): string[] {
  let paidSoFar = 0;
  return chronologicalPayments(payments).map((payment: any) => {
    const amount = Number(payment.amount || 0);
    paidSoFar += amount;
    const remaining = Math.max(0, orderTotal - paidSoFar);
    const ref = paymentReference(payment.reference, lang);
    const paidLabel = label("Paid", "Payé", lang);
    const remainingLabel = label("Remaining balance", "Solde restant", lang);
    return `${formatReceiptDateTime(payment.date || fallbackDate, lang)} - ${receiptPaymentMethod(payment.method, lang)}${ref} - ${paidLabel}: ${symbol}${amount.toFixed(2)} - ${remainingLabel}: ${remaining > 0 ? `${symbol}${remaining.toFixed(2)}` : label("FULLY PAID", "ENTIÈREMENT PAYÉ", lang)}`;
  });
}

function buildPaymentHistoryHtml(payments: any[], orderTotal: number, symbol: string, lang: string, fallbackDate: string | undefined, cancelled: boolean): string {
  let paidSoFar = 0;
  return chronologicalPayments(payments).map((payment: any) => {
    const amount = Number(payment.amount || 0);
    paidSoFar += amount;
    const remaining = Math.max(0, orderTotal - paidSoFar);
    const ref = paymentReference(payment.reference, lang);
    return `<div style="padding:8px 0;border-bottom:1px solid rgba(14,165,233,0.18);font-size:12px;color:#475569;">
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <span>${formatReceiptDateTime(payment.date || fallbackDate, lang)} &bull; ${escapeHtml(receiptPaymentMethod(payment.method, lang))}${escapeHtml(ref)}</span>
        <span style="color:#16a34a;font-weight:600;white-space:nowrap;">${symbol}${amount.toFixed(2)}</span>
      </div>
      ${cancelled ? "" : `<div style="display:flex;justify-content:space-between;gap:12px;margin-top:3px;font-size:11px;font-weight:700;color:${remaining > 0 ? "#dc2626" : "#16a34a"};">
        <span>${label("Remaining balance", "Solde restant", lang)}</span>
        <span>${remaining > 0 ? `${symbol}${remaining.toFixed(2)}` : label("FULLY PAID", "ENTIÈREMENT PAYÉ", lang)}</span>
      </div>`}
    </div>`;
  }).join("");
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function receiptPrintCss(): string {
  return `
    @page { size: A4; margin: 6mm; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html.pdf-export body { background: #fff !important; padding: 0 !important; }
    html.pdf-export .receipt {
      width: 100% !important;
      max-width: 190mm !important;
      margin: 0 auto !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }
    html.pdf-export .header { padding: 14px 18px !important; }
    html.pdf-export .header img { max-height: 34px !important; }
    html.pdf-export .header h1 { font-size: 18px !important; line-height: 1.15 !important; }
    html.pdf-export .header p { font-size: 9px !important; line-height: 1.25 !important; margin-top: 3px !important; }
    html.pdf-export .order-id-inline { margin-top: 6px !important; }
    html.pdf-export .order-id-inline .label { font-size: 8px !important; letter-spacing: 0.5px !important; }
    html.pdf-export .order-id-inline .id { font-size: 20px !important; margin-top: 0 !important; }
    html.pdf-export .deposit-badge { font-size: 8px !important; padding: 2px 8px !important; margin-top: 4px !important; }
    html.pdf-export .meta { gap: 8px !important; padding: 9px 18px !important; }
    html.pdf-export .meta-item .label { font-size: 8px !important; letter-spacing: 0.4px !important; margin-bottom: 1px !important; }
    html.pdf-export .meta-item .value { font-size: 10px !important; line-height: 1.25 !important; }
    html.pdf-export .pipeline-section,
    html.pdf-export .items-section,
    html.pdf-export .checklist-section,
    html.pdf-export .summary,
    html.pdf-export .payment-section,
    html.pdf-export .section,
    html.pdf-export .terms,
    html.pdf-export .footer {
      padding: 8px 18px !important;
    }
    html.pdf-export .section[style*="padding-top:0"],
    html.pdf-export .section[style*="padding-top: 0"] {
      padding-top: 0 !important;
    }
    html.pdf-export .section-title { font-size: 9px !important; letter-spacing: 0.5px !important; margin-bottom: 5px !important; }
    html.pdf-export .items-table,
    html.pdf-export .checklist-table,
    html.pdf-export table { font-size: 9px !important; }
    html.pdf-export th,
    html.pdf-export td {
      padding: 4px 6px !important;
      line-height: 1.2 !important;
    }
    html.pdf-export .summary-box,
    html.pdf-export .payment-box {
      padding: 8px 10px !important;
      border-radius: 4px !important;
    }
    html.pdf-export .summary-row { padding: 2px 0 !important; font-size: 9px !important; line-height: 1.2 !important; }
    html.pdf-export .summary-row.total { margin-top: 4px !important; padding-top: 5px !important; font-size: 11px !important; }
    html.pdf-export .payment-amount { font-size: 18px !important; }
    html.pdf-export .terms h3 { font-size: 9px !important; margin-bottom: 5px !important; }
    html.pdf-export .terms li { font-size: 7.5px !important; line-height: 1.2 !important; margin-bottom: 3px !important; }
    html.pdf-export .footer { padding-top: 7px !important; padding-bottom: 7px !important; }
    html.pdf-export .footer p { font-size: 8px !important; line-height: 1.2 !important; }
    html.pdf-export .footer .thanks { font-size: 10px !important; margin-bottom: 2px !important; }
    @media print {
      html, body { width: 100%; background: #fff !important; }
      body { padding: 0 !important; }
      .no-print { display: none !important; }
      .receipt {
        width: 100% !important;
        max-width: 680px !important;
        margin: 0 auto !important;
        box-shadow: none !important;
        break-inside: avoid;
      }
      .header, .meta, .pipeline-section, .items-section, .checklist-section, .summary, .payment-section, .section, .terms, .footer {
        break-inside: avoid;
      }
      .items-table tr, .checklist-table tr { break-inside: avoid; }
    }
  `;
}

export function downloadReceiptHtml(html: string, filename: string): void {
  const testCapture = (globalThis as any).__captureReceiptHtml;
  if (typeof testCapture === "function") {
    testCapture(html, filename);
    return;
  }

  downloadBlob(new Blob([safeReceiptDocument(html)], { type: "text/html;charset=utf-8" }), filename);
}

function thermalMoney(amount: number, symbol: string): string {
  return formatExactMoney(String(amount), symbol.trim(), "fr-FR");
}

function thermalLine(labelText: string, value: string, strong = false): string {
  return `<div class="line${strong ? " strong" : ""}"><span>${escapeHtml(labelText)}</span><span>${escapeHtml(value)}</span></div>`;
}

function thermalDivider(): string {
  return `<div class="divider"></div>`;
}

function transportText(t: IntakeSnapshot["trips"][number], lang:string){
  return [t.kind==="pickup"?label("Pickup","Ramassage",lang):label("Delivery","Livraison",lang),
    t.day,t.mode==="zone"?t.zone:label("Manual","Tarif manuel",lang)].join(" · ");
}
function receiptItems(order:any,lang:string){
  return (order.items||[]).map((item:any)=>({...item,service:{...item.service,
    name:[item.service?.name,item.minimumApplied?label("Minimum applied","Minimum appliqué",lang):"",
      Number(item.fee)>0?"Express +"+Number(item.fee).toFixed(2):""].filter(Boolean).join(" · ")}}));
}
function receiptGarments(order:any){
  return (order.garmentItems||[]).map((g:any,i:number)=>{
    const lot=order.intake?.lots?.[i];
    const name=order.intake?.lines.find((line:any)=>line.serviceId===lot)?.name;
    return {...g,details:[name?name+" · kg":"",g.details||g.textileReserve].filter(Boolean).join(" · ")};
  });
}
function buildThermalReceiptHtml(args: {
  intake?:IntakeSnapshot;
  depositCredit?:number;
  title: string;
  orderId: number | string;
  businessName: string;
  contactLines: string[];
  customerName: string;
  customerPhone?: string;
  orderDate: string;
  receiptDate: string;
  items: any[];
  garments: any[];
  subtotal: number;
  discount: number;
  pickupCost: number;
  orderTotal: number;
  paymentsRestricted?: boolean;
  totalPaid: number;
  cancelled: boolean;
  balance: number;
  symbol: string;
  footerNote: string;
  lang: string;
  logoBase64?: string | null;
  showLogo?: boolean;
  receiptQrCodeBase64?: string | null;
  receiptQrCodeLabel?: string | null;
  paymentLine?: string;
  methodLine?: string;
  creditApplied?: number;
  creditAdded?: number;
  creditBalance?: number;
  agentName?: string;
  agentLabel?: string;
}): string {
  const itemRows = args.items.map((item: any) => {
    const service = item.service || {};
    const quantity = Number(item.quantity || 0);
    const unit = serviceUnitLabel(service.unit, args.lang);
    const price = Number(item.priceAtOrder || 0);
    const total = Number(item.lineTotal ?? quantity * price);
    return `<div class="item">
      <div class="item-name">${escapeHtml(service.name || label("Service", "Service", args.lang))}</div>
      <div class="item-meta">${escapeHtml(`${receiptQuantity(quantity, args.lang)} ${unit} x ${thermalMoney(price, args.symbol)}`)}<span>${escapeHtml(thermalMoney(total, args.symbol))}</span></div>
    </div>`;
  }).join("");

  const garmentRows = args.garments.length > 0
    ? args.garments.map((garment: any) => {
        const name = garment.itemName || garment.name || label("Item", "Article", args.lang);
        return `<div class="compact-row">${escapeHtml(`${receiptQuantity(garment.quantity ?? 1, args.lang)} x ${name}`)}${receiptGarmentColor(garment.color, 12)}${garment.details?" · "+escapeHtml(garment.details):""}</div>`;
      }).join("")
    : !args.intake && args.items.length > 0
      ? args.items.map((item: any) => {
          const service = item.service || {};
          const name = service.name || label("Service", "Service", args.lang);
          return `<div class="compact-row">${escapeHtml(`${receiptQuantity(item.quantity ?? 1, args.lang)} x ${name}`)}</div>`;
        }).join("")
    : "";
  const garmentTotal = receiptRegisteredItemTotal(args.garments, args.items);

  const paidInFull = args.balance <= 0 && args.totalPaid > 0;
  const logoHtml = args.showLogo && args.logoBase64
    ? `<img class="logo" src="${escapeHtml(args.logoBase64)}" alt="${escapeHtml(args.businessName)} logo" />`
    : "";

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(args.title)} #${args.orderId}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { font-family: "Courier New", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.25; font-weight: 700; }
    body * { font-weight: 700 !important; }
    .toolbar { padding: 10px; text-align: center; background: #f3f4f6; }
    .toolbar button { border: 1px solid #111; background: #fff; color: #111; padding: 8px 14px; font: 600 13px Arial, sans-serif; cursor: pointer; }
    .ticket { width: 80mm; max-width: 80mm; padding: 4mm 3mm 5mm; margin: 0 auto; }
    .center { text-align: center; }
    .logo { display: block; max-width: 38mm; max-height: 18mm; object-fit: contain; margin: 0 auto 3mm; }
    .business { font-size: 15px; font-weight: 800; line-height: 1.1; text-transform: uppercase; overflow-wrap: anywhere; }
    .muted { font-size: 10px; }
    .title { font-size: 12px; font-weight: 800; margin-top: 4px; text-transform: uppercase; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; height: 0; }
    .line { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .line span:first-child { max-width: 44mm; }
    .line span:last-child { text-align: right; font-weight: 600; }
    .line.strong { font-weight: 800; font-size: 12px; }
    .item { margin: 4px 0; }
    .item-name { font-weight: 700; overflow-wrap: anywhere; }
    .item-meta { display: flex; justify-content: space-between; gap: 6px; font-size: 10px; }
    .compact-row { font-size: 10px; margin: 1px 0; overflow-wrap: anywhere; }
    .paid { text-align: center; font-weight: 900; font-size: 13px; margin: 5px 0 1px; }
    .footer { text-align: center; font-size: 10px; margin-top: 6px; overflow-wrap: anywhere; }
    @media print {
      .toolbar { display: none; }
      .ticket { margin: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar"><button type="button" id="receipt-print-button">${escapeHtml(label("Print", "Imprimer", args.lang))}</button></div>
  <main class="ticket">
    <section class="center">
      ${logoHtml}
      <div class="business">${escapeHtml(args.businessName)}</div>
      ${args.contactLines.slice(0, 4).map((line) => `<div class="muted">${escapeHtml(line)}</div>`).join("")}
      <div class="title">${escapeHtml(args.title)}</div>
    </section>
    ${args.cancelled ? cancellationBanner(args.lang, true) : ""}
    ${thermalDivider()}
    ${thermalLine(label("Order No.", "N° Commande", args.lang), `#${args.orderId}`)}
    ${thermalLine(label("Customer", "Client", args.lang), args.customerName || label("N/A", "N/D", args.lang))}
    ${args.customerPhone ? thermalLine(label("Phone", "Téléphone", args.lang), args.customerPhone) : ""}
    ${thermalLine(label("Order Date", "Date de commande", args.lang), args.orderDate)}
    ${thermalLine(label("Receipt Date", "Date du reçu", args.lang), args.receiptDate)}
    ${args.agentName ? thermalLine(args.agentLabel || label("Agent", "Agent", args.lang), args.agentName) : ""}
    ${args.methodLine ? thermalLine(label("Method", "Méthode", args.lang), args.methodLine) : ""}
    ${args.paymentLine ? thermalLine(label("This Payment", "Ce paiement", args.lang), args.paymentLine, true) : ""}
    ${thermalDivider()}
    <div class="center strong">${escapeHtml(label("Services", "Services", args.lang).toUpperCase())}</div>
    ${itemRows || `<div class="compact-row center">${escapeHtml(label("No services recorded", "Aucun service enregistré", args.lang))}</div>`}
    ${garmentRows ? `${thermalDivider()}<div class="center strong">${escapeHtml(label("Garments", "Vêtements", args.lang).toUpperCase())}</div>${thermalLine(label("Total Registered Items", "Total articles enregistrés", args.lang).toUpperCase(), String(garmentTotal), true)}${garmentRows}` : ""}
    ${thermalDivider()}
    ${thermalLine(label("Subtotal", "Sous-total", args.lang).toUpperCase(), thermalMoney(args.subtotal, args.symbol))}
    ${args.discount > 0 ? thermalLine(label("Discount", "Réduction", args.lang).toUpperCase(), `-${thermalMoney(args.discount, args.symbol)}`) : ""}
    ${args.intake?.note ? thermalLine(label("Note","Observation",args.lang),args.intake.note):""}
    ${args.intake?.trips.length ? args.intake.trips.map(t=>thermalLine(transportText(t,args.lang),thermalMoney(Number(t.amount),args.symbol))).join("") : args.pickupCost > 0 ? thermalLine(label("Transport / Delivery", "Transport / Livraison", args.lang).toUpperCase(), thermalMoney(args.pickupCost, args.symbol)) : ""}
    ${thermalLine("TOTAL", thermalMoney(args.orderTotal, args.symbol), true)}
    ${!args.paymentsRestricted&&args.depositCredit?thermalLine(label("Customer credit used","Avoir client utilisé",args.lang),thermalMoney(args.depositCredit,args.symbol)):""}
    ${args.paymentsRestricted ? "" : thermalLine(label("ADVANCE PAID","ACOMPTE VERSÉ",args.lang), thermalMoney(args.totalPaid-(args.depositCredit??0), args.symbol), true)}
    ${args.cancelled || args.paymentsRestricted ? "" : thermalLine(label("BALANCE DUE","SOLDE DÛ",args.lang), thermalMoney(args.balance, args.symbol), true)}
    ${Number(args.creditApplied || 0) > 0 ? thermalLine(label("Customer credit used", "Avoir client utilisé", args.lang), `-${thermalMoney(args.creditApplied || 0, args.symbol)}`) : ""}
    ${Number(args.creditAdded || 0) > 0 ? thermalLine(label("Added to customer credit", "Ajouté à l'avoir client", args.lang), `+${thermalMoney(args.creditAdded || 0, args.symbol)}`) : ""}
    ${Number(args.creditBalance || 0) > 0 || Number(args.creditApplied || 0) > 0 || Number(args.creditAdded || 0) > 0 ? thermalLine(label("Available customer credit", "Avoir client disponible", args.lang), thermalMoney(args.creditBalance || 0, args.symbol), true) : ""}
    ${!args.cancelled && paidInFull ? `<div class="paid">${label("PAID IN FULL","SOLDÉ",args.lang)}</div>` : ""}
    ${thermalDivider()}
    <div class="footer">${escapeHtml(args.footerNote)}</div>
    ${buildReceiptQrHtml({ ...DEFAULT_SETTINGS, receiptQrCodeBase64: args.receiptQrCodeBase64, receiptQrCodeLabel: args.receiptQrCodeLabel }, true)}
  </main>
  <script>
    window.addEventListener("load", function () {
      var images = Array.prototype.slice.call(document.images || []);
      var waitForImages = images.map(function (img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function (resolve) {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        });
      });
      Promise.all(waitForImages).then(function () {
        window.setTimeout(function () { window.print(); }, 250);
      });
    });
  </script>
</body>
</html>`;
}

export type ReceiptPrintWindow = Window;

export function reserveReceiptPrintWindow(): ReceiptPrintWindow | null {
  const win = window.open("", "_blank", "width=420,height=760");
  if (!win) return null;
  win.document.open();
  win.document.write('<!doctype html><title>Preparing receipt...</title><p style="font-family:Arial,sans-serif;padding:24px">Preparing receipt...</p>');
  win.document.close();
  return win;
}

export function renderReceiptInPrintWindow(win: ReceiptPrintWindow, html: string): void {
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  const attachPrintHandler = () => {
    const printButton = win.document.getElementById("receipt-print-button");
    if (printButton) printButton.addEventListener("click", () => win.print());
  };
  if (win.document.readyState === "loading") {
    win.addEventListener("DOMContentLoaded", attachPrintHandler, { once: true });
  } else {
    attachPrintHandler();
  }
}

function openThermalReceiptPrintWindow(html: string, reservedWindow?: ReceiptPrintWindow | null): boolean {
  const win = reservedWindow || reserveReceiptPrintWindow();
  if (!win) return false;
  renderReceiptInPrintWindow(win, html);
  return true;
}

function openReceiptPrintWindow(html: string): void {
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => win.print(), 250);
}

type ReceiptAction = "download" | "print" | ReceiptFormat;

export function depositDocument(order:any,symbol:string,settings:ReceiptSettings=DEFAULT_SETTINGS) {
  const cancelled = order.status === "cancelled";
  const lang = settings.receiptLanguage || "en";
  const displayOrderId = orderDisplayId(order);
  const customer = order.customer || {};
  const items = receiptItems(order,lang);
  const garments = receiptGarments(order);
  const entryDate = formatReceiptDateTime(order.createdAt || order.entryDate || new Date(), lang);
  const pickupDate = formatReceiptDateOnly(order.pickupDate, lang);
  const registeredBy = agentFirstName(order.createdByEmployee);
  const discount = Number(order.discountAmount ?? order.discount ?? 0);
  const subtotal = orderSubtotal(items);
  const pickupCost = Number(order.pickupCost || 0);
  const orderTotal = orderTotalFromParts(subtotal, discount, pickupCost);

  const statusLabel = order.paymentStatus === "paid" ? label("PAID", "PAYÉ", lang) : order.paymentStatus === "partial" ? label("PARTIAL", "PARTIEL", lang) : label("UNPAID", "IMPAYÉ", lang);
  const statusColor = order.paymentStatus === "paid" ? "#16a34a" : order.paymentStatus === "partial" ? "#d97706" : "#dc2626";
  const statusBg = order.paymentStatus === "paid" ? "#dcfce7" : order.paymentStatus === "partial" ? "#fef3c7" : "#fee2e2";

  const itemsHtml = items.map((item: any) => {
    const svc = item.service || {};
    const qty = item.quantity;
    const unit = serviceUnitLabel(svc.unit, lang);
    const price = Number(item.priceAtOrder);
    const lineTotal = Number(item.lineTotal ?? qty * price);
    return `<tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(svc.name || label("Service", "Service", lang))}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:center;">${receiptQuantity(qty, lang)} ${unit}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${symbol}${price.toFixed(2)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${symbol}${lineTotal.toFixed(2)}</td>
    </tr>`;
  }).join("");

  const garmentHtml = garments.length > 0 ? garments.map((g: any) =>
    `<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#334155;">${receiptQuantity(g.quantity, lang)} x ${escapeHtml(g.itemName)}${receiptGarmentColor(g.color)}${g.details ? `<br><span style="font-size:10px;color:#64748b;">${escapeHtml(g.details)}</span>` : ""}</td></tr>`
  ).join("") : items.length > 0 ? items.map((item: any) => {
    const service = item.service || {};
    return `<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#334155;">${receiptQuantity(item.quantity, lang)} x ${escapeHtml(service.name || label("Service", "Service", lang))}</td></tr>`;
  }).join("") : `<tr><td style="padding:12px;text-align:center;color:#94a3b8;font-style:italic;">${label("No garment items recorded", "Aucun vêtement enregistré", lang)}</td></tr>`;
  const garmentTotal = receiptRegisteredItemTotal(garments, items);

  const pipelineHtml = buildPipelineHtml(order.status || "received", lang);

  const creditUsed = (order.payments || []).reduce((sum:number,p:any)=>sum+(p.method==="Client Credit"?Number(p.amount):0),0);
  const totalPaid = (order.payments || []).reduce((s: number, p: any) => s + Number(p.amount), 0);
  const balance = Math.max(0, orderTotal - totalPaid);
  const availableCredit = Number(customer.creditBalance || 0);
  const paymentsHtml = (order.payments || []).length
    ? buildPaymentHistoryHtml(order.payments || [], orderTotal, symbol, lang, order.entryDate, cancelled)
    : `<div style="font-size:12px;color:#94a3b8;font-style:italic;">${label("No payments recorded", "Aucun paiement enregistré", lang)}</div>`;

  const contactLines = getReceiptContactLines(settings, displayOrderId, lang);
  const tagline = settings.tagline || label("Laundry Service", "Service de Blanchisserie", lang);
  const headerHtml = buildHeader(settings.businessName, tagline, contactLines, settings.receiptHeaderColor, settings.logoBase64, settings.showLogo);
  const termsHtml = settings.showTerms ? buildTermsHtml(settings, lang) : "";
  const footerNote = settings.receiptFooterNote || label("Thank you for your trust", "Merci de votre confiance", lang);
  const generatedLabel = label("Receipt generated on", "Reçu généré le", lang);
  const depositLabel = label("Deposit Receipt", "Reçu de Dépôt", lang);
  const orderTitle = label("Order No.", "N° Commande", lang);
  const emptyValue = label("N/A", "N/D", lang);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${depositLabel} - ${orderTitle} ${orderDisplayId(order)}</title>
  <style>
    ${receiptPrintCss()}
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; line-height: 1.45; background: #f1f5f9; padding: 24px; color: #1e293b; }
    .receipt { max-width: 680px; margin: 0 auto; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08); font-weight: 700; }
    .receipt * { font-weight: 700 !important; }
    .print-btn { display: block; margin: 16px auto; padding: 10px 32px; background: #2563eb; color: #fff; border: none; border-radius: 6px; font-size: 14px; cursor: pointer; font-weight: 600; }
    .print-btn:hover { background: #1d4ed8; }
    .header { background: ${settings.receiptHeaderColor}; color: #fff; padding: 28px 32px; }
    .brand { max-width: 100%; }
    .order-id-inline { margin-top: 12px; }
    .order-id-inline .label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.7; }
    .order-id-inline .id { font-size: 28px; font-weight: 800; margin-top: 2px; }
    .deposit-badge { display: inline-block; background: #fef3c7; color: #92400e; padding: 4px 12px; border-radius: 4px; font-size: 11px; line-height: 1.4; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 8px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 20px 32px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    .meta-item .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-bottom: 3px; }
    .meta-item .value { font-size: 14px; font-weight: 600; color: #1e293b; }
    .pipeline-section { padding: 20px 32px; border-bottom: 1px solid #e2e8f0; }
    .section-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #64748b; margin-bottom: 12px; }
    .items-section { padding: 24px 32px; }
    .items-table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.45; }
    .items-table thead th { background: #f1f5f9; padding: 10px 12px; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; font-weight: 600; border-bottom: 2px solid #e2e8f0; }
    .items-table thead th:nth-child(2) { text-align: center; }
    .items-table thead th:nth-child(3) { text-align: right; }
    .items-table thead th:last-child { text-align: right; }
    .checklist-section { padding: 0 32px 24px; }
    .checklist-table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.45; }
    .summary { padding: 0 32px 24px; }
    .summary-box { background: #f8fafc; border-radius: 6px; padding: 16px 20px; margin-top: 8px; }
    .summary-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; color: #475569; }
    .summary-row.total { border-top: 2px solid #cbd5e1; margin-top: 8px; padding-top: 12px; font-size: 16px; font-weight: 700; color: #1e293b; }
    .payment-section { padding: 0 32px 24px; }
    .payment-box { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; padding: 16px 20px; }
    .terms { padding: 24px 32px; border-top: 1px solid #e2e8f0; background: #fafbfc; }
    .terms h3 { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #64748b; margin-bottom: 12px; }
    .footer { text-align: center; padding: 20px 32px; border-top: 1px solid #e2e8f0; }
    .footer p { font-size: 12px; color: #94a3b8; }
    .footer .thanks { font-size: 14px; font-weight: 600; color: ${settings.receiptHeaderColor}; margin-bottom: 4px; }
  </style>
</head>
<body>
  <button class="print-btn no-print" onclick="window.print()">${label("Print Receipt", "Imprimer le reçu", lang)}</button>
  <div class="receipt">
    <div class="header">
      <div class="brand">
        ${headerHtml}
        <div class="order-id-inline">
          <div class="label">${label("Order No.", "N° Commande", lang)}</div>
          <div class="id">#${orderDisplayId(order)}</div>
        </div>
        <div class="deposit-badge">${depositLabel}</div>
      </div>
    </div>

    ${cancelled ? cancellationBanner(lang) : ""}
    <div class="meta">
      <div class="meta-item"><div class="label">${label("Customer", "Client", lang)}</div><div class="value">${escapeHtml(customer.name || emptyValue)}</div></div>
      <div class="meta-item"><div class="label">${label("Order Date", "Date de commande", lang)}</div><div class="value">${entryDate}</div></div>
      <div class="meta-item"><div class="label">${label("Phone", "Téléphone", lang)}</div><div class="value">${escapeHtml(customer.phone || emptyValue)}</div></div>
      <div class="meta-item"><div class="label">${label("Registered by", "Enregistré par", lang)}</div><div class="value">${escapeHtml(registeredBy)}</div></div>
      ${!cancelled && settings.showPickupDate ? `<div class="meta-item"><div class="label">${order.intake?.trips.some((t:any)=>t.kind==="delivery") ? label("Delivery","Livraison prévue",lang) : label("Expected Pickup", "Retrait prévu", lang)}</div><div class="value">${pickupDate}</div></div>` : ""}
    </div>

    ${cancelled ? "" : `<div class="pipeline-section">
      <div class="section-title">${label("Order Pipeline Tracker", "Suivi du pipeline de commande", lang)}</div>
      <div style="display:flex;align-items:center;gap:0;padding:8px 0;">${pipelineHtml}</div>
    </div>`}

    <div class="items-section">
      <div class="section-title">${label("Service Summary", "Résumé des services", lang)}</div>
      <table class="items-table">
        <thead><tr><th>${label("Service Name", "Service", lang)}</th><th>${label("Qty", "Qté", lang)}</th><th>${label("Unit Cost", "Coût unitaire", lang)}</th><th>${label("Total Cost", "Coût total", lang)}</th></tr></thead>
        <tbody>${itemsHtml || `<tr><td colspan="4" style="padding:12px;text-align:center;color:#94a3b8;">${label("No services recorded", "Aucun service enregistré", lang)}</td></tr>`}</tbody>
      </table>
    </div>

    ${settings.showGarmentList && (!order.intake || garments.length) ? `
    <div class="checklist-section">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;">
        <div class="section-title" style="margin-bottom:0;">${label("Garment Checklist", "Checklist des vêtements", lang)}</div>
        <div style="font-size:12px;font-weight:700;color:#1e293b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 10px;white-space:nowrap;">
          ${label("Total Registered Items", "Total articles enregistrés", lang)}: ${garmentTotal}
        </div>
      </div>
      <p style="font-size:11px;color:#94a3b8;margin-bottom:10px;">${label("For inventory verification only.", "Pour vérification d'inventaire uniquement.", lang)}</p>
      <table class="checklist-table"><tbody>${garmentHtml}</tbody></table>
    </div>` : ""}

    <div class="summary">
      <div class="section-title">${label("Totals", "Totaux", lang)}</div>
      <div class="summary-box">
        <div class="summary-row"><span>${label("Subtotal", "Sous-total", lang)}</span><span>${symbol}${subtotal.toFixed(2)}</span></div>
        ${discount > 0 ? `<div class="summary-row"><span>${label("Discount", "Réduction", lang)}</span><span style="color:#dc2626;">-${symbol}${discount.toFixed(2)}</span></div>` : ""}
        ${order.intake?.note ? `<div class="summary-row"><span>${escapeHtml(order.intake.note)}</span></div>` : ""}
        ${order.intake?.trips.length ? order.intake.trips.map((t:IntakeSnapshot["trips"][number])=>`<div class="summary-row"><span>${escapeHtml(transportText(t,lang))}</span><span>+${symbol}${Number(t.amount).toFixed(2)}</span></div>`).join("") : pickupCost > 0 ? `<div class="summary-row"><span>${label("Transport / Delivery", "Transport / Livraison", lang)}</span><span style="color:#2563eb;">+${symbol}${pickupCost.toFixed(2)}</span></div>` : ""}
        <div class="summary-row total"><span>${label("Total Amount", "Montant total", lang)}</span><span>${symbol}${orderTotal.toFixed(2)}</span></div>
        ${creditUsed>0?`<div class="summary-row"><span>${label("Customer credit used","Avoir client utilisé",lang)}</span><span>−${symbol}${creditUsed.toFixed(2)}</span></div>`:""}
        ${totalPaid > creditUsed ? `<div class="summary-row" style="margin-top:6px;"><span>${label("Advance Payment", "Acompte versé", lang)} <span style="font-size:10px;background:#dcfce7;color:#16a34a;padding:2px 7px;border-radius:20px;font-weight:700;margin-left:4px;">${label("PAID", "PAYÉ", lang)}</span></span><span style="color:#16a34a;font-weight:600;">-${symbol}${(totalPaid-creditUsed).toFixed(2)}</span></div>` : ""}
        ${cancelled ? "" : !order.paymentsRestricted && balance > 0
          ? `<div class="summary-row" style="border-top:2px solid #fca5a5;margin-top:8px;padding-top:10px;"><span style="font-weight:700;color:#dc2626;">${label("Balance Due", "Solde dû", lang)}</span><span style="color:#dc2626;font-weight:700;font-size:15px;">${symbol}${balance.toFixed(2)}</span></div>`
          : totalPaid > 0 ? `<div class="summary-row" style="border-top:2px solid #86efac;margin-top:8px;padding-top:10px;"><span style="font-weight:700;color:#16a34a;">${label("Balance Due", "Solde dû", lang)}</span><span style="color:#16a34a;font-weight:700;">${label("FULLY PAID", "ENTIÈREMENT PAYÉ", lang)}</span></div>` : ""}
        ${availableCredit > 0 ? `<div class="summary-row" style="border-top:1px solid #a7f3d0;margin-top:8px;padding-top:10px;"><span style="font-weight:700;color:#047857;">${creditUsed?label("Available customer credit","Avoir client disponible",lang):label("Available customer credit (not applied)", "Avoir client disponible (non utilisé)", lang)}</span><span style="color:#047857;font-weight:700;">${symbol}${availableCredit.toFixed(2)}</span></div>` : ""}
      </div>
    </div>

    ${settings.showPaymentHistory && !order.paymentsRestricted ? `
    <div class="payment-section">
      <div class="section-title">${label("Payment Records", "Historique des paiements", lang)}</div>
      <div class="payment-box">
        ${paymentsHtml}
        ${cancelled ? "" : `<div style="margin-top:12px;display:flex;justify-content:flex-end;">
          <span style="display:inline-block;padding:6px 16px;border-radius:20px;font-size:12px;font-weight:700;background:${statusBg};color:${statusColor};">${statusLabel}</span>
        </div>`}
      </div>
    </div>` : ""}

    ${settings.showTerms ? `
    <div class="terms">
      <h3>${label("Terms & Conditions", "Conditions Générales", lang)}</h3>
      ${termsHtml}
    </div>` : ""}

    <div class="footer">
      <p class="thanks">${escapeHtml(footerNote)}</p>
      <p>${escapeHtml(settings.businessName)} &bull; ${generatedLabel} ${formatReceiptDateTime(new Date(), lang)}</p>
      ${buildReceiptQrHtml(settings)}
    </div>
  </div>
</body>
</html>`;

  return html;
}

export function generateDepositReceipt(order: any, symbol: string, settings: ReceiptSettings = DEFAULT_SETTINGS, action: ReceiptAction = "download") {
  const displayOrderId=orderDisplayId(order);
  const html=depositDocument(order,symbol,settings);
  if (action === "print") {
    openReceiptPrintWindow(html);
    return;
  }

  if (typeof (globalThis as any).__captureReceiptHtml === "function" && (action === "download" || action === "html")) {
    downloadReceiptHtml(html, `deposit-receipt-order-${displayOrderId}.html`); return;
  }
  return downloadReceiptDocument(html, `deposit-receipt-order-${displayOrderId}.html`, action === "download" ? "html" : action, { orderId: order.id, kind: "deposit" });
}

export function thermalDocument(order:any,symbol:string,settings:ReceiptSettings=DEFAULT_SETTINGS,width:58|80=80) {
  const lang = settings.receiptLanguage || "en";
  const displayOrderId = orderDisplayId(order);
  const customer = order.customer || {};
  const items = receiptItems(order,lang);
  const garments = receiptGarments(order);
  const entryDate = formatReceiptDateTime(order.createdAt || order.entryDate || new Date(), lang);
  const subtotal = orderSubtotal(items);
  const discount = Number(order.discountAmount ?? order.discount ?? 0);
  const pickupCost = Number(order.pickupCost || 0);
  const orderTotal = orderTotalFromParts(subtotal, discount, pickupCost);
  const totalPaid = (order.payments || []).reduce((sum: number, p: any) => sum + Number(p.amount), 0);
  const balance = Math.max(0, orderTotal - totalPaid);
  const availableCredit = Number(customer.creditBalance || 0);
  const html = buildThermalReceiptHtml({
    intake:order.intake,
    depositCredit:(order.payments??[]).reduce((n:number,p:any)=>n+(p.method==="Client Credit"?Number(p.amount):0),0),
    cancelled: order.status === "cancelled",
    title: label("Thermal Receipt", "Ticket thermique", lang),
    orderId: displayOrderId,
    businessName: settings.businessName,
    contactLines: getReceiptContactLines(settings, displayOrderId, lang),
    customerName: customer.name || "",
    customerPhone: customer.phone || "",
    orderDate: entryDate,
    receiptDate: formatReceiptDateTime(new Date(), lang),
    items,
    garments,
    subtotal,
    discount,
    pickupCost,
    orderTotal,
    paymentsRestricted: order.paymentsRestricted,
    totalPaid,
    balance,
    symbol,
    footerNote: settings.receiptFooterNote || label("Thank you", "Merci", lang),
    lang,
    logoBase64: settings.logoBase64,
    showLogo: settings.showLogo,
    receiptQrCodeBase64: settings.receiptQrCodeBase64,
    receiptQrCodeLabel: settings.receiptQrCodeLabel,
    creditBalance: availableCredit,
    agentName: agentFirstName(order.createdByEmployee),
    agentLabel: label("Agent", "Agent", lang),
  });
  return html.replace("</style>", `
    @page{size:auto;margin:0}
    main.ticket{width:${width}mm;max-width:100%;padding:${width===58?2:3}mm;font-size:${width===58?10:12}px}
    .ticket .line,.ticket .item-meta{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px;overflow-wrap:anywhere;break-inside:avoid}
    .ticket .line>*:last-child{max-width:${width===58?105:149}px}
    .item,.compact-row{break-inside:avoid}
  </style>`);
}
export function generateThermalDepositReceipt(order: any, symbol: string, settings: ReceiptSettings = DEFAULT_SETTINGS, reservedWindow?: ReceiptPrintWindow | null) {
  const html=thermalDocument(order,symbol,settings);
  return openThermalReceiptPrintWindow(html, reservedWindow);
}

export function printDepositReceipt(order: any, symbol: string, settings: ReceiptSettings = DEFAULT_SETTINGS) {
  generateThermalDepositReceipt(order, symbol, settings);
}

type ReceiptPayment = {
  amount: string;
  method: string;
  date: string;
  newStatus: string;
  orderStatus?: string;
  agentName?: string;
  creditApplied?: string;
  creditAdded?: string;
  creditBalance?: string;
  amountReceived?: string;
  changeReturned?: string;
};

export function generateThermalPaymentReceipt(
  orderId: number | string,
  customer: any,
  items: any[],
  garments: any[],
  payment: ReceiptPayment,
  allPayments: any[],
  entryDate: string,
  discount: number,
  symbol: string,
  settings: ReceiptSettings = DEFAULT_SETTINGS,
  pickupCost: number = 0,
  reservedWindow?: ReceiptPrintWindow | null
) {
  const lang = settings.receiptLanguage || "en";
  const subtotal = orderSubtotal(items);
  const orderTotal = orderTotalFromParts(subtotal, discount, pickupCost);
  const currentPaymentAmount = Number(payment.amount || 0) + Number(payment.creditApplied || 0);
  const totalPaid = allPayments.length > 0
    ? allPayments.reduce((sum: number, paid: any) => sum + Number(paid.amount), 0)
    : currentPaymentAmount;
  const balance = Math.max(0, orderTotal - totalPaid);
  const html = buildThermalReceiptHtml({
    cancelled: payment.orderStatus === "cancelled",
    title: label("Thermal Payment Receipt", "Ticket paiement thermique", lang),
    orderId,
    businessName: settings.businessName,
    contactLines: getReceiptContactLines(settings, orderId, lang),
    customerName: customer?.name || "",
    customerPhone: customer?.phone || "",
    orderDate: formatReceiptDateTime(entryDate || new Date(), lang),
    receiptDate: formatReceiptDateTime(payment.date || new Date(), lang),
    items,
    garments,
    subtotal,
    discount,
    pickupCost,
    orderTotal,
    totalPaid,
    balance,
    symbol,
    footerNote: settings.receiptFooterNote || label("Thank you", "Merci", lang),
    lang,
    logoBase64: settings.logoBase64,
    showLogo: settings.showLogo,
    receiptQrCodeBase64: settings.receiptQrCodeBase64,
    receiptQrCodeLabel: settings.receiptQrCodeLabel,
    paymentLine: thermalMoney(currentPaymentAmount, symbol),
    methodLine: receiptPaymentMethod(payment.method, lang),
    creditApplied: Number(payment.creditApplied || 0),
    creditAdded: Number(payment.creditAdded || 0),
    creditBalance: Number(payment.creditBalance || 0),
    agentName: agentFirstName(payment.agentName),
    agentLabel: label("Agent", "Agent", lang),
  });
  return openThermalReceiptPrintWindow(html, reservedWindow);
}

type RecordedPayment = Pick<PaymentWithEmployee, "id" | "orderId" | "amount" | "method" | "reference"> & {
  date: string | null;
  collectedByEmployee?: { name: string } | null;
};

export type PaymentReceiptOrder = Pick<OrderWithDetails,
  "id" | "siteId" | "status" | "orderReference" | "customer" | "items" | "garmentItems" | "discount" | "pickupCost" | "totalAmount"
> & {
  orderNumber?: number | string;
  entryDate: string | null;
  pickupDate: string | null;
  payments: RecordedPayment[];
};

export function downloadRecordedPaymentReceipt(
  order: PaymentReceiptOrder,
  paymentId: number,
  symbol: string,
  settings: ReceiptSettings,
  format: ReceiptFormat = "pdf",
) {
  const payment = order.payments.find(record => record.id === paymentId && record.orderId === order.id);
  if (!payment?.date) throw new Error("Recorded payment unavailable");

  // Payment IDs reflect recording order. A later entry can carry an earlier accounting date.
  const paymentsThroughSelection = order.payments.filter(record => record.orderId === order.id && record.id <= paymentId);
  const paid = paymentsThroughSelection.reduce((sum, record) => addDecimals(sum, record.amount), "0");
  const newStatus = compareDecimals(paid, order.totalAmount) >= 0 ? "paid" : "partial";

  return generatePaymentReceipt(
    orderDisplayId(order), order.customer, order.items, order.garmentItems,
    { amount: payment.amount, method: payment.method, date: payment.date, newStatus, orderStatus: order.status, agentName: payment.collectedByEmployee?.name },
    paymentsThroughSelection, order.entryDate || payment.date, order.pickupDate || "", Number(order.discount || 0),
    symbol, { ...settings, receiptLanguage: "fr" }, Number(order.pickupCost || 0), format, undefined,
    { paymentId, orderTotal: order.totalAmount },
  );
}

export function generatePaymentReceipt(
  orderId: number | string,
  customer: any,
  items: any[],
  garments: any[],
  payment: ReceiptPayment,
  allPayments: any[],
  entryDate: string,
  pickupDate: string,
  discount: number,
  symbol: string,
  settings: ReceiptSettings = DEFAULT_SETTINGS,
  pickupCost: number = 0,
  action: ReceiptAction = "download",
  archiveIdentity?: { orderId: number; paymentId: number },
  recordedCopy?: { paymentId: number; orderTotal: string },
) {
  const cancelled = payment.orderStatus === "cancelled";
  const lang = settings.receiptLanguage || "en";
  const displayEntryDate = dateOnlyParts(entryDate) ? formatReceiptDateOnly(entryDate, lang) : formatReceiptDateTime(entryDate, lang);
  const displayPickupDate = formatReceiptDateOnly(pickupDate, lang);
  const receivedBy = agentFirstName(payment.agentName);

  const itemsHtml = items.map((item: any) => {
    const svc = item.service || {};
    const qty = item.quantity;
    const unit = serviceUnitLabel(svc.unit, lang);
    const price = Number(item.priceAtOrder);
    const lineTotal = Number(item.lineTotal ?? qty * price);
    return `<tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(svc.name || label("Service", "Service", lang))}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:center;">${receiptQuantity(qty, lang)} ${unit}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${symbol}${price.toFixed(2)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${symbol}${lineTotal.toFixed(2)}</td>
    </tr>`;
  }).join("");

  const garmentHtml = garments.length > 0 ? garments.map((g: any) =>
    `<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#334155;">${receiptQuantity(g.quantity, lang)} x ${escapeHtml(g.itemName)}${receiptGarmentColor(g.color)}${g.details ? `<br><span style="font-size:10px;color:#64748b;">${escapeHtml(g.details)}</span>` : ""}</td></tr>`
  ).join("") : items.length > 0 ? items.map((item: any) => {
    const service = item.service || {};
    return `<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#334155;">${receiptQuantity(item.quantity, lang)} x ${escapeHtml(service.name || label("Service", "Service", lang))}</td></tr>`;
  }).join("") : `<tr><td style="padding:12px;text-align:center;color:#94a3b8;font-style:italic;">${label("No garment items recorded", "Aucun vêtement enregistré", lang)}</td></tr>`;
  const garmentTotal = receiptRegisteredItemTotal(garments, items);

  const subtotalAmount = orderSubtotal(items);
  const orderTotal = recordedCopy ? Number(recordedCopy.orderTotal) : orderTotalFromParts(subtotalAmount, discount, pickupCost);
  const currentPaymentAmount = Number(payment.amount || 0) + Number(payment.creditApplied || 0);
  const totalPaid = allPayments.length > 0
    ? allPayments.reduce((sum: number, p: any) => sum + Number(p.amount), 0)
    : currentPaymentAmount;
  const previousPaid = Math.max(0, totalPaid - currentPaymentAmount);
  const remaining = Math.max(0, orderTotal - totalPaid);
  const statusLabel = payment.newStatus === "paid" ? label("PAID", "PAYÉ", lang) : payment.newStatus === "partial" ? label("PARTIAL", "PARTIEL", lang) : label("UNPAID", "IMPAYÉ", lang);
  const statusColor = payment.newStatus === "paid" ? "#16a34a" : payment.newStatus === "partial" ? "#d97706" : "#dc2626";
  const statusBg = payment.newStatus === "paid" ? "#dcfce7" : payment.newStatus === "partial" ? "#fef3c7" : "#fee2e2";

  const paymentsHistoryHtml = settings.showPaymentHistory && allPayments.length > 0
    ? buildPaymentHistoryHtml(allPayments, orderTotal, symbol, lang, payment.date, cancelled)
    : "";

  const contactLines = getReceiptContactLines(settings, orderId, lang);
  const tagline = settings.tagline || label("Laundry Service", "Service de Blanchisserie", lang);
  const headerHtml = buildHeader(settings.businessName, tagline, contactLines, settings.receiptHeaderColor, settings.logoBase64, settings.showLogo);
  const termsHtml = settings.showTerms ? buildTermsHtml(settings, lang) : "";
  const footerNote = settings.receiptFooterNote || label("Thank you for your trust", "Merci de votre confiance", lang);
  const receiptTitle = recordedCopy ? "Copie du reçu de paiement" : label("Payment Receipt", "Reçu de Paiement", lang);
  const generatedLabel = label("Receipt generated on", "Reçu généré le", lang);
  const orderTitle = label("Order No.", "N° Commande", lang);
  const emptyValue = label("N/A", "N/D", lang);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${receiptTitle} - ${orderTitle} ${orderId}</title>
  <style>
    ${receiptPrintCss()}
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; line-height: 1.45; background: #f1f5f9; padding: 24px; color: #1e293b; }
    .receipt { max-width: 680px; margin: 0 auto; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08); font-weight: 700; }
    .receipt * { font-weight: 700 !important; }
    .print-btn { display: block; margin: 16px auto; padding: 10px 32px; background: #2563eb; color: #fff; border: none; border-radius: 6px; font-size: 14px; cursor: pointer; font-weight: 600; }
    .header { background: ${settings.receiptHeaderColor}; color: #fff; padding: 28px 32px; }
    .brand { max-width: 100%; }
    .order-id-inline { margin-top: 12px; }
    .order-id-inline .label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.7; }
    .order-id-inline .id { font-size: 28px; font-weight: 800; margin-top: 2px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 20px 32px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    .meta-item .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-bottom: 3px; }
    .meta-item .value { font-size: 14px; font-weight: 600; color: #1e293b; }
    .section { padding: 24px 32px; }
    .section-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #64748b; margin-bottom: 12px; }
    .items-table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.45; }
    .items-table thead th { background: #f1f5f9; padding: 10px 12px; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; font-weight: 600; border-bottom: 2px solid #e2e8f0; }
    .items-table thead th:nth-child(2) { text-align: center; }
    .items-table thead th:nth-child(3) { text-align: right; }
    .items-table thead th:last-child { text-align: right; }
    .summary-box { background: #f8fafc; border-radius: 6px; padding: 16px 20px; }
    .summary-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; color: #475569; }
    .summary-row.total { border-top: 2px solid #cbd5e1; margin-top: 8px; padding-top: 12px; font-size: 16px; font-weight: 700; color: #1e293b; }
    .payment-box { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; padding: 16px 20px; }
    .payment-amount { font-size: 24px; font-weight: 800; color: #16a34a; }
    .terms { padding: 24px 32px; border-top: 1px solid #e2e8f0; background: #fafbfc; }
    .terms h3 { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #64748b; margin-bottom: 12px; }
    .footer { text-align: center; padding: 20px 32px; border-top: 1px solid #e2e8f0; }
    .footer p { font-size: 12px; color: #94a3b8; }
    .footer .thanks { font-size: 14px; font-weight: 600; color: ${settings.receiptHeaderColor}; margin-bottom: 4px; }
  </style>
</head>
<body>
  <button class="print-btn no-print" onclick="window.print()">${label("Print Receipt", "Imprimer le reçu", lang)}</button>
  <div class="receipt">
    <div class="header">
      <div class="brand">
        ${headerHtml}
        <div class="order-id-inline">
          <div class="label">${label("Order No.", "N° Commande", lang)}</div>
          <div class="id">#${orderId}</div>
        </div>
        ${recordedCopy ? `<p style="margin-top:8px;font-size:13px;">${receiptTitle} · Paiement n° ${recordedCopy.paymentId}</p>` : ""}
      </div>
    </div>

    ${cancelled ? cancellationBanner(lang) : ""}
    <div class="meta">
      <div class="meta-item"><div class="label">${label("Customer", "Client", lang)}</div><div class="value">${escapeHtml(customer.name || emptyValue)}</div></div>
      <div class="meta-item"><div class="label">${label("Order Date", "Date de commande", lang)}</div><div class="value">${displayEntryDate}</div></div>
      <div class="meta-item"><div class="label">${label("Receipt Date", "Date du reçu", lang)}</div><div class="value">${formatReceiptDateTime(payment.date, lang)}</div></div>
      <div class="meta-item"><div class="label">${label("Payment received by", "Paiement reçu par", lang)}</div><div class="value">${escapeHtml(receivedBy)}</div></div>
      ${!cancelled && settings.showPickupDate ? `<div class="meta-item"><div class="label">${label("Expected Pickup", "Retrait prévu", lang)}</div><div class="value">${displayPickupDate}</div></div>` : ""}
    </div>

    <div class="section">
      <div class="section-title">${label("This Payment", "Ce paiement", lang)}</div>
      <div class="payment-box">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:12px;color:#64748b;margin-bottom:4px;">${label("Method", "Méthode", lang)}: ${escapeHtml(receiptPaymentMethod(payment.method, lang))}</div>
            <div class="payment-amount">${symbol}${Number(payment.amount).toFixed(2)}</div>
          </div>
          ${cancelled ? "" : `<span style="display:inline-block;padding:6px 16px;border-radius:20px;font-size:12px;font-weight:700;background:${statusBg};color:${statusColor};">${statusLabel}</span>`}
        </div>
      </div>
    </div>

    <div class="section" style="padding-top:0;">
      <div class="section-title">${label("Service Summary", "Résumé des services", lang)}</div>
      <table class="items-table">
        <thead><tr><th>${label("Service", "Service", lang)}</th><th>${label("Qty", "Qté", lang)}</th><th>${label("Unit Cost", "Coût unitaire", lang)}</th><th>${label("Total Cost", "Coût total", lang)}</th></tr></thead>
        <tbody>${itemsHtml || `<tr><td colspan="4" style="padding:12px;text-align:center;color:#94a3b8;">${label("No services recorded", "Aucun service enregistré", lang)}</td></tr>`}</tbody>
      </table>
      <div class="summary-box" style="margin-top:12px;">
        <div class="summary-row"><span>${label("Subtotal", "Sous-total", lang)}</span><span>${symbol}${subtotalAmount.toFixed(2)}</span></div>
        ${discount > 0 ? `<div class="summary-row"><span>${label("Discount", "Réduction", lang)}</span><span style="color:#dc2626;">-${symbol}${discount.toFixed(2)}</span></div>` : ""}
        ${pickupCost > 0 ? `<div class="summary-row"><span>${label("Transport / Delivery", "Transport / Livraison", lang)}</span><span style="color:#2563eb;">+${symbol}${pickupCost.toFixed(2)}</span></div>` : ""}
        <div class="summary-row total"><span>${label("Order Total", "Total commande", lang)}</span><span>${symbol}${orderTotal.toFixed(2)}</span></div>
        ${previousPaid > 0 ? `<div class="summary-row" style="margin-top:4px;"><span style="color:#64748b;">${label("Previously Paid", "Déjà payé", lang)}</span><span style="color:#16a34a;">-${symbol}${previousPaid.toFixed(2)}</span></div>` : ""}
        <div class="summary-row" style="margin-top:4px;"><span style="color:#64748b;">${label("This Payment", "Ce paiement", lang)}</span><span style="color:#16a34a;">-${symbol}${currentPaymentAmount.toFixed(2)}</span></div>
        ${Number(payment.amountReceived || 0) > Number(payment.amount || 0) ? `<div class="summary-row"><span>${label("Amount received", "Montant reçu", lang)}</span><span>${symbol}${Number(payment.amountReceived).toFixed(2)}</span></div>` : ""}
        ${Number(payment.changeReturned || 0) > 0 ? `<div class="summary-row"><span>${label("Change returned", "Monnaie rendue", lang)}</span><span>${symbol}${Number(payment.changeReturned).toFixed(2)}</span></div>` : ""}
        ${Number(payment.creditApplied || 0) > 0 ? `<div class="summary-row"><span>${label("Customer credit used", "Avoir client utilisé", lang)}</span><span>-${symbol}${Number(payment.creditApplied).toFixed(2)}</span></div>` : ""}
        ${Number(payment.creditAdded || 0) > 0 ? `<div class="summary-row"><span>${label("Added to customer credit", "Ajouté à l'avoir client", lang)}</span><span>+${symbol}${Number(payment.creditAdded).toFixed(2)}</span></div>` : ""}
        ${Number(payment.creditBalance || 0) > 0 || Number(payment.creditApplied || 0) > 0 || Number(payment.creditAdded || 0) > 0 ? `<div class="summary-row"><span>${label("Available customer credit", "Avoir client disponible", lang)}</span><span>${symbol}${Number(payment.creditBalance || 0).toFixed(2)}</span></div>` : ""}
        ${cancelled ? "" : remaining > 0 ? `<div class="summary-row" style="border-top:1px solid #fca5a5;margin-top:6px;padding-top:8px;"><span style="font-weight:700;color:#dc2626;">${label("Balance Due", "Solde dû", lang)}</span><span style="color:#dc2626;font-weight:700;">${symbol}${remaining.toFixed(2)}</span></div>` : `<div class="summary-row" style="border-top:1px solid #86efac;margin-top:6px;padding-top:8px;"><span style="font-weight:700;color:#16a34a;">${label("Balance Due", "Solde dû", lang)}</span><span style="color:#16a34a;font-weight:700;">${label("FULLY PAID", "ENTIÈREMENT PAYÉ", lang)}</span></div>`}
      </div>
    </div>

    ${settings.showGarmentList ? `
    <div class="section" style="padding-top:0;">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px;">
        <div class="section-title" style="margin-bottom:0;">${label("Garment Checklist", "Checklist des vêtements", lang)}</div>
        <div style="font-size:12px;font-weight:700;color:#1e293b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 10px;white-space:nowrap;">
          ${label("Total Registered Items", "Total articles enregistrés", lang)}: ${garmentTotal}
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;"><tbody>${garmentHtml}</tbody></table>
    </div>` : ""}

    ${paymentsHistoryHtml ? `
    <div class="section" style="padding-top:0;">
      <div class="section-title">${label("Payment History", "Historique des paiements", lang)}</div>
      <div class="payment-box">${paymentsHistoryHtml}</div>
    </div>` : ""}

    ${settings.showTerms ? `
    <div class="terms">
      <h3>${label("Terms & Conditions", "Conditions Générales", lang)}</h3>
      ${termsHtml}
    </div>` : ""}

    <div class="footer">
      <p class="thanks">${escapeHtml(footerNote)}</p>
      <p>${escapeHtml(settings.businessName)} &bull; ${generatedLabel} ${formatReceiptDateTime(new Date(), lang)}</p>
      ${buildReceiptQrHtml(settings)}
    </div>
  </div>
</body>
</html>`;

  if (action === "print") {
    openReceiptPrintWindow(html);
    return;
  }

  if (recordedCopy) {
    // A French copy uses the recorded payment without replacing the archived original.
    const filename = `recu-paiement-${orderId}-${recordedCopy.paymentId}-fr.html`;
    if (typeof (globalThis as any).__captureReceiptHtml === "function" && (action === "download" || action === "html")) {
      downloadReceiptHtml(html, filename);
      return;
    }
    return downloadReceiptDocument(html, filename, action === "download" ? "html" : action);
  }

  if (typeof (globalThis as any).__captureReceiptHtml === "function" && (action === "download" || action === "html")) {
    downloadReceiptHtml(html, `payment-receipt-order-${orderId}.html`); return;
  }
  return downloadReceiptDocument(html, `payment-receipt-order-${orderId}.html`, action === "download" ? "html" : action, archiveIdentity ? { ...archiveIdentity, kind: "payment" } : undefined);
}

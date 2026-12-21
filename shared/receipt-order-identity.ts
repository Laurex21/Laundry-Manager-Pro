import { orderIdentity, type OrderIdentifierSource } from "./order-identifiers";

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Inline styles survive HTML downloads, PDF/PNG rasterisation and thermal printing.
export function receiptOrderIdentity(source: OrderIdentifierSource, language: string, thermal = false) {
  const { primary, reference } = orderIdentity(source, language);
  const label = language.startsWith("fr") ? "Commande" : language.startsWith("pt") ? "Pedido" : "Order";
  return `<div class="order-id-inline" style="text-align:center;break-inside:avoid;line-height:1.25;overflow-wrap:anywhere">
    <div class="label" style="font-size:${thermal ? 10 : 11}px">${label}</div>
    <div class="id" style="font-size:${thermal ? 18 : 24}px;font-weight:800">${escapeText(primary)}</div>
    ${reference ? `<div class="order-reference" style="font:normal ${thermal ? 11 : 13}px monospace;margin-top:2px">${escapeText(reference)}</div>` : ""}
  </div>`;
}

// Only a confirmed order cancellation affects the receipt. The payment
// itself remains part of the history and may or may not have been refunded.
export const cancellationMarker = 'class="order-cancellation"';

const messages = {
  fr: ["COMMANDE ANNULÉE", "Aucun montant à régler pour cette commande."],
  en: ["ORDER CANCELLED", "No payment is due for this order."],
  pt: ["PEDIDO CANCELADO", "Não há nenhum valor a pagar por este pedido."],
};

export function cancellationBanner(language: string, thermal = false): string {
  const translations = language === "all" ? [messages.fr, messages.en, messages.pt]
    : language === "both" ? [messages.fr, messages.en]
    : [language.startsWith("fr") ? messages.fr : language.startsWith("pt") ? messages.pt : messages.en];
  const style = thermal
    ? "border:2px solid #000;color:#000;padding:5px 2px;margin:5px 0;font-size:10px"
    : "border-block:2px solid #b45309;background:#fffbeb;color:#78350f;padding:14px;font-size:14px";
  return `<div ${cancellationMarker} style="${style};text-align:center;line-height:1.4;break-inside:avoid">
    <strong style="display:block;font-size:${thermal ? 13 : 19}px">${translations.map(([title]) => title).join(" / ")}</strong>
    ${translations.map(([, note]) => note).join("<br>")}
  </div>`;
}

import { orderWhatsAppPhone, type WhatsAppAction } from "@shared/order-whatsapp";

export function phoneProblem(phone:unknown,language:string) {
  if (orderWhatsAppPhone(phone)) return "";
  const missing = !String(phone ?? "").trim();
  if (language.startsWith("fr")) return missing ? "Aucun numéro dans la fiche client." : "Numéro invalide. Vérifiez la fiche client et l’indicatif du pays.";
  if (language.startsWith("pt")) return missing ? "Cliente sem telefone." : "Número inválido. Verifique a ficha do cliente e o indicativo.";
  return missing ? "No phone number on the customer record." : "Invalid number. Check the customer record and country code.";
}

export async function authorizeWhatsApp(order:{id:number; customerId?:number; customer?:{id?:number;phone?:string}; status:string},
  action:WhatsAppAction) {
  const phone = orderWhatsAppPhone(order.customer?.phone);
  if (!phone) return false;
  const response = await fetch("/api/orders/"+order.id+"/whatsapp",{
    method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action}),
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.phone === phone && result.status === order.status && result.customerId === (order.customerId ?? order.customer?.id);
}

// The status-only template accepts no invoice, payment or balance fields.
export function statusMessage(language:string, name:string, business:string, identity:string, stage:string) {
  const first = name?.trim().split(/\s+/)[0] || "";
  const hello = language.startsWith("fr") ? "Bonjour" : language.startsWith("pt") ? "Olá" : "Hello";
  const order = language.startsWith("fr") ? "Votre commande" : language.startsWith("pt") ? "O seu pedido" : "Your order";
  return [hello+(first?" "+first:"")+",", order+" "+business+" · "+identity, stage].join("\n");
}

export function contactError(language:string) {
  return language.startsWith("fr") ? "Ouverture de WhatsApp impossible. Actualisez la commande et vérifiez vos accès et le numéro du client."
    : language.startsWith("pt") ? "Atualize o pedido e verifique o acesso e o número do cliente."
    : "Refresh the order and check your permissions and the customer’s number.";
}

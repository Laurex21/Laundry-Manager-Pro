import { orderActions, permits, type TeamProfile } from "@shared/team-access";
import { addDecimals, compareDecimals, multiplyDecimal } from "@shared/exact-decimal";

export function orderRights(order: {
  siteId?: number|null; status: string; paymentStatus: string; paymentsRestricted?: boolean;
}, access: {
  currentSiteId?: number|null; historical: boolean; role: string; manager: boolean;
  profile?:TeamProfile|null; suspended?:boolean; orders: boolean; viewPayments: boolean; payments: boolean; quality: boolean;
}) {
  const custom = access.role === "custom";
  const actions = orderActions(access.profile);
  const active = !["cancelled", "canceled", "cancellation_requested"].includes(order.status);
  const writable = access.orders && !access.historical;
  const process = writable && active && order.status !== "delivered";
  const finance = access.viewPayments && !order.paymentsRestricted;
  return {
    process, finance, active,
    deliver: process && order.status === "ready",
    charge: active && finance && access.payments && !access.historical && order.paymentStatus !== "paid"
      && order.siteId != null && (access.currentSiteId == null || access.currentSiteId === order.siteId),
    correct: writable && active && access.manager,
    request: custom ? actions.requestCancellation && active && order.status !== "delivered" && !access.historical && !access.suspended : process,
    contact: active && !access.historical && !access.suspended && (!custom || (actions.contactCustomer && permits(access.profile,"orders"))),
    sendInvoice: active && finance && !access.historical && !access.suspended && (!custom || actions.sendInvoice),
    review: !custom && writable && access.manager && order.status === "cancellation_requested",
    returns: order.status === "delivered" && access.quality,
    // Custom profiles have no write route for the individual garment endpoints.
    check: process && !custom,
  };
}

export function outstanding(order: {
  totalAmount: string|number; paidToDate?: string; paymentStatus: string; status: string;
  payments?: { amount: string }[]; paymentsRestricted?: boolean;
}) {
  if (order.paymentsRestricted || ["cancelled","canceled","cancellation_requested"].includes(order.status)) return null;
  const paid = order.paidToDate ?? (order.payments ? addDecimals(...order.payments.map(p=>p.amount)) : undefined);
  if (paid == null) return order.paymentStatus === "paid" ? "0" : order.paymentStatus === "unpaid" ? String(order.totalAmount) : null;
  return compareDecimals(order.totalAmount, paid) <= 0 ? "0" : addDecimals(order.totalAmount, multiplyDecimal(paid, -1));
}

export function quantities(order: {
  intake?: { lines?: {unit:string; quantity:string|number}[] }|null;
  serviceQuantities?: { kg: string; pieces: string };
}) {
  const lines = order.intake?.lines;
  const kg = lines?.length ? addDecimals(...lines.filter(l=>l.unit==="kg").map(l=>l.quantity)) : order.serviceQuantities?.kg ?? "0";
  const pieces = lines?.length ? addDecimals(...lines.filter(l=>l.unit!=="kg").map(l=>l.quantity)) : order.serviceQuantities?.pieces ?? "0";
  return {kg,pieces,kind:Number(kg)>0 ? Number(pieces)>0 ? "mixed" : "kg" : Number(pieces)>0 ? "piece" : ""};
}

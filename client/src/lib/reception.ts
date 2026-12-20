function fold(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function isReceptionRole(role: string, title?: string) {
  if (role === "operator") return true;
  return role === "custom" &&
    /\b(reception(niste|ist)?|recep[cç]ao|recepcionista|accueil|front desk)\b/.test(fold(title ?? ""));
}

export type DirectoryEntry = { id: number; name: string; phone?: string | null };
export type OrderEntry = {
  id: number;
  siteId: number;
  status: string;
  customer: DirectoryEntry | null;
  orderReference?: string | null;
  orderNumber?: string | number;
  legacyOrderNumber?: number;
};

export function receptionMatches(text: string, orders: OrderEntry[], customers: DirectoryEntry[], phone: boolean) {
  const q = fold(text).replace(/^#/, "");
  const digits = /^[+()\d .-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const reference = q.replace(/[\s-]/g, "");
  const person = (c?: DirectoryEntry | null) => !!c && (
    fold(c.name).includes(q) || (phone && digits.length >= 3 && !!c.phone?.replace(/\D/g, "").includes(digits))
  );
  const matches = orders.flatMap(order => {
    const refs = [order.orderReference, order.orderNumber, order.legacyOrderNumber]
      .filter(v => v != null).map(v => fold(String(v)).replace(/[\s-]/g, ""));
    if (reference && refs.includes(reference)) return [{ order, rank: 0 }];
    if (!person(order.customer) && !(reference && refs.some(v => v.includes(reference)))) return [];
    return [{ order, rank: order.status === "ready" ? 1 : 2 }];
  }).sort((a,b) => a.rank - b.rank);
  return { orders: matches.map(m => m.order), customers: customers.filter(person) };
}

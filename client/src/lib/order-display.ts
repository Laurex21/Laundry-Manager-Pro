import { orderIdentity, type OrderIdentifierSource } from "@shared/order-identifiers";
export type OrderDisplaySource = OrderIdentifierSource;

// Keep the permanent identifier for downloads and integrations.
export function orderDisplayId(orderOrId: OrderDisplaySource): number | string {
  if (orderOrId == null) return "";
  if (typeof orderOrId === "number" || typeof orderOrId === "string") return orderOrId;
  return orderOrId.orderReference ?? orderOrId.orderNumber ?? orderOrId.id ?? "";
}

// Single-line equivalent for text-only controls, search and assistive technology.
export function orderDisplayLabel(order: OrderDisplaySource, language = "fr"): string {
  const { primary, reference } = orderIdentity(order, language);
  return reference ? primary + " · " + reference : primary;
}

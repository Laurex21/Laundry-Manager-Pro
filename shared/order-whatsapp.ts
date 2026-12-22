import { invitationPhone } from "./team-invitation";

export type WhatsAppAction = "contactCustomer" | "sendInvoice";

// Reuse the app's international and Cameroon rules. A truncated local number
// must not be mistaken for an international number without a country code.
export function orderWhatsAppPhone(value:unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.replace(/[\s.()-]/g,"");
  const digits = compact.replace(/^\+|^00/, "");
  // An explicit Cameroon prefix must include the complete national number.
  if (/^(?:\+|00)237/.test(compact) && !/^237[26]\d{8}$/.test(digits)) return null;
  if (/^[26]\d{7}$/.test(compact) || /^(\d)\1+$/.test(digits.replace(/^237(?=\d{9}$)/,""))) return null;
  const phone = invitationPhone(value);
  if (!phone || /^(\d)\1+$/.test(phone)) return null;
  return phone;
}

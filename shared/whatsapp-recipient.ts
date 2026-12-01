export function whatsappRecipient(value: string | null | undefined): string {
  const compact = (value ?? '').replace(/[\s().-]/g, '').replace(/^00/, '+');
  // Never guess a country code or accept a list/URL/extension as a destination.
  if (!/^\+[1-9]\d{7,14}$/.test(compact)) throw Error('CONTACT_RECIPIENT_INVALID');
  return compact;
}

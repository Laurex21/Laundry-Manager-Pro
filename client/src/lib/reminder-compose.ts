import { z } from 'zod';
import type { ContactDetail } from '@shared/platform-contact';
import { whatsappRecipient } from '@shared/whatsapp-recipient';

export function reminderComposeUrl(detail: ContactDetail, version: number, approvalId: string, consent: boolean) {
  const message = detail.tracking.message;
  if (detail.tracking.version !== version || detail.approvalBlocked || detail.messageStale ||
      !message?.expiryReminder || !detail.account.subscription.reminderKind || message.status !== 'approved' ||
      !approvalId || message.approvalId !== approvalId || message.deliveryId || message.whatsappTemplate)
    throw Error('CONTACT_CONTEXT_CHANGED');
  if (detail.deliveries.some(d => d.status === 'dispatching' || d.status === 'unknown'))
    throw Error('CONTACT_DELIVERY_UNRESOLVED');
  const body = encodeURIComponent(message.text);
  if (message.channel === 'whatsapp' && consent)
    return 'https://wa.me/' + whatsappRecipient(detail.account.owner.phone).slice(1) + '?text=' + body;
  if (message.channel !== 'email') throw Error('CONTACT_APPROVAL_REQUIRED');
  const email = detail.account.owner.email?.trim();
  if (!email || !z.email().safeParse(email).success) throw Error('CONTACT_EMAIL_INVALID');
  const [local, domain] = email.split('@');
  const subject = message.language === 'fr' ? 'XpressPro – rappel d’échéance' : 'XpressPro – subscription reminder';
  return 'mailto:' + encodeURIComponent(local) + '@' + domain + '?subject=' + encodeURIComponent(subject) + '&body=' + body;
}

import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from './i18n';
import { ContactEditor } from '../components/platform-contacts';
import type { ContactDetail } from '../../../shared/platform-contact';
Object.assign(globalThis, { React });
globalThis.fetch = async () => { throw Error('NETWORK_FORBIDDEN'); };
const sample: ContactDetail = {
  account: { id: 201, name: 'Fictitious pressing', createdAt: '2026-11-12T12:00:00Z', ageDays: 5,
    owner: { name: 'Owner <script>bad()</script>', email: 'owner@example.invalid', phone: null },
    activity: { orders: 0, orders7: 0, activeDays7: 0, firstOrderAt: null, lastOrderAt: null, daysSinceLastOrder: null },
    subscription: { planName: 'Business', status: 'trial', endDate: '2026-12-12T12:00:00Z', source: 'saas', paidAccess: false, hasCommercialPayment: false, lastPaymentAt: null },
    followUp: { status: 'support', reason: 'no_orders' } },
  tracking: { version: 1, reviewRevision: 0, status: 'open', nextAction: 'Synthetic call', nextActionDate: '2026-11-19', lastContactAt: null, lastContactOutcome: null,
    message: { text: 'Hello <script>bad()</script>, may we help you?', channel: 'email', language: 'en', reason: 'no_orders', status: 'draft', contextFingerprint: 'a'.repeat(64), approvedAt: null, approvedBy: null } },
  contextFingerprint: 'a'.repeat(64), messageStale: false, approvalBlocked: false, due: false,
  suggestion: { fr: 'Bonjour, comment pouvons-nous vous aider ?', en: 'Hello, how can we help?' },
  deliveries: [],
  history: { items: [], total: 0, offset: 0, limit: 20 },
};
const markup = (detail: ContactDetail, tab = 'message') => renderToStaticMarkup(<ContactEditor detail={detail} tab={tab} save={() => {}} pending={false} historyPage={() => {}} />);
for (const language of ['fr', 'en']) {
  await i18n.changeLanguage(language);
  const html = markup(sample);
  assert.doesNotMatch(html, /<script>bad/); assert.match(html, /&lt;script&gt;/);
  assert.ok(html.includes(language === 'fr' ? 'Valider le message' : 'Approve message'));
  assert.doesNotMatch(html, /href="(?:https:\/\/wa.me|mailto:)/, 'No implicit transmission');
  const approved = structuredClone(sample); approved.tracking.message!.status = 'approved'; approved.tracking.message!.approvedBy = 'Synthetic Admin';
  const approvedHtml = markup(approved); assert.ok(approvedHtml.includes(language === 'fr' ? 'Copier le message validé' : 'Copy approved message'));
  const stale = { ...approved, messageStale: true, contextFingerprint: 'b'.repeat(64) };
  const staleHtml = markup(stale);
  assert.match(staleHtml, /<button[^>]*disabled=""[^>]*>(?:Copier le message validé|Copy approved message)<\/button>/);
  const suppressed = markup({ ...sample, approvalBlocked: true, tracking: { ...sample.tracking, status: 'do_not_contact' } });
  assert.match(suppressed, /<button[^>]*disabled=""[^>]*>(?:Valider le message|Approve message)<\/button>/);
  const contact = markup(sample, 'contact'); assert.match(contact, /datetime-local/); assert.match(contact, /Douala/);
  assert.ok(contact.includes(language === 'fr' ? 'Ne plus contacter' : 'Do not contact'));
  const whatsapp = structuredClone(approved);
  whatsapp.tracking.message!.channel = 'whatsapp';
  whatsapp.tracking.message!.approvalId = '9fe4bdf3-ec5f-411d-8b15-658a007ad8f7';
  const unavailable = renderToStaticMarkup(<ContactEditor detail={whatsapp} tab="message" catalog={{ configured: false, enabled: false, senders: [], templates: [] }} save={() => {}} pending={false} historyPage={() => {}} />);
  assert.ok(unavailable.includes(language === 'fr' ? 'à connecter' : 'connect your account'));
  assert.match(unavailable, /<button[^>]*disabled=""[^>]*>(?:Envoyer le WhatsApp validé|Send approved WhatsApp)<\/button>/);
  const senders = [{ id: '111', accountId: '222', phoneNumber: '+237600000001', name: 'Synthetic first sender' }, { id: '444', accountId: '222', phoneNumber: '+237600000002', name: 'Synthetic <script>second</script>' }];
  whatsapp.tracking.message!.whatsappTemplate = { id: '333', name: 'synthetic_support', language: 'fr', body: 'Bonjour {{1}}', footer: '', parameters: ['Amina'] };
  const catalog = { configured: true, enabled: true, senders, templates: [whatsapp.tracking.message!.whatsappTemplate] };
  const missingSender = renderToStaticMarkup(<ContactEditor detail={whatsapp} tab="message" catalog={catalog} save={() => {}} pending={false} historyPage={() => {}} send={() => {}} />);
  assert.ok(missingSender.includes(language === 'fr' ? 'Choisis un numéro expéditeur' : 'Choose a sender number'));
  assert.match(missingSender, /<button[^>]*disabled=""[^>]*>(?:Envoyer le WhatsApp validé|Send approved WhatsApp)<\/button>/);
  whatsapp.tracking.message!.whatsappSender = senders[1];
  const multipleSenders = renderToStaticMarkup(<ContactEditor detail={whatsapp} tab="message" catalog={catalog} save={() => {}} pending={false} historyPage={() => {}} send={() => {}} />);
  assert.match(multipleSenders, /<option value="444" selected="">/);
  assert.ok(multipleSenders.includes('+237600000001') && multipleSenders.includes('+237600000002'));
  assert.doesNotMatch(multipleSenders, /<script>/);
  assert.ok(multipleSenders.includes(language === 'fr' ? 'Expéditeur validé' : 'Approved sender'));
  whatsapp.deliveries = [{ id: 'synthetic', approvalId: 'synthetic', recipient: '+237600000000', text: 'Synthetic <script>bad()</script>', actorName: 'Synthetic Admin', status: 'unknown', providerId: null, errorCode: 'PROVIDER_RESULT_UNKNOWN', createdAt: '2026-11-18T12:00:00Z', updatedAt: '2026-11-18T12:00:00Z' }];
  const uncertain = markup(whatsapp, 'history');
  assert.ok(uncertain.includes(language === 'fr' ? 'Résultat incertain' : 'Unknown result'));
  assert.doesNotMatch(uncertain, /<script>bad/);
}
console.log('PASS platform contact UI: FR/EN, manual approval distinction, escaped identities and messages, suppressed/stale actions disabled, contact outcomes and Douala scheduling.');

const { reminderComposeUrl } = await import('./reminder-compose');
const { subscriptionReminder } = await import('@shared/subscription-reminder');
const { businessLaunchTrial } = await import('@shared/saas-business-launch');
const { SaasNotice } = await import('../components/saas-notice');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { Router } = await import('wouter');
const day = 86_400_000;
const now = new Date();
const base = businessLaunchTrial(now, now, [], []);
const endsAt = new Date(+now + 7 * day).toISOString();
const state = { ...base, phase: 'active' as const, plan: 'pro' as const, paidBaseXaf: 10999, cycleEnd: endsAt };
assert.equal(subscriptionReminder(state, new Date(+now - 1)), null);
assert.equal(subscriptionReminder(state, now)?.kind, 'renewal_due');
assert.equal(subscriptionReminder(state, new Date(Date.parse(endsAt) - 1))?.kind, 'renewal_due');
assert.equal(subscriptionReminder(state, new Date(endsAt)), null);
assert.equal(subscriptionReminder({ ...state, paidBaseXaf: 0 }, now), null);
assert.equal(subscriptionReminder({ ...state, plan: 'starter' }, now), null);
assert.equal(subscriptionReminder({ ...base, trialEndsAt: endsAt }, now)?.kind, 'trial_ending');
const renewed = { ...state, renewal: { selection: state, paidBaseXaf: 10999, paidSiteXaf: 0, paidStaffXaf: 0, start: endsAt, end: new Date(+now + 37 * day).toISOString() } };
function banner(saas: typeof state, role: string) {
  const client = new QueryClient();
  client.setQueryData(['/api/auth/user'], {id: 'test', role, saas});
  return renderToStaticMarkup(<QueryClientProvider client={client}><Router ssrPath="/dashboard"><SaasNotice /></Router></QueryClientProvider>);
}
await i18n.changeLanguage('fr');
assert.match(banner(state, 'owner'), /href="\/subscriptions"[^>]*>Renouveler mon abonnement/);
assert.ok(banner(state, 'owner').includes(endsAt));
assert.doesNotMatch(banner(renewed, 'owner'), /Renouveler mon abonnement/);
assert.doesNotMatch(banner(state, 'operator'), /Renouveler mon abonnement/);
const detail = structuredClone(sample);
detail.account.subscription.reminderKind = 'trial_ending';
detail.reminderSuggestion = detail.suggestion;
const message = detail.tracking.message!;
Object.assign(message, { expiryReminder: true, reason: 'trial_ending', status: 'approved', approvalId: 'test-approval', text: 'Votre essai expire demain.\nOffres & abonnement.' });
const open = (consent = false) => new URL(reminderComposeUrl(detail, detail.tracking.version, 'test-approval', consent));
assert.match(markup(detail), /Ouvrir l’e-mail prérempli/);
assert.equal(open().protocol, 'mailto:');
assert.equal(open().pathname, 'owner@example.invalid');
assert.equal(open().searchParams.get('body'), message.text);
detail.account.owner.email = 'invalid,other@example.invalid';
assert.throws(() => open(), /EMAIL_INVALID/);
message.channel = 'whatsapp';
detail.account.owner.phone = '00237 699 000 000';
assert.throws(() => open(), /APPROVAL_REQUIRED/);
assert.equal(open(true).origin, 'https://wa.me');
assert.equal(open(true).pathname, '/237699000000');
assert.equal(open(true).searchParams.get('text'), message.text);
detail.messageStale = true;
assert.throws(() => open(true), /CONTEXT_CHANGED/);
detail.messageStale = false; detail.approvalBlocked = true;
assert.throws(() => open(true), /CONTEXT_CHANGED/);
console.log('PASS subscription deadlines, rendered owner banner, prepaid suppression, and approved email/WhatsApp drafts.');

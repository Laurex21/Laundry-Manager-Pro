import { DAY_MS, type SaasState } from './saas-plans';

export function subscriptionReminder(state: SaasState, now: Date) {
  if (state.renewal || state.plan === 'starter') return null;
  const trial = state.phase === 'trialing';
  if (!trial && !(state.phase === 'active' && state.paidBaseXaf > 0)) return null;
  const endsAt = trial ? state.trialEndsAt : state.cycleEnd;
  if (!endsAt) return null;
  const remaining = Date.parse(endsAt) - now.getTime();
  if (!(remaining > 0 && remaining <= 7 * DAY_MS)) return null;
  return { kind: trial ? 'trial_ending' as const : 'renewal_due' as const, endsAt };
}

export function formatReminderDeadline(endsAt: string, language: string) {
  const fr = language.startsWith('fr');
  const date = new Intl.DateTimeFormat(fr ? 'fr-FR' : 'en-GB', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Douala',
  }).format(new Date(endsAt));
  return date + (fr ? ' (heure de Douala)' : ' (Douala time)');
}

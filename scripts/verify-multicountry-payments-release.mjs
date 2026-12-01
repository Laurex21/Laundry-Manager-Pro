import { fileURLToPath } from 'node:url';
import anchor from './replit-multicountry-payments-anchor.cjs';
import { verifyTestedRelease } from './verify-tested-release.mjs';

export function verifyPaymentsRelease(root = fileURLToPath(new URL('../', import.meta.url))) {
  return verifyTestedRelease(root, anchor.baseline,
    'Publication bloquée : la révision multi-pays des abonnements et formations (PR #123) manque dans l’historique Git.', [
    'server/lib/saas-production-config.test.ts',
    'server/lib/saas-normal-opening.integration.test.ts',
    'server/lib/consulting-course-sandbox.test.ts',
    'server/lib/consulting-course-live.test.ts',
  ]);
}

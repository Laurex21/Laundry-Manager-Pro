import { fileURLToPath } from 'node:url';
import anchor from './replit-agency-receipt-anchor.cjs';
import { verifyTestedRelease } from './verify-tested-release.mjs';

export function verifyAgencyReceiptRelease(root = fileURLToPath(new URL('../', import.meta.url))) {
  // The team invitation release guard runs the integration tests for agency receipts.
  return verifyTestedRelease(root, anchor.baseline,
    'Publication bloquée : intégrer la PR #136 et son historique Git avant la compilation.', []);
}

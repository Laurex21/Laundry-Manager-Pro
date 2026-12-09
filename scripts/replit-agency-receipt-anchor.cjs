// Replit loads this file from persistent production NODE_OPTIONS.
const fs = require('node:fs');
const path = require('node:path');

const baseline = '94fc29194616d4ee71bc56cee2a64920156b3e4f'; // PR #136.
const option = '--require=./scripts/replit-agency-receipt-anchor.cjs';
if ((process.env.NODE_OPTIONS || '').includes(option)) {
  process.env.NODE_OPTIONS = process.env.NODE_OPTIONS.replace(option, () => '--require=' + JSON.stringify(__filename));
}

function verifyAgencyReceiptManifest(manifest) {
  const guard = manifest.agencyReceiptReleaseGuard;
  if (!/^[a-f0-9]{40}$/.test(manifest.commit ?? '') || guard?.version !== 1 ||
      guard.baseline !== baseline || guard.commit !== manifest.commit) {
    throw new Error('Publication bloquée : la correction de facture par agence de la PR #136 doit être vérifiée avant le démarrage.');
  }
}

const root = path.resolve(__dirname, '..');
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(root, 'dist/index.cjs')) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/public/build-manifest.json'), 'utf8'));
  verifyAgencyReceiptManifest(manifest);
  console.log('Agency receipt release anchor active: ' + manifest.commit);
}

module.exports = { baseline, verifyAgencyReceiptManifest };

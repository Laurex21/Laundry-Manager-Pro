const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// PR #123 restored subscription currencies on top of the international course checkout.
const baseline = 'ecad25cffb8e3c64715f502e5f4c9e6549ed227e';
const option = '--require=./scripts/replit-multicountry-payments-anchor.cjs';
if (process.env.NODE_OPTIONS?.includes(option)) {
  process.env.NODE_OPTIONS = process.env.NODE_OPTIONS.replace(option, () => '--require=' + JSON.stringify(__filename));
}

function bundleHash(server) {
  return createHash('sha256').update(fs.readFileSync(server)).digest('hex');
}

function verifyPaymentsManifest(manifest, server) {
  const guard = manifest.multiCountryPaymentsReleaseGuard;
  if (!/^[a-f0-9]{40}$/.test(manifest.commit ?? '') || guard?.version !== 1 ||
      guard.baseline !== baseline || guard.commit !== manifest.commit || guard.serverSha256 !== bundleHash(server)) {
    throw new Error('Publication bloquée : les paiements multi-pays des abonnements et formations doivent être vérifiés.');
  }
}

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'dist/index.cjs');
if (process.argv[1] && path.resolve(process.argv[1]) === server) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/public/build-manifest.json'), 'utf8'));
  verifyPaymentsManifest(manifest, server);
  console.log('Multi-country payments release anchor active: ' + manifest.commit);
}
module.exports = { baseline, bundleHash, verifyPaymentsManifest };

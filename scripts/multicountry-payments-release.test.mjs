import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import anchor from './replit-multicountry-payments-anchor.cjs';
import { verifyPaymentsRelease } from './verify-multicountry-payments-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const preload = '--require=./scripts/replit-multicountry-payments-anchor.cjs';

function temporaryRoot(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'multicountry-payments-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('the release verifier rejects old source and a Cameroon-only checkout in either product', t => {
  const dir = temporaryRoot(t);
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('clone', '--shared', '--no-checkout', root, '.');
  git('checkout', '--detach', anchor.baseline + '^1');
  assert.throws(() => verifyPaymentsRelease(dir), /PR #123/);
  git('checkout', '--detach', anchor.baseline);
  symlinkSync(realpathSync(path.join(root, 'node_modules')), path.join(dir, 'node_modules'), 'dir');
  for (const [file, original, failingTest] of [
    ['server/lib/saas-pawapay.ts', 'countries: amounts.map(option => option.country)', 'saas-production-config.test.ts'],
    ['server/lib/consulting-course-payments.ts', 'countries:amounts.map(a => a.country)', 'consulting-course-live.test.ts'],
  ]) {
    const target = path.join(dir, file);
    const source = readFileSync(target, 'utf8');
    assert.ok(source.includes(original));
    writeFileSync(target, source.replace(original, 'countries: ["CMR"]'));
    // Invoke the actual build gate and ensure the intended product test stopped it.
    assert.throws(() => verifyPaymentsRelease(dir), error =>
      error.status === 1 && error.message.includes(failingTest));
    writeFileSync(target, source);
  }
});

test('the production preload rejects missing code, stale manifests and a substituted server', t => {
  const dir = temporaryRoot(t);
  const env = { PATH: process.env.PATH, NODE_OPTIONS: preload };
  const run = () => spawnSync(process.execPath, ['dist/index.cjs'], { cwd: dir, encoding: 'utf8', env });
  mkdirSync(path.join(dir, 'dist/public'), { recursive: true });
  const server = path.join(dir, 'dist/index.cjs');
  writeFileSync(server, 'console.log("server started")');
  assert.match(run().stderr, /MODULE_NOT_FOUND/);
  mkdirSync(path.join(dir, 'scripts'));
  copyFileSync(path.join(root, preload.slice('--require='.length)), path.join(dir, preload.slice('--require='.length)));
  const manifest = path.join(dir, 'dist/public/build-manifest.json');
  const guard = { version: 1, baseline: anchor.baseline, commit: anchor.baseline, serverSha256: anchor.bundleHash(server) };
  for (const invalid of [undefined, { ...guard, commit: '0'.repeat(40) }, { ...guard, version: 0 }]) {
    writeFileSync(manifest, JSON.stringify({ commit: anchor.baseline, multiCountryPaymentsReleaseGuard: invalid }));
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Publication bloquée/);
  }
  writeFileSync(manifest, JSON.stringify({ commit: anchor.baseline, multiCountryPaymentsReleaseGuard: guard }));
  assert.match(run().stdout, /Multi-country payments release anchor active:[\s\S]*server started/);
  writeFileSync(server, 'console.log("stale server")');
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Publication bloquée/);
});

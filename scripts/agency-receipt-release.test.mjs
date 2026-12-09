import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import anchor from './replit-agency-receipt-anchor.cjs';
import { verifyAgencyReceiptRelease } from './verify-agency-receipt-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const preload = './scripts/replit-agency-receipt-anchor.cjs';

test('blocks the actual release before PR #136 before the build starts', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xpresspro-136-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('clone', '--shared', '--no-checkout', root, '.');
  git('checkout', '--detach', anchor.baseline + '^1');
  assert.throws(() => verifyAgencyReceiptRelease(dir), /PR #136/);
  const result = spawnSync(process.execPath, ['-e', 'console.log("build started")'], {
    cwd: dir, encoding: 'utf8', env: { NODE_OPTIONS: '--require=' + preload },
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Cannot find module.*replit-agency-receipt-anchor/);
  assert.doesNotMatch(result.stdout, /build started/);
  git('checkout', '--detach', anchor.baseline);
  assert.equal(verifyAgencyReceiptRelease(dir).commit, anchor.baseline);
});

test('a package without the current release verification cannot start', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xpresspro-136-start-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'dist/public'), { recursive: true });
  copyFileSync(path.join(root, preload), path.join(dir, preload));
  writeFileSync(path.join(dir, 'dist/index.cjs'), 'console.log("server started")');
  const commit = anchor.baseline;
  const valid = { version: 1, baseline: anchor.baseline, commit };
  for (const guard of [undefined, { ...valid, commit: '0'.repeat(40) }, { ...valid, baseline: '0'.repeat(40) }, valid]) {
    writeFileSync(path.join(dir, 'dist/public/build-manifest.json'), JSON.stringify({ commit, agencyReceiptReleaseGuard: guard }));
    const result = spawnSync(process.execPath, ['dist/index.cjs'], {
      cwd: dir, encoding: 'utf8', env: { NODE_OPTIONS: '--require=' + preload },
    });
    if (guard === valid) {
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Agency receipt release anchor active/);
    } else {
      assert.equal(result.status, 1, result.stderr);
      assert.doesNotMatch(result.stdout, /server started/);
    }
  }
});

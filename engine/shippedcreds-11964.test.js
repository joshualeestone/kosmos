'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11964: the release cut's outside audit (tools/kosmos-artifact-check.sh, step 9e) fails a cut when a shipped
   file holds a credential-shaped string, even a placeholder in a comment. This runs the audit's own pattern over the
   files that ship, so such a string reds a PR instead of a cut. The pattern is read from the script, not copied. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function auditPattern() {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'kosmos-artifact-check.sh'), 'utf8');
  const m = src.match(/^PAT='([^']+)'$/m);
  assert.ok(m, 'the audit script no longer sets PAT on one line; update this test to read it');
  return new RegExp(m[1]);
}

/* What tools/build-kosmos-bundle.sh puts under the tree the audit greps: server.js, package.json, non-test engine
   *.js and the signed service key set, all of bin/ (more than ships), every text file in web/, the two install/ files it copies, and the
   release notes, which it builds from release/whats-new-pool.json (the whole pool is read: a superset, errs safe). Not
   covered: the Info.plist the build writes from a heredoc in install/setup.sh, and the service key .sig staged at build
   time; neither is in the repo; nor the text the build writes itself (VERSION, runtime/LICENSE, release-notes.json
   as whats-new-pool.js renders it). */
function isText(p) { return !fs.readFileSync(p).includes(0); }
function shippedFiles() {
  const out = ['server.js', 'package.json', 'install/kosmos', 'install/kosmos-report-hook.sh',
    'release/whats-new-pool.json'].map((f) => path.join(ROOT, f));
  for (const f of fs.readdirSync(path.join(ROOT, 'engine'))) {
    if ((f.endsWith('.js') && !f.endsWith('.test.js')) || f === 'service-keys.json') out.push(path.join(ROOT, 'engine', f));
  }
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (isText(p)) out.push(p);
    }
  };
  walk(path.join(ROOT, 'bin'));
  walk(path.join(ROOT, 'web'));
  return out;
}

/* One sample per alternative of the audit's pattern, built by joining so this file holds none. JS reads the audit's
   ERE here; if an alternative stops meaning the same in JS, its sample stops matching and this reds. */
const SAMPLES = ['sk-ant-' + 'REDACTED', 'github_pat_' + 'ABCDEFGH', 'ghp_' + 'A'.repeat(20), 'AKIA' + 'A'.repeat(12),
  '-----BEGIN ' + 'RSA PRIVATE KEY', 'xoxb-' + '12345678'];

test('every alternative of the audit pattern fires in JS (control)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'kosmos-artifact-check.sh'), 'utf8');
  const alts = src.match(/^PAT='([^']+)'$/m)[1].split('|');
  assert.equal(alts.length, SAMPLES.length, 'the audit pattern gained or lost an alternative: add or drop a sample');
  alts.forEach((a, i) => assert.ok(new RegExp(a).test(SAMPLES[i]), 'alternative ' + a + ' does not fire on its sample'));
});

/* Every repo file or folder the build copies from $REPO is on the swept list (or under a swept folder), unless named
   here with why. So a new copy line in the build reds this until the list learns it. */
const NOT_SWEPT = {
  'assets/Kosmos.icns': 'binary icon; grep -I skips it too',
  'install/setup.sh': 'copied beside the tarball as /setup, not into the tree the audit greps',
};
test('every file the build copies from the repo is swept', () => {
  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
  const sources = [...new Set([...build.matchAll(/cp (?:-[A-Za-z]+ )?"\$REPO\/([^"]+)"/g)].map((m) => m[1]))];
  assert.ok(sources.includes('server.js'), 'the build copy-line reader found no server.js; its pattern is stale');
  const files = shippedFiles().map((f) => path.relative(ROOT, f));
  const covered = (s) => files.some((f) => f === s || f.startsWith(s.replace(/\/$/, '') + '/'));
  const missing = sources.filter((s) => !NOT_SWEPT[s] && !covered(s));
  assert.deepEqual(missing, []);
});

test('no shipped file holds a string the cut audit counts as a credential', () => {
  const pat = auditPattern();
  const files = shippedFiles();
  for (const must of ['server.js', 'package.json', 'engine/handoffscan.js', 'web/index.html', 'bin/board-watchdog.sh',
    'install/kosmos', 'install/kosmos-report-hook.sh', 'release/whats-new-pool.json']) {
    assert.ok(files.includes(path.join(ROOT, must)), 'the shipped list lost ' + must);
  }
  for (const f of files) assert.ok(fs.existsSync(f), 'a listed shipped file is gone: ' + path.relative(ROOT, f));
  const hits = files.filter((f) => pat.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  assert.deepEqual(hits, []);
});

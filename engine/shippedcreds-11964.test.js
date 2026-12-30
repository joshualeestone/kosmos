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

/* What tools/build-kosmos-bundle.sh puts under the tree the audit greps: server.js, package.json, non-test
   engine/*.js and the signed service key set, all of bin/ (more than ships), every text file in web/, the two install/
   files it copies, and the release notes, which it builds from release/whats-new-pool.json (the whole pool is read: a
   superset, errs safe). install/setup.sh is swept whole, since the build writes the app's Info.plist from a heredoc in
   it. Not covered: the service key .sig (not tracked today; the .json is swept when it lands); nor the text the build writes
   itself (VERSION, runtime/LICENSE, release-notes.json as whats-new-pool.js renders it). */
function isText(p) { return !fs.readFileSync(p).includes(0); }
function shippedFiles() {
  const out = ['server.js', 'package.json', 'install/kosmos', 'install/kosmos-report-hook.sh', 'install/setup.sh',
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
  const pat = auditPattern().source;
  assert.ok(!pat.includes('('), 'the audit pattern now groups an alternation; split it some other way than on |');
  const alts = pat.split('|');
  assert.equal(alts.length, SAMPLES.length, 'the audit pattern gained or lost an alternative: add or drop a sample');
  alts.forEach((a, i) => assert.ok(new RegExp(a).test(SAMPLES[i]), 'alternative ' + a + ' does not fire on its sample'));
});

/* Every "$REPO/..." path on a cp line of the build is on the swept list (or under a swept folder), unless named here
   with why. So a new cp line, or a new source on an existing one, reds this until the list learns it. Not seen: copies
   in a for loop over a glob or inside a sourced tools/lib script (today's are swept by hand). cp, ditto, rsync and install
   are read anywhere a command can start on the line (after then, do, else, ;, &&, ||, {, ( or !), with $REPO or "$REPO"/ quoted or not. */
const NOT_SWEPT = {
  'assets/Kosmos.icns': 'binary icon; grep -I skips it too',
};
test('every file the build copies from the repo is swept', () => {
  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
  const cpLines = build.split('\n').filter((l) => /(^\s*|[;&|{(!]\s*|\b(?:then|do|else)\s+)(cp|ditto|rsync|install)\s/.test(l));
  const sources = [...new Set(cpLines.flatMap((l) => [...l.matchAll(/"?\$\{?REPO\}?"?\/([^"\s;]+)"?/g)].map((m) => m[1])))];
  for (const k of Object.keys(NOT_SWEPT)) assert.ok(sources.includes(k), 'NOT_SWEPT names ' + k + ', which the build no longer copies');
  for (const s of ['server.js', 'package.json']) assert.ok(sources.includes(s), 'the build cp-line reader missed ' + s);
  const files = shippedFiles().map((f) => path.relative(ROOT, f).split(path.sep).join('/'));   // #11988: Windows gives back-slashes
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

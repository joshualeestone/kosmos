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
   *.js and the signed service key set, bin/, every text file in web/, the two install/ files it copies, and the
   release notes, which it builds from release/whats-new-pool.json (the whole pool is read: a superset, errs safe). Not
   covered: the Info.plist the build writes from a heredoc in install/setup.sh, and the service key .sig staged at build
   time; neither is in the repo. */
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

test('the audit pattern fires on a credential-shaped placeholder (control)', () => {
  assert.ok(auditPattern().test('sk-ant-' + 'REDACTED'));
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

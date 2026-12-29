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

function shippedFiles() {
  const out = [path.join(ROOT, 'server.js')];
  for (const f of fs.readdirSync(path.join(ROOT, 'engine'))) {
    if (f.endsWith('.js') && !f.endsWith('.test.js')) out.push(path.join(ROOT, 'engine', f));
  }
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|html|json|sh)$/.test(e.name) || e.name === 'kosmos') out.push(p);
    }
  };
  walk(path.join(ROOT, 'web'));
  walk(path.join(ROOT, 'install'));
  return out;
}

test('the audit pattern fires on a credential-shaped placeholder (control)', () => {
  assert.ok(auditPattern().test('sk-ant-' + 'REDACTED'));
});

test('no shipped file holds a string the cut audit counts as a credential', () => {
  const pat = auditPattern();
  const files = shippedFiles();
  assert.ok(files.length > 50, 'expected the shipped tree, found ' + files.length + ' files');
  const hits = files.filter((f) => pat.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  assert.deepEqual(hits, []);
});

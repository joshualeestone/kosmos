'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10903: the board shows up to 24 lines in each consent list (12 before). A company list longer than that is
   cut for the screen, and then the company's hash is not echoed, so the join records no consent and nothing is
   sent on it (servedHash, #5531 follow-up b review 4). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const org = require('./orgenroll');

const ORG = { id: 'org_1', name: 'Acme', slug: 'acme' };
const H = '5e'.repeat(32);
const lines = (n) => Array.from({ length: n }, (_, i) => 'report line ' + (i + 1));
const consentWith = (reports) => ({ reports, backsUp: ['agent folders'], readers: ['you'], never: ['keys and passwords'] });
const serve = (consent) => ({ macRequest: async () => ({ ok: true, data: { org: ORG, role: 'member', consent, consentHash: H } }) });

function root(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orgenroll-lines-10903-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('#10903: a reports list of 13 to 24 lines is shown whole and keeps the company hash', async (t) => {
  const a = root(t);
  for (const n of [12, 13, 24]) {
    const p = await org.preview('ACME-JOIN-1234', { root: a, remote: serve(consentWith(lines(n))) });
    assert.equal(p.ok, true, n + ' lines: ' + p.because);
    assert.equal(p.consent.reports.length, n, n + ' lines were not all shown');
    assert.equal(p.served, H, n + ' lines shown whole lost the company hash');
  }
});

test('#10903: past 24 lines the list is cut and no hash is echoed, so the join records no consent', async (t) => {
  const a = root(t);
  const p = await org.preview('ACME-JOIN-1234', { root: a, remote: serve(consentWith(lines(25))) });
  assert.equal(p.ok, true, p.because);
  assert.equal(p.consent.reports.length, 24, 'the list was not cut at 24');
  assert.deepEqual(p.consent.reports, lines(24), 'the first 24 lines were not the ones shown');
  assert.equal(p.served, null, 'a hash was echoed for words the person saw cut');
});

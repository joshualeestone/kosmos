'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10698: `kosmos feedback triage --new` shows only the pulled reports no earlier triage of that folder read. One
   new report after a pull printed every report ever collected (about 2,000). Plain triage prints what it did before. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-triagenew-10698-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const feedback = require('./feedback');
const feedbackpull = require('./feedbackpull');

const PULLED = feedbackpull.defaultDir();
const OWN = feedback.dir();
function reset() {
  for (const d of [PULLED, OWN]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(OWN, { recursive: true });
  fs.writeFileSync(path.join(OWN, '2026-10-01.md'), 'an old report from this computer\n');
}
function pulled(name, day) {
  fs.mkdirSync(PULLED, { recursive: true });
  fs.writeFileSync(path.join(PULLED, name), '---\ndate: ' + day + '\ninstall: x\n---\nreport ' + name + '\n');
}
const files = (got) => got.reports.map((r) => r.file);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

test('kosmos#10698: the folders are inside the sandbox (PRECONDITION)', () => {
  assert.ok(PULLED.startsWith(SANDBOX) && OWN.startsWith(SANDBOX));
});

test('kosmos#10698: --new after a --new shows only what the next pull brought; plain triage still shows all and records nothing', () => {
  reset();
  pulled('2026-12-01__a.md', '2026-12-01');
  pulled('2026-12-02__b.md', '2026-12-02');
  const first = feedback.reportsForTriage({ onlyNew: true });
  assert.equal(first.ok, true);
  assert.deepEqual(files(first), ['2026-12-01__a.md', '2026-12-02__b.md'], 'no earlier triage: every report is new');
  assert.ok(first.notes.some((n) => /no earlier triage of this folder is recorded, so all 2 reports are new/.test(n)), first.notes.join('\n'));
  assert.equal(feedback.markTriaged(first).ok, true);
  pulled('2026-12-10__c.md', '2026-12-10');   // the next pull brings one
  const next = feedback.reportsForTriage({ onlyNew: true });
  assert.deepEqual(files(next), ['2026-12-10__c.md']);
  assert.ok(next.notes.some((n) => n.includes('1 new of 3')), next.notes.join('\n'));
  // CONTROL: without --new the same folder prints every report, as before.
  const plain = feedback.reportsForTriage({});
  assert.deepEqual(files(plain), ['2026-12-01__a.md', '2026-12-02__b.md', '2026-12-10__c.md']);
  assert.ok(!plain.notes.some((n) => n.includes('--new')), plain.notes.join('\n'));
  // Review 2: a plain triage is a pure read, so looking at everything does not use up what --new shows next.
  assert.deepEqual(feedback.markTriaged(plain), { ok: true });
  const again = feedback.reportsForTriage({ onlyNew: true });
  assert.deepEqual(files(again), ['2026-12-10__c.md'], 'the plain look did not record');
  feedback.markTriaged(again);
  assert.deepEqual(files(feedback.reportsForTriage({ onlyNew: true })), [], 'CONTROL: a --new run records');
  assert.ok(!fs.readdirSync(PULLED).some((n) => n.endsWith('.tmp')), 'no temp file left');
});

test('kosmos#10698: the record is not a report, and a pull --all rewriting the same files is not new', () => {
  reset();
  pulled('2026-12-01__a.md', '2026-12-01');
  feedback.markTriaged(feedback.reportsForTriage({ onlyNew: true }));
  assert.ok(fs.existsSync(path.join(PULLED, feedback.TRIAGED_FILE)));
  pulled('2026-12-01__a.md', '2026-12-01');   // fetched again
  const got = feedback.reportsForTriage({});
  assert.deepEqual(files(got), ['2026-12-01__a.md'], 'the record file is never read as a report');
  assert.deepEqual(files(feedback.reportsForTriage({ onlyNew: true })), []);
});

test('kosmos#10698 review 1: a report sent again with new text under the same name is new; the same bytes are not', () => {
  reset();
  pulled('2026-12-01__a.md', '2026-12-01');
  pulled('2026-12-02__b.md', '2026-12-02');
  const first = feedback.reportsForTriage({ onlyNew: true });
  const m = feedback.markTriaged(first);
  assert.equal(m.ok, true);
  assert.match(m.note, /triage recorded 2 report\(s\) as read in /);
  fs.writeFileSync(path.join(PULLED, '2026-12-01__a.md'), '---\ndate: 2026-12-01\ninstall: x\n---\nreport revised by its sender\n');
  pulled('2026-12-02__b.md', '2026-12-02');   // CONTROL: rewritten with the very same bytes
  assert.deepEqual(files(feedback.reportsForTriage({ onlyNew: true })), ['2026-12-01__a.md']);
});

test('kosmos#10698: --new on a plain --dir folder works the same, kept per folder', () => {
  reset();
  const other = fs.mkdtempSync(path.join(SANDBOX, 'other-'));
  fs.writeFileSync(path.join(other, '2026-12-05.md'), 'one\n');
  feedback.markTriaged(feedback.reportsForTriage({ dir: other, onlyNew: true }));
  fs.writeFileSync(path.join(other, '2026-12-06.md'), 'two\n');
  assert.deepEqual(files(feedback.reportsForTriage({ dir: other, onlyNew: true })), ['2026-12-06.md']);
  pulled('2026-12-01__a.md', '2026-12-01');
  assert.deepEqual(files(feedback.reportsForTriage({ onlyNew: true })), ['2026-12-01__a.md'], 'the pulled folder has its own record');
});

test('kosmos#10698 review 3: the Windows CLI takes --new among its other options and records only a --new run', async () => {
  reset();
  pulled('2026-12-01__a.md', '2026-12-01');
  const cli = require('../tools/windows/kosmos-cli');
  const call = async (args) => {
    const out = []; const err = [];
    const rc = await cli.main(['feedback', 'triage', ...args], { out: (t) => out.push(t), err: (t) => err.push(t), engine: { feedback, 'feedback-triage': require('./feedback-triage') } });
    return { rc, out: out.join('\n'), err: err.join('\n') };
  };
  const plain = await call(['--since', '2026-11-01']);
  assert.equal(plain.rc, 0, plain.err);
  assert.ok(!fs.existsSync(path.join(PULLED, feedback.TRIAGED_FILE)), 'a plain triage records nothing');
  const first = await call(['--since', '2026-11-01', '--new']);
  assert.equal(first.rc, 0, first.err);
  assert.match(first.out, /^Summary: 1 report\(s\)/m);
  assert.match(first.err, /triage recorded 1 report\(s\) as read/);
  pulled('2026-12-02__b.md', '2026-12-02');
  const next = await call(['--new', '--since', '2026-11-01']);
  assert.match(next.out, /^Summary: 1 report\(s\)/m, next.out);
  assert.match(next.err, /1 new of 2/);
  const none = await call(['--new']);
  assert.match(none.out, /^Summary: 0 report\(s\)/m, 'CONTROL: nothing pulled since: ' + none.out);
});

test('kosmos#10698: --new refuses this computer\'s own reports and an unreadable record, rather than guess', () => {
  reset();   // no pulled reports: the own store is read
  const own = feedback.reportsForTriage({ onlyNew: true });
  assert.equal(own.ok, false);
  assert.match(own.because, /--new reads a folder of pulled reports/);
  assert.deepEqual(feedback.markTriaged(feedback.reportsForTriage({})), { ok: true }, 'an own-store read records nothing');
  assert.ok(!fs.existsSync(path.join(OWN, feedback.TRIAGED_FILE)));
  pulled('2026-12-01__a.md', '2026-12-01');
  fs.writeFileSync(path.join(PULLED, feedback.TRIAGED_FILE), 'not json');
  const bad = feedback.reportsForTriage({ onlyNew: true });
  assert.equal(bad.ok, false);
  assert.match(bad.because, /could not read the record of earlier triages/);
  assert.equal(feedback.reportsForTriage({}).ok, true, 'CONTROL: plain triage still reads the folder');
});

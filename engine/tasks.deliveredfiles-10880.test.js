'use strict';
/**
 * kosmos#10880: the files a task delivered outlive its close. A close drops the built mark (#3951) and builtFiles with
 * it; the files are kept first, as deliveredFiles. engine/tasks.js setClosed and keptDelivered.
 *
 *   node --test engine/tasks.deliveredfiles-10880.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-deliveredfiles-10880-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const projects = require('./projects');
const tasks = require('./tasks');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const A = 'sha256:' + 'a'.repeat(64);
const B = 'sha256:' + 'b'.repeat(64);
const C = 'sha256:' + 'c'.repeat(64);
const P_REPORT = path.join(SANDBOX, 'report.md');
const P_DATA = path.join(SANDBOX, 'data.csv');
let pid;
let num = 0;
function freshTask() {
  if (!pid) pid = projects.create({ name: 'Delivered' }).id;
  const r = tasks.create(pid, { sentence: 'Deliver the report ' + (num += 1) });
  assert.ok(r && r.ok !== false, JSON.stringify(r));
  return (r.task || r).number;
}
const get = (n) => tasks.byNumber(projects.readAll().find((x) => x.id === pid), n);
const mark = (n, opts) => { const r = tasks.setBuilt(pid, n, opts); assert.equal(r.ok, true, r.because); return r; };
const two = () => [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }, { name: 'data.csv', fingerprint: B, filePath: P_DATA }];

test('a close keeps the delivered files, with their paths, and drops the built mark', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: two(), note: 'both' });
  tasks.close(pid, n, { closedBy: 'person' });
  const t = get(n);
  assert.ok(t.closedAt, 'closed');
  assert.equal(t.builtAt, undefined, 'the built mark goes with the close (#3951)');
  assert.equal(t.builtFiles, undefined);
  assert.ok(Array.isArray(t.deliveredFiles), 'deliveredFiles kept');
  assert.deepEqual(t.deliveredFiles.map((e) => [e.name, e.fingerprint, e.path, e.by]),
    [['report.md', A, P_REPORT, 'mona'], ['data.csv', B, P_DATA, 'mona']]);
  for (const e of t.deliveredFiles) assert.equal(typeof e.at, 'string', 'each entry says when it was marked');
});

test('a close of a task built with no file keeps nothing', () => {
  const n = freshTask();
  mark(n, { by: 'mona', note: 'done, no file' });
  tasks.close(pid, n, { closedBy: 'person' });
  assert.equal(get(n).deliveredFiles, undefined);
});

test('a reopen keeps the files; the next close adds the new mark and keeps the earlier one as history', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  tasks.close(pid, n, { closedBy: 'person' });
  tasks.reopen(pid, n, { person: true });
  assert.equal(get(n).deliveredFiles.length, 1, 'a reopen keeps them');
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: C, filePath: P_REPORT }], note: 'revised' });
  tasks.close(pid, n, { closedBy: 'person' });
  assert.deepEqual(get(n).deliveredFiles.map((e) => [e.name, e.fingerprint]), [['report.md', A], ['report.md', C]]);
});

test('a page row leaves out the kept paths, as it does for builtFiles', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: two() });
  tasks.close(pid, n, { closedBy: 'person' });
  const row = tasks.withoutFilePaths(get(n));
  assert.equal(row.deliveredFiles.length, 2);
  for (const e of row.deliveredFiles) assert.equal('path' in e, false);
  assert.equal(typeof get(n).deliveredFiles[0].path, 'string', 'the stored task keeps it');
});

test('a file mark on a closed task records the file as delivered, keeps the earlier one, and leaves it closed', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const closedAt = get(n).closedAt;
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: C, filePath: P_REPORT }], note: 'fixed a typo after it closed' });
  assert.equal(r.ok, true, r.because);
  assert.equal(r.changed, true);
  assert.deepEqual(r.closedFiles, { sent: ['report.md'], recorded: ['report.md'] });
  const t = get(n);
  assert.equal(t.closedAt, closedAt, 'still closed, same close time');
  assert.equal(t.builtAt, undefined, 'not marked built');
  assert.deepEqual(t.deliveredFiles.map((e) => [e.fingerprint, e.by, e.note || null]),
    [[A, 'mona', null], [C, 'mona', 'fixed a typo after it closed']]);
});

test('the same file again on a closed task records nothing', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  assert.equal(r.ok, true, r.because);
  assert.equal(r.changed, false);
  assert.deepEqual(r.closedFiles, { sent: ['report.md'], recorded: [] });
  assert.equal(get(n).deliveredFiles.length, 1);
});

test('a closed task with no kept files takes a first file mark', () => {
  const n = freshTask();
  tasks.close(pid, n, { closedBy: 'person' });
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'data.csv', fingerprint: B }] });
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(get(n).deliveredFiles.map((e) => [e.name, e.fingerprint]), [['data.csv', B]]);
});

test('other marks on a closed task are still refused: no file, a check, the person, an unnamed sender', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const words = 'that task is closed already, so it is not waiting on anything';
  for (const opts of [{ by: 'mona', note: 'done' }, { by: 'zed', check: ['report.md'] },
    { person: true, files: [{ name: 'report.md', fingerprint: C }] }, { files: [{ name: 'report.md', fingerprint: C }] }]) {
    const r = tasks.setBuilt(pid, n, opts);
    assert.equal(r.ok, false, JSON.stringify(opts));
    assert.equal(r.closed, true, JSON.stringify(opts) + ': ' + r.because);
    assert.equal(r.because, words);
  }
  assert.equal(get(n).deliveredFiles.length, 1, 'nothing recorded');
});

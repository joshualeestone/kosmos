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
// A task given to `who`, written straight to the store: this project has no members to give it through tasks.create.
const givenTo = (who, sentence) => {
  const n = freshTask();
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n ? { ...t, who, sentence } : t)) }));
  assert.deepEqual(tasks.whoOf(get(n)), [who], 'CONTROL: the task reads as given to ' + who);
  return n;
};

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
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: C, filePath: P_REPORT }], note: 'fixed a typo after it closed', closedFiles: true });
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
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }], closedFiles: true });
  assert.equal(r.ok, true, r.because);
  assert.equal(r.changed, false);
  assert.deepEqual(r.closedFiles, { sent: ['report.md'], recorded: [] });
  assert.equal(get(n).deliveredFiles.length, 1);
});

test('a closed task with no kept files takes a first file mark from an agent it was given to', () => {
  const n = givenTo('mona', 'Deliver the sheet');
  tasks.close(pid, n, { closedBy: 'person' });
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'data.csv', fingerprint: B }], closedFiles: true });
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(get(n).deliveredFiles.map((e) => [e.name, e.fingerprint]), [['data.csv', B]]);
});

test('other marks on a closed task are still refused: no file, a check, the person, an unnamed sender', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const words = 'that task is closed already, so it is not waiting on anything';
  for (const opts of [{ by: 'mona', note: 'done', closedFiles: true }, { by: 'zed', check: ['report.md'], closedFiles: true },
    { person: true, files: [{ name: 'report.md', fingerprint: C }], closedFiles: true }, { files: [{ name: 'report.md', fingerprint: C }], closedFiles: true },
    // Review 1: a caller that does not ask for it (an older CLI) keeps the refusal it always had.
    { by: 'mona', files: [{ name: 'report.md', fingerprint: C }] }]) {
    const r = tasks.setBuilt(pid, n, opts);
    assert.equal(r.ok, false, JSON.stringify(opts));
    assert.equal(r.closed, true, JSON.stringify(opts) + ': ' + r.because);
    assert.equal(r.because, words);
  }
  assert.equal(get(n).deliveredFiles.length, 1, 'nothing recorded');
});

const tasklist = require('./tasklist');

test('deliveredRows gives each closed task with kept files, latest mark of each file; open and built tasks are left out', () => {
  const closedOne = freshTask();
  mark(closedOne, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  tasks.close(pid, closedOne, { closedBy: 'person' });
  tasks.setBuilt(pid, closedOne, { by: 'mona', files: [{ name: 'report.md', fingerprint: C, filePath: P_REPORT }], closedFiles: true });
  const builtOne = freshTask();
  mark(builtOne, { by: 'mona', files: [{ name: 'data.csv', fingerprint: B, filePath: P_DATA }] });
  const rows = tasks.deliveredRows(tasks.allTasks()).rows;
  const mine = rows.find((r) => r.number === closedOne);
  assert.ok(mine, 'the closed task is listed');
  assert.deepEqual(mine.files.map((e) => [e.name, e.fingerprint, e.path]), [['report.md', C, P_REPORT]]);
  assert.equal(rows.some((r) => r.number === builtOne), false, 'a built task is on the built list, not here');
});

test('task files checks closed tasks\' files beside built ones, says which are closed, and reads an older board as before', () => {
  const verdicts = { '/built/a': { ok: true, match: true }, '/closed/b': { ok: true, match: false } };
  const compare = (p) => verdicts[p];
  const built = { projectId: 'p', number: 1, sentence: 'Report one', builtAt: 'x', builtFingerprint: A, builtFilePath: '/built/a',
    builtFiles: [{ name: 'a', fingerprint: A, path: '/built/a' }] };
  const closed = { projectId: 'p', number: 2, sentence: 'Report two', closedAt: 'y', files: [{ name: 'b', fingerprint: B, path: '/closed/b', at: 'z' }] };
  const opts = { project: 'p', compare, platform: 'darwin', automounts: new Set() };
  const out = tasklist.filesLines({ listState: 'built', tasks: [built], count: 1, closedDelivered: [closed] }, opts);
  assert.equal(out.rc, 0);
  const text = out.lines.join('\n');
  assert.match(text, /#1 {2}Report one\n {4}matches {2}\/built\/a/);
  assert.match(text, /#2 {2}Report two {2}\(closed\)\n {4}CHANGED since it was marked {2}\/closed\/b/);
  assert.match(text, /1 built task and 1 closed task with a delivered file in p: 1 match, 1 changed, 0 missing\./);
  const older = tasklist.filesLines({ listState: 'built', tasks: [built], count: 1 }, opts).lines.join('\n');
  assert.match(older, /1 built task with a delivered file in p: 1 match, 0 changed, 0 missing\./);
  assert.doesNotMatch(older, /closed/);
  const onlyClosed = tasklist.filesLines({ listState: 'built', tasks: [], count: 0, closedDelivered: [closed] }, opts).lines.join('\n');
  assert.match(onlyClosed, /^1 closed task with a delivered file in p: 0 match, 1 changed, 0 missing\./m);
  assert.doesNotMatch(onlyClosed, /not checked/);
  // Review 4: the board says how many older closed tasks it left out, and task files says so.
  const cut = tasklist.filesLines({ listState: 'built', tasks: [], count: 0, closedDelivered: [closed], closedDeliveredMore: 3 }, opts).lines.join('\n');
  assert.match(cut, /^3 older closed tasks with a delivered file were not checked: only the most recently closed are\.$/m);
});

test('review 4: deliveredRows gives the most recently closed tasks first, at most CLOSED_DELIVERED_MAX, and counts the rest', () => {
  const row = (n, closedAt) => ({ projectId: pid, number: n, sentence: 's' + n, parts: [], closedAt,
    deliveredFiles: [{ name: 'f.md', fingerprint: A, at: closedAt }] });
  const closedRows = [row(1, '2026-01-01T00:00:00.000Z'), row(2, '2026-03-01T00:00:00.000Z'), row(3, '2026-02-01T00:00:00.000Z')];
  assert.ok(closedRows.every((t) => tasks.progressOf(t).closed), 'CONTROL: the hand-built rows read as closed');
  const all = tasks.deliveredRows(closedRows);
  assert.deepEqual(all.rows.map((r) => r.number), [2, 3, 1]);
  assert.equal(all.more, 0);
  const two = tasks.deliveredRows(closedRows, { limit: 2 });
  assert.deepEqual(two.rows.map((r) => r.number), [2, 3]);
  assert.equal(two.more, 1);
  assert.equal(tasks.CLOSED_DELIVERED_MAX, 50);
});

test('review 4: no page or app source asks for closed tasks\' files (closedfiles), whose rows carry local paths', () => {
  const root = path.join(__dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  for (const f of ['web/index.html', 'ios/Kosmos/TasksLogic.swift', 'ios/Kosmos/TodayLogic.swift', 'ios/Kosmos/TaskPageLogic.swift']) {
    assert.doesNotMatch(read(f), /closedfiles/i, f);
  }
  // CONTROL: the same search finds it where it is sent, the two CLIs.
  assert.match(read('install/kosmos'), /closedfiles=1/);
  assert.match(read('tools/windows/kosmos-cli.js'), /closedfiles=1/);
});

test('review 1: a closed-task file mark with --commit or --waiting is refused, and records nothing', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A }] });
  tasks.close(pid, n, { closedBy: 'person' });
  for (const extra of [{ commit: { sha: 'a'.repeat(40), repo: '/r', onRemote: true } }, { waitingOn: 'person' }]) {
    const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: C }], closedFiles: true, ...extra });
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.match(r.because, /records delivered files only: send the files without --commit or --waiting/);
  }
  assert.equal(get(n).deliveredFiles.length, 1);
});

test('review 1: the task activity records a closed-task file mark', () => {
  const taskchat = require('./taskchat');
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A }] });
  tasks.close(pid, n, { closedBy: 'person' });
  tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'report.md', fingerprint: C }], note: 'after close', closedFiles: true });
  const evs = JSON.stringify(taskchat.read ? taskchat.read(pid, n) : taskchat.activity(pid, n));
  assert.match(evs, /"kind":"files-delivered"/);
  assert.match(evs, /"files":"report.md"/);
  assert.equal(require('./taskactphrase').phrase({ kind: 'files-delivered', by: 'mona', files: 'report.md', note: 'after close' }, {}), 'mona sent report.md again after it closed: after close');
});

test('review 1: the cap drops history before any file\'s only mark', () => {
  const n = freshTask();
  const names = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'];
  mark(n, { by: 'mona', files: names.map((x, i) => ({ name: x, fingerprint: 'sha256:' + String(i).repeat(64) })) });
  tasks.close(pid, n, { closedBy: 'person' });
  for (let i = 0; i < 30; i += 1) {
    const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'a.md', fingerprint: 'sha256:' + (i % 2 ? 'e' : 'f').repeat(64) }], closedFiles: true });
    assert.equal(r.ok, true, r.because);
  }
  const kept = get(n).deliveredFiles;
  assert.equal(kept.length, 20);
  for (const x of names) assert.ok(kept.some((e) => e.name === x), x + ' lost its only mark');
});

test('review 1: a close keeps the files filesOf reads, not a stale list an older board left behind', () => {
  const n = freshTask();
  mark(n, { by: 'mona', files: [{ name: 'report.md', fingerprint: A, filePath: P_REPORT }] });
  // An older board's new mark: it rewrites the single-file fields and builtAt, and leaves builtFiles as it found it.
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n ? { ...t, builtAt: new Date(Date.now() + 1000).toISOString(),
    builtFingerprint: B, builtFilePath: P_DATA, builtFingerprintBy: 'mona' } : t)) }));
  tasks.close(pid, n, { closedBy: 'person' });
  assert.deepEqual(get(n).deliveredFiles.map((e) => [e.fingerprint, e.path]), [[B, P_DATA]]);
});

test('review 2: only an agent the task was given to, or that sent one of its files, may add to a closed task', () => {
  const n = givenTo('mona', 'Deliver the slides');
  mark(n, { by: 'ivy', files: [{ name: 'slides.pdf', fingerprint: A }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const stranger = tasks.setBuilt(pid, n, { by: 'zed', files: [{ name: 'slides.pdf', fingerprint: C }], closedFiles: true });
  assert.equal(stranger.ok, false);
  assert.equal(stranger.because, 'that task is closed, and only an agent it was given to, or one that sent one of its files, can add a file to it');
  assert.equal(tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'slides.pdf', fingerprint: C }], closedFiles: true }).ok, true, 'its holder');
  assert.equal(tasks.setBuilt(pid, n, { by: 'ivy', files: [{ name: 'slides.pdf', fingerprint: B }], closedFiles: true }).ok, true, 'a sender of one of its files');
  assert.equal(get(n).deliveredFiles.length, 3);
});

test('review 2: a new file name past the cap is refused, and no file loses its only mark', () => {
  const n = givenTo('mona', 'Deliver the archive');
  const many = Array.from({ length: 20 }, (_, i) => ({ name: 'f' + i + '.md', fingerprint: 'sha256:' + (i % 10).toString().repeat(64) }));
  mark(n, { by: 'mona', files: many });
  tasks.close(pid, n, { closedBy: 'person' });
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'new.md', fingerprint: A }], closedFiles: true });
  assert.equal(r.ok, false);
  assert.match(r.because, /keeps at most 20 delivered files, so a new file cannot be added/);
  const again = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'f0.md', fingerprint: C }], closedFiles: true });
  assert.equal(again.ok, true, 'a file it already has still takes a new mark');
  const kept = get(n).deliveredFiles;
  assert.equal(kept.length, 20);
  for (const f of many) assert.ok(kept.some((e) => e.name === f.name), f.name + ' lost its only mark');
});

test('review 3: a task closed by its last part keeps its files too', () => {
  const n = givenTo('mona', 'Deliver the poster');
  mark(n, { by: 'mona', files: [{ name: 'poster.pdf', fingerprint: A, filePath: P_REPORT }] });
  const parts = tasks.partsOf(get(n));
  assert.ok(parts.length >= 1, 'CONTROL: the task has a part to close');
  for (const pt of parts) tasks.setPartClosed(pid, n, pt.id, new Date().toISOString(), {});
  const t = get(n);
  assert.equal(tasks.progressOf(t).closed, true, 'CONTROL: closed through its parts, not tasks.close');
  assert.equal(t.builtAt, undefined, 'the built mark went with the close');
  assert.deepEqual((t.deliveredFiles || []).map((e) => [e.name, e.fingerprint]), [['poster.pdf', A]]);
});

test('review 3: a close never drops a file\'s only mark, even past the cap', () => {
  const n = givenTo('mona', 'Deliver the bundle');
  const first = Array.from({ length: 15 }, (_, i) => ({ name: 'a' + i + '.md', fingerprint: A }));
  mark(n, { by: 'mona', files: first });
  tasks.close(pid, n, { closedBy: 'person' });
  tasks.reopen(pid, n, { person: true });
  const second = Array.from({ length: 15 }, (_, i) => ({ name: 'b' + i + '.md', fingerprint: B }));
  mark(n, { by: 'mona', files: second });
  tasks.close(pid, n, { closedBy: 'person' });
  const kept = get(n).deliveredFiles;
  assert.equal(kept.length, 30, 'every file keeps its latest mark');
  for (const f of first.concat(second)) assert.ok(kept.some((e) => e.name === f.name), f.name);
  // Review 5: past the cap, a file it already has still takes a new mark; a new name is still refused.
  const again = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'a0.md', fingerprint: C }], closedFiles: true });
  assert.equal(again.ok, true, again.because);
  const fresh = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'new.md', fingerprint: C }], closedFiles: true });
  assert.equal(fresh.ok, false);
  assert.match(fresh.because, /keeps at most 20 delivered files/);
});

test('review 3: an unreadable kept entry takes no room in the count', () => {
  const n = givenTo('mona', 'Deliver the set');
  const nineteen = Array.from({ length: 19 }, (_, i) => ({ name: 'f' + i + '.md', fingerprint: A }));
  mark(n, { by: 'mona', files: nineteen });
  tasks.close(pid, n, { closedBy: 'person' });
  projects.mutate(pid, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === n
    ? { ...t, deliveredFiles: t.deliveredFiles.concat([{ name: 'junk.md', fingerprint: 'not-a-print', by: 'mona', at: null }]) } : t)) }));
  const r = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'new.md', fingerprint: C }], closedFiles: true });
  assert.equal(r.ok, true, 'the 20th real file fits: ' + r.because);
});

test('review 7: a task closed by its last part sorts by when its part closed, so the cap keeps it', () => {
  const byParts = { projectId: pid, number: 91, sentence: 'by parts', deliveredFiles: [{ name: 'p.md', fingerprint: A, at: 'x' }],
    parts: [{ id: 'p1', who: 'mona', closedAt: '2026-06-01T00:00:00.000Z' }] };
  const old = { projectId: pid, number: 92, sentence: 'old', parts: [], closedAt: '2026-01-01T00:00:00.000Z',
    deliveredFiles: [{ name: 'o.md', fingerprint: A, at: 'x' }] };
  assert.ok(tasks.progressOf(byParts).closed && !byParts.closedAt, 'CONTROL: closed through its part, with no top-level closedAt');
  const one = tasks.deliveredRows([old, byParts], { limit: 1 });
  assert.deepEqual(one.rows.map((r) => r.number), [91]);
  assert.equal(one.rows[0].closedAt, '2026-06-01T00:00:00.000Z');
});

test('review 7: the same file sent from a new path is recorded, so task files checks where it is now', () => {
  const n = givenTo('mona', 'Deliver the moved file');
  mark(n, { by: 'mona', files: [{ name: 'm.md', fingerprint: A, filePath: P_REPORT }] });
  tasks.close(pid, n, { closedBy: 'person' });
  const same = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'm.md', fingerprint: A, filePath: P_REPORT }], closedFiles: true });
  assert.equal(same.changed, false, 'CONTROL: the same file at the same path records nothing');
  const moved = tasks.setBuilt(pid, n, { by: 'mona', files: [{ name: 'm.md', fingerprint: A, filePath: P_DATA }], closedFiles: true });
  assert.equal(moved.ok, true, moved.because);
  const latest = tasks.deliveredRows([get(n)]).rows[0].files.find((e) => e.name === 'm.md');
  assert.equal(latest.path, P_DATA);
});

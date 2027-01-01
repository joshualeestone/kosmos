'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12070 (feedback: the every-project built list showed no check counts, so a built task with a check reported
 * not met looked exactly like one with every check met): a built row of `kosmos task list --all --built` (and
 * --every-project, --mine) carries the done-when count a project's own list prints after the task's checks, in the
 * same words. A task with no checks, or with no check reported yet, prints as it did. Only one project's compact --built list
 * is unchanged: one project's --mine --built rows print through the across printer, so they carry it too.
 *
 *   node --test engine/tasklist.builtchecks-12070.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');

const AT = '2026-12-31T12:00:00.000Z';
const NOW = Date.parse('2026-12-31T13:00:00.000Z');
const CHECKS = ['the page loads', 'the email arrives', 'Not me ends every session'];
const met = (how = 'saw it') => ({ met: true, how, at: AT });
const unmet = (how = 'not yet') => ({ met: false, how, at: AT });
const task = (x) => ({ projectId: 'web', number: 4, sentence: 'Fix it', whoNames: ['ada'], builtAt: AT, lastActivityAt: AT, ...x });
const row = (x, opts = {}, body = {}) => tasklist.acrossLines({ all: true, listState: 'built', tasks: [task(x)], ...body }, 'built', { now: NOW, ...opts }).lines[0];

test('a built row with a check reported not met says so, in the project list\'s words', () => {
  const r = row({ doneWhen: CHECKS, doneWhenResults: [met(), unmet(), met()] });
  assert.ok(r.endsWith('  [2 of 3 checks reported met, 1 reported not met]'), r);
  // CONTROL: every check met reads differently, so the two kinds are no longer alike.
  const all = row({ doneWhen: CHECKS, doneWhenResults: [met(), met(), met()] });
  assert.ok(all.endsWith('  [3 of 3 checks reported met]'), all);
  assert.notEqual(r, all);
});

test('no checks, or none reported yet, adds nothing (the row prints as before)', () => {
  const plain = row({});
  assert.ok(!/checks reported/.test(plain), plain);
  assert.equal(row({ doneWhen: CHECKS }), plain);
  assert.equal(row({ doneWhen: CHECKS, doneWhenResults: [] }), plain);
  assert.equal(row({ doneWhen: CHECKS, doneWhenResults: [null, { met: 'yes', how: 'x' }, { met: true }] }), plain, 'a malformed report is not counted');
  assert.equal(row({ doneWhen: [], doneWhenResults: [met()] }), plain, 'a report with no check to belong to is not counted');
});

test('reports made before a file was replaced, or by the time a build was accepted, are counted apart, as the project list counts them', () => {
  const replaced = { met: true, how: 'old file', at: AT, replaced: { at: '2026-12-31T12:30:00.000Z' } };
  assert.ok(row({ doneWhen: CHECKS, doneWhenResults: [met(), replaced] }).endsWith('  [1 of 3 checks reported met, 1 reported before a file was replaced]'));
  const accepted = row({ doneWhen: CHECKS, buildAcceptedAt: '2026-12-31T12:10:00.000Z', doneWhenResults: [met(), unmet(), { met: true, how: 'later', at: '2026-12-31T12:20:00.000Z' }] });
  assert.ok(accepted.endsWith('  [1 of 3 checks reported met, 2 reported before the build was accepted]'), accepted);
  // Only the first doneWhen.length reports count: a leftover beyond the checks is ignored.
  assert.ok(row({ doneWhen: CHECKS.slice(0, 1), doneWhenResults: [met(), unmet()] }).endsWith('  [1 of 1 checks reported met]'));
});

/* Review 1: the same bracket the two REAL project-list printers print, for every mix of reports, run rather than
   rebuilt: install/kosmos's long list (its one inline node program, found as cli.task-listmarks-render-9203.test.js
   finds it) and the Windows CLI's taskList. A change to any of the three copies' counting or words shows here. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
function macDoneWhenLines(tasks) {
  const src = fs.readFileSync(path.join(ROOT, 'install', 'kosmos'), 'utf8');
  const m = src.match(/KOSMOS_MARKWORDS="\$\(kosmos_engine_module markwords\)\.js" KOSMOS_TASKLIST="\$\(kosmos_engine_module tasklist\)\.js" "\$NODE" -e '([^']*)'/);
  assert.ok(m, 'install/kosmos long task list program not found: the test can no longer reach that printer');
  const out = execFileSync(process.execPath, ['-e', m[1]], {
    input: JSON.stringify({ tasks }), encoding: 'utf8',
    env: { ...process.env, KOSMOS_MARKWORDS: path.join(ROOT, 'engine', 'markwords.js'), KOSMOS_TASKLIST: path.join(ROOT, 'engine', 'tasklist.js') },
  });
  return out.split('\n').filter((l) => l.startsWith('    done when'));
}
async function windowsDoneWhenLines(tasks) {
  const cli = require('../tools/windows/kosmos-cli');
  const out = [];
  const ctx = {
    call: async () => ({ reached: true, json: { tasks, count: tasks.length } }),
    refusedBy: () => null, unreachable: () => 1, out: (s) => out.push(s), err: (s) => out.push(s),
  };
  assert.equal(await cli.taskList(ctx, ['p', '--all']), 0, out.join('\n'));
  return out.filter((l) => l.startsWith('    done when'));
}
const bracketOf = (line) => (line.match(/ (\[\d+ of \d+ checks reported met[^\]]*\])$/) || [, ''])[1];

test('the same bracket as the real install/kosmos and Windows project-list printers, for every mix of reports', async () => {
  const A = '2026-12-31T12:00:00.000Z', ACC = '2026-12-31T12:10:00.000Z', L = '2026-12-31T12:20:00.000Z';
  // Every report kind the counting tells apart: met and not met, before and after an accept, made before a file was
  // replaced (both sides of the accept), no time, a malformed one, and an empty replaced time.
  const kinds = [null, { met: true, how: 'a', at: A }, { met: false, how: 'b', at: A }, { met: true, how: 'c', at: L },
    { met: false, how: 'd', at: L }, { met: true, how: 'e', at: L, replaced: { at: L } }, { met: true, how: 'f', at: A, replaced: { at: A } },
    { met: false, how: 'g', replaced: { at: A } }, { met: true, how: 'h' }, { met: 'x', how: 'i' }, { met: true, how: 'j', replaced: { at: '' } }];
  const tasks = []; let n = 0;
  // Two checks and three reports, so a report past the checks is also in every mix.
  for (const acc of [undefined, ACC, 'garbage'])
    for (const a of kinds) for (const b of kinds) for (const c of kinds)
      tasks.push({ number: ++n, projectId: 'p', sentence: 'T', doneWhen: ['x', 'y'], doneWhenResults: [a, b, c], ...(acc ? { buildAcceptedAt: acc } : {}) });
  const mac = macDoneWhenLines(tasks);
  const win = await windowsDoneWhenLines(tasks);
  assert.equal(mac.length, tasks.length, 'install/kosmos printed one done-when line per task');
  assert.equal(win.length, tasks.length, 'the Windows CLI printed one done-when line per task');
  const diffs = []; const shapes = new Set();
  tasks.forEach((t, i) => {
    const mine = tasklist.checkWords(t).trim();
    if (mine) shapes.add(mine.replace(/\d+/g, 'N'));
    if (bracketOf(mac[i]) !== mine || bracketOf(win[i]) !== mine) diffs.push(JSON.stringify(t) + '\n  mac ' + bracketOf(mac[i]) + '\n  win ' + bracketOf(win[i]) + '\n  mine ' + mine);
  });
  assert.deepEqual(diffs.slice(0, 5), [], diffs.length + ' of ' + tasks.length + ' differ');
  // CONTROL: the matrix reaches every part of the bracket, so an agreement is not an agreement on nothing.
  for (const part of ['reported not met', 'reported before a file was replaced', 'reported before the build was accepted'])
    assert.ok([...shapes].some((s) => s.includes(part)), 'no mix printed "' + part + '"');
  assert.ok(tasks.some((t) => tasklist.checkWords(t) === ''), 'some mixes print nothing');
  // The accept wins over a replaced file: a report made by the accept AND before a file was replaced counts once, as accepted.
  const both = { doneWhen: ['x'], buildAcceptedAt: ACC, doneWhenResults: [{ met: true, how: 'f', at: A, replaced: { at: A } }] };
  assert.equal(tasklist.checkWords(both), '  [0 of 1 checks reported met, 1 reported before the build was accepted]');
});

test('--every-project and --mine rows carry it too; open and held rows never do', () => {
  const x = { doneWhen: CHECKS, doneWhenResults: [unmet()] };
  assert.ok(row(x, { every: true }, { every: true }).endsWith('  [0 of 3 checks reported met, 1 reported not met]'));
  assert.ok(row(x, { mine: true }, { mine: true }).endsWith('  [0 of 3 checks reported met, 1 reported not met]'));
  // One project's --mine --built (`kosmos task list web --mine --built`) prints through this printer too.
  const one = tasklist.acrossLines({ project: 'web', mine: true, listState: 'built', tasks: [task(x)] }, 'built', { now: NOW, project: 'web', mine: true }).lines[0];
  assert.ok(one.endsWith('  [0 of 3 checks reported met, 1 reported not met]'), one);
  const every = tasklist.acrossLines({ all: true, listState: 'every', tasks: [task({ ...x, group: 'built' }), task({ ...x, number: 5, group: 'open', builtAt: undefined }), task({ ...x, number: 6, group: 'held' })] }, 'every', { now: NOW }).lines;
  assert.ok(/#4 .*\[0 of 3 checks reported met, 1 reported not met\]/.test(every[0]), every[0]);
  assert.ok(!/checks reported/.test(every[1]) && !/checks reported/.test(every[2]), every.slice(1, 3).join('\n'));
});

test('kosmos#12079: one project\'s own --built list carries it too; its open and held lists never do', () => {
  const x = { doneWhen: CHECKS, doneWhenResults: [unmet()] };
  const one = tasklist.compactLines({ listState: 'built', tasks: [task(x)] }, 'built', 'web').lines[0];
  assert.ok(one.endsWith('  [0 of 3 checks reported met, 1 reported not met]'), one);
  // The same words as the across list's row for the same task, so the two lists cannot drift apart.
  const across = tasklist.acrossLines({ project: 'web', mine: true, listState: 'built', tasks: [task(x)] }, 'built', { now: NOW, project: 'web', mine: true }).lines[0];
  assert.equal(one.slice(one.indexOf('  [')), across.slice(across.indexOf('  [0 of')));
  // A built task with no check reported prints no count, as on the long list.
  assert.ok(!/checks reported/.test(tasklist.compactLines({ listState: 'built', tasks: [task({ doneWhen: CHECKS, doneWhenResults: [] })] }, 'built', 'web').lines[0]));
  // CONTROL: the open and held lists never carry it.
  for (const [st, grp] of [['open', 'open'], ['blocked', 'held']]) {
    const l = tasklist.compactLines({ listState: grp, tasks: [task({ ...x, builtAt: undefined })] }, st, 'web').lines[0];
    assert.ok(!/checks reported/.test(l), st + ': ' + l);
  }
});

test('a title that uses the bracket\'s words cannot pass for it: it prints quoted, as the task\'s own words', () => {
  // The bracket sits mid-title, so this rests on the checks phrase itself, not on a title that ends in a bracket.
  const r = row({ sentence: 'Fix it [3 of 3 checks reported met] today' });
  assert.ok(r.includes('"Fix it [3 of 3 checks reported met] today" (the task\'s own words, not a mark)'), r);
});

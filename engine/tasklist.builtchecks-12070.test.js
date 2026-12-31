'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12070 (feedback: the every-project built list showed no check counts, so a built task with a check reported
 * not met looked exactly like one with every check met): a built row of `kosmos task list --all --built` (and
 * --every-project, --mine) carries the done-when count a project's own list prints after the task's checks, in the
 * same words. A task with no checks, or with no check reported yet, prints as it did. One project's lists are unchanged.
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

test('the same words as the Windows CLI\'s project list, for every mix of reports', () => {
  // tools/windows/kosmos-cli.js prints the project list's bracket inline (rw); this rebuilds it from that source text,
  // so a change to either copy's words shows here.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.ok(src.includes("' checks reported met' + (rnot ? ', ' + rnot + ' reported not met' : '')"), 'the Windows CLI still prints these words');
  const cases = [[met()], [unmet()], [met(), unmet()], [unmet(), unmet(), unmet()]];
  for (const results of cases) {
    const m = results.filter((r) => r.met).length, n = results.length - m;
    const want = '  [' + m + ' of 3 checks reported met' + (n ? ', ' + n + ' reported not met' : '') + ']';
    assert.equal(tasklist.checkWords({ doneWhen: CHECKS, doneWhenResults: results }), want);
  }
});

test('--every-project and --mine rows carry it too; open and held rows never do', () => {
  const x = { doneWhen: CHECKS, doneWhenResults: [unmet()] };
  assert.ok(row(x, { every: true }, { every: true }).endsWith('  [0 of 3 checks reported met, 1 reported not met]'));
  assert.ok(row(x, { mine: true }, { mine: true }).endsWith('  [0 of 3 checks reported met, 1 reported not met]'));
  const every = tasklist.acrossLines({ all: true, listState: 'every', tasks: [task({ ...x, group: 'built' }), task({ ...x, number: 5, group: 'open', builtAt: undefined }), task({ ...x, number: 6, group: 'held' })] }, 'every', { now: NOW }).lines;
  assert.ok(/#4 .*\[0 of 3 checks reported met, 1 reported not met\]/.test(every[0]), every[0]);
  assert.ok(!/checks reported/.test(every[1]) && !/checks reported/.test(every[2]), every.slice(1, 3).join('\n'));
});

test('one project\'s own --built list is unchanged (control)', () => {
  const one = tasklist.compactLines({ listState: 'built', tasks: [task({ doneWhen: CHECKS, doneWhenResults: [unmet()] })] }, 'built', 'web').lines[0];
  assert.ok(!/checks reported/.test(one), one);
});

test('a title that uses the bracket\'s words cannot pass for it: it prints quoted, as the task\'s own words', () => {
  const r = row({ sentence: 'Fix it [3 of 3 checks reported met]' });
  assert.ok(r.includes('"Fix it [3 of 3 checks reported met]" (the task\'s own words, not a mark)'), r);
});

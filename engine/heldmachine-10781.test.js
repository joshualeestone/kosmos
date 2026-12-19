'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 3c: the Computer page's "Claude Code for your agents" row (engine/machine.js heldClaudeCheck):
 * which copy the agents run and how the board's last check for a newer one went. Hidden on a board that never holds.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');
const held = require('./heldclaude');
const fetch = require('./heldfetch');
const machine = require('./machine');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldmachine-10781-'));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');   // machine.check() reads login items; never the real ones
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');              // nor the real data folder
const NOW = Date.parse('2026-12-19T12:00:00Z');
const HOUR = 3600000;
let n = 0;

function board({ on = true, held: h = 0, own = 0, note = null } = {}) {
  const r = path.join(SANDBOX, 'b' + (n++), held.DIR);
  fs.mkdirSync(path.join(r, '2.1.353'), { recursive: true });
  fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  fs.writeFileSync(path.join(r, 'current'), '2.1.353\n');
  for (let i = 0; i < h; i++) held.record('held' + i, { copy: 'held', version: '2.1.353', why: held.WHY.HELD }, { root: r });
  for (let i = 0; i < own; i++) held.record('own' + i, { copy: 'own', version: '2.1.353', why: held.WHY.BELOW_REQUIRED }, { root: r });
  if (note) fs.writeFileSync(path.join(r, 'refresh.json'), JSON.stringify(note));
  return r;
}
const row = (r) => machine.heldClaudeCheck({ heldRoot: r, now: NOW });
const ago = (h) => new Date(NOW - h * HOUR).toISOString();

test('no row on a board that never holds (every board today)', () => {
  assert.strictEqual(row(board({ on: false })), null);
  assert.strictEqual(row(path.join(SANDBOX, 'nothing-here')), null);
});

test('the row is its own report field: an attention row is not counted by the first-run counts', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3 } });
  const report = machine.check({ heldRoot: r, now: NOW, pmset: '', runner: () => ({ ok: false, stdout: '', stderr: '' }) });   // the host's own readings never enter
  assert.strictEqual(report.heldClaude && report.heldClaude.state, 'attention', 'CONTROL: the row is there, asking for attention');
  assert.ok(!report.checks.some((c) => c.key === 'claude-held'), 'not one of the checks');
  assert.strictEqual(report.attention, report.checks.filter((c) => c.state === 'attention').length, 'the count is of the checks alone');
});

test('it says how many agents run which copy', { skip: HOLD_OFFERED }, () => {
  const note = { at: ago(1), done: false, why: 'already-held' };
  assert.match(row(board({ held: 3, own: 1, note })).detail, /^3 agents last started on a held copy of Claude Code, 1 agent on your own\. Kosmos keeps 2\.1\.353 for your agents\. /);
  assert.match(row(board({ held: 1, note })).detail, /^1 agent last started on a held copy of Claude Code\. Kosmos keeps 2\.1\.353 for your agents\. /);
  assert.match(row(board({ own: 2, note })).detail, /^2 agents last started on your own copy of Claude Code\. Kosmos keeps 2\.1\.353 for your agents\. /);
  assert.match(row(board({ note })).detail, /^No agent has a start recorded yet\. /);
});

test('each outcome of the last check, in plain words, with how long ago', { skip: HOLD_OFFERED }, () => {
  const d = (note) => row(board({ held: 1, note })).detail.replace(/^.*?(?=Last result, )/, '');
  assert.strictEqual(d({ at: ago(2), done: false, why: 'already-held' }), 'Last result, 2 hours ago: nothing to move to yet.');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched', version: '2.1.358', was: '2.1.353' }), 'Last result, 1 hour ago: moved to 2.1.358.');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched', version: '2.1.358', was: null }), 'Last result, 1 hour ago: got 2.1.358.');
  assert.strictEqual(d({ at: ago(0), done: true, why: 'hold-limit', version: '2.1.362' }), 'Last result, just now: moved to 2.1.362; a newer Claude Code had been out for 3 days.');
  assert.strictEqual(d({ at: ago(3), done: true, why: 'required-update', version: '2.1.360' }), 'Last result, 3 hours ago: moved to 2.1.360 because Anthropic required it.');
  assert.strictEqual(d({ at: ago(5), done: false, why: 'not-signed-by-anthropic', version: '2.1.360', attempts: 1 }), 'Last result, 5 hours ago: could not get 2.1.360 (it was not signed by Anthropic).');
  assert.strictEqual(d({ at: ago(5), done: false, why: 'download-failed', version: '2.1.360', attempts: 2 }), 'Last result, 5 hours ago: could not get 2.1.360 (the download did not finish), 2 times in a row.');
  assert.strictEqual(d({ at: ago(1), done: false, why: 'something-new' }), 'Last result, 1 hour ago: could not get a newer one (it did not work).');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched', was: '2.1.353' }), 'Last result, 1 hour ago: moved to a newer one.');
  assert.strictEqual(d({ at: ago(1), done: false, why: 'passed-file-unreadable', attempts: 7 }), 'Last result, 1 hour ago: could not read the list of tested versions; Kosmos still moves to a newer Claude Code once it has been out for 3 days.');
  assert.strictEqual(d({ at: ago(1), done: false, why: 'manifest-unreadable', version: '2.1.360', attempts: 2 }), 'Last result, 1 hour ago: could not get 2.1.360 (Anthropic has not published it yet, or its details could not be read), 2 times in a row.');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched', version: '2.1.353', repaired: true }), 'Last result, 1 hour ago: put back 2.1.353, which was missing or damaged.');
});

test('attention when the same failure repeats 3 times, or nothing written for a day and one more check; unknown before the first check', { skip: HOLD_OFFERED }, () => {
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 2 } })).state, 'ok', 'CONTROL: twice is not yet');
  const rep3 = row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3 } }));
  assert.strictEqual(rep3.state, 'attention');
  assert.match(rep3.detail, /^Needs a look\. /, 'the words say it (the page hides the mark from screen readers)');
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'passed-file-unreadable', attempts: 9 } })).state, 'ok', 'our own list failing never asks for attention');
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'manifest-unreadable', version: '2.1.360', attempts: 9 } })).state, 'ok', 'a version not published yet never asks for attention');
  const ok32Board = board({ held: 1, note: { at: ago(32), done: false, why: 'already-held' } });
  fs.utimesSync(path.join(ok32Board, 'settings.json'), new Date(NOW - 100 * HOUR), new Date(NOW - 100 * HOUR));
  const ok32 = row(ok32Board);
  assert.strictEqual(ok32.state, 'ok', 'CONTROL: 32 hours (a day\'s wait, a check and a long download) is not yet');
  assert.doesNotMatch(ok32.detail, /Needs a look/);
  const staleBoard = board({ held: 1, note: { at: ago(34), done: false, why: 'already-held' } });
  fs.utimesSync(path.join(staleBoard, 'settings.json'), new Date(NOW - 100 * HOUR), new Date(NOW - 100 * HOUR));   // the hold on long before
  const stale = row(staleBoard);
  assert.strictEqual(stale.state, 'attention');
  assert.match(stale.detail, /^Needs a look\. .*Nothing newer has been recorded for over a day; Kosmos checks every 6 hours\. This is expected if this computer was asleep or Kosmos was not running; otherwise, restarting Kosmos starts the checks again\.$/);
  const first = row(board({ held: 1 }));
  assert.strictEqual(first.state, 'unknown');
  assert.match(first.detail, /^Not checked yet\. .*Kosmos has not recorded a check for a newer Claude Code yet\.$/);
  const never = board({ held: 1 });
  fs.utimesSync(path.join(never, 'settings.json'), new Date(NOW - 40 * HOUR), new Date(NOW - 40 * HOUR));
  const neverRow = row(never);
  assert.strictEqual(neverRow.state, 'attention', 'the hold on for over a day with nothing recorded');
  assert.match(neverRow.detail, /^Needs a look\. .*has not recorded a check .*restarting Kosmos starts the checks again\.$/);
  const corrupt = board({ held: 1 });
  fs.writeFileSync(path.join(corrupt, 'refresh.json'), '{ not json');
  assert.match(row(corrupt).detail, /^Could not read the last result\. /, 'a spoken state word, and a check did run');
  assert.doesNotMatch(row(corrupt).detail, /Not checked yet/);
  assert.strictEqual(row(board({ held: 1, note: { at: 'not a time', done: false, why: 'already-held' } })).state, 'unknown');
});

test('with the hold off but an agent still on a held copy, the row says checking has stopped, not an old check', () => {
  const r = board({ on: false, held: 1, note: { at: ago(200), done: false, why: 'already-held' } });
  const got = row(r);
  assert.ok(got, 'an agent still runs a held copy');
  assert.strictEqual(got.state, 'ok');
  assert.match(got.detail, /The hold is off, so Kosmos no longer checks for a newer one, and each agent moves to your own copy when it next starts\.$/);
  assert.doesNotMatch(got.detail, /Last result/);
});

test('the page draws the row after the checks, escaped, and leaves it out when the field is absent', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const cut = (from, to) => { const i = html.indexOf(from); const j = html.indexOf(to, i); assert.ok(i >= 0 && j > i, 'found ' + from); return html.slice(i, j); };
  const src = cut('function esc(s) {', '\n}\n') + '\n}\n' + cut('const CHK_CLASS = ', '/* The controls the machine rows carry');
  const ctx = { windowsCopy: () => '' };
  vm.runInNewContext(src + '\nthis.machineRows = machineRows;', ctx);
  const ordinary = { key: 'sleep', state: 'ok', title: 'This Mac does not go to sleep', detail: '' };
  const drawn = ctx.machineRows({ checks: [ordinary], heldClaude: { key: 'claude-held', state: 'attention', title: 'Claude Code for your agents', detail: 'Needs a look. <b>x</b>' } });
  assert.ok(drawn.indexOf('This Mac does not go to sleep') < drawn.indexOf('Claude Code for your agents'), 'after the checks');
  assert.match(drawn, /class="chk att"/);
  assert.match(drawn, /Needs a look\. &lt;b&gt;x&lt;\/b&gt;/, 'escaped');
  assert.doesNotMatch(ctx.machineRows({ checks: [ordinary] }), /Claude Code for your agents/, 'absent field, no row');
  assert.doesNotMatch(ctx.machineRows({ checks: [ordinary], heldClaude: null }), /Claude Code for your agents/, 'null, no row');
});

test('edges: a result from before the hold went on again, a future time, the hold off with only own copies, a required repair', { skip: HOLD_OFFERED }, () => {
  const old = board({ held: 1, note: { at: ago(40), done: false, why: 'already-held' } });
  fs.utimesSync(path.join(old, 'settings.json'), new Date(NOW - 2 * HOUR), new Date(NOW - 2 * HOUR));
  assert.strictEqual(row(old).state, 'ok', 'the hold went on again 2 hours ago: an older result is not late');
  const oldControl = board({ held: 1, note: { at: ago(40), done: false, why: 'already-held' } });
  fs.utimesSync(path.join(oldControl, 'settings.json'), new Date(NOW - 50 * HOUR), new Date(NOW - 50 * HOUR));
  assert.strictEqual(row(oldControl).state, 'attention', 'CONTROL: on for 50 hours, the 40-hour result is late');
  const future = row(board({ held: 1, note: { at: new Date(NOW + 5 * HOUR).toISOString(), done: false, why: 'already-held' } }));
  assert.strictEqual(future.state, 'ok');
  assert.match(future.detail, /Last result, just now: /);
  assert.strictEqual(row(board({ on: false, own: 2, note: { at: ago(1), done: false, why: 'already-held' } })), null, 'nothing held and the hold off: no row');
  assert.match(row(board({ held: 1, note: { at: ago(1), done: true, why: 'required-update', version: '2.1.360', repaired: true } })).detail, /moved to 2\.1\.360 because Anthropic required it\.$/);
});

test('failures that alternate between two versions still ask for attention after 3 in a row; a success ends the streak', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1 });
  const at = (h) => NOW - h * HOUR;
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(18));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(12));
  assert.strictEqual(row(r).state, 'ok', 'CONTROL: twice is not yet');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(6));
  const third = row(r);
  assert.strictEqual(fetch.lastNote(r).attempts, 1, 'the same-failure count restarted with the other version');
  assert.strictEqual(third.state, 'attention', 'three failures in a row, whatever the version');
  assert.match(third.detail, /could not get 2\.1\.362 \(the download did not finish\)\. Kosmos has failed to get a newer one 3 times in a row\.$/, 'the words say why');
  fetch.note(r, { done: false, why: 'already-held', version: '2.1.353' }, at(2));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(1));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(0));
  assert.strictEqual(row(r).state, 'ok', 'nothing to fetch in between ended the streak: two failures since');
});

test('quiet failures neither add to the streak nor end it', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1 });
  const at = (h) => NOW - h * HOUR;
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(18));
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(12));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(6));
  assert.strictEqual(fetch.lastNote(r).failing, 1, 'two quiet results did not count');
  assert.strictEqual(row(r).state, 'ok');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(5));
  fetch.note(r, { done: false, why: 'passed-file-unreadable' }, at(4));
  assert.strictEqual(fetch.lastNote(r).failing, 2, 'a quiet result kept the streak');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(3));
  assert.strictEqual(row(r).state, 'attention', 'three real failures, a quiet one between');
});

test('a quiet last result keeps the streak asking for attention; a streak from before the hold went on again does not count', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1 });
  fs.utimesSync(path.join(r, 'settings.json'), new Date(NOW - 100 * HOUR), new Date(NOW - 100 * HOUR));
  const at = (h) => NOW - h * HOUR;
  for (const h of [18, 12, 6]) fetch.note(r, { done: false, why: 'download-failed', version: h === 12 ? '2.1.362' : '2.1.360' }, at(h));
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(1));
  const quietLast = row(r);
  assert.strictEqual(quietLast.state, 'attention', 'no flip back to ok on a quiet result');
  assert.match(quietLast.detail, /Kosmos has failed to get a newer one 3 times in a row\.$/);
  fs.utimesSync(path.join(r, 'settings.json'), new Date(NOW - 0.5 * HOUR), new Date(NOW - 0.5 * HOUR));
  assert.strictEqual(row(r).state, 'ok', 'the hold went on again after those results: their streak does not count');
});

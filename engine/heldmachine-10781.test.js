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
const machine = require('./machine');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldmachine-10781-'));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');   // machine.check() reads login items; never the real ones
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
  const report = machine.check({ heldRoot: r, now: NOW });
  assert.strictEqual(report.heldClaude && report.heldClaude.state, 'attention', 'CONTROL: the row is there, asking for attention');
  assert.ok(!report.checks.some((c) => c.key === 'claude-held'), 'not one of the checks');
  assert.strictEqual(report.attention, report.checks.filter((c) => c.state === 'attention').length, 'the count is of the checks alone');
});

test('it says how many agents run which copy', { skip: HOLD_OFFERED }, () => {
  const note = { at: ago(1), done: false, why: 'already-held' };
  assert.match(row(board({ held: 3, own: 1, note })).detail, /^3 agents run the held copy of Claude Code \(2\.1\.353\), 1 agent runs your own\. /);
  assert.match(row(board({ held: 1, note })).detail, /^1 agent runs the held copy of Claude Code \(2\.1\.353\)\. /);
  assert.match(row(board({ own: 2, note })).detail, /^2 agents run your own copy of Claude Code\. /);
  assert.match(row(board({ note })).detail, /^No agent has started since the hold went on\. /);
});

test('each outcome of the last check, in plain words, with how long ago', { skip: HOLD_OFFERED }, () => {
  const d = (note) => row(board({ held: 1, note })).detail.replace(/^.*?\. /, '');
  assert.strictEqual(d({ at: ago(2), done: false, why: 'already-held' }), 'Checked 2 hours ago: up to date.');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched', version: '2.1.358' }), 'Checked 1 hour ago: moved to 2.1.358.');
  assert.strictEqual(d({ at: ago(0), done: true, why: 'hold-limit', version: '2.1.362' }), 'Checked just now: moved to 2.1.362, the newest for 3 days.');
  assert.strictEqual(d({ at: ago(3), done: true, why: 'required-update', version: '2.1.360' }), 'Checked 3 hours ago: moved to 2.1.360 because Anthropic required it.');
  assert.strictEqual(d({ at: ago(5), done: false, why: 'not-signed-by-anthropic', version: '2.1.360', attempts: 1 }), 'Checked 5 hours ago: could not get 2.1.360 (it was not signed by Anthropic).');
  assert.strictEqual(d({ at: ago(5), done: false, why: 'download-failed', version: '2.1.360', attempts: 2 }), 'Checked 5 hours ago: could not get 2.1.360 (the download did not finish), 2 times in a row.');
  assert.strictEqual(d({ at: ago(1), done: false, why: 'something-new' }), 'Checked 1 hour ago: could not get a newer one (it did not work).');
  assert.strictEqual(d({ at: ago(1), done: true, why: 'fetched' }), 'Checked 1 hour ago: moved to a newer one.');
});

test('attention when the same failure repeats 3 times, or nothing written for a day and one more check; unknown before the first check', { skip: HOLD_OFFERED }, () => {
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 2 } })).state, 'ok', 'CONTROL: twice is not yet');
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3 } })).state, 'attention');
  assert.strictEqual(row(board({ held: 1, note: { at: ago(1), done: false, why: 'passed-file-unreadable', attempts: 9 } })).state, 'ok', 'our own list failing never asks for attention');
  assert.strictEqual(row(board({ held: 1, note: { at: ago(29), done: false, why: 'already-held' } })).state, 'ok', 'CONTROL: 29 hours (a day\'s wait plus a check) is not yet');
  const stale = row(board({ held: 1, note: { at: ago(31), done: false, why: 'already-held' } }));
  assert.strictEqual(stale.state, 'attention');
  assert.match(stale.detail, /That was over a day ago; the board checks every 6 hours\.$/);
  const first = row(board({ held: 1 }));
  assert.strictEqual(first.state, 'unknown');
  assert.match(first.detail, /The board has not checked for a newer Claude Code yet\.$/);
  assert.strictEqual(row(board({ held: 1, note: { at: 'not a time', done: false, why: 'already-held' } })).state, 'unknown');
});

test('with the hold off but an agent still on a held copy, the row says checking has stopped, not an old check', () => {
  const r = board({ on: false, held: 1, note: { at: ago(200), done: false, why: 'already-held' } });
  const got = row(r);
  assert.ok(got, 'an agent still runs a held copy');
  assert.strictEqual(got.state, 'ok');
  assert.match(got.detail, /The hold is off, so the board no longer checks for a newer one, and each agent moves to your own copy when it next starts\.$/);
  assert.doesNotMatch(got.detail, /Checked/);
});

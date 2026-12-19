'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 3b: when Anthropic refuses a held Claude Code ("needs an update ... is required to continue",
 * then exit 1), the board records the version asked for, and the next start runs the person's own copy instead of
 * the refused one. Measured text from Claude Code 1.0.100's source and the 2.1.353 program.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');
const held = require('./heldclaude');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldupdate-10781-'));
const REFUSAL = 'It looks like your version of Claude Code (2.1.353) needs an update.\n'
  + 'A newer version (2.1.360 or higher) is required to continue.\n\nTo update, please run:\n    claude update\n\n'
  + 'This will ensure you have access to the latest features and improvements.\n';

function board(name, { on = true, current = '2.1.353' } = {}) {
  const r = path.join(SANDBOX, name, held.DIR);
  fs.mkdirSync(path.join(r, current), { recursive: true });
  fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  fs.writeFileSync(path.join(r, 'current'), current + '\n');
  fs.writeFileSync(path.join(r, current, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  return r;
}

test('the refusal screen gives the version asked for, also when a narrow pane wraps it', () => {
  assert.strictEqual(held.screenRequires(REFUSAL), '2.1.360');
  assert.strictEqual(held.screenRequires(REFUSAL.replace('A newer version (2.1.360', 'A newer\nversion\n(2.1.360').replace('or higher) is', 'or\nhigher) is')), '2.1.360');
});

test('the refusal counts only as the last thing on the screen, and only for the held version that was started', () => {
  assert.strictEqual(held.screenRequires(REFUSAL, '2.1.353'), '2.1.360');   // control
  assert.strictEqual(held.screenRequires(REFUSAL, '2.1.341'), null, 'a refusal of another version (shown by the agent\'s own work)');
  const quoted = REFUSAL + Array.from({ length: 13 }, (_, i) => 'later work line ' + i).join('\n') + '\n';
  assert.strictEqual(held.screenRequires(quoted, '2.1.353'), null, 'the words higher up the screen, with the agent\'s work after them');
  const edge = (n) => REFUSAL + Array.from({ length: n }, (_, i) => 'later ' + i).join('\n') + '\n';
  const tail = REFUSAL.split('\n').filter((l) => l.trim()).length;
  assert.strictEqual(held.screenRequires(edge(12 - tail), '2.1.353'), '2.1.360', 'the whole refusal exactly within the last 12 lines');
  assert.strictEqual(held.screenRequires(edge(13 - tail), '2.1.353'), null, 'its first line one past them');
  const two = REFUSAL.replace('(2.1.353) needs', '(2.1.341) needs').replace('2.1.360 or', '2.1.345 or') + REFUSAL;
  assert.strictEqual(held.screenRequires(two, '2.1.353'), '2.1.360', 'two refusals on the screen: the last one, both versions from it');
  const blanks = REFUSAL + '\n\n\n\n\n\n\n\n\n\n\n\n\n\n';
  assert.strictEqual(held.screenRequires(blanks, '2.1.353'), '2.1.360', 'blank lines after it do not push it out');
  assert.strictEqual(held.screenRequires(REFUSAL.replace('2.1.360 or', '2.1.353 or'), '2.1.353'), null, 'an ask at the refused version is not an ask');
});

test('anything else gives nothing: half the screen, an organisation minimum, a version that is not one', () => {
  assert.strictEqual(held.screenRequires('A newer version (2.1.360 or higher) is required to continue.'), null);   // no "needs an update."
  assert.strictEqual(held.screenRequires('It looks like your version of Claude Code (2.1.353) needs an update.'), null);
  assert.strictEqual(held.screenRequires("Your organization requires version '2.1.360' or newer. 2.1.353 is older than the minimum version required by your organization (2.1.360)."), null);
  assert.strictEqual(held.screenRequires(REFUSAL.replace('2.1.360', '../x')), null);
  assert.strictEqual(held.screenRequires(null), null);
});

test('a held copy below the version asked for is not started; at or above it is', { skip: HOLD_OFFERED }, () => {
  const r = board('below');
  assert.strictEqual(held.pick('/own/claude', { root: r }).copy, 'held');   // control: nothing recorded yet
  assert.strictEqual(held.markRequired(r, '2.1.360'), true);
  assert.deepStrictEqual(held.pick('/own/claude', { root: r }), { bin: '/own/claude', copy: 'own', version: '2.1.353', why: held.WHY.BELOW_REQUIRED });
  const at = board('at', { current: '2.1.360' });
  held.markRequired(at, '2.1.360');
  assert.strictEqual(held.pick('/own/claude', { root: at }).copy, 'held');
  const above = board('above', { current: '2.1.361' });
  held.markRequired(above, '2.1.360');
  assert.strictEqual(held.pick('/own/claude', { root: above }).copy, 'held');
});

test('the record keeps the higher ask, takes only plain versions, and is not written while the hold is off', { skip: HOLD_OFFERED }, () => {
  const r = board('keep');
  held.markRequired(r, '2.1.360');
  held.markRequired(r, '2.1.358');
  assert.strictEqual(held.requiredVersion(r), '2.1.360');
  held.markRequired(r, '2.1.362');
  assert.strictEqual(held.requiredVersion(r), '2.1.362');
  assert.strictEqual(held.markRequired(r, '2.1.x'), false);
  assert.strictEqual(held.markRequired(r, '2.1'), false, 'only three-part versions, the shape heldfetch can fetch');
  assert.strictEqual(held.markRequired(r, '2.1.123456'), false, 'and within heldfetch\'s digit limits');
  assert.strictEqual(held.screenRequires(REFUSAL.replace('2.1.360 or', '2.2 or'), '2.1.353'), null);
  fs.writeFileSync(path.join(r, 'required.json'), JSON.stringify({ version: '2.1.360.1' }));
  assert.strictEqual(held.requiredVersion(r), null, 'a hand-edited four-part version is not one heldfetch can fetch');
  const off = board('off', { on: false });
  assert.strictEqual(held.markRequired(off, '2.1.360'), false);
  assert.strictEqual(fs.existsSync(path.join(off, 'required.json')), false);
});

test('the supervisor\'s call: the dead pane\'s screen on stdin records the ask; any other screen records nothing', { skip: HOLD_OFFERED }, () => {
  const cli = path.join(__dirname, 'heldclaude.js');
  const r = board('cli');
  held.record('ag', { copy: 'held', version: '2.1.353', why: held.WHY.HELD }, { root: r });
  execFileSync(process.execPath, [cli, 'required', 'ag', r], { input: 'Worked for 3m\n' });
  assert.strictEqual(held.requiredVersion(r), null);   // control
  execFileSync(process.execPath, [cli, 'required', 'ag', r], { input: 'some output above\n' + REFUSAL });
  assert.strictEqual(held.requiredVersion(r), '2.1.360');
  const own = board('cli-own');
  held.record('ag', { copy: 'own', version: '2.1.353', why: held.WHY.BELOW_REQUIRED }, { root: own });
  execFileSync(process.execPath, [cli, 'required', 'ag', own], { input: REFUSAL });
  assert.strictEqual(held.requiredVersion(own), null, 'an agent whose last start was the person\'s own copy is not about the held one');
  const none = board('cli-none');
  execFileSync(process.execPath, [cli, 'required', 'ag', none], { input: REFUSAL });
  assert.strictEqual(held.requiredVersion(none), null, 'no record of the start, nothing decided');
  const rel = board('cli-rel');
  held.record('ag', { copy: 'held', version: '2.1.353', why: held.WHY.HELD }, { root: rel });
  execFileSync(process.execPath, [cli, 'required', 'ag', 'relative/folder'], { input: REFUSAL, cwd: path.dirname(rel) });
  assert.strictEqual(held.requiredVersion(rel), null);   // a folder that is not absolute is never used
});

test('removing an agent removes the screen its held start kept', () => {
  const data = path.join(SANDBOX, 'forget-data');
  const runs = path.join(data, 'Kosmos', 'runs');
  fs.mkdirSync(runs, { recursive: true });
  for (const ext of ['screen', 'died', 'log']) fs.writeFileSync(path.join(runs, 'sam.' + ext), 'x\n');
  fs.writeFileSync(path.join(runs, 'other.screen'), 'x\n');
  const code = `const c = require(${JSON.stringify(path.join(__dirname, 'crashloop.js'))}); process.stdout.write(String(c.forget('Sam')));`;
  const out = execFileSync(process.execPath, ['-e', code], { env: { ...process.env, AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_HOME: SANDBOX }, encoding: 'utf8' });
  assert.strictEqual(out, 'true');
  assert.deepStrictEqual(fs.readdirSync(runs).sort(), ['other.screen'], 'only that agent\'s files went');
});

test('an ask older than 7 days is not read, so agents go back to the held copy (a real one is recorded again)', { skip: HOLD_OFFERED }, () => {
  const r = board('expiry');
  const day = 86400000;
  const write = (v, age) => fs.writeFileSync(path.join(r, 'required.json'), JSON.stringify({ version: v, at: new Date(Date.now() - age).toISOString() }));
  write('2.1.360', 6 * day);
  assert.strictEqual(held.requiredVersion(r), '2.1.360', 'CONTROL: six days old is still read');
  write('2.1.360', 8 * day);
  assert.strictEqual(held.requiredVersion(r), null, 'eight days old is not');
  assert.strictEqual(held.markRequired(r, '2.1.358'), true);
  assert.strictEqual(held.requiredVersion(r), '2.1.358', 'a new ask replaces an expired higher one');
});

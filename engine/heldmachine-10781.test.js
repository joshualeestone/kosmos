'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 3c: the Computer page's "Claude Code for your agents" row (engine/machine.js heldClaudeCheck):
 * which copy the agents run and how the board's last check for a newer one went. Not shown on Windows.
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
  fs.writeFileSync(path.join(r, '2.1.353', 'claude'), '#!/bin/sh\n', { mode: 0o755 });   // a runnable program, so pick starts the held copy
  fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  fs.writeFileSync(path.join(r, 'current'), '2.1.353\n');
  for (let i = 0; i < h; i++) held.record('held' + i, { copy: 'held', version: '2.1.353', why: held.WHY.HELD }, { root: r });
  for (let i = 0; i < own; i++) held.record('own' + i, { copy: 'own', version: '2.1.353', why: held.WHY.BELOW_REQUIRED }, { root: r });
  if (note) fs.writeFileSync(path.join(r, 'refresh.json'), JSON.stringify(note));
  // The hold went on at a time on this file's own clock (NOW), never the real one: a real time read against NOW drops
  // every result older than the moment the test ran. oldHold() moves it.
  fs.utimesSync(path.join(r, 'settings.json'), new Date(NOW - 8 * HOUR), new Date(NOW - 8 * HOUR));
  return r;
}
const row = (r) => machine.heldClaudeCheck({ heldRoot: r, now: NOW });
const ago = (h) => new Date(NOW - h * HOUR).toISOString();

const rowOn = (r, platform) => machine.heldClaudeCheck({ heldRoot: r, now: NOW, platform });
const OWN_ONLY = 'Your agents use your own copy of Claude Code.';
test('slice 4b: off with nothing held is a row carrying the switch, off; never a row on Windows', () => {
  for (const platform of ['darwin', 'linux']) {
    const got = rowOn(board({ on: false }), platform);
    assert.deepStrictEqual([got.state, got.detail, got.hold], ['ok', OWN_ONLY, { on: false }], platform + ': the place to turn it on is there');
    assert.deepStrictEqual(rowOn(path.join(SANDBOX, 'nothing-here'), platform).hold, { on: false }, platform + ': a board with no held folder yet too');
  }
  assert.strictEqual(rowOn(board({ on: false }), 'win32'), null, 'not offered on Windows');
  assert.strictEqual(rowOn(board({ on: true, held: 1 }), 'win32'), null, 'CONTROL: not even with a settings file saying on');
  assert.deepStrictEqual(rowOn(board({ on: true, held: 1 }), 'darwin').hold, { on: true }, 'CONTROL: on is reported as on');
});

test('the row is its own report field: an attention row is not counted by the first-run counts', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3 } });
  const report = machine.check({ heldRoot: r, now: NOW, pmset: '', runner: () => ({ ok: false, stdout: '', stderr: '' }) });   // the host's own readings never enter
  assert.strictEqual(report.heldClaude && report.heldClaude.state, 'attention', 'CONTROL: the row is there, asking for attention');
  assert.ok(!report.checks.some((c) => c.key === 'claude-held'), 'not one of the checks');
  assert.strictEqual(report.attention, report.checks.filter((c) => c.state === 'attention').length, 'the count is of the checks alone');
});

const FINE = 'Kosmos keeps its own copy of Claude Code for your agents, now version 2.1.353. Yours is left alone.';
const KEEP = ' Your agents keep working on 2.1.353.';
const STALE = 'Needs a look. Kosmos has not looked for a newer version in over a day. If this computer has been on all that time, restart Kosmos.';
const oldHold = (r, h) => { fs.utimesSync(path.join(r, 'settings.json'), new Date(NOW - h * HOUR), new Date(NOW - h * HOUR)); return r; };

test('fine after any result that is not a lasting problem: one short sentence', { skip: HOLD_OFFERED }, () => {
  for (const note of [
    { at: ago(1), done: false, why: 'already-held' },
    { at: ago(1), done: true, why: 'fetched', version: '2.1.358', was: '2.1.353' },
    { at: ago(1), done: true, why: 'hold-limit', version: '2.1.362' },
    { at: ago(1), done: true, why: 'required-update', version: '2.1.360' },
    { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 2, failing: 2 },
    { at: ago(1), done: false, why: 'passed-file-unreadable', attempts: 9 },
    { at: ago(1), done: false, why: 'manifest-unreadable', version: '2.1.360', attempts: 9 },
  ]) {
    const got = row(board({ held: 3, own: 1, note }));
    assert.strictEqual(got.state, 'ok', note.why);
    assert.strictEqual(got.detail, FINE, note.why);
  }
  const none = board({ held: 1, note: { at: ago(1), done: false, why: 'already-held' } });
  fs.unlinkSync(path.join(none, 'current'));
  assert.strictEqual(row(none).detail, 'Kosmos has not got its own copy of Claude Code yet, so your agents use yours.');
});

test('a repeated failure the person can act on asks for attention and says what to do; one they cannot gets the "?" row', { skip: HOLD_OFFERED }, () => {
  const d = (why) => row(board({ held: 1, note: { at: ago(1), done: false, why, version: '2.1.360', attempts: 3, failing: 3 } }));
  assert.deepStrictEqual([d('download-failed').state, d('download-failed').detail], ['attention', 'Needs a look. Kosmos could not get a newer version: the download did not finish. Check this computer\'s internet connection.' + KEEP]);
  assert.deepStrictEqual([d('could-not-write').state, d('could-not-write').detail], ['attention', 'Needs a look. Kosmos could not get a newer version: it could not be saved on this computer. Check that this computer has free space.' + KEEP]);
  for (const [why, words] of [['no-build-for-this-computer', 'there is no build for this computer'], ['checksum-mismatch', 'the download did not match what Anthropic published'], ['not-signed-by-anthropic', 'it was not signed by Anthropic'], ['does-not-start-here', 'it did not start on this computer'], ['something-new', 'it did not work']]) {
    const got = d(why);
    assert.strictEqual(got.state, 'unknown', why);
    assert.strictEqual(got.detail, 'Kosmos could not get a newer version: ' + words + '.' + KEEP, why);
    assert.doesNotMatch(got.detail, /Needs a look/, why);
  }
});

test('nothing recorded for a day, a check and the longest download asks for attention; before the first check the "?" row', { skip: HOLD_OFFERED }, () => {
  const ok32 = row(oldHold(board({ held: 1, note: { at: ago(32), done: false, why: 'already-held' } }), 100));
  assert.strictEqual(ok32.state, 'ok', 'CONTROL: 32 hours (a day\'s wait, a check and a long download) is not yet');
  const stale = row(oldHold(board({ held: 1, note: { at: ago(34), done: false, why: 'already-held' } }), 100));
  assert.deepStrictEqual([stale.state, stale.detail], ['attention', STALE]);
  const first = row(board({ held: 1 }));
  assert.deepStrictEqual([first.state, first.detail], ['unknown', 'Kosmos has not looked for a newer version yet.']);
  const never = row(oldHold(board({ held: 1 }), 40));
  assert.deepStrictEqual([never.state, never.detail], ['attention', STALE], 'the hold on for over a day with nothing recorded');
  const corrupt = board({ held: 1 });
  fs.writeFileSync(path.join(corrupt, 'refresh.json'), '{ not json');
  assert.deepStrictEqual([row(corrupt).state, row(corrupt).detail], ['unknown', 'Kosmos could not read when it last looked for a newer version.']);
  assert.strictEqual(row(board({ held: 1, note: { at: 'not a time', done: false, why: 'already-held' } })).state, 'unknown');
  const both = row(oldHold(board({ held: 1, note: { at: ago(40), done: false, why: 'not-signed-by-anthropic', version: '2.1.360', attempts: 3 } }), 100));
  assert.strictEqual(both.detail, STALE, 'late outranks a failure the person cannot act on');
  const dl = row(oldHold(board({ held: 1, note: { at: ago(40), done: false, why: 'download-failed', version: '2.1.360', attempts: 3 } }), 100));
  assert.match(dl.detail, /internet connection/, 'a failure the person can act on outranks late');
});

test('with the hold off but an agent still on a held copy, one sentence on what happens next', () => {
  const got = rowOn(board({ on: false, held: 1, note: { at: ago(200), done: false, why: 'already-held' } }), 'darwin');
  assert.deepStrictEqual([got.state, got.detail, got.hold], ['ok', 'Each agent goes back to your own copy of Claude Code when it next starts.', { on: false }]);
  const none = rowOn(board({ on: false, own: 2, note: { at: ago(1), done: false, why: 'already-held' } }), 'darwin');
  assert.deepStrictEqual([none.detail, none.hold], [OWN_ONLY, { on: false }], 'nothing held and the hold off: the plain sentence and the switch');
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
  assert.match(drawn, /class="chk chk-att"/);
  assert.doesNotMatch(drawn, /class="(?:[^"]* )?att(?: [^"]*)?"/, 'never the chat attachment card\'s class');
  assert.match(drawn, /Needs a look\. &lt;b&gt;x&lt;\/b&gt;/, 'escaped');
  assert.doesNotMatch(ctx.machineRows({ checks: [ordinary] }), /Claude Code for your agents/, 'absent field, no row');
  assert.doesNotMatch(ctx.machineRows({ checks: [ordinary], heldClaude: null }), /Claude Code for your agents/, 'null, no row');
});

test('edges: a result from before the hold went on again, a future time', { skip: HOLD_OFFERED }, () => {
  assert.strictEqual(row(oldHold(board({ held: 1, note: { at: ago(40), done: false, why: 'already-held' } }), 2)).state, 'ok', 'the hold went on again 2 hours ago: an older result is not late');
  assert.strictEqual(row(oldHold(board({ held: 1, note: { at: ago(40), done: false, why: 'already-held' } }), 50)).state, 'attention', 'CONTROL: on for 50 hours, the 40-hour result is late');
  assert.strictEqual(row(board({ held: 1, note: { at: new Date(NOW + 5 * HOUR).toISOString(), done: false, why: 'already-held' } })).state, 'ok');
});

test('failures that alternate between two versions still count after 3 in a row; nothing to fetch ends the streak', { skip: HOLD_OFFERED }, () => {
  const r = board({ held: 1 });
  const at = (h) => NOW - h * HOUR;
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(18));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(12));
  assert.strictEqual(row(r).state, 'ok', 'CONTROL: twice is not yet');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(6));
  assert.strictEqual(fetch.lastNote(r).attempts, 1, 'the same-failure count restarted with the other version');
  assert.strictEqual(row(r).state, 'attention', 'three failures in a row, whatever the version');
  fetch.note(r, { done: false, why: 'already-held', version: '2.1.353' }, at(2));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(1));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(0));
  assert.strictEqual(row(r).state, 'ok', 'nothing to fetch in between ended the streak: two failures since');
});

test('quiet failures neither add to the streak nor end it, and a quiet last result keeps it', { skip: HOLD_OFFERED }, () => {
  const r = oldHold(board({ held: 1 }), 100);
  const at = (h) => NOW - h * HOUR;
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(20));
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(19));
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(18));
  assert.strictEqual(fetch.lastNote(r).failing, 1, 'two quiet results did not count');
  assert.strictEqual(row(r).state, 'ok');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.360' }, at(12));
  fetch.note(r, { done: false, why: 'passed-file-unreadable' }, at(10));
  assert.strictEqual(fetch.lastNote(r).failing, 2, 'a quiet result kept the streak');
  fetch.note(r, { done: false, why: 'download-failed', version: '2.1.362' }, at(6));
  assert.strictEqual(row(r).state, 'attention', 'three real failures, a quiet one between');
  fetch.note(r, { done: false, why: 'manifest-unreadable', version: '2.1.370' }, at(1));
  const quietLast = row(r);
  assert.deepStrictEqual([quietLast.state, quietLast.detail], ['unknown', 'Kosmos has not been able to get a newer version lately.' + KEEP], 'no flip back to fine; the reason is not known, so nothing to do is named');
  oldHold(r, 0.5);
  assert.strictEqual(row(r).state, 'ok', 'the hold went on again after those results: their streak does not count');
});

test('the design shots show the engine\'s own words', { skip: HOLD_OFFERED }, () => {
  const shots = fs.readFileSync(path.join(__dirname, '..', 'docs', 'browser-checks', 'mobile-shots.js'), 'utf8');
  const at = (r, v) => { fs.writeFileSync(path.join(r, 'current'), v + '\n'); fs.mkdirSync(path.join(r, v), { recursive: true }); fs.writeFileSync(path.join(r, v, 'claude'), '#!/bin/sh\n', { mode: 0o755 }); return r; };
  const words = [
    row(at(board({ held: 1, note: { at: ago(2), done: true, why: 'hold-limit', version: '2.1.362' } }), '2.1.362')).detail,
    row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3, failing: 3 } })).detail,
    row(board({ held: 1, note: { at: ago(1), done: false, why: 'not-signed-by-anthropic', version: '2.1.360', attempts: 3, failing: 3 } })).detail,
    rowOn(board({ on: false }), 'darwin').detail,   // slice 4b: the hold off
    (() => { const g = oldHold(board({ held: 0 }), 1); fs.rmSync(path.join(g, 'current')); return row(g).detail; })(),   // slice 4b: just turned on
  ];
  for (const w of words) assert.ok(shots.includes(w.replace(/'/g, "\\'")), 'the shots carry: ' + w);
});

test('the words follow what the next agent start really gets: the person\'s own copy while the held one is missing, damaged or below what Anthropic requires', { skip: HOLD_OFFERED }, () => {
  const ok = { at: ago(1), done: false, why: 'already-held' };
  const control = board({ held: 1, note: ok });
  assert.strictEqual(held.pick('', { root: control }).copy, 'held', 'CONTROL: the fixture\'s program is runnable, so starts get the held copy');
  assert.strictEqual(row(control).detail, FINE);
  const gone = board({ held: 1, note: ok }); fs.unlinkSync(path.join(gone, '2.1.353', 'claude'));
  assert.deepStrictEqual([row(gone).state, row(gone).detail], ['ok', 'Kosmos\'s own copy of Claude Code is missing or damaged, so your agents use yours until it is put back.']);
  const broken = board({ held: 1, note: ok }); fs.chmodSync(path.join(broken, '2.1.353', 'claude'), 0o644);
  assert.strictEqual(row(broken).detail, row(gone).detail, 'present but not runnable');
  const below = board({ held: 1, note: { at: ago(1), done: false, why: 'manifest-unreadable', version: '2.1.360', attempts: 1 } });
  fs.writeFileSync(path.join(below, 'required.json'), JSON.stringify({ version: '2.1.360', at: new Date().toISOString() }));
  assert.strictEqual(held.pick('', { root: below }).copy, 'own', 'CONTROL: pick sends starts to the person\'s own copy');
  assert.deepStrictEqual([row(below).state, row(below).detail], ['ok', 'Anthropic now requires a newer Claude Code than Kosmos keeps, so your agents use yours until Kosmos gets it.']);
  fs.writeFileSync(path.join(below, 'refresh.json'), JSON.stringify({ at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3, failing: 3 }));
  assert.strictEqual(row(below).detail, 'Needs a look. Kosmos could not get a newer version: the download did not finish. Check this computer\'s internet connection. Meanwhile your agents use your own copy of Claude Code.');
  assert.doesNotMatch(row(below).detail, /keep working on 2\.1\.353/, 'never the held version while starts get the person\'s own');
});

test('a download the server refused is not the connection: the "?" row, no advice', { skip: HOLD_OFFERED }, () => {
  const d = (status) => row(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3, failing: 3, status } }));
  assert.strictEqual(d(null).state, 'attention', 'CONTROL: no answer from the server is the connection');
  assert.deepStrictEqual([d(404).state, d(404).detail], ['unknown', 'Kosmos could not get a newer version: Anthropic\'s server did not send it.' + KEEP]);
  assert.strictEqual(d(403).state, 'unknown');
});

test('slice 4b: just turned on, before the first check writes anything, the row is calm until a download could have finished', { skip: HOLD_OFFERED }, () => {
  const fresh = (h) => { const r = oldHold(board({ held: 0 }), h); fs.rmSync(path.join(r, 'current')); return r; };
  const got = row(fresh(1));
  assert.deepStrictEqual([got.state, got.detail], ['ok', 'Kosmos is getting its own copy of Claude Code. Your agents use yours until it is ready.']);
  const again = oldHold(board({ held: 1 }), 1);   // turned on again with a usable copy already kept
  assert.deepStrictEqual([row(again).state, row(again).detail], ['ok', FINE], 'turned on again: the copy it keeps, never the "?" row');
  assert.strictEqual(row(fresh(4)).state, 'unknown', 'CONTROL: past the longest a download may take, the "?" row again');
  const unread = fresh(1);
  fs.writeFileSync(path.join(unread, 'refresh.json'), 'not json');
  assert.strictEqual(row(unread).state, 'unknown', 'a result Kosmos cannot read is never read as "getting it"');
});

test('slice 4b: agents set to use the person\'s own copy (slice 4a) are named only where the row says Kosmos\'s copy', { skip: HOLD_OFFERED }, () => {
  const ALSO = ' Agents you set to use your own copy still do.';
  const follow = (r, names) => { fs.writeFileSync(path.join(r, 'follow.json'), JSON.stringify({ agents: names })); return r; };
  const ok = { at: ago(1), done: false, why: 'already-held' };
  assert.strictEqual(row(board({ held: 1, note: ok })).detail, FINE, 'CONTROL: nobody follows, no sentence');
  assert.strictEqual(row(follow(board({ held: 1, note: ok }), [])).detail, FINE, 'an empty list is nobody');
  const f = follow(board({ held: 1, note: ok }), ['alice']);
  assert.deepStrictEqual(held.followList(f), ['alice'], 'CONTROL: the engine reads the follower');
  assert.strictEqual(row(f).detail, FINE + ALSO);
  const failing = follow(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3, failing: 3 } }), ['alice']);
  assert.strictEqual(row(failing).detail, 'Needs a look. Kosmos could not get a newer version: the download did not finish. Check this computer\'s internet connection.' + KEEP + ALSO);
  // Rows that already say every agent uses the person's own copy carry no extra line.
  const gone = follow(board({ held: 1, note: ok }), ['alice']); fs.unlinkSync(path.join(gone, '2.1.353', 'claude'));
  assert.doesNotMatch(row(gone).detail, /still do/);
  const below = follow(board({ held: 1, note: { at: ago(1), done: false, why: 'download-failed', version: '2.1.360', attempts: 3, failing: 3 } }), ['alice']);
  fs.writeFileSync(path.join(below, 'required.json'), JSON.stringify({ version: '2.1.360', at: new Date().toISOString() }));
  assert.match(row(below).detail, /Meanwhile your agents use your own copy of Claude Code\.$/);
  const getting = oldHold(follow(board({ held: 0 }), ['alice']), 1); fs.unlinkSync(path.join(getting, '2.1.353', 'claude'));
  assert.strictEqual(row(getting).detail, 'Kosmos is getting its own copy of Claude Code. Your agents use yours until it is ready.');
  assert.doesNotMatch(row(follow(board({ on: false, held: 1 }), ['alice'])).detail, /still do/, 'the hold off: no line, even with a follower');
  const calm = oldHold(follow(board({ held: 1 }), ['alice']), 1);   // just turned on again, a usable copy kept, nothing written yet
  assert.deepStrictEqual([row(calm).state, row(calm).detail], ['ok', FINE + ALSO], 'the calm row says Kosmos\'s copy, so it names them');
  const lately = follow(board({ held: 1, note: { at: ago(1), done: false, why: 'manifest-unreadable', failing: 3 } }), ['alice']);
  assert.deepStrictEqual([row(lately).state, row(lately).detail], ['unknown', 'Kosmos has not been able to get a newer version lately.' + KEEP + ALSO]);
});

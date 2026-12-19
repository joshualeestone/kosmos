'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 1: agents can run Kosmos's own held copy of Claude Code, switched off.
 * 🛑 The red test Splinter asked for (12-11 07:10): Kosmos never starts a held copy without DISABLE_AUTOUPDATER=1.
 * Measured on the card: with the updater on, a held copy updates the person's own install and repoints their launcher
 * within 15 seconds. The supervisor's tmux_new_session (where every pane is made) adds it, keyed on the path.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const BIN_BASH = skipOnWin32('it runs the supervisor (a bash script) through /bin/bash by an absolute POSIX path, which Windows cannot run');
// The hold is not offered on Windows in this slice (win32supervisor never picks a held copy), and Windows has no
// execute bit, so a program's mode cannot make it "not runnable" there.
// Review 3: isOn() is false on Windows by design, so a test that turns the hold on cannot run there.
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');
const POSIX_MODES = skipOnWin32('it marks a file not runnable by its mode, which Windows ignores; the hold is not offered on Windows in this slice');
const held = require('./heldclaude');

const SUP = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
const fnOf = (name) => (SUP.match(new RegExp('\\n' + name + '\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n')) || [''])[0];
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldclaude-10781-'));

/* A held folder with a runnable version, the switch as given. */
function board(name, { on = true, current = '2.1.341', program = true, mode = 0o755 } = {}) {
  const r = path.join(SANDBOX, name, held.DIR);
  fs.mkdirSync(r, { recursive: true });
  if (on !== null) fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  if (current !== null) fs.writeFileSync(path.join(r, 'current'), current + '\n');
  if (program) {
    fs.mkdirSync(path.join(r, '2.1.341'), { recursive: true });
    fs.writeFileSync(path.join(r, '2.1.341', 'claude'), '#!/bin/sh\n', { mode });
  }
  return r;
}
const OWN = '/home/someone/.local/bin/claude';

test('#10781: the held copy is picked only when the hold is on, a version is chosen, and its program runs', { skip: POSIX_MODES }, () => {
  const r = board('all-good');
  assert.deepEqual(held.pick(OWN, { root: r }), { bin: path.join(r, '2.1.341', 'claude'), copy: 'held', version: '2.1.341', why: 'held' });
  // Every other case is the person's own copy, with the reason it is.
  assert.equal(held.pick(OWN, { root: board('off', { on: false }) }).why, 'hold-off');
  assert.equal(held.pick(OWN, { root: board('no-settings', { on: null }) }).why, 'hold-off', 'no settings file is off');
  assert.equal(held.pick(OWN, { root: board('no-current', { current: null }) }).why, 'no-version-chosen');
  assert.equal(held.pick(OWN, { root: board('missing', { current: '2.1.345' }) }).why, 'held-copy-missing');
  assert.equal(held.pick(OWN, { root: board('not-runnable', { mode: 0o644 }) }).why, 'held-copy-not-runnable');
  for (const n of ['off', 'no-settings', 'no-current', 'missing', 'not-runnable']) {
    const got = held.pick(OWN, { root: path.join(SANDBOX, n, held.DIR) });
    assert.equal(got.bin, OWN, `${n}: did not fall back to the person's own copy`);
    assert.equal(got.copy, 'own');
  }
  assert.equal(held.pick(OWN, { root: path.join(SANDBOX, 'no-folder-at-all', held.DIR) }).why, 'hold-off');
});

test('#10781: a pointer that is not a version never leaves the held folder', { skip: HOLD_OFFERED }, () => {
  const r = board('traversal', { current: '../../evil' });
  fs.mkdirSync(path.join(SANDBOX, 'evil'), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, 'evil', 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  const got = held.pick(OWN, { root: r });
  assert.equal(got.bin, OWN);
  assert.equal(got.why, 'no-version-chosen');
  // A bad settings file is off, never on by accident.
  const bad = board('bad-settings'); fs.writeFileSync(path.join(bad, 'settings.json'), '{"on": "yes"}');
  assert.equal(held.pick(OWN, { root: bad }).why, 'hold-off');
});

test('#10781: each start is recorded with its copy and reason, and the count leaves out a board that never held', { skip: HOLD_OFFERED }, () => {
  const r = board('records');
  held.record('ann', held.pick(OWN, { root: r }), { root: r });
  held.record('bo', { bin: OWN, copy: 'own', version: '2.1.341', why: 'held-copy-missing' }, { root: r });
  held.record('cy', { bin: OWN, copy: 'own', version: '2.1.341', why: 'held-copy-missing' }, { root: r });
  assert.deepEqual({ ...held.read('ann', { root: r }), at: null }, { copy: 'held', version: '2.1.341', why: 'held', at: null });
  assert.deepEqual(held.summary({ root: r }), { held: 1, own: 2, why: { 'held-copy-missing': 2 } });
  assert.equal(held.summaryLine({ root: r }), 'claude_copies: held 1, own 2 (held-copy-missing 2)');
  assert.deepEqual(held.summary({ root: r, names: ['ann'] }), { held: 1, own: 0, why: {} }, 'names did not limit the count');
  // A board whose hold is off and never ran a held copy says nothing at all in its report.
  const off = board('never-held', { on: false });
  held.record('dee', held.pick(OWN, { root: off }), { root: off });
  assert.equal(held.summaryLine({ root: off }), null);
  // CONTROL: the same board with a held start on record is counted (the off switch alone does not hide it).
  held.record('eve', { bin: 'x', copy: 'held', version: '2.1.341', why: 'held' }, { root: off });
  assert.equal(held.summaryLine({ root: off }), 'claude_copies: held 1, own 1 (hold-off 1)');
  // A name that could be a path is never written.
  assert.equal(held.record('../x', { copy: 'own', why: 'hold-off' }, { root: r }), false);
});

/* 🛑 THE RED TEST. tmux_new_session from the real supervisor, with tmux replaced by a printer of its arguments. */
function newSession(args) {
  const fake = path.join(SANDBOX, 'tmux-printer');
  fs.writeFileSync(fake, '#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done\n', { mode: 0o755 });
  const script = 'set -u\nPANE_ENV=()\nTMUX_BIN="$1"; shift\n' + fnOf('pane_path_of_env') + fnOf('tmux_new_session') + 'tmux_new_session "$@"\n';
  return execFileSync('/bin/bash', ['-c', script, 'x', fake, ...args], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).split('\n');
}
const autoupdaterOff = (out) => out.some((l, i) => l === '-e' && out[i + 1] === 'DISABLE_AUTOUPDATER=1');

test('#10781: RED TEST: a pane started from a held copy always has DISABLE_AUTOUPDATER=1', { skip: BIN_BASH }, () => {
  assert.ok(fnOf('tmux_new_session'), 'tmux_new_session is not defined in bin/agent-supervisor.sh');
  const heldBin = path.join(SANDBOX, 'b', held.DIR, '2.1.341', 'claude');
  const out = newSession(['-d', '-s', 'ann', '-c', '/w', heldBin, '--dangerously-skip-permissions']);
  assert.ok(autoupdaterOff(out), 'a held copy was started without DISABLE_AUTOUPDATER=1');
  assert.ok(out.indexOf('DISABLE_AUTOUPDATER=1') < out.indexOf(heldBin), 'the setting comes after the command, where tmux does not read it');
  // Behind a prefix (an env -u wrapper, as the chat arm uses) it is still seen.
  assert.ok(autoupdaterOff(newSession(['-d', '-s', 'ann', '/usr/bin/env', '-u', 'X', heldBin])), 'a held copy behind a prefix was started with the updater on');
  // CONTROL: the person's own copy keeps its updater: the setting is NOT added.
  assert.ok(!autoupdaterOff(newSession(['-d', '-s', 'ann', '-c', '/w', OWN, '--dangerously-skip-permissions'])), 'the person\'s own copy had its updater switched off');
});

test('#10781: every pane the supervisor makes goes through tmux_new_session', () => {
  const calls = SUP.split('\n').filter((l) => !/^\s*#/.test(l) && /\bnew-session\b/.test(l));
  // One line, in tmux_new_session itself, with its two calls (with and without its PATH), and nothing else.
  assert.equal(calls.length, 1, 'new-session is called outside tmux_new_session:\n' + calls.join('\n'));
  const uses = calls[0].match(/\bnew-session\b/g).length;
  const carried = (calls[0].match(/"\$(?:TMUX_BIN|_tmux)" new-session \$\{_held_env\[@\]\+"\$\{_held_env\[@\]\}"\} "\$@"/g) || []).length;
  assert.equal(uses, 2, 'tmux_new_session no longer has exactly its two calls');
  assert.equal(carried, uses, 'a new-session call does not carry the held setting');
});

test('#10781: the supervisor asks engine/heldclaude.js for the program right before the claude launch, and records it', { skip: BIN_BASH }, () => {
  const m = SUP.match(/\n( {4}if \[ -n "\$\{_eng:-\}" \] && \[ -f "\$_eng\/heldclaude\.js" \][\s\S]*?\n {4}unset _held\n)( {4}if \[ -n "\$MODEL" \]; then\n {6}launch_pane [^\n]*"\$CLAUDE")/);
  assert.ok(m, 'the held pick is not right before the claude launch');
  const data = path.join(SANDBOX, 'data');
  const app = held.root({ AGENT_WORKFORCE_DATA: data }, process.platform);
  fs.mkdirSync(path.join(app, '2.1.341'), { recursive: true });
  fs.writeFileSync(path.join(app, '2.1.341', 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(app, 'current'), '2.1.341\n');
  const HD = fnOf('held_dir');
  assert.ok(HD, 'held_dir is not defined in the supervisor');
  const run = () => execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\n' + m[1] + 'printf "%s" "$CLAUDE"', 'x', OWN, __dirname, process.execPath],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  // Off (no settings file): the person's own, and no record (a board that never holds gains no files).
  held.record('ann', { copy: 'held', version: '2.1.341', why: 'held' }, { root: app });   // a stale one from before
  assert.equal(run(), OWN);
  assert.equal(held.read('ann', { root: app }), null, 'a start with the hold off left a record (or kept a stale one)');
  fs.writeFileSync(path.join(app, 'settings.json'), '{"on":true}');
  assert.equal(run(), path.join(app, '2.1.341', 'claude'), 'the hold was on and the held copy was not started');
  assert.equal(held.read('ann', { root: app }).copy, 'held');
  // RED TEST (measured, run 48813995651): the held start also gets Kosmos's own settings file keeping the updater off,
  // because the environment setting alone loses to a settings file that turns it on.
  const args = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\n' + m[1] + 'printf "%s|" ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, process.execPath],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(args, '--settings|' + path.join(app, held.NO_UPDATE) + '|', 'a held start is not given the no-update settings file');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app, held.NO_UPDATE), 'utf8')), { env: { DISABLE_AUTOUPDATER: '1' } });
  // ...and it comes after the other settings files on both claude launch lines (the last --settings was measured to win).
  const launches = SUP.split('\n').filter((l) => /^ {6}launch_pane \$\{COMPAT_PREFIX[^\n]*"\$CLAUDE" \$\{MCP_ARGS/.test(l));
  assert.equal(launches.length, 2, 'CONTROL: the two claude launch lines were not found');
  for (const l of launches) assert.ok(l.indexOf('${HELD_ARGS[@]+') > l.indexOf('${PERM_ARGS[@]+') && l.indexOf('${HELD_ARGS[@]+') > l.indexOf('${CHAT_ARGS[@]+'), 'the held settings are not last: ' + l);
  // Splinter 09:43/09:44: a start that already passes its own --settings (the #5406 permission hook and the chat
  // plugin, PERM_ARGS) keeps ONE --settings: that file's content, with the updater off. Losing either one is red.
  const perm = path.join(SANDBOX, 'perm-ann.json');
  const hook = { hooks: { PermissionRequest: [{ hooks: [{ type: 'command', command: '/kosmos/agentpermission allow' }] }] }, enabledPlugins: { 'discord@claude-plugins-official': false }, env: { KEEP: 'x' } };
  fs.writeFileSync(perm, JSON.stringify(hook));
  const withPerm = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4")\n' + m[1] + 'printf "%s|" "$CLAUDE" ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} -- ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, process.execPath, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } }).split('|');
  assert.equal(withPerm[0], path.join(app, '2.1.341', 'claude'), 'CONTROL: the held copy was not started');
  assert.deepEqual(withPerm.slice(1, 4), ['--', '--settings', path.join(app, 'settings', 'ann.json')], 'the start does not pass exactly ONE --settings, the merged one: ' + withPerm.join('|'));
  const merged = JSON.parse(fs.readFileSync(path.join(app, 'settings', 'ann.json'), 'utf8'));
  assert.deepEqual(merged.hooks, hook.hooks, 'the held start lost the permission hook that brings its questions to the person');
  assert.deepEqual(merged.enabledPlugins, hook.enabledPlugins, 'the held start lost its chat plugin switch');
  assert.deepEqual(merged.env, { KEEP: 'x', DISABLE_AUTOUPDATER: '1' }, 'the merged file does not keep the updater off (or dropped the agent\'s own env)');
  // Its own settings unreadable: no held copy, and the agent keeps its own --settings on its own copy.
  fs.writeFileSync(perm, 'not json');
  const badPerm = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4")\n' + m[1] + 'printf "%s|" "$CLAUDE" ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} -- ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, process.execPath, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(badPerm, OWN + '|--settings|' + perm + '|--|', 'an unreadable settings file did not fall back to the own copy with its own --settings');
  assert.equal(held.read('ann', { root: app }).why, held.WHY.NO_SETTINGS);
  // Review 4: the file the pick named is gone by launch (a fake node that names a held copy and a missing file):
  // the own copy starts, and the record says why instead of vanishing.
  fs.writeFileSync(perm, JSON.stringify(hook));
  held.record('ann', { copy: 'held', version: '2.1.341', why: 'held' }, { root: app });   // what the pick itself wrote
  const fakeNode = path.join(SANDBOX, 'fake-node.sh');
  fs.writeFileSync(fakeNode, '#!/bin/sh\nprintf "BIN %s\\nSETTINGS %s\\n" "' + path.join(app, '2.1.341', 'claude') + '" "' + path.join(SANDBOX, 'gone.json') + '"\n', { mode: 0o755 });
  const gone = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4")\n' + m[1] + 'printf "%s|" "$CLAUDE" ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} -- ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, fakeNode, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(gone, OWN + '|--settings|' + perm + '|--|', 'a held copy started although its settings file was gone');
  assert.equal(held.read('ann', { root: app }).why, held.WHY.NO_SETTINGS, 'the fallback left no reason on the board');
  // Review 2026-12-16: the merge reads PERM_ARGS[1] as its one file, so a PERM_ARGS of any other shape is never replaced:
  // the own copy starts with every one of its arguments, and the board says why. CONTROL above: (--settings <file>) is held.
  fs.rmSync(path.join(app, 'settings', 'ann.json'), { force: true });
  const odd = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4" --extra x)\n' + m[1] + 'printf "%s|" "$CLAUDE" ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} -- ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, process.execPath, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(odd, OWN + '|--settings|' + perm + '|--extra|x|--|', 'a held start dropped an argument PERM_ARGS carried: ' + odd);
  assert.equal(held.read('ann', { root: app }).why, held.WHY.ARGS_SHAPE, 'the odd-shape fallback did not say its own reason');
  assert.equal(fs.existsSync(path.join(app, 'settings', 'ann.json')), false, 'an odd-shape start still wrote a merged settings file');
  // An answer naming a program by a bare name is the pick's own answer, recorded by the pick: the supervisor leaves the
  // record alone rather than calling it could-not-pick. CONTROL: the record the pick wrote is still there afterwards.
  held.record('ann', { copy: 'own', version: null, why: 'hold-off' }, { root: app });
  const bareNode = path.join(SANDBOX, 'bare-node.sh');
  fs.writeFileSync(bareNode, '#!/bin/sh\nprintf "BIN claude\\n"\n', { mode: 0o755 });
  execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=()\n' + m[1], 'x', 'claude', __dirname, bareNode],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(held.read('ann', { root: app }).why, 'hold-off', 'a bare-name answer was overwritten as could-not-pick');
  assert.deepEqual(fs.readdirSync(path.join(app, 'agents')).filter((n) => n.startsWith('.')), [], 'the fallback record left a temp file');
  // Removing the agent removes its merged file too.
  held.record('ann', { copy: 'held', version: '2.1.341', why: 'held' }, { root: app });
  assert.equal(held.forget('ann', { root: app }), true);
  assert.equal(fs.existsSync(path.join(app, 'settings', 'ann.json')), false, 'a removed agent\'s merged settings file was left');
  // A held copy whose settings file cannot be written is not started: the person's own copy, said on the board.
  fs.rmSync(path.join(app, held.NO_UPDATE));
  fs.mkdirSync(path.join(app, held.NO_UPDATE));   // a folder in its place: the write fails
  assert.equal(run(), OWN, 'a held copy started without its no-update settings');
  assert.equal(held.read('ann', { root: app }).why, held.WHY.NO_SETTINGS);
  fs.rmdirSync(path.join(app, held.NO_UPDATE));
  // Review 5: the merged file's write failing the same way (a folder in its place) leaves no temp file, in either folder.
  fs.writeFileSync(perm, JSON.stringify(hook));
  fs.rmSync(path.join(app, 'settings', 'ann.json'), { force: true });
  fs.mkdirSync(path.join(app, 'settings', 'ann.json'), { recursive: true });
  const blocked = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4")\n' + m[1] + 'printf "%s|" "$CLAUDE" ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} -- ${HELD_ARGS[@]+"${HELD_ARGS[@]}"}', 'x', OWN, __dirname, process.execPath, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(blocked, OWN + '|--settings|' + perm + '|--|', 'a held copy started although its merged settings could not be written');
  for (const dir of [app, path.join(app, 'settings')]) assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), [], 'a temp file was left in ' + dir);
  fs.rmdirSync(path.join(app, 'settings', 'ann.json'));
  // ...and when it is written, it is as private as its source.
  fs.writeFileSync(path.join(app, 'settings.json'), '{"on":true}');
  run(); execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\nPERM_ARGS=(--settings "$4")\n' + m[1], 'x', OWN, __dirname, process.execPath, perm],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data, HOME: path.join(SANDBOX, 'home') } });
  assert.equal(fs.statSync(path.join(app, 'settings', 'ann.json')).mode & 0o077, 0, 'the merged settings file is readable by others');
  // A missing engine file never stops the start: the person's own copy, as before.
  const noEng = execFileSync('/bin/bash', ['-c', 'set -u\n' + HD + 'SESSION=ann\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\n' + m[1] + 'printf "%s" "$CLAUDE"', 'x', OWN, path.join(SANDBOX, 'no-engine'), process.execPath],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data } });
  assert.equal(noEng, OWN);
});

test('#10781: kosmos agent list carries which copy an agent started on, and says nothing while the hold is off', { skip: HOLD_OFFERED }, () => {
  const clilists = require('./clilists');
  const ours = { name: 'Ann', cardWord: 'Working', isNamedOurs: true };
  const row = (copy) => clilists.rosterRow(ours, null, null, Date.now(), null, copy);
  const heldRow = row({ copy: 'held', version: '2.1.341', why: 'held' });
  assert.equal(heldRow.claudeCopy, 'held');
  assert.equal(heldRow.claudeCopyVersion, '2.1.341');
  assert.ok(clilists.agentLines([heldRow]).lines.some((l) => /held Claude Code 2\.1\.341/.test(l)), 'the held copy is not said');
  // Falling back while the hold is on is said, with its reason.
  const lost = row({ copy: 'own', version: '2.1.341', why: 'held-copy-missing' });
  assert.equal(lost.claudeCopy, 'own');
  assert.ok(clilists.agentLines([lost]).lines.some((l) => /its own Claude Code, not Kosmos's held copy \(held-copy-missing\)/.test(l)), 'a fallback was silent');
  // The hold off, no record, or a stranger's card: nothing at all (a board that never held is unchanged).
  const offBoard = board('list-off', { on: false });
  held.record('Ann', { copy: 'own', version: null, why: 'hold-off' }, { root: offBoard });   // an old record, hold now off
  for (const [what, r] of [['hold off', row(held.shown('Ann', { root: offBoard }))], ['no record', row(null)],
    ['not ours', clilists.rosterRow({ ...ours, isNamedOurs: false }, null, null, Date.now(), null, { copy: 'held', version: '2.1.341', why: 'held' })]]) {
    assert.equal(r.claudeCopy, undefined, `${what}: a copy was said`);
    assert.ok(!clilists.agentLines([r]).lines.some((l) => /Claude Code/.test(l)), `${what}: a line was added`);
  }
});

test('#10781: the feedback report header carries the count when the hold matters, and nothing otherwise', { skip: HOLD_OFFERED }, () => {
  const data = path.join(SANDBOX, 'report-data');
  const env = { AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_HOME: path.join(SANDBOX, 'report-home') };
  const r = held.root(env, process.platform);
  // restampVersion is the exported path that writes the header's stamped lines (versionLines) into a kept header.
  const script = 'process.stdout.write(require(process.argv[1]).restampVersion("---\\ndate: 2026-12-11\\nclaude_copies: held 9, own 9\\ngenerated_at: x\\n---\\n"))';
  const lines = () => execFileSync(process.execPath, ['-e', script, path.join(__dirname, 'feedback.js')], { encoding: 'utf8', env: { ...process.env, ...env } }).split('\n');
  assert.ok(lines().some((l) => /^version: /.test(l)), 'CONTROL: the header was not restamped at all');
  assert.ok(!lines().some((l) => /^claude_copies: /.test(l)), 'a board that never held got a line (or a stale one was kept)');
  fs.mkdirSync(r, { recursive: true });
  fs.writeFileSync(path.join(r, 'settings.json'), '{"on":true}');
  held.record('ann', { copy: 'own', version: null, why: 'no-version-chosen' }, { root: r });
  assert.ok(lines().includes('claude_copies: held 0, own 1 (no-version-chosen 1)'), 'the count is not in the header: ' + JSON.stringify(lines()));
  assert.equal(lines().filter((l) => /^claude_copies: /.test(l)).length, 1, 'the header holds more than one count');
});

test('#10781: the supervisor hands the pick its own store root, and that root is the one the board reads', { skip: BIN_BASH }, () => {
  assert.ok(/heldclaude\.js" pick "\$SESSION" "\$CLAUDE" "\$\(held_dir\)"/.test(SUP), 'the pick is not given held_dir');
  const hd = (env, at) => execFileSync('/bin/bash', ['-c', 'set -u\n' + fnOf('held_dir') + 'held_dir', path.join(at, 'bin', 'agent-supervisor.sh')], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', ...env } });
  // A launchd or systemd job gives no AGENT_WORKFORCE_DATA: the installed supervisor's own store root (<root>/bin).
  const store = path.join(SANDBOX, 'store-root');
  fs.mkdirSync(path.join(store, 'bin'), { recursive: true });
  assert.equal(fs.realpathSync(path.dirname(hd({}, store))), fs.realpathSync(store));
  assert.equal(path.basename(hd({}, store)), held.DIR);
  // With it, the board's own rule (store.resolveDataRoot) gives the same folder.
  const data = path.join(SANDBOX, 'with-data');
  assert.equal(hd({ AGENT_WORKFORCE_DATA: data }, store), held.root({ AGENT_WORKFORCE_DATA: data }, process.platform));
});

test('#10781: a token-only agent may not write the held folder (it decides every Claude agent\'s next start)', { skip: BIN_BASH }, () => {
  // The guard's own folder list, as the board and the supervisor both build it (launchPathDirs, no supervisor list).
  const sa = require('./setup-assistant');
  const heldDir = path.join(SANDBOX, 'guard', held.DIR);
  const base = { platform: 'darwin', home: path.join(SANDBOX, 'guard-home'), launchPath: [], panePath: '', ownPath: '', launchFiles: [], launchShared: [] };
  const lookups = { installedSupervisorDir: () => '/x/bin', browserToolDir: () => '/x/tools', permissionSettingsFile: () => '/x/p.json', chatSettingsDir: () => '/x/chat', chatBotsDir: () => '/x/bots' };
  const withHeld = sa.launchPathDirs(path.join(SANDBOX, 'agent'), { ...base, launchLookups: { ...lookups, heldClaudeDir: () => heldDir } });
  const dirs = JSON.stringify(withHeld);
  assert.ok(dirs.includes(heldDir), 'the held folder is not denied to a token-only agent');
  // CONTROL: a folder the lookups do not name is not in it (the check can fail).
  assert.ok(!dirs.includes(path.join(SANDBOX, 'guard', 'other-folder')), 'CONTROL: the list names everything');
  assert.ok(/need\('the held Claude Code folder', look\.heldClaudeDir\(\)\)/.test(fs.readFileSync(path.join(__dirname, 'setup-assistant.js'), 'utf8')), 'the held folder is not among the guard\'s config folders');
});

test('#10781: the agent list says "not recorded" while the hold is on, nothing while it is off; a removed agent is forgotten', { skip: HOLD_OFFERED }, () => {
  const r = board('shown');
  assert.deepEqual(held.shown('zed', { root: r }), { copy: 'unknown', version: null, why: 'not-recorded', at: null });
  fs.writeFileSync(path.join(r, 'settings.json'), '{"on":false}');
  assert.equal(held.shown('zed', { root: r }), null, 'the hold is off and an unrecorded agent was said');
  held.record('zed', { copy: 'held', version: '2.1.341', why: 'held' }, { root: r });
  assert.equal(held.shown('zed', { root: r }).copy, 'held', 'a held start was hidden because the hold is now off');
  assert.equal(held.forget('zed', { root: r }), true);
  assert.equal(held.read('zed', { root: r }), null);
  assert.ok(/require\('\.\/heldclaude'\)\.forget\(clean, \{ removed: true \}\)/.test(fs.readFileSync(path.join(__dirname, 'remove.js'), 'utf8')), 'removing an agent does not forget its record (and its follow-the-newest choice, slice 4a)');
  // A named world's session (name+world) is recorded too.
  assert.equal(held.record('ann+blue', { copy: 'own', why: 'held-copy-missing', version: null }, { root: r }), true);
});

test('#10781: the count leaves the computer with the report: the sent body ends with it, and a report without one is unchanged', { skip: HOLD_OFFERED }, () => {
  const home = path.join(SANDBOX, 'send-home');
  const data = path.join(SANDBOX, 'send-data');
  const env = { ...process.env, AGENT_WORKFORCE_HOME: home, AGENT_WORKFORCE_DATA: data };
  const script = `const f = require(process.argv[1]); const fs = require('fs'); const path = require('path');
    fs.mkdirSync(f.dir(), { recursive: true });
    const head = (extra) => '---\\ndate: 2026-12-11\\ninstall: x\\nversion: 0.8.59\\nplatform: mac\\n' + extra + 'generated_at: y\\n---\\n';
    fs.writeFileSync(f.pathFor('2026-12-11'), head('claude_copies: held 2, own 1 (held-copy-missing 1)\\n') + '\\nwhat went well\\n');
    fs.writeFileSync(f.pathFor('2026-12-10'), head('') + '\\nwhat went well\\n');
    process.stdout.write(JSON.stringify([f.sendBody('2026-12-11'), f.sendBody('2026-12-10')]));`;
  const [withCount, without] = JSON.parse(execFileSync(process.execPath, ['-e', script, path.join(__dirname, 'feedback.js')], { encoding: 'utf8', env }));
  assert.ok(/\nclaude_copies: held 2, own 1 \(held-copy-missing 1\)\n$/.test(withCount), 'the count is not in the sent body: ' + JSON.stringify(withCount));
  assert.ok(!/claude_copies/.test(without), 'a report with no count gained one');
  assert.ok(/what went well/.test(without), 'CONTROL: the report body was not read at all');
});

test('#10781 review 2: a start whose pick gave no answer is recorded as the person\'s own copy, could-not-pick, and counted; the guard is handed the supervisor\'s folder; Windows is never on', { skip: BIN_BASH }, () => {
  const m = SUP.match(/\n( {4}if \[ -n "\$\{_eng:-\}" \] && \[ -f "\$_eng\/heldclaude\.js" \][\s\S]*?\n {4}unset _held\n)/);
  assert.ok(m, 'the pick block is not where it was');
  const data = path.join(SANDBOX, 'nopick');
  const app = held.root({ AGENT_WORKFORCE_DATA: data }, process.platform);
  held.record('ann', { copy: 'held', version: '2.1.341', why: 'held' }, { root: app });
  held.record('bo', { copy: 'held', version: '2.1.341', why: 'held' }, { root: app });
  const run = (eng, name) => execFileSync('/bin/bash', ['-c', 'set -u\n' + fnOf('held_dir') + 'SESSION="$4"\nCLAUDE="$1"\n_eng="$2"\nNODE_BIN="$3"\n' + m[1] + 'printf "%s" "$CLAUDE"', 'x', OWN, eng, process.execPath, name],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AGENT_WORKFORCE_DATA: data } });
  assert.equal(run(path.join(SANDBOX, 'no-engine'), 'ann'), OWN);
  const ann = held.read('ann', { root: app });
  assert.ok(ann && ann.copy === 'own' && ann.why === 'could-not-pick', 'a start on the person\'s own copy with no answer is not recorded as could-not-pick: ' + JSON.stringify(ann));
  assert.deepEqual(fs.readdirSync(path.join(app, 'agents')).filter((f) => f.startsWith('.')), [], 'a temp record was left behind');
  assert.equal(held.summary({ root: app }).own, 1, 'the report does not count the start that could not pick');
  assert.equal(held.read('bo', { root: app }).copy, 'held', 'CONTROL: another agent\'s record was removed');
  assert.ok(/KOSMOS_GUARD_CONFIG_DIRS="\$\{_ls_base:\+\$_ls_base\/launch-secrets\}:\$\(held_dir\)"/.test(SUP), 'the guard is not handed the supervisor\'s held folder');
  const r = board('win');
  assert.equal(held.isOn(r, 'win32'), false, 'the hold reads on under Windows');
  assert.equal(held.isOn(r, 'linux'), true, 'CONTROL: the same folder reads on elsewhere');
});

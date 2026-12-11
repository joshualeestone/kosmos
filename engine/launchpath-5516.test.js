'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273), made outside the home on Windows so the guard's ancestor walk never reads the real ~/.claude (kosmos#8378)

/*
 * #5516: the token-only guard also protects the folders on the PATH an agent starts with. These tests assert the
 * CONFIG WRITTEN, as boardkeychain-4491.test.js does; Claude Code's enforcement of an Edit deny was measured by hand.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'launchpath-5516-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_HOME, { recursive: true });

const setup = require('./setup-assistant');
const store = require('./store');
/* kosmos#8378: the tests below whose subject is absent on Windows skip there, each saying why. */
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const POSIX_GUARD = skipOnWin32('it runs the macOS or Linux guard (platform darwin or linux, through its seam) over folders made on this host, and those guards write their rules and the macOS Seatbelt sandbox for POSIX paths, never a Windows drive path; the Windows guard is tested in engine/tokenguard.win32-5664.test.js');
const NO_PATH_SCAN = skipOnWin32('it checks the launch PATH scan, which Windows does not build yet: launchPathDirs returns its Windows sentence there (kosmos#5664)');
const BIN_BASH = skipOnWin32('it runs the supervisor PATH cleaner (abs_path_only) through /bin/bash by an absolute POSIX path, which Windows cannot run');

fs.mkdirSync(store.ROOT, { recursive: true });
function realOrLeafT(p) { const d = realOr(path.dirname(p)); return path.join(d, path.basename(p)); }
function realOr(p) { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } }
function ruleAbs(p) { return '//' + String(p).replace(/^\/+/, ''); }
function agentDir(name) { const d = path.join(SANDBOX, 'workers', name); fs.mkdirSync(d, { recursive: true }); return d; }
function readSettings(dir) { return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8')); }
function binDir(name) { const d = path.join(SANDBOX, 'bins', name); fs.mkdirSync(d, { recursive: true }); return d; }
// ownPath is pinned in every call: the test process's own PATH is the runner's, not a fixture.
// Review 5: the fixed folders and the install's own program folders are pinned too, so no test depends on this host's
// /opt/homebrew or /usr/local. The W3b test below clears ownProgramDirs to check the real defaults.
const BASE = { platform: 'darwin', dataRoot: store.ROOT, home: process.env.AGENT_WORKFORCE_HOME, runner: 'claude', runnerOf: () => 'claude', ownPath: '/usr/bin:/bin', launchFixed: [], ownProgramDirs: [], launchFiles: [], launchConfigDirs: [], launchTemps: [] };
// Review 7: the same pins for direct launchPathDirs calls.
// launchTemps: the fixtures live under the real temp folder, which must not count as one here.
const PIN = { launchFixed: [], ownProgramDirs: [], launchFiles: [], launchConfigDirs: [], launchTemps: [] };

test('#5516: every folder on the pane PATH is denied to the file tools AND the shell', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-a');
  const a = binDir('claude-bin');
  const b = binDir('brew-bin');
  // launchFixed unpinned here: this checks the real fixed list's RULES only, which do not depend on the host. Whether the
  // guard is whole depends on the host's real folders, so that is asserted on a pinned call below (review 20).
  setup.guardTokenOnlyFolder(dir, 'lp-a', { ...BASE, panePath: [a, b].join(path.delimiter), launchFixed: undefined });
  assert.deepEqual(setup.guardTokenOnlyFolder(agentDir('lp-a-pinned'), 'lp-a-pinned', { ...BASE, panePath: [a, b].join(path.delimiter), ownPath: '' }), { ok: true });
  const s = readSettings(dir);
  for (const d of [a, b]) {
    assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(d))}/**)`), `no Edit deny for ${d}: ${JSON.stringify(s.permissions.deny)}`);
    assert.ok(s.sandbox.filesystem.denyWrite.includes(realOr(d)), `no denyWrite for ${d}`);
  }
  // The plist's fixed folders are covered even when the pane PATH does not name them.
  for (const fixed of ['/opt/homebrew/bin', '/usr/local/bin']) {
    assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(fixed))}/**)`), `no Edit deny for ${fixed}`);
  }
  // And this process's own PATH (the board's, at a board-start refresh).
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr('/bin'))}/**)`), 'the own PATH was not covered');
});

test('#5516: the pane PATH comes from KOSMOS_GUARD_PANE_PATH when the supervisor passes it', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-env');
  const c = binDir('from-env');
  const before = process.env.KOSMOS_GUARD_PANE_PATH;
  process.env.KOSMOS_GUARD_PANE_PATH = c;
  try {
    const r = setup.guardTokenOnlyFolder(dir, 'lp-env', BASE);
    assert.deepEqual(r, { ok: true });
  } finally {
    if (before === undefined) delete process.env.KOSMOS_GUARD_PANE_PATH; else process.env.KOSMOS_GUARD_PANE_PATH = before;
  }
  assert.ok(readSettings(dir).permissions.deny.includes(`Edit(${ruleAbs(realOr(c))}/**)`));
  // CONTROL: without it, that folder is not named (the assertion above can fail).
  const dir2 = agentDir('lp-env-control');
  setup.guardTokenOnlyFolder(dir2, 'lp-env-control', BASE);
  assert.ok(!readSettings(dir2).permissions.deny.includes(`Edit(${ruleAbs(realOr(c))}/**)`));
});

test('#5516: a PATH entry that cannot be covered leaves the guard NOT whole, but the rest of it is still written', { skip: POSIX_GUARD }, () => {
  const TOKEN = require('./boardauth').TOKEN_FILE;
  for (const [label, entry] of [['empty', ''], ['relative', 'bin'], ['dot', '.']]) {
    const dir = agentDir(`lp-bad-${label}`);
    const r = setup.guardTokenOnlyFolder(dir, `lp-bad-${label}`, { ...BASE, panePath: ['/usr/bin', entry].join(path.delimiter) });
    assert.equal(r.ok, false, `${label}: ${JSON.stringify(r)}`);
    assert.match(r.because, /could not cover .*the rest of the guard is in place/);
    // Review 1: an odd PATH must never leave the board token unguarded.
    const s = readSettings(dir);
    assert.ok(s.permissions.deny.includes(`Read(${ruleAbs(path.join(store.ROOT, TOKEN))})`), `${label}: the token deny was not written`);
    assert.equal(s.sandbox.enabled, true, label);
  }
  const dir = agentDir('lp-inside');
  const inside = path.join(dir, 'tools');
  fs.mkdirSync(inside, { recursive: true });
  const r = setup.guardTokenOnlyFolder(dir, 'lp-inside', { ...BASE, panePath: inside });
  assert.equal(r.ok, false, JSON.stringify(r));
  // CONTROL: the same agent with a clean PATH is guarded.
  assert.deepEqual(setup.guardTokenOnlyFolder(dir, 'lp-inside', { ...BASE, panePath: '/usr/bin' }), { ok: true });
});

test('#5516: launchPathDirs resolves symlinks and does not repeat a folder', { skip: NO_PATH_SCAN }, () => {
  const real = binDir('real-bin');
  const link = path.join(SANDBOX, 'bins', 'link-bin');
  fs.symlinkSync(real, link);
  const { dirs, unsafe } = setup.launchPathDirs(agentDir('lp-sym'), { ...PIN, panePath: [link, real].join(path.delimiter), ownPath: '' });
  assert.equal(dirs.filter((d) => d === realOr(real)).length, 1, JSON.stringify(dirs));
  assert.ok(!dirs.includes(link), 'the symlink path itself was kept, not its target');
  assert.deepEqual(unsafe, [], 'an empty board PATH is skipped quietly (review 2); only the pane PATH is held strictly');
});

test('#5516 review 1 and 16: a program on PATH that links into another folder has its own FILE denied there, not the folder', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-link');
  const pathDir = binDir('link-path');
  const realHome = binDir('cellar-like/tool/1.0/bin');
  fs.writeFileSync(path.join(realHome, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(realHome, 'tool'), path.join(pathDir, 'tool'));
  const r = setup.guardTokenOnlyFolder(dir, 'lp-link', { ...BASE, panePath: pathDir });
  assert.deepEqual(r, { ok: true });
  const s = readSettings(dir);
  const file = path.join(realOr(realHome), 'tool');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(file)})`), `the program's file was not covered: ${JSON.stringify(s.permissions.deny)}`);
  // Review 23 (measured): a program's own file goes to the file tools only; the sandbox profile has a size limit and
  // the sandboxed shell cannot write there anyway.
  assert.ok(!s.sandbox.filesystem.denyWrite.includes(file), 'a program file went to the sandbox layer');
  // Review 16: its folder is not denied whole (it can be a project or a package tree).
  assert.ok(!s.permissions.deny.includes(`Edit(${ruleAbs(realOr(realHome))}/**)`) && !s.sandbox.filesystem.denyWrite.includes(realOr(realHome)), 'the program\'s whole folder was denied');
  // CONTROL: without the link, that file is not named.
  const dir2 = agentDir('lp-link-control');
  setup.guardTokenOnlyFolder(dir2, 'lp-link-control', { ...BASE, panePath: binDir('no-link-path') });
  assert.ok(!readSettings(dir2).permissions.deny.includes(`Edit(${ruleAbs(file)})`));
});

test('#5516 review 2: the supervisor cleans the pane PATH with a function this test runs', { skip: BIN_BASH }, () => {
  const sup = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
  const m = sup.match(/\n_phys_dir\(\) \{\n[\s\S]*?\n\}\n_path_left_out\(\) \{[^\n]*\}\nabs_path_only\(\) \{\n[\s\S]*?\n\}\n/);
  assert.ok(m, 'abs_path_only (and the helper it calls) is not defined in the supervisor');
  // Under set -u, as the supervisor runs it (review 19).
  const run = (input, own) => require('child_process').execFileSync('/bin/bash', ['-c', 'set -u\n' + m[0] + '\nabs_path_only "$1" "$2"', 'x', input, own || ''], { encoding: 'utf8' });
  assert.equal(run('/a::rel:/b c:.:/d*'), '/a:/b c:/d*', 'empty, relative and dot entries go; spaces and a * stay literal');
  assert.equal(run('rel:.:'), '/usr/bin:/bin:/usr/sbin:/sbin', 'nothing absolute left: the system default');
  // Review 8: a caller's noglob is left as it was, on or off.
  const fl = (pre) => require('child_process').execFileSync('/bin/bash', ['-c', m[0] + '\n' + pre + '\nabs_path_only /a /b >/dev/null; case "$-" in *f*) echo on ;; *) echo off ;; esac'], { encoding: 'utf8' }).trim();
  assert.equal(fl('set -f'), 'on'); assert.equal(fl('set +f'), 'off');
  // Review 4: the agent's own folder and folders inside it go too, as written and through a link; a sibling with the
  // same prefix stays (CONTROL), and without the folder argument nothing extra goes (CONTROL).
  const own = agentDir('lp-own-path');
  const inside = path.join(own, 'bin');
  fs.mkdirSync(inside, { recursive: true });
  const link = path.join(path.dirname(own), 'lp-own-path-link');
  try { fs.symlinkSync(inside, link); } catch {}
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'fixture: the link was not made');
  const sib = own + '-sibling';
  fs.mkdirSync(sib, { recursive: true });
  const A = binDir('sh-a');
  assert.equal(run(`${A}:${own}:${inside}/:${link}:${sib}`, own), `${A}:${sib}`, 'the agent folder, inside it, or a link into it stayed on the PATH');
  assert.equal(run(`${A}:${own}:${sib}`), `${A}:${own}:${sib}`, 'with no folder given, nothing extra should go');
  // Review 7: a folder not made yet goes (inside the agent folder or not); with no folder given it stays (CONTROL).
  const never = path.join(SANDBOX, 'bins', 'never-made');
  assert.equal(run(`${A}:${path.join(own, 'later')}:${never}:${sib}`, own), `${A}:${sib}`, 'a folder not made yet stayed');
  assert.equal(run(`${A}:${never}`), `${A}:${never}`);
  // Review 7: letter case is ignored, where the disk ignores it (macOS usually).
  const upper = path.join(path.dirname(own), path.basename(own).toUpperCase());
  if (fs.existsSync(upper)) assert.equal(run(`${A}:${upper}:${sib}`, own), `${A}:${sib}`, 'the agent folder in other letter case stayed');
  // Review 6: with the folder given, an entry with a rule-pattern character or a . or .. segment goes too, though each
  // exists; a dotted name that is not a segment stays (CONTROL).
  const X = binDir('x');
  for (const d of ['App (Beta)/bin', 'b*', 'b', 'y', '.hidden', '..y', 'c]', 'c{', 'c!', 'c\\d']) fs.mkdirSync(path.join(X, d), { recursive: true });
  assert.equal(run([A, `${X}/App (Beta)/bin`, `${X}/b*`, `${X}/c]`, `${X}/c{`, `${X}/c!`, `${X}/c\\d`, `${X}/./b`, `${X}/y/../b`, `${X}/..`, `${X}/.hidden`, `${X}/..y`].join(':'), own), `${A}:${X}/.hidden:${X}/..y`, 'an entry the guard cannot name exactly stayed');
  // Review 9: an entry written through a link inside the agent folder that points out of it goes too.
  const outOfOwn = binDir('sh-out-of-own');
  try { fs.symlinkSync(outOfOwn, path.join(own, 'outlink')); } catch {}
  assert.equal(run(`${A}:${path.join(own, 'outlink')}:${outOfOwn}`, own), `${A}:${outOfOwn}`, 'an entry written through a link in the agent folder stayed');
  // Review 10: "/" itself goes (it is above every agent folder).
  assert.equal(run(`${A}:/:${sib}`, own), `${A}:${sib}`, '/ stayed');
  // Review 22: repeated slashes are one ("///" is "/", above every agent folder); a folder that cannot be listed goes;
  // and every entry left out is said on stderr with why (CONTROL: a kept entry is not).
  assert.equal(run(`${A}:///:${sib}`, own), `${A}:${sib}`, '/// stayed');
  const locked = binDir('sh-locked');
  fs.chmodSync(locked, 0o000);
  try {
    if (!(process.getuid && process.getuid() === 0)) assert.equal(run(`${A}:${locked}`, own), A, 'a folder that cannot be listed stayed');
    const err = require('child_process').spawnSync('/bin/bash', ['-c', 'set -u\n' + m[0] + '\nabs_path_only "$1" "$2" >/dev/null', 'x', `${A}:${never}:${locked}`, own], { encoding: 'utf8' }).stderr;
    assert.match(err, /PATH entry .*never-made was left out of the agent pane \(it does not exist yet/, err);
    if (!(process.getuid && process.getuid() === 0)) assert.match(err, /sh-locked was left out of the agent pane \(it cannot be listed\)/, err);
    assert.doesNotMatch(err, /sh-a was left out/, 'a kept entry was said as left out');
  } finally { fs.chmodSync(locked, 0o755); }
  // Review 5: an ancestor goes too.
  assert.equal(run(`${A}:${path.dirname(own)}:${sib}`, own), `${A}:${sib}`, 'an ancestor stayed');
  // The pane AND the guard are given its result.
  // kosmos#10231: the tool folder joins the PATH before the cleaner (engine/supervisor-bunpath-10231.test.js).
  const i = sup.indexOf('_guard_path="$(abs_path_only "$(with_tool_dirs "$_guard_path")" "$WORKDIR")"');
  assert.ok(i > 0, 'the pane PATH is not cleaned');
  const block = sup.slice(i, sup.indexOf('unset _guard_path', i));
  assert.match(block, /\[ "\$RUNNER" = claude \] && PANE_ENV\+=\(-e "PATH=\$_guard_path"\)/, 'the claude pane is not given the cleaned PATH, or other runners get a second PATH key');
  assert.match(block, /KOSMOS_GUARD_PANE_PATH="\$_guard_path"/, 'the guard is not given the same PATH');
  assert.match(block, /KOSMOS_GUARD_RUN_DIRS="\$\(dirname "\$CLAUDE"\):\$\(dirname "\$TMUX_BIN"\):\$_eng:\$\(dirname "\$NODE_BIN"\)"/, 'the guard is not given the claude, tmux, engine and node folders as the supervisor spells them');
  assert.match(block, /_ls_base="\$\{AGENT_WORKFORCE_DATA:-\$\{_app:-\}\}"/, 'the launch-secrets base is not the folder prepare_secret_entry writes');
  assert.match(block, /KOSMOS_GUARD_CONFIG_DIRS="\$\{_ls_base:\+\$_ls_base\/launch-secrets\}(?::\$\(held_dir\))?"/,   // kosmos#10781: and the held Claude Code folder
  'the guard is not given the launch-secrets folder, or is given a bare one');
  assert.match(block, /KOSMOS_GUARD_RUN_PROGS="\$CLAUDE:\$TMUX_BIN:\$NODE_BIN"/, 'the guard is not given the programs the supervisor starts');
  assert.ok(sup.includes('_launch_secret_dir="${AGENT_WORKFORCE_DATA:-$_app}/launch-secrets"'), 'the launch-secrets folder moved: the guard\'s spelling must follow it');
  // Review 20: the spelling evaluates right: a base gives base/launch-secrets, no base gives nothing (never /launch-secrets).
  const ev = (data, app) => require('child_process').execFileSync('/bin/bash', ['-c', 'set -u; AGENT_WORKFORCE_DATA="$1"; _app="$2"; _ls_base="${AGENT_WORKFORCE_DATA:-${_app:-}}"; printf %s "${_ls_base:+$_ls_base/launch-secrets}"', 'x', data, app], { encoding: 'utf8' });
  assert.equal(ev('/d', '/a'), '/d/launch-secrets'); assert.equal(ev('', '/a'), '/a/launch-secrets'); assert.equal(ev('', ''), '');
  assert.match(sup, /#5516: no sender token was minted for \$_roster this launch/, 'a launch with no token skips the PATH guard in silence');
  // Review 8: no later line gives a claude pane a second PATH key (only the codex/gemini/grok line adds one, gated).
  const later = sup.slice(sup.indexOf('unset _guard_path', i)).split('\n').filter((l) => /PANE_ENV\+=\(-e "PATH=/.test(l));
  assert.equal(later.length, 1, 'another PATH key for the pane: ' + JSON.stringify(later));
  const gate = sup.slice(0, sup.indexOf(later[0])).split('\n').reverse().find((l) => /RUNNER/.test(l)) || '';
  assert.match(gate, /codex.*gemini.*grok/, 'the later PATH key is not limited to codex, gemini and grok: ' + gate);
});

test('#5516 review 2: an ancestor of the agent folder is never denied (it would lock the agent out of its own folder)', () => {
  const dir = agentDir('lp-anc');
  const ancestor = path.dirname(dir);
  const r = setup.guardTokenOnlyFolder(dir, 'lp-anc', { ...BASE, panePath: ancestor });
  assert.equal(r.ok, false, JSON.stringify(r));
  const s = readSettings(dir);
  assert.ok(!s.permissions.deny.includes(`Edit(${ruleAbs(realOr(ancestor))}/**)`), 'an ancestor was denied');
  assert.ok(!s.sandbox.filesystem.denyWrite.includes(realOr(ancestor)));
});

test('#5516 review 2: broken links, folders as entries and the scan cap', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('odd-path');
  fs.symlinkSync(path.join(SANDBOX, 'nowhere', 'gone'), path.join(pd, 'broken'));
  fs.mkdirSync(path.join(pd, 'subdir'));
  fs.writeFileSync(path.join(pd, 'a'), ''); fs.writeFileSync(path.join(pd, 'b'), ''); fs.writeFileSync(path.join(pd, 'c'), '');
  const r = setup.launchPathDirs(agentDir('lp-odd'), { ...PIN, panePath: pd, ownPath: '', linkScanMax: 2 });
  assert.ok(r.dirs.includes(realOr(pd)), JSON.stringify(r));
  assert.ok(!r.dirs.includes(realOr(path.join(pd, 'subdir'))) && !r.dirs.includes(realOr(pd) + path.sep + 'subdir'), 'a folder entry was taken as a program folder');
  assert.ok(r.unsafe.some((u) => u.startsWith(realOr(pd)) && u.includes('more than 2 entries')), `the cap was not reported: ${JSON.stringify(r.unsafe)}`);
  // CONTROL: under the cap, no cap note.
  const r2 = setup.launchPathDirs(agentDir('lp-odd2'), { ...PIN, panePath: pd, ownPath: '', linkScanMax: 100 });
  assert.ok(!r2.unsafe.some((u) => u.startsWith(realOr(pd))), JSON.stringify(r2.unsafe));
  // Review 7 and 13: what a dangling link names is denied as a file (whatever is later made there runs by that name),
  // and its folder is not denied whole.
  assert.ok(r2.linkNames.includes(path.join(realOrLeafT(path.join(SANDBOX, 'nowhere')), 'gone')), 'a dangling link\'s target was not denied: ' + JSON.stringify(r2.files));
  assert.ok(!r2.dirs.includes(realOrLeafT(path.join(SANDBOX, 'nowhere'))), 'the dangling target\'s whole folder was denied');
});

test('#5516 review 2: odd entries in the board process PATH are skipped quietly; the pane PATH is held strictly', { skip: NO_PATH_SCAN }, () => {
  const r = setup.launchPathDirs(agentDir('lp-board-odd'), { ...PIN, panePath: '/usr/bin', ownPath: '::rel:/bin' });
  assert.deepEqual(r.unsafe, [], JSON.stringify(r.unsafe));
  assert.ok(r.dirs.includes(realOr('/bin')));
});

test('#5516 review 3: a launch folder whose path the rules cannot carry is reported, but the REST of the guard is written', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-paren');
  const odd = binDir('App (Beta)');
  const r = setup.guardTokenOnlyFolder(dir, 'lp-paren', { ...BASE, panePath: ['/usr/bin', odd].join(path.delimiter) });
  assert.equal(r.ok, false, 'the guard claimed to be whole');
  assert.match(r.because, /could not cover/);
  const s = readSettings(dir);   // written: the guard was not abandoned
  assert.equal(s.sandbox.enabled, true);
  assert.ok(s.sandbox.filesystem.denyWrite.includes(realOr(odd)), 'the shell layer lost the folder too');
  assert.equal(s.permissions.deny.some((x) => x.includes('App (Beta)')), false, 'a rule the syntax cannot carry was written');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr('/usr/bin'))}/**)`), 'the other launch folders lost their rule');
  // CONTROL: the same agent with a plain PATH is whole.
  assert.deepEqual(setup.guardTokenOnlyFolder(agentDir('lp-paren-control'), 'lp-paren-control', { ...BASE, panePath: '/usr/bin' }), { ok: true });
});

test('#5516 review 3: a PATH entry not created yet is resolved through a symlinked parent', () => {
  const dir = agentDir('lp-leaf');
  const link = path.join(SANDBOX, 'link-to-agent');
  try { fs.symlinkSync(dir, link); } catch { /* exists */ }
  // Not created yet, and inside the agent's own folder once the link is followed: must be reported, not denied.
  const r = setup.guardTokenOnlyFolder(dir, 'lp-leaf', { ...BASE, panePath: ['/usr/bin', path.join(link, 'bin-not-yet')].join(path.delimiter) });
  assert.equal(r.ok, false, 'an entry inside the agent folder (through a link, not yet created) was taken as coverable');
  // CONTROL: the same layout with the entry outside the agent folder is whole.
  const out = path.join(SANDBOX, 'link-to-bins');
  try { fs.symlinkSync(path.join(SANDBOX, 'bins'), out); } catch { /* exists */ }
  assert.deepEqual(setup.guardTokenOnlyFolder(agentDir('lp-leaf-control'), 'lp-leaf-control', { ...BASE, panePath: ['/usr/bin', path.join(out, 'not-yet')].join(path.delimiter) }), { ok: true });
});

test('#5516 review 3 (W3b): the folders of the programs the supervisor starts by absolute path are covered too', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-own');
  // kosmos#10590: the chat plugin's folder exists before the guard runs, holding another agent's bot folder.
  const channels = path.join(process.env.AGENT_WORKFORCE_HOME, '.claude', 'channels');
  fs.mkdirSync(path.join(channels, 'discord-another-agent'), { recursive: true });
  const r = setup.guardTokenOnlyFolder(dir, 'lp-own', { ...BASE, panePath: '/usr/bin', ownProgramDirs: undefined, launchFiles: undefined, launchConfigDirs: undefined });
  assert.deepEqual(r, { ok: true });
  const s = readSettings(dir);
  // Review 5: the INSTALLED supervisor's folder (what launchd and the pane run), named from create, not this tree's bin.
  const installed = path.dirname(require('./create').supervisorPath());
  fs.mkdirSync(installed, { recursive: true });
  assert.notEqual(realOr(installed), realOr(path.join(__dirname, '..', 'bin')), 'the fixture cannot tell the installed folder from the source bin');
  // Review 7: and the browser tool's tree, which every claude pane starts by absolute path through --mcp-config.
  for (const d of [installed, path.join(__dirname), path.dirname(process.execPath), require('./agentbrowser').homeDir()]) {
    assert.ok(s.sandbox.filesystem.denyWrite.includes(realOr(d)), 'no denyWrite for ' + d);
    assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(d))}/**)`), 'no Edit deny for ' + d);
  }
  // Review 7: the permission settings file the launch passes with --settings, in both layers.
  const perm = require('./agentpermission').settingsPath();
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOrLeafT(perm))})`), 'no Edit deny for the --settings file');
  assert.ok(s.sandbox.filesystem.denyWrite.includes(realOrLeafT(perm)), 'no denyWrite for the --settings file');
  // kosmos#10565: and the folder of each claude agent's own --settings file (its chat plugin on or off), covered whole.
  const chatDir = path.join(store.ROOT, 'agent-chat');
  assert.ok(s.sandbox.filesystem.denyWrite.includes(realOrLeafT(chatDir)), 'no denyWrite for the agent chat settings folder');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOrLeafT(chatDir))}/**)`), 'no Edit deny for the agent chat settings folder');
  // kosmos#10590: and the chat plugin's folder of every bot's state (another agent's discord-<name> included), whole.
  assert.ok(s.sandbox.filesystem.denyWrite.includes(realOr(channels)), 'no denyWrite for the chat bots folder');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(channels))}/**)`), 'no Edit deny for the chat bots folder');
  // Whole, not one agent's: another agent's folder sits under the denied folder.
  const sibling = realOr(path.join(channels, 'discord-another-agent'));
  assert.ok(s.sandbox.filesystem.denyWrite.some((d) => sibling.startsWith(d + path.sep)), 'another agent\'s chat folder is not under a denied folder');
});

test('#5516 review 5: a PATH folder reached through a link is named both ways in the file-tool rules', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-alias');
  const real = binDir('alias-real');
  const link = path.join(SANDBOX, 'bins', 'alias-link');
  try { fs.symlinkSync(real, link); } catch {}
  assert.deepEqual(setup.guardTokenOnlyFolder(dir, 'lp-alias', { ...BASE, panePath: link }), { ok: true });
  const s = readSettings(dir);
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(real))}/**)`), 'the resolved spelling is missing');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(link)}/**)`), 'the as-written spelling is missing');
  assert.ok(s.sandbox.filesystem.denyWrite.includes(realOr(real)));
  // CONTROL: a folder given by its real path gets no second spelling.
  const dir2 = agentDir('lp-alias-control');
  setup.guardTokenOnlyFolder(dir2, 'lp-alias-control', { ...BASE, panePath: realOr(real) });
  assert.ok(!readSettings(dir2).permissions.deny.includes(`Edit(${ruleAbs(link)}/**)`));
});

test('#5516 review 5 and 8: one refresh pass scans a PATH once for ALL its agents, and no user changes the cached scan', { skip: POSIX_GUARD }, () => {
  const cache = new Map();
  const d = binDir('cache (bin)');   // a pattern character, so the guard adds to its own unsafe list
  fs.writeFileSync(path.join(d, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  const deps = { ...PIN, panePath: d, ownPath: BASE.ownPath, launchCache: cache };   // the key the guard uses
  const a = setup.launchPathDirs(agentDir('lp-cache'), deps);
  const scan = [...cache.values()][0];
  const before = JSON.stringify(scan);
  // A second agent in the same pass: the same scan, not a second one (review 8).
  setup.launchPathDirs(agentDir('lp-cache-2'), deps);
  assert.equal(cache.size, 1, 'a second agent scanned the PATH again');
  assert.equal([...cache.values()][0], scan);
  // An agent for which a scanned folder is uncoverable (it lives inside one) adds its own notes, not the scan's.
  assert.ok(setup.launchPathDirs(path.join(d, 'an-agent'), deps).unsafe.length > 0, 'CONTROL: that agent has notes');
  assert.equal(JSON.stringify(scan), before, 'one agent\'s notes went into the shared scan');
  // Users of the answer (the guard adds its own notes; a caller may change what it was given) leave the scan as it was.
  a.unsafe.push('changed'); a.dirs.push('/changed');
  setup.guardTokenOnlyFolder(agentDir('lp-cache'), 'lp-cache', { ...BASE, panePath: d, launchCache: cache });
  assert.equal(JSON.stringify(scan), before, 'a user of the cached scan changed it');
  const again = setup.launchPathDirs(agentDir('lp-cache'), deps);
  assert.ok(again.dirs.includes(realOr(d)) && !again.dirs.includes('/changed') && !again.unsafe.includes('changed'), JSON.stringify(again));
});

test('#5516 review 7 and 16: every hop of a link chain is denied by name, and a program that resolves into the agent folder is reported, not denied', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('chain-path');
  const hop = binDir('chain-hop');
  const end = binDir('chain-end');
  fs.writeFileSync(path.join(end, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(end, 'tool'), path.join(hop, 'tool'));
  fs.symlinkSync(path.join(hop, 'tool'), path.join(pd, 'tool'));
  const r = setup.launchPathDirs(agentDir('lp-chain'), { ...PIN, panePath: pd, ownPath: '' });
  assert.ok(r.dirs.includes(realOr(pd)), JSON.stringify(r.dirs));
  assert.ok(r.linkNames.includes(path.join(realOr(hop), 'tool')), 'the hop link was not named: ' + JSON.stringify(r.linkNames));
  assert.ok(r.linkNames.includes(path.join(realOr(end), 'tool')), 'the program file was not denied: ' + JSON.stringify(r.files));
  assert.ok(!r.dirs.includes(realOr(hop)) && !r.dirs.includes(realOr(end)), 'a hop or end folder was denied whole');
  assert.deepEqual(r.unsafe, []);
  // A program on PATH that resolves into the agent's own folder: reported, and that folder is not denied.
  const dir = agentDir('lp-into');
  const pd2 = binDir('into-path');
  fs.writeFileSync(path.join(dir, 'mine'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(dir, 'mine'), path.join(pd2, 'mine'));
  const r2 = setup.launchPathDirs(dir, { ...PIN, panePath: pd2, ownPath: '' });
  assert.ok(r2.unsafe.includes(path.join(realOr(pd2), 'mine')), JSON.stringify(r2.unsafe));
  assert.ok(!r2.dirs.includes(realOr(dir)), 'the agent folder was denied');
  // A program whose chain passes through a FILE link inside the agent folder: reported, never named as a rule.
  const pd3 = binDir('into-link-path');
  const outsideFile = path.join(binDir('into-link-out'), 'real');
  fs.writeFileSync(outsideFile, '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(outsideFile, path.join(dir, 'hop'));
  fs.symlinkSync(path.join(dir, 'hop'), path.join(pd3, 'hop'));
  const r3 = setup.launchPathDirs(dir, { ...PIN, panePath: pd3, ownPath: '' });
  assert.ok(r3.unsafe.includes(path.join(realOr(pd3), 'hop')), JSON.stringify(r3));
  assert.ok(!r3.linkNames.includes(path.join(realOr(dir), 'hop')), 'a link in the agent folder became a rule');
  // CONTROL: without that link, nothing is reported.
  fs.unlinkSync(path.join(pd2, 'mine'));
  assert.deepEqual(setup.launchPathDirs(dir, { ...PIN, panePath: pd2, ownPath: '' }).unsafe, []);
});

test('#5516 review 7: a PATH folder that cannot be listed is reported; a missing one is not', { skip: NO_PATH_SCAN || (process.getuid && process.getuid() === 0) }, () => {
  const pd = binDir('unlistable');
  fs.chmodSync(pd, 0o311);
  try {
    const r = setup.launchPathDirs(agentDir('lp-unlist'), { ...PIN, panePath: pd, ownPath: '' });
    assert.ok(r.unsafe.some((u) => u.startsWith(realOr(pd)) && u.includes('could not be listed')), JSON.stringify(r.unsafe));
  } finally { fs.chmodSync(pd, 0o755); }
  const r2 = setup.launchPathDirs(agentDir('lp-unlist'), { ...PIN, panePath: path.join(SANDBOX, 'bins', 'not-there'), ownPath: '' });
  assert.deepEqual(r2.unsafe, [], 'a missing folder was reported');
});

test('#5516 review 7: on macOS a not-yet entry inside the agent folder in other letter case is still uncoverable', () => {
  // The agent folder is not made, so the disk cannot fold the case for us: only the guard's own comparison can.
  const dir = path.join(SANDBOX, 'workers', 'lp-case-absent');
  agentDir('lp-case-parent');
  const shout = path.join(SANDBOX, 'workers', 'LP-CASE-ABSENT', 'later-bin');
  const r = setup.launchPathDirs(dir, { ...PIN, panePath: shout, ownPath: '', platform: 'darwin' });
  assert.ok(r.unsafe.includes(shout), JSON.stringify(r));
  // CONTROL: on a platform whose disks keep case, it is a different folder.
  const r2 = setup.launchPathDirs(dir, { ...PIN, panePath: shout, ownPath: '', platform: 'linux' });
  assert.ok(!r2.unsafe.includes(shout), JSON.stringify(r2));
});

test('#5516 review 8: the claude and tmux folders the supervisor passes are covered, on the PATH or not', { skip: NO_PATH_SCAN }, () => {
  const cl = binDir('claude-home');
  const tm = binDir('tmux-home');
  const was = process.env.KOSMOS_GUARD_RUN_DIRS;
  process.env.KOSMOS_GUARD_RUN_DIRS = [cl, tm, '.', 'half-of-a-name'].join(path.delimiter);   // review 13: "." skipped; review 19: any other relative piece said
  try {
    const r = setup.launchPathDirs(agentDir('lp-run'), { ...PIN, ownProgramDirs: undefined, panePath: '/usr/bin', ownPath: '' });
    for (const d of [cl, tm]) assert.ok(r.dirs.includes(realOr(d)), 'not covered: ' + d);
    assert.ok(!r.unsafe.some((x) => x.includes('"\."')), 'a bare program name made the guard not whole: ' + JSON.stringify(r.unsafe));
    assert.ok(r.unsafe.some((x) => x.includes('"half-of-a-name" is not a full path')), 'a relative piece was dropped silently: ' + JSON.stringify(r.unsafe));
  } finally { if (was === undefined) delete process.env.KOSMOS_GUARD_RUN_DIRS; else process.env.KOSMOS_GUARD_RUN_DIRS = was; }
  // CONTROL: without the variable, neither is named.
  const r2 = setup.launchPathDirs(agentDir('lp-run'), { ...PIN, ownProgramDirs: undefined, panePath: '/usr/bin', ownPath: '' });
  assert.ok(!r2.dirs.includes(realOr(cl)));
});

test('#5516 review 9: a launch input whose place cannot be worked out is said, not silently left out', { skip: NO_PATH_SCAN }, () => {
  const base = { ...PIN, ownProgramDirs: undefined, launchFiles: undefined, panePath: '/usr/bin', ownPath: '' };
  const r = setup.launchPathDirs(agentDir('lp-missed'), { ...base, launchLookups: { browserToolDir: () => null } });
  assert.ok(r.unsafe.some((u) => u.includes('the browser tool')), JSON.stringify(r.unsafe));
  const r2 = setup.launchPathDirs(agentDir('lp-missed'), { ...base, launchLookups: { permissionSettingsFile: () => null } });
  assert.ok(r2.unsafe.some((u) => u.includes('the permission settings file')), JSON.stringify(r2.unsafe));
  // kosmos#10590: the chat bots folder too.
  const r4 = setup.launchPathDirs(agentDir('lp-missed'), { ...base, launchConfigDirs: undefined, launchLookups: { chatBotsDir: () => null } });
  assert.ok(r4.unsafe.some((u) => u.includes('the chat bots folder')), JSON.stringify(r4.unsafe));
  // CONTROL: with every lookup answering, nothing is said about them.
  const r3 = setup.launchPathDirs(agentDir('lp-missed'), base);
  assert.ok(!r3.unsafe.some((u) => u.includes('could not be worked out')), JSON.stringify(r3.unsafe));
});

test('#5516 review 9: a link along a path is followed one name at a time; the folder holding it is covered, or reported when it is the agent\'s own', { skip: NO_PATH_SCAN }, () => {
  // A program whose link target passes through a folder link in the MIDDLE (an "opt"-style layout).
  const pd = binDir('mid-path');
  const cellar = binDir('mid-cellar/tool/1.0/bin');
  fs.writeFileSync(path.join(cellar, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  const opt = binDir('mid-opt');
  fs.symlinkSync(path.join(SANDBOX, 'bins', 'mid-cellar', 'tool', '1.0'), path.join(opt, 'tool'));
  fs.symlinkSync(path.join(opt, 'tool', 'bin', 'tool'), path.join(pd, 'tool'));
  const r = setup.launchPathDirs(agentDir('lp-mid'), { ...PIN, panePath: pd, ownPath: '' });
  // Review 16: the program's file is denied by name; the folder link in the middle needs no rule (a rule on it would
  // cover all it leads to, and neither the file tools nor the sandboxed shell can replace it there).
  assert.ok(r.linkNames.includes(path.join(realOr(cellar), 'tool')), JSON.stringify(r.files));
  assert.ok(!r.dirs.includes(realOr(opt)) && !r.linkNames.includes(path.join(realOr(opt), 'tool')), 'the middle link was ruled: ' + JSON.stringify(r));
  assert.deepEqual(r.unsafe, []);
  // A PATH entry written THROUGH a link inside the agent folder that points out of it: reported, not covered as whole.
  const dir = agentDir('lp-through');
  const outside = binDir('through-out');
  fs.symlinkSync(outside, path.join(dir, 'tools'));
  const r2 = setup.launchPathDirs(dir, { ...PIN, panePath: path.join(dir, 'tools'), ownPath: '' });
  assert.ok(r2.unsafe.some((x) => x.startsWith(path.join(dir, 'tools'))), JSON.stringify(r2));
  // Review 11: its written spelling (inside the agent folder) is never written as a rule either.
  assert.ok(!r2.aliases.includes(path.join(dir, 'tools')), 'a path inside the agent folder became a rule: ' + JSON.stringify(r2.aliases));
  // CONTROL: the same folder given by its own path is coverable.
  assert.deepEqual(setup.launchPathDirs(dir, { ...PIN, panePath: outside, ownPath: '' }).unsafe, []);
  // A PROGRAM on a clean PATH folder whose link target passes through a link inside the agent folder: reported.
  const pd3 = binDir('through-prog');
  fs.writeFileSync(path.join(outside, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(dir, 'tools', 'tool'), path.join(pd3, 'tool'));
  const r3 = setup.launchPathDirs(dir, { ...PIN, panePath: pd3, ownPath: '' });
  assert.ok(r3.unsafe.some((x) => x.startsWith(path.join(realOr(pd3), 'tool'))), JSON.stringify(r3));
  // A file named on PATH runs nothing: not reported (CONTROL for the could-not-be-listed note).
  const f = path.join(SANDBOX, 'bins', 'a-file');
  fs.writeFileSync(f, '');
  assert.deepEqual(setup.launchPathDirs(dir, { ...PIN, panePath: f, ownPath: '' }).unsafe, []);
});

test('#5516 review 10: a ".." after a link in a link target applies to where the link leads, as the system does', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('dd-path');
  const away = binDir('dd-away/inner');           // where the link leads
  const real = binDir('dd-away/target');          // inner/.. is dd-away, so the program really lives here
  fs.writeFileSync(path.join(real, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  const base = binDir('dd-base');
  fs.symlinkSync(away, path.join(base, 'lnk'));
  fs.symlinkSync(base + '/lnk/../target/tool', path.join(pd, 'tool'));   // as text: path.join would fold the .. away
  const r = setup.launchPathDirs(agentDir('lp-dd'), { ...PIN, panePath: pd, ownPath: '' });
  assert.ok(r.linkNames.includes(path.join(realOr(real), 'tool')), 'the file the program really is was not covered: ' + JSON.stringify(r.files));
  assert.ok(!r.linkNames.includes(path.join(realOr(base), 'target', 'tool')), 'the folded spelling was taken as the program');
  // The reason stays readable when one folder names many programs.
  const many = binDir('many-progs');
  const dir = agentDir('lp-many');
  for (let i = 0; i < 60; i++) { fs.writeFileSync(path.join(dir, 'p' + i), ''); fs.symlinkSync(path.join(dir, 'p' + i), path.join(many, 'p' + i)); }
  const r2 = setup.launchPathDirs(dir, { ...PIN, panePath: many, ownPath: '' });
  assert.equal(r2.unsafe.length, 41, JSON.stringify(r2.unsafe.slice(-2)));
  assert.match(r2.unsafe[40], /^\(and 20 more\)$/);
});

test('#5516 review 11: link cycles end quickly and are reported', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('cyc-path');
  const a = path.join(SANDBOX, 'bins', 'cyc-a');
  const b = path.join(SANDBOX, 'bins', 'cyc-b');
  fs.symlinkSync(b, a); fs.symlinkSync(a, b);
  fs.symlinkSync(path.join(a, 'tool'), path.join(pd, 'tool'));
  const self = binDir('cyc-self');
  fs.symlinkSync(path.join(self, 'loop'), path.join(self, 'loop'));
  fs.symlinkSync(path.join(self, 'loop', 'x'), path.join(pd, 'x'));
  const t0 = Date.now();
  const r = setup.launchPathDirs(agentDir('lp-cyc'), { ...PIN, panePath: pd, ownPath: '' });
  assert.ok(Date.now() - t0 < 2000, 'the walk took ' + (Date.now() - t0) + ' ms');
  assert.ok(r.unsafe.some((u) => u.startsWith(path.join(realOr(pd), 'tool')) && /too long/.test(u)), JSON.stringify(r.unsafe));
  assert.ok(r.unsafe.some((u) => u.startsWith(path.join(realOr(pd), 'x'))), JSON.stringify(r.unsafe));
});

test('#5516 review 11: the disk spelling is used, an ancestor alias is never denied, and a file\'s own folder is not widened', { skip: NO_PATH_SCAN }, () => {
  // Letter case: an entry typed in other case on a disk that ignores it is covered under the disk's spelling.
  const mixed = binDir('Mixed-Case');
  const typed = path.join(path.dirname(mixed), 'MIXED-CASE');
  if (fs.existsSync(typed)) {
    const r = setup.launchPathDirs(agentDir('lp-spell'), { ...PIN, panePath: typed, ownPath: '' });
    assert.ok(r.dirs.includes(realOr(mixed)), 'the disk spelling is missing: ' + JSON.stringify(r.dirs));
  }
  // An alias that is an ancestor of the agent folder (a .. folded by text) is dropped, never written as a rule.
  const dir = agentDir('lp-alias-anc');
  const lnk = path.join(path.dirname(dir), 'lp-alias-lnk');
  fs.symlinkSync(binDir('alias-anc-away/deep'), lnk);
  const r2 = setup.launchPathDirs(dir, { ...PIN, panePath: '/usr/bin', ownPath: lnk + path.sep + '..' });
  assert.ok(!r2.aliases.includes(path.dirname(dir)) && !r2.dirs.includes(realOr(path.dirname(dir))), 'an ancestor of the agent folder is denied: ' + JSON.stringify(r2));
  assert.ok(r2.dirs.includes(realOr(path.join(SANDBOX, 'bins', 'alias-anc-away'))), 'CONTROL: where it really leads is covered: ' + JSON.stringify(r2.dirs));
  // A file to deny: the file, not its whole folder.
  const ff = path.join(binDir('file-home'), 'settings.json');
  const r3 = setup.launchPathDirs(agentDir('lp-file'), { ...PIN, launchFiles: [ff], panePath: binDir('empty-11'), ownPath: '' });
  assert.deepEqual(r3.files, [path.join(realOr(path.dirname(ff)), 'settings.json')]);
  assert.ok(!r3.dirs.includes(realOr(path.dirname(ff))), 'the file\'s folder was denied as a whole');
});

test('#5516 review 11: the launchd jobs folder is covered (not scanned), and tmux\'s config files are file rules', () => {
  const home = path.join(SANDBOX, 'home-lp11');
  fs.mkdirSync(path.join(home, 'Library', 'LaunchAgents'), { recursive: true });
  const r = setup.launchPathDirs(agentDir('lp-cfg'), { ...PIN, launchFiles: undefined, launchConfigDirs: undefined, home, platform: 'darwin', panePath: '/usr/bin', ownPath: '' });
  assert.ok(r.dirs.includes(realOr(path.join(home, 'Library', 'LaunchAgents'))), JSON.stringify(r.dirs));
  assert.ok(r.files.includes(path.join(realOr(home), '.tmux.conf')), JSON.stringify(r.files));
  // CONTROL: off macOS there is no launchd folder.
  const r2 = setup.launchPathDirs(agentDir('lp-cfg'), { ...PIN, launchFiles: undefined, launchConfigDirs: undefined, home, platform: 'linux', panePath: '/usr/bin', ownPath: '' });
  assert.ok(!r2.dirs.includes(realOr(path.join(home, 'Library', 'LaunchAgents'))));
});

test('#5516 review 12: a file to deny that is a link is denied where it leads too; on Windows the PATH part is named as not covered (#5664)', { skip: NO_PATH_SCAN }, () => {
  const dots = binDir('dotfiles');
  fs.writeFileSync(path.join(dots, 'tmux.conf'), '');
  const home = binDir('home-lp12');
  const f = path.join(home, '.tmux.conf');
  fs.symlinkSync(path.join(dots, 'tmux.conf'), f);
  const r = setup.launchPathDirs(agentDir('lp-dot'), { ...PIN, launchFiles: [f], panePath: binDir('empty-12'), ownPath: '' });
  assert.ok(r.files.includes(path.join(realOr(dots), 'tmux.conf')), 'where the link leads is not denied: ' + JSON.stringify(r.files));
  // Review 16: the link itself by its own name, to the file tools (it leads to a file).
  assert.ok(r.linkNames.includes(path.join(realOr(home), '.tmux.conf')), 'the link itself is not denied: ' + JSON.stringify(r));
  // CONTROL: a plain file is denied once.
  const plain = path.join(home, 'plain.conf');
  fs.writeFileSync(plain, '');
  assert.equal(setup.launchPathDirs(agentDir('lp-dot'), { ...PIN, launchFiles: [plain], panePath: binDir('empty-12'), ownPath: '' }).files.length, 1);
  // Windows: nothing scanned, and that is NAMED (#5664 step A), so a guard written there says it is not whole.
  const w = setup.launchPathDirs(agentDir('lp-win'), { ...PIN, platform: 'win32', panePath: 'relative;also', ownPath: '' });
  assert.deepEqual(w, { dirs: [], aliases: [], files: [], linkNames: [], unsafe: ['on Windows Kosmos does not cover the folders on this PATH yet'] });
  // Both tmux spellings are named, whatever XDG_CONFIG_HOME says.
  const was = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = path.join(SANDBOX, 'elsewhere-xdg');
  try {
    const t = setup.launchPathDirs(agentDir('lp-xdg'), { ...PIN, launchFiles: undefined, home, panePath: binDir('empty-12'), ownPath: '' });
    for (const tail of ['/home-lp12/.config/tmux/tmux.conf', '/elsewhere-xdg/tmux/tmux.conf']) {
      assert.ok(t.files.some((x) => x.endsWith(tail)), 'missing ' + tail + ' in ' + JSON.stringify(t.files));
    }
  } finally { if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was; }
});

test('#5516 review 13 and 16: a shared folder is never denied whole; a program in one is denied by its file; launch-secrets is covered', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('shared-path');
  const shared = binDir('pretend-tmp');
  fs.writeFileSync(path.join(shared, 'prog'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(shared, 'prog'), path.join(pd, 'prog'));
  const r = setup.launchPathDirs(agentDir('lp-shared'), { ...PIN, launchShared: [shared], panePath: pd, ownPath: '' });
  assert.ok(!r.dirs.includes(realOr(shared)), 'a shared folder was denied whole');
  assert.ok(r.linkNames.includes(path.join(realOr(shared), 'prog')) && r.unsafe.length === 0, 'the program in a shared folder is not denied by its file: ' + JSON.stringify(r));
  // A shared folder ON the PATH (its contents run by name) is said, not denied whole. CONTROL: not shared, it is covered.
  const r1 = setup.launchPathDirs(agentDir('lp-shared'), { ...PIN, launchShared: [shared], panePath: shared, ownPath: '' });
  assert.ok(!r1.dirs.includes(realOr(shared)) && r1.unsafe.some((u) => u.includes('a shared folder')), JSON.stringify(r1));
  const r2 = setup.launchPathDirs(agentDir('lp-shared'), { ...PIN, launchShared: [], panePath: shared, ownPath: '' });
  assert.ok(r2.dirs.includes(realOr(shared)) && r2.unsafe.length === 0, JSON.stringify(r2));
  // The real defaults include the temp root.
  const tmpd = setup.launchPathDirs(agentDir('lp-shared'), { ...PIN, panePath: require('os').tmpdir(), ownPath: '' });
  assert.ok(tmpd.unsafe.some((u) => u.includes('a shared folder')), JSON.stringify(tmpd));
  // The launch-secrets folder the supervisor passes: covered, not scanned.
  const ls = binDir('launch-secrets');
  const was = process.env.KOSMOS_GUARD_CONFIG_DIRS;
  process.env.KOSMOS_GUARD_CONFIG_DIRS = ls;
  try {
    const r3 = setup.launchPathDirs(agentDir('lp-ls'), { ...PIN, launchConfigDirs: undefined, platform: 'linux', panePath: binDir('empty-13'), ownPath: '' });
    assert.ok(r3.dirs.includes(realOr(ls)), JSON.stringify(r3.dirs));
  } finally { if (was === undefined) delete process.env.KOSMOS_GUARD_CONFIG_DIRS; else process.env.KOSMOS_GUARD_CONFIG_DIRS = was; }
});

test('#5516 review 13: a FILE rule the rules cannot carry is reported, and a throw in the scan still writes the rest of the guard', { skip: POSIX_GUARD }, () => {
  const dir = agentDir('lp-filepat');
  const odd = path.join(binDir('odd (cfg)'), 'tmux.conf');
  const r = setup.guardTokenOnlyFolder(dir, 'lp-filepat', { ...BASE, panePath: '/usr/bin', launchFiles: [odd] });
  assert.equal(r.ok, false, JSON.stringify(r));
  const s = readSettings(dir);
  assert.ok(!s.permissions.deny.some((x) => x.includes('odd (cfg)')), 'a rule with a pattern character was written');
  assert.ok(s.sandbox.filesystem.denyWrite.some((x) => x.endsWith('/odd (cfg)/tmux.conf')), 'the shell layer lost the file');
  // A throw: the rest of the guard is written and it is not whole.
  const dir2 = agentDir('lp-throw');
  const r2 = setup.guardTokenOnlyFolder(dir2, 'lp-throw', { ...BASE, panePath: '/usr/bin', launchLookups: { browserToolDir: () => { throw new Error('boom'); } }, ownProgramDirs: undefined });
  assert.equal(r2.ok, false, JSON.stringify(r2));
  assert.ok(readSettings(dir2).sandbox.filesystem.denyWrite.length > 0, 'the rest of the guard was not written');
});

test('#5516 review 14 and 16: a linked dotfile in the home folder keeps the guard whole; a folder holding a shared one is not denied', { skip: NO_PATH_SCAN }, () => {
  const home = binDir('home-lp14');
  const dots = binDir('dots-lp14');
  fs.writeFileSync(path.join(dots, 'tmux.conf'), '');
  const f = path.join(home, '.tmux.conf');
  fs.symlinkSync(path.join(dots, 'tmux.conf'), f);
  const r = setup.launchPathDirs(agentDir('lp-dot14'), { ...PIN, launchFiles: [f], launchShared: [home], panePath: binDir('empty-14'), ownPath: '' });
  assert.deepEqual(r.unsafe, [], 'a linked dotfile in the home folder made the guard not whole');
  assert.ok(r.linkNames.includes(path.join(realOr(home), '.tmux.conf')) && r.files.includes(path.join(realOr(dots), 'tmux.conf')), JSON.stringify(r));
  // A PATH folder that CONTAINS a shared folder is not denied whole; it is said.
  const parent = binDir('lp14-parent');
  const sharedChild = binDir('lp14-parent/tmp-like');
  const r2 = setup.launchPathDirs(agentDir('lp-cont'), { ...PIN, launchShared: [sharedChild], panePath: parent, ownPath: '' });
  assert.ok(!r2.dirs.includes(realOr(parent)), 'a folder holding a shared one was denied whole');
  assert.ok(r2.unsafe.some((u) => u.includes('holds a shared folder')), JSON.stringify(r2.unsafe));
  // CONTROL: not shared, it is covered.
  const r3 = setup.launchPathDirs(agentDir('lp-cont'), { ...PIN, launchShared: [], panePath: parent, ownPath: '' });
  assert.ok(r3.dirs.includes(realOr(parent)) && r3.unsafe.length === 0, JSON.stringify(r3));
});

test('#5516 review 15 and 16: a link to a file is named (file tools only); a link to a folder on the way is not, and is said only where the agent\'s shell can write', { skip: POSIX_GUARD }, () => {
  // A dotfile whose link leads through a FOLDER link beside it (a linked dotfiles folder): the file link is named,
  // the file it leads to is denied, and the folder link needs no rule (the file tools cannot replace it).
  const home = binDir('home-lp15');
  const store15 = binDir('store-lp15');
  fs.writeFileSync(path.join(store15, 'tmux.conf'), '');
  fs.symlinkSync(store15, path.join(home, '.dotfiles'));
  fs.symlinkSync(path.join(home, '.dotfiles', 'tmux.conf'), path.join(home, '.tmux.conf'));
  const r = setup.launchPathDirs(agentDir('lp-15a'), { ...PIN, launchFiles: [path.join(home, '.tmux.conf')], launchShared: [home], panePath: binDir('empty-15'), ownPath: '' });
  assert.deepEqual(r.unsafe, [], JSON.stringify(r));
  assert.ok(r.linkNames.includes(path.join(realOr(home), '.tmux.conf')), 'the file link was not named: ' + JSON.stringify(r.linkNames));
  assert.ok(r.files.includes(path.join(realOr(store15), 'tmux.conf')), JSON.stringify(r.files));
  assert.ok(!r.linkNames.includes(path.join(realOr(home), '.dotfiles')), 'a folder link was named (it would cover the whole folder)');
  // Review 17: the file's spelling written THROUGH the folder link is named too (file tools), as folders are.
  assert.ok(r.linkNames.includes(path.join(home, '.dotfiles', 'tmux.conf')), 'the spelling through the folder link was not named: ' + JSON.stringify(r.linkNames));
  assert.ok(!r.dirs.includes(realOr(home)), 'the home folder was denied whole');
  // A PATH entry through a folder link held in a TEMP folder (the agent's shell can write there): said, no rule.
  const lib = binDir('lib-lp15');
  const away = binDir('away-lp15');
  fs.symlinkSync(away, path.join(lib, 'tools'));
  const r2 = setup.launchPathDirs(agentDir('lp-15b'), { ...PIN, launchTemps: [lib], panePath: path.join(lib, 'tools'), ownPath: '' });
  assert.ok(r2.unsafe.some((u) => u.includes('a temp folder the agent')), JSON.stringify(r2.unsafe));
  assert.ok(!r2.linkNames.includes(path.join(realOr(lib), 'tools')) && !r2.dirs.includes(realOr(lib)), JSON.stringify(r2));
  assert.ok(r2.dirs.includes(realOr(away)), 'CONTROL: where the entry leads is covered');
  // CONTROL: not a temp folder: nothing is said and nothing is ruled for the holder.
  const r3 = setup.launchPathDirs(agentDir('lp-15b'), { ...PIN, launchTemps: [], panePath: path.join(lib, 'tools'), ownPath: '' });
  assert.ok(r3.unsafe.length === 0 && !r3.dirs.includes(realOr(lib)), JSON.stringify(r3));
  // The guard writes a link name as a file-tool rule only.
  const dir = agentDir('lp-15c');
  setup.guardTokenOnlyFolder(dir, 'lp-15c', { ...BASE, launchFiles: [path.join(home, '.tmux.conf')] });
  const st = readSettings(dir);
  const ln = path.join(realOr(home), '.tmux.conf');
  assert.ok(st.permissions.deny.includes(`Edit(${ruleAbs(ln)})`), 'no file-tool rule for the link');
  assert.ok(!st.sandbox.filesystem.denyWrite.includes(ln), 'a link name went to the sandbox layer');
  assert.ok(st.sandbox.filesystem.denyWrite.includes(path.join(realOr(store15), 'tmux.conf')), 'the file it leads to is not in the sandbox layer');
});

test('#5516 review 17: a file link on a program\'s chain held in a temp folder is said (the shell could replace it), and still named', { skip: NO_PATH_SCAN }, () => {
  const pd = binDir('tl-path');
  const tmpLike = binDir('tl-temp');
  const realProg = path.join(binDir('tl-real'), 'tool');
  fs.writeFileSync(realProg, '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(realProg, path.join(tmpLike, 'tool'));
  fs.symlinkSync(path.join(tmpLike, 'tool'), path.join(pd, 'tool'));
  const r = setup.launchPathDirs(agentDir('lp-tl'), { ...PIN, launchTemps: [tmpLike], panePath: pd, ownPath: '' });
  assert.ok(r.unsafe.some((u) => u.includes('is in a temp folder')), JSON.stringify(r.unsafe));
  assert.ok(r.linkNames.includes(path.join(realOr(tmpLike), 'tool')), JSON.stringify(r.linkNames));
  // CONTROL: not a temp folder: named, nothing said.
  const r2 = setup.launchPathDirs(agentDir('lp-tl'), { ...PIN, launchTemps: [], panePath: pd, ownPath: '' });
  assert.ok(r2.unsafe.length === 0 && r2.linkNames.includes(path.join(realOr(tmpLike), 'tool')), JSON.stringify(r2));
  // A second spelling inside the agent folder (written through a folder link there) is never named as a rule.
  const dir = agentDir('lp-alias-own');
  const outside = binDir('alias-own-out');
  fs.writeFileSync(path.join(outside, 'f'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(outside, path.join(dir, 'out'));
  const pd2 = binDir('alias-own-path');
  fs.symlinkSync(path.join(dir, 'out', 'f'), path.join(pd2, 'f'));
  const r3 = setup.launchPathDirs(dir, { ...PIN, panePath: pd2, ownPath: '' });
  assert.ok(!r3.linkNames.includes(path.join(dir, 'out', 'f')), 'a spelling inside the agent folder became a rule: ' + JSON.stringify(r3.linkNames));
  assert.ok(r3.linkNames.includes(path.join(realOr(outside), 'f')), 'CONTROL: the file itself is denied');
});

test('#5516 review 18: one pass keeps a separate scan for a different PATH; a spelling with a dot name is never a rule', { skip: NO_PATH_SCAN }, () => {
  const cache = new Map();
  const a = binDir('key-a');
  const b = binDir('key-b');
  fs.writeFileSync(path.join(path.dirname(a), 'key-prog'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(path.dirname(a), 'key-prog'), path.join(b, 'prog'));
  const ra = setup.launchPathDirs(agentDir('lp-key'), { ...PIN, panePath: a, ownPath: '', launchCache: cache });
  const rb = setup.launchPathDirs(agentDir('lp-key'), { ...PIN, panePath: b, ownPath: '', launchCache: cache });
  assert.equal(cache.size, 2, 'a different PATH reused another PATH\'s scan');
  assert.ok(rb.dirs.includes(realOr(b)) && !ra.dirs.includes(realOr(b)), JSON.stringify({ ra, rb }));
  assert.ok(rb.linkNames.includes(path.join(realOr(path.dirname(a)), 'key-prog')), JSON.stringify(rb.files));
  // A program link whose target is written with a "." name: the dotted spelling never becomes a rule.
  const pd = binDir('dot-alias-path');
  const target = binDir('dot-alias-real');
  fs.writeFileSync(path.join(target, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.dirname(target) + '/./dot-alias-real/tool', path.join(pd, 'tool'));   // as text, with "./"
  const r = setup.launchPathDirs(agentDir('lp-dotalias'), { ...PIN, panePath: pd, ownPath: '' });
  assert.ok(r.linkNames.includes(path.join(realOr(target), 'tool')), JSON.stringify(r.files));
  assert.ok(!r.linkNames.some((l) => l.split(path.sep).includes('.')), 'a dotted spelling became a rule: ' + JSON.stringify(r.linkNames));
});

test('#5516 review 19: a link that leads to a folder is never named, wherever it sits on the chain (a link to /tmp)', { skip: POSIX_GUARD }, () => {
  const pd = binDir('tolink-path');
  const holder = binDir('tolink-holder');
  fs.symlinkSync('/tmp', path.join(holder, 'tmplink'));
  fs.symlinkSync(path.join(holder, 'tmplink'), path.join(pd, 'x'));   // hop 1 is the folder link
  const dir = agentDir('lp-tolink');
  const r = setup.guardTokenOnlyFolder(dir, 'lp-tolink', { ...BASE, panePath: pd });
  const deny = readSettings(dir).permissions.deny;
  assert.ok(!deny.some((d) => /^Edit\(\/\/(private\/)?tmp\)$/.test(d) || d === `Edit(${ruleAbs(path.join(realOr(holder), 'tmplink'))})`), 'a link to a folder was named: ' + JSON.stringify(deny.filter((d) => /tmp/.test(d))));
  assert.deepEqual(r, { ok: true }, 'the guard was not whole: ' + JSON.stringify(r));
  // CONTROL: the same layout with a link to a FILE is named.
  const f = path.join(binDir('tolink-file'), 'prog');
  fs.writeFileSync(f, '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(f, path.join(holder, 'filelink'));
  fs.symlinkSync(path.join(holder, 'filelink'), path.join(pd, 'y'));
  const r2 = setup.launchPathDirs(agentDir('lp-tolink'), { ...PIN, panePath: pd, ownPath: '' });
  assert.ok(r2.linkNames.includes(path.join(realOr(holder), 'filelink')), JSON.stringify(r2.linkNames));
});

test('#5516 review 19: the folder a program the supervisor starts by path ends in (a versions store) is denied whole', { skip: NO_PATH_SCAN }, () => {
  const bin = binDir('rp-bin');
  const versions = binDir('rp-share/claude/versions');
  fs.writeFileSync(path.join(versions, '1.0.0'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(versions, '1.0.0'), path.join(bin, 'claude'));
  const r = setup.launchPathDirs(agentDir('lp-rp'), { ...PIN, launchRunProgs: [path.join(bin, 'claude')], panePath: bin, ownPath: '' });
  assert.ok(r.dirs.includes(realOr(versions)), 'the versions folder is not denied whole: ' + JSON.stringify(r.dirs));
  // CONTROL: the same program not named as one the supervisor starts: only its file.
  const r2 = setup.launchPathDirs(agentDir('lp-rp'), { ...PIN, launchRunProgs: [], panePath: bin, ownPath: '' });
  assert.ok(!r2.dirs.includes(realOr(versions)) && r2.linkNames.includes(path.join(realOr(versions), '1.0.0')), JSON.stringify(r2));
});

test('#5516 review 21: a program file whose NAME the rules cannot carry ("g[") has its folder denied whole, and the guard stays whole', { skip: POSIX_GUARD }, () => {
  const pd = binDir('pat-path');
  const keg = binDir('pat-cellar/coreutils/9.5/bin');
  fs.writeFileSync(path.join(keg, 'g['), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(keg, 'g['), path.join(pd, 'g['));
  const dir = agentDir('lp-pat');
  const r = setup.guardTokenOnlyFolder(dir, 'lp-pat', { ...BASE, panePath: pd });
  assert.deepEqual(r, { ok: true }, 'a pattern character in a program\'s name made the guard not whole: ' + JSON.stringify(r));
  const s = readSettings(dir);
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(realOr(keg))}/**)`) && s.sandbox.filesystem.denyWrite.includes(realOr(keg)), 'its folder is not denied whole');
  // CONTROL: a plain program name in the same layout is denied by its file, not its folder.
  const pd2 = binDir('pat-path-2');
  const keg2 = binDir('pat-cellar/plain/1.0/bin');
  fs.writeFileSync(path.join(keg2, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  fs.symlinkSync(path.join(keg2, 'tool'), path.join(pd2, 'tool'));
  const r2 = setup.launchPathDirs(agentDir('lp-pat'), { ...PIN, panePath: pd2, ownPath: '' });
  assert.ok(!r2.dirs.includes(realOr(keg2)) && r2.linkNames.includes(path.join(realOr(keg2), 'tool')), JSON.stringify(r2));
  // A pattern-named file in a SHARED folder is not widened to that folder; it stays, and the guard says so.
  const r3 = setup.launchPathDirs(agentDir('lp-pat'), { ...PIN, launchShared: [keg], panePath: pd, ownPath: '' });
  assert.ok(!r3.dirs.includes(realOr(keg)) && r3.linkNames.includes(path.join(realOr(keg), 'g[')), JSON.stringify(r3));
  assert.ok(!r3.aliases.some((x) => realOr(x) === realOr(keg)), 'the shared folder was denied through its other spelling: ' + JSON.stringify(r3.aliases));
});

test('#5516 review 23: the sandbox layer stays small (folders and the few files the start reads); a program file in a temp folder is said', { skip: POSIX_GUARD }, () => {
  // Many programs, each in its own versioned folder (a package manager layout): none of their files reach denyWrite.
  const pd = binDir('many-kegs-path');
  for (let i = 0; i < 300; i++) {
    const keg = binDir(`many-kegs/pkg${i}/1.${i}/bin`);
    fs.writeFileSync(path.join(keg, 'tool' + i), '#!/bin/sh\n', { mode: 0o755 });
    fs.symlinkSync(path.join(keg, 'tool' + i), path.join(pd, 'tool' + i));
  }
  const dir = agentDir('lp-small');
  assert.deepEqual(setup.guardTokenOnlyFolder(dir, 'lp-small', { ...BASE, panePath: pd }), { ok: true });
  const s = readSettings(dir);
  assert.ok(!s.sandbox.filesystem.denyWrite.some((x) => /many-kegs\/pkg/.test(x)), 'program files reached the sandbox layer');
  assert.ok(s.permissions.deny.includes(`Edit(${ruleAbs(path.join(realOr(path.join(SANDBOX, 'bins', 'many-kegs', 'pkg7', '1.7', 'bin')), 'tool7'))})`), 'CONTROL: the file tools still deny them');
  // A program that ends in a temp folder (where the sandboxed shell can write) is said.
  const tmpLike = binDir('prog-temp');
  fs.writeFileSync(path.join(tmpLike, 'p'), '#!/bin/sh\n', { mode: 0o755 });
  const pd2 = binDir('prog-temp-path');
  fs.symlinkSync(path.join(tmpLike, 'p'), path.join(pd2, 'p'));
  const r = setup.launchPathDirs(agentDir('lp-small'), { ...PIN, launchTemps: [tmpLike], panePath: pd2, ownPath: '' });
  assert.ok(r.unsafe.some((u) => u.includes('in a temp folder the agent')), JSON.stringify(r.unsafe));
  const r2 = setup.launchPathDirs(agentDir('lp-small'), { ...PIN, launchTemps: [], panePath: pd2, ownPath: '' });
  assert.deepEqual(r2.unsafe, [], 'CONTROL: not a temp folder, nothing said');
});

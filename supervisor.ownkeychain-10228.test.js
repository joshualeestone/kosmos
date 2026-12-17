'use strict';
/**
 * kosmos#10228 slice 2: a home and keychain of its own for an Antigravity (agy) agent the person listed in
 * agent-keychain-wall.json (engine/keychainwall.js ownHomeFor). No test here reads or writes the person's keychain:
 * the engine's decisions are driven through its seams. The two Mac arms that run the real /usr/bin/security make a
 * keychain inside this test's own folder, and each checks before and after that the account's default keychain and
 * search list did not change. EXECUTES the shipped bin/agent-supervisor.sh with a recorder fake tmux and a fake agy, as
 * supervisor.keychainwall-10228.test.js does, so no real tool starts.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const SKIP_POSIX_SUPERVISOR = require('./test-support/skip-on-win32').skipOnWin32('it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmuxWith } = require('./test-support/tmux-with');

const SUP = nodePath.join(__dirname, 'bin', 'agent-supervisor.sh');
const WALL = nodePath.join(__dirname, 'engine', 'keychainwall.js');
const SANDBOX = fs.realpathSync.native(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-sup-ownkeychain-10228-')));
const DATA = nodePath.join(SANDBOX, 'data');
const MAC = process.platform === 'darwin';
// ownHomeFor is called only by bin/agent-supervisor.sh, which Windows never runs. The engine arms fake the Mac with
// POSIX paths ('/store/agent-homes/a'), which path.join writes with backslashes on Windows, so they skip there
// (tools/windows-tests.js ALL_SKIP_OK names this file). The Mac runs them on a pull request, and linux.yml runs the whole
// suite on ubuntu.
const SKIP_WIN_PATHS = require('./test-support/skip-on-win32').skipOnWin32('ownHomeFor is called only by the Mac and Linux supervisor (bin/agent-supervisor.sh), which Windows never runs; these arms fake the Mac with POSIX paths, which path.join writes with backslashes there');

const FAKE_TMUX = nodePath.join(SANDBOX, 'rec-tmux.sh');
fs.writeFileSync(FAKE_TMUX, [
  '#!/bin/bash',
  'case "$1" in',
  '  new-session) printf "%s\\n" "$@" >> "$REC"; echo "%1"; exit 0 ;;',
  '  has-session) exit 1 ;;',
  '  *) exit 0 ;;',
  'esac',
].join('\n') + '\n', { mode: 0o755 });
const FAKE_AGY = nodePath.join(SANDBOX, 'agy.sh');
fs.writeFileSync(FAKE_AGY, '#!/bin/sh\nif [ "$1" = --version ]; then echo "1.5.25"; fi\nexit 0\n', { mode: 0o755 });
const WORK = nodePath.join(SANDBOX, 'work');
fs.mkdirSync(WORK, { recursive: true });

const ENV = { PATH: process.env.PATH, AGENT_WORKFORCE_GONE_RECHECK_SECS: '0', TMPDIR: process.env.TMPDIR || '', HOME: SANDBOX, AGENT_WORKFORCE_HOME: SANDBOX, AGENT_WORKFORCE_DATA: DATA };
/* The supervisor's environment with no AGENT_WORKFORCE_DATA, as on a person's Mac: the store is then derived from
   HOME, which is what a home of its own would move. */
const { AGENT_WORKFORCE_DATA: _d, ...ENV_NO_DATA } = ENV;
const ask = (expr, env = ENV) => spawnSync(process.execPath, ['-e', `process.stdout.write(String(${expr}))`, WALL], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR || '', ...env }, encoding: 'utf8' }).stdout;
const LIST = ask('require(process.argv[1]).wallFile()');
function setList(value, list = LIST) {
  if (value === null) { fs.rmSync(list, { force: true }); return; }
  fs.mkdirSync(nodePath.dirname(list), { recursive: true });
  fs.writeFileSync(list, typeof value === 'string' ? value : JSON.stringify({ agents: value }));
}

let n = 0;
function launch(name, sup = SUP, env = ENV) {
  const rec = nodePath.join(SANDBOX, `rec-${++n}.txt`);
  const r = spawnSync('/bin/bash', [sup, name, WORK, FAKE_AGY, tmuxWith(FAKE_TMUX, { REC: rec }), '', '', 'antigravity'], { env: { ...env }, encoding: 'utf8', timeout: 30000 });
  const words = (fs.existsSync(rec) ? fs.readFileSync(rec, 'utf8').split('\n').filter(Boolean) : [])
    .map((w) => w.replace(/(\/launch-secrets\/agent-secrets\.)[A-Za-z0-9]+$/, '$1RANDOM'));
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), words };
}
const homes = (words) => words.filter((w) => w.startsWith('HOME='));
/* The launch words with every `-e` pair for HOME and the three pinned Kosmos paths taken out, so two launches can be
   compared apart from those. */
const MOVED = /^(HOME|AGENT_WORKFORCE_DATA|AGENT_WORKFORCE_WORKERS|AGENT_WORKFORCE_PROJECTS)=/;
const withoutHome = (words) => words.filter((w, i) => !MOVED.test(w) && !(w === '-e' && MOVED.test(String(words[i + 1]))));
/* Where the kosmos CLI in a pane with these launch words would find the board's store, the workers folder and the
   projects folder: the pane's own -e pairs, resolved by the engine. */
function paneRoots(words) {
  const env = { PATH: process.env.PATH };
  words.forEach((w, i) => { if (w === '-e' && /^[A-Z_][A-Z0-9_]*=/.test(String(words[i + 1]))) { const v = words[i + 1]; env[v.slice(0, v.indexOf('='))] = v.slice(v.indexOf('=') + 1); } });
  const code = `const s=require(${JSON.stringify(nodePath.join(__dirname, 'engine', 'store.js'))}),os=require('os');
    process.stdout.write(JSON.stringify([s.currentDataRoot(), s.workersRootFor(process.env, process.env.AGENT_WORKFORCE_HOME || os.homedir()), require(${JSON.stringify(nodePath.join(__dirname, 'engine', 'projects.js'))}).projectsRoot()]));`;
  const r = spawnSync(process.execPath, ['-e', code], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

/* The engine, run in a child with its store in a folder of the test's own, under the given seams. */
function decide(cases) {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'unit-'));
  const code = `
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(dir)};
    const k = require(${JSON.stringify(WALL)});
    const fs = require('fs'), path = require('path');
    fs.mkdirSync(path.dirname(k.wallFile()), { recursive: true });
    fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a', 'bad/name'] }));
    const calls = [];
    // A stand-in for /usr/bin/security and the lock check: answers from a table, records every call.
    const fake = (answers) => (cmd, args, env) => {
      calls.push([cmd, args, env.HOME]);
      const key = path.basename(cmd) + ' ' + args[0];
      return answers[key] || { status: 0, out: '', err: '' };
    };
    const made = new Set();
    const base = (answers, over = {}) => ({
      platform: 'darwin', helper: '/app/bin/kosmos-kc', helperOk: (p) => p === '/app/bin/kosmos-kc', dirFor: (n) => '/store/agent-homes/' + n,
      real: (p) => p, mkdir: () => {}, tighten: () => {}, plainDir: () => true, exists: (p) => made.has(p),
      run: (cmd, args, env) => {
        const r = fake(answers)(cmd, args, env);
        // A failed create leaves no file, unless another start made it at the same moment (the race stand-in).
        if (args[0] === 'create-keychain' && (r.status === 0 || answers.raced)) made.add(args[3] + '-db');
        return r;
      }, ...over });
    const KC = '/store/agent-homes/a/Library/Keychains/login.keychain-db';
    const ok = { 'security default-keychain': { status: 0, out: '    "' + KC + '"\\n' }, 'kosmos-kc status': { status: 0, out: 'unlocked\\n' } };
    const out = {};
    ${cases}
    out.calls = calls;
    process.stdout.write(JSON.stringify(out));`;
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('the engine: off for every agent not listed and every runner but agy; listed and ready, a home of its own', { skip: SKIP_WIN_PATHS }, () => {
  const out = decide(`
    out.unlisted = k.ownHomeFor('b', 'antigravity', base(ok));
    out.otherRunner = k.ownHomeFor('a', 'grok', base(ok));
    out.linux = k.ownHomeFor('a', 'antigravity', base(ok, { platform: 'linux' }));
    fs.writeFileSync(k.wallFile(), '{ not json');
    out.damaged = k.ownHomeFor('a', 'antigravity', base(ok));
    fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a', 5] }));
    out.damagedNamed = k.ownHomeFor('a', 'antigravity', base(ok));
    out.damagedOther = k.ownHomeFor('b', 'antigravity', base(ok));
    out.damagedNamedLinux = k.ownHomeFor('a', 'antigravity', base(ok, { platform: 'linux' }));
    fs.rmSync(k.wallFile()); fs.mkdirSync(k.wallFile());
    out.unreadable = k.ownHomeFor('a', 'antigravity', base(ok));
    out.unreadableUnlisted = k.ownHomeFor('zz', 'antigravity', base(ok));
    out.unreadableOtherRunner = k.ownHomeFor('zz', 'grok', base(ok));
    fs.rmSync(k.wallFile(), { recursive: true });
    fs.writeFileSync(k.wallFile(), JSON.stringify({ agents: ['a', 'bad/name'] }));
    out.otherCase = k.ownHomeFor('a', 'antigravity', base(ok, { spelled: () => 'A' }));
    out.homesOtherCase = k.ownHomeFor('a', 'antigravity', base(ok, { spelled: (d) => path.basename(d) === 'agent-homes' ? 'Agent-Homes' : path.basename(d) }));
    calls.length = 0;
    out.ready = k.ownHomeFor('a', 'antigravity', base(ok));
    out.readyCalls = calls.slice();
    calls.length = 0;
    made.clear(); made.add(KC);
    out.again = k.ownHomeFor('a', 'antigravity', base(ok));
    out.againCalls = calls.slice();`);
  assert.deepEqual(out.unlisted, { home: '', stop: false, why: '' });
  assert.deepEqual(out.otherRunner, { home: '', stop: false, why: '' }, 'the own home is for agy only');
  assert.equal(out.linux.home, ''); assert.equal(out.linux.stop, false); assert.match(out.linux.why, /Mac only/);
  assert.equal(out.damaged.home, ''); assert.equal(out.damaged.stop, false, 'a damaged list lists nobody, as for the wall');
  assert.match(out.damaged.why, /could not be read as a list of names/, 'and it says so');
  assert.equal(out.damagedNamed.stop, true, 'a damaged list that still names this agent stops it, as the fallbacks do');
  assert.equal(out.damagedNamed.home, '');
  assert.match(out.damagedNamed.why, /it mentions this agent; it does not start/);
  assert.equal(out.damagedOther.stop, false, 'and an agent it does not mention starts as before');
  assert.equal(out.damagedNamedLinux.stop, false, 'off the Mac a damaged list stops nobody, as a valid one does not');
  assert.equal(out.unreadable.stop, true, 'a list that is there and cannot be read at all stops a listed agent on the Mac');
  assert.equal(out.unreadableUnlisted.stop, true, 'and any other agy agent too: nothing says the list does not name it');
  assert.equal(out.unreadableOtherRunner.stop, false, 'but never an agent on another runner');
  assert.equal(out.otherCase.stop, true, 'a home folder the disk spells as another agent\'s name stops it');
  assert.equal(out.otherCase.home, '');
  assert.match(out.otherCase.why, /spelled A on disk, another agent's name that differs only in letter case/);
  assert.equal(out.homesOtherCase.stop, true, 'an agents\' homes folder spelled otherwise on disk stops it');
  assert.match(out.homesOtherCase.why, /the agents' homes folder is spelled Agent-Homes on disk/);
  assert.equal(out.ready.home, '/store/agent-homes/a'); assert.equal(out.ready.stop, false);
  assert.match(out.ready.why, /kept there and not in your keychain \(it still runs as you; the next line says whether the keychain wall stands around it\)/);
  // First start: the keychain is made with an empty password under the own home, set to stay unlocked, then checked.
  assert.deepEqual(out.readyCalls.map((c) => [nodePath.basename(c[0]), c[1][0], c[2]]), [
    ['security', 'create-keychain', '/store/agent-homes/a'],
    ['security', 'default-keychain', '/store/agent-homes/a'],
    ['kosmos-kc', 'status', '/store/agent-homes/a'],
    ['security', 'set-keychain-settings', '/store/agent-homes/a'],
  ]);
  assert.deepEqual(out.readyCalls[0][1], ['create-keychain', '-p', '', '/store/agent-homes/a/Library/Keychains/login.keychain']);
  // Later starts: never made again; the two checks, then the stay-unlocked setting is put back, every time and only
  // after the lock check (changing a locked keychain's settings could ask for its password).
  assert.deepEqual(out.againCalls.map((c) => c[1][0]), ['default-keychain', 'status', 'set-keychain-settings']);
  assert.equal(out.again.home, '/store/agent-homes/a');
});

test('the engine: a listed agy agent whose own keychain is not ready does not start, and never falls back to the person\'s home', { skip: SKIP_WIN_PATHS }, () => {
  const out = decide(`
    const stopFor = (answers, over) => k.ownHomeFor('a', 'antigravity', base(answers, over));
    out.badName = k.ownHomeFor('bad/name', 'antigravity', base(ok));
    out.noMkdir = stopFor(ok, { mkdir: () => { const e = new Error('x'); e.code = 'EACCES'; throw e; } });
    out.noCreate = stopFor({ ...ok, 'security create-keychain': { status: 48, out: '', err: 'already exists' } });
    made.clear();
    out.raced = k.ownHomeFor('a', 'antigravity', base({ ...ok, raced: true, 'security create-keychain': { status: 48, out: '', err: 'already exists' } }));
    out.notDefault = stopFor({ ...ok, 'security default-keychain': { status: 0, out: '    "/Users/x/Library/Keychains/login.keychain-db"\\n' } });
    out.noDefault = stopFor({ ...ok, 'security default-keychain': { status: 50, out: '', err: 'could not be found' } });
    calls.length = 0;
    out.noHelper = stopFor(ok, { helperOk: () => false });
    out.noHelperCalls = calls.map((c) => c[1][0]);
    out.noSettings = stopFor({ ...ok, 'security set-keychain-settings': { status: 1, out: '', err: 'denied' } });
    calls.length = 0;
    out.lockedFirst = stopFor({ ...ok, 'kosmos-kc status': { status: 0, out: 'locked\\n' } });
    out.lockedCalls = calls.map((c) => c[1][0]);
    out.helperFails = stopFor({ ...ok, 'kosmos-kc status': { status: 1, out: '', err: 'could not open' } });
    out.locked = stopFor({ ...ok, 'kosmos-kc status': { status: 0, out: 'locked\\n' } });
    out.oddAnswer = stopFor({ ...ok, 'kosmos-kc status': { status: 0, out: 'unlocked maybe\\n' } });
    out.lineBreak = k.ownHomeFor('a', 'antigravity', base(ok, { dirFor: () => '/store/a\\nb' }));
    calls.length = 0;
    out.linkedStub = stopFor(ok, { plainDir: (d) => d !== '/store/agent-homes/a' });
    out.linkedStubCalls = calls.map((c) => c[1][0]);
    // On the real disk: the home is a link to a folder outside the store. plainDir: undefined restores the real check.
    const disk = path.join(process.env.AGENT_WORKFORCE_DATA, 'linktest');
    const outside = path.join(disk, 'outside'); fs.mkdirSync(outside, { recursive: true });
    fs.symlinkSync(outside, path.join(disk, 'a'));
    const tightened = [];
    const onDisk = (home) => ({ plainDir: undefined, exists: fs.existsSync, mkdir: (d) => fs.mkdirSync(d, { recursive: true }), tighten: (d) => tightened.push(d), dirFor: () => home });
    out.linkedDisk = stopFor(ok, onDisk(path.join(disk, 'a')));
    out.linkedDiskTightened = tightened.slice();
    out.linkedDiskOutside = fs.readdirSync(outside);
    // CONTROL: the same on a plain folder gets past the link check (it then stops at making the keychain).
    out.plainDisk = stopFor(ok, onDisk(path.join(disk, 'plain')));`);
  for (const [k, v] of Object.entries(out)) {
    if (['calls', 'lockedCalls', 'noHelperCalls', 'raced', 'linkedStubCalls', 'linkedDiskTightened', 'linkedDiskOutside'].includes(k)) continue;
    assert.equal(v.home, '', k + ': no home is handed over');
    assert.equal(v.stop, true, k + ': the agent does not start');
    assert.match(v.why, /does not start, so that it never runs with your own keychain/, k);
    assert.doesNotMatch(v.why, /[\r\n]/, k + ': one line');
  }
  assert.match(out.badName.why, /name cannot be used as a folder/);
  assert.match(out.linkedStub.why, /the folder \/store\/agent-homes\/a is not a plain folder/);
  assert.deepEqual(out.linkedStubCalls, [], 'a linked home: no keychain is made or asked about');
  assert.match(out.linkedDisk.why, /is not a plain folder \(a link, or something else\)/, 'a real link is refused');
  assert.deepEqual(out.linkedDiskTightened, [], 'and nothing is chmodded through it');
  assert.deepEqual(out.linkedDiskOutside, [], 'and nothing is made through it, outside the store');
  assert.doesNotMatch(out.plainDisk.why, /not a plain folder/, 'CONTROL: a plain folder passes the link check');
  assert.match(out.plainDisk.why, /its keychain could not be made/, 'CONTROL: and goes on to make the keychain (the stand-in writes no file, so it stops there)');
  assert.match(out.noCreate.why, /could not be made \(already exists\)/);
  assert.equal(out.raced.stop, false, 'a create that lost a race to another start goes on to the checks');
  assert.match(out.raced.home, /agent-homes\/a$/);
  assert.match(out.notDefault.why, /not the one the system would use/);
  assert.match(out.locked.why, /locked, and a locked keychain would ask you for a password in a dialog/);
  assert.match(out.noHelper.why, /is not in this Kosmos build yet/);
  assert.deepEqual(out.noHelperCalls, [], 'with no lock check, no keychain is made or asked about');
  assert.match(out.noSettings.why, /could not be set to stay unlocked \(denied\)/);
  assert.match(out.noDefault.why, /not the one the system would use/);
  assert.match(out.lockedFirst.why, /its keychain is locked/);
  assert.match(out.helperFails.why, /could not be checked \(could not open\)/);
  assert.match(out.oddAnswer.why, /its keychain is locked/, 'anything but exactly unlocked reads as locked');
  assert.match(out.lineBreak.why, /path has a line break/);
  assert.ok(!out.lockedCalls.includes('set-keychain-settings'), 'a locked keychain\'s settings are never touched');
});

test('the supervisor: an agy agent that is not listed starts with the person\'s home, exactly as with no list', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  setList(null);
  const none = launch('agyone');
  setList(['someoneelse']);
  const other = launch('agyone');
  setList('{ not json');
  const damaged = launch('agyone');
  setList(null);
  assert.equal(none.code, 0, none.out);
  assert.ok(none.words.includes('new-session'), 'the control launches');
  assert.deepEqual(homes(none.words), ['HOME=' + SANDBOX]);
  assert.deepEqual(other.words, none.words, 'a list naming another agent changes nothing');
  assert.deepEqual(damaged.words, none.words, 'a damaged list changes nothing');
  assert.match(damaged.out, /could not be read as a list of names, so nobody has a home of their own/, 'and the log says so');
});

const accountKeychains = () => [spawnSync('/usr/bin/security', ['default-keychain'], { encoding: 'utf8' }).stdout, spawnSync('/usr/bin/security', ['list-keychains', '-d', 'user'], { encoding: 'utf8' }).stdout];
/* Once the helper is built into bin/ (slice 2c, or by hand), this arm's premise (no helper beside the engine) is gone. */
const HELPER_BUILT = fs.existsSync(nodePath.join(__dirname, 'bin', 'kosmos-kc')) ? 'bin/kosmos-kc exists in this tree, so the check is not missing here' : false;
test('the supervisor: a listed agy agent whose keychain cannot be checked does not start, and its log says why', { skip: SKIP_POSIX_SUPERVISOR || HELPER_BUILT }, () => {
  setList(['agytwo']);
  try {
    const before = MAC ? accountKeychains() : null;
    const r = launch('agytwo');
    if (MAC) assert.deepEqual(accountKeychains(), before, 'the account\'s own default keychain and search list are unchanged');
    // On the Mac the source tree has no built kosmos-kc beside the engine, so the check is missing; off the Mac the
    // own home is not used and the agent starts with the person's home, saying so.
    if (MAC) {
      assert.notEqual(r.code, 0);
      assert.deepEqual(r.words, [], 'nothing was started');
      assert.match(r.out, /does not start, so that it never runs with your own keychain/);
      assert.match(r.out, /cannot start .*not ready/);
    } else {
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(homes(r.words), ['HOME=' + SANDBOX]);
      assert.match(r.out, /Mac only/);
    }
  } finally { setList(null); }
});

let APP_COPY = null;
/* A copy of bin/ and the engine (its tests left out) in this test's own folder, with a stand-in lock check that
   answers `unlocked` in the copy's bin/: the source tree is never written. */
function appCopy() {
  if (APP_COPY) return APP_COPY;
  const app = nodePath.join(SANDBOX, 'app');
  fs.cpSync(nodePath.join(__dirname, 'bin'), nodePath.join(app, 'bin'), { recursive: true });
  fs.mkdirSync(nodePath.join(app, 'engine'), { recursive: true });
  for (const f of fs.readdirSync(nodePath.join(__dirname, 'engine'), { withFileTypes: true })) {
    if (f.isFile() && !f.name.endsWith('.test.js')) fs.copyFileSync(nodePath.join(__dirname, 'engine', f.name), nodePath.join(app, 'engine', f.name));
  }
  fs.writeFileSync(nodePath.join(app, 'bin', 'kosmos-kc'), '#!/bin/sh\necho unlocked\n', { mode: 0o755 });
  return (APP_COPY = app);
}
for (const [label, env, name] of [['with a store folder set', ENV, 'agythree'], ['with the store derived from HOME, as on a person\'s Mac', ENV_NO_DATA, 'agyfour']]) {
test(`the supervisor (${label}): a listed agy agent whose keychain is ready starts with its own home, once, still finds your board, and nothing else changes`, { skip: SKIP_POSIX_SUPERVISOR || (!MAC && 'a home of its own is built for the Mac only') }, () => {
  // The real /usr/bin/security makes the keychain inside this test's own store.
  const list = ask('require(process.argv[1]).wallFile()', env);
  setList(null, list);
  const personTrust = nodePath.join(SANDBOX, '.gemini', 'antigravity-cli', 'settings.json');
  /* The control runs from an unchanged copy of the app in the sandbox, not from this checkout: with no store folder
     set, the supervisor puts launch-secrets beside its own app, which would leave a folder in the checkout. */
  const ctl = controlApp();
  const control = launch(name, nodePath.join(ctl, 'bin', 'agent-supervisor.sh'), env);
  control.words = control.words.map((w) => w.split(ctl).join(__dirname));
  const controlTrust = fs.existsSync(personTrust) ? fs.readFileSync(personTrust, 'utf8') : null;
  setList([name], list);
  try {
    const own = ask(`require(process.argv[1]).ownHomeDir(${JSON.stringify(name)})`, env);
    const app = appCopy();
    const before = accountKeychains();
    const r = launch(name, nodePath.join(app, 'bin', 'agent-supervisor.sh'), env);
    const after = accountKeychains();
    assert.deepEqual(after, before, 'the account\'s own default keychain and search list are unchanged');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(homes(r.words), ['HOME=' + own], 'one HOME, the own one');
    assert.ok(fs.existsSync(nodePath.join(own, 'Library', 'Keychains', 'login.keychain-db')), 'the own keychain was made in the own home');
    // The copy's own paths stand where the tree's did; apart from those, only HOME differs from the control launch.
    const here = (w) => w.split(app).join(__dirname);
    // kosmos#10228 slice 2c: and behind the wall, with its own home given back, where a sandbox can start in this run.
    const at = r.words.indexOf('/usr/bin/sandbox-exec');
    const wallOk = MAC && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;
    let launched = r.words;
    if (wallOk) {
      const { PROFILE, OWN_HOME_RULE } = require('./engine/keychainwall');
      const homes = nodePath.join(fs.realpathSync.native(nodePath.dirname(list)), 'agent-homes');
      assert.ok(at > 0, 'the wall is in the launch: ' + r.out);
      assert.deepEqual(r.words.slice(at, at + 8), ['/usr/bin/sandbox-exec', '-p', PROFILE + OWN_HOME_RULE, '-D', 'OWN_HOME=' + fs.realpathSync.native(own), '-D', 'AGENT_HOMES=' + homes, '-D']);
      assert.equal(r.words[at + 8], 'KEYCHAINS=' + fs.realpathSync.native(nodePath.join(os.userInfo().homedir, 'Library', 'Keychains')));
      assert.equal(r.words[at + 9], FAKE_AGY, 'the wall comes right before agy');
      assert.match(r.out, /keychain wall is on: .* its own home \(.*\) and its keychain stay its own/);
      launched = r.words.slice(0, at).concat(r.words.slice(at + 9));
    } else {
      assert.equal(at, -1, 'no sandbox here, so no wall');
      assert.match(r.out, /keychain wall did not start here/);
    }
    assert.deepEqual(withoutHome(launched).map(here), withoutHome(control.words), 'apart from HOME, the pinned Kosmos paths and the wall, nothing differs from the control launch');
    // The kosmos CLI in the pane finds your board, workers and projects where the control pane does.
    assert.deepEqual(paneRoots(launched.map(here)), paneRoots(control.words), 'the pane resolves the same store, workers and projects folders');
    assert.match(r.out, /starts with a home and keychain of its own/);
    // agy's settings (the pre-launch trust answer) follow HOME, and the person's own agy settings are not written.
    assert.ok(fs.existsSync(nodePath.join(own, '.gemini', 'antigravity-cli', 'settings.json')), 'the trust answer is in the own home');
    assert.equal(fs.existsSync(personTrust) ? fs.readFileSync(personTrust, 'utf8') : null, controlTrust, 'the person\'s agy settings are as the control left them');
  } finally { setList(null, list); }
});
}

/* kosmos#10228 slice 2c: the wall's own check ends without a word (as a killed node would). The agent still starts with
   its home of its own, with no wall, and the log says so instead of going quiet after promising a line about it. */
for (const [label, name, body, said] of [
  ['gives no answer', 'agyeight', 'module.exports.launchPrefix = () => process.exit(0);', /no answer came about the keychain wall for this agent \(or the list no longer names it\); it starts with its home of its own and no wall/],
  // Words with no reason after them: an answer cut short part-way, so half a wall must not be used.
  ['is cut short', 'agynine', "module.exports.launchPrefix = () => ({ words: ['/usr/bin/sandbox-exec', '-p'], why: '' });", /the answer about the keychain wall for this agent was cut short; it starts without it/],
]) {
test(`the supervisor: a listed agy agent whose wall check ${label} starts with its own home, no wall, and says so`, { skip: SKIP_POSIX_SUPERVISOR || (!MAC && 'a home of its own is built for the Mac only') }, () => {
  const list = ask('require(process.argv[1]).wallFile()');
  const app = nodePath.join(SANDBOX, 'app-wall-' + name);
  fs.cpSync(appCopy(), app, { recursive: true });
  fs.appendFileSync(nodePath.join(app, 'engine', 'keychainwall.js'), '\n' + body + '\n');
  setList([name], list);
  try {
    const r = launch(name, nodePath.join(app, 'bin', 'agent-supervisor.sh'));
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(homes(r.words), ['HOME=' + ask(`require(process.argv[1]).ownHomeDir(${JSON.stringify(name)})`)], 'its own home still');
    assert.equal(r.words.indexOf('/usr/bin/sandbox-exec'), -1, 'no wall words');
    assert.match(r.out, said);
  } finally { setList(null, list); }
});
}

/* An unchanged copy of the app, for the control launches (see the test above). */
let CONTROL_APP = null;
function controlApp() {
  if (CONTROL_APP) return CONTROL_APP;
  const app = nodePath.join(SANDBOX, 'app-control');
  fs.cpSync(nodePath.join(__dirname, 'bin'), nodePath.join(app, 'bin'), { recursive: true });
  fs.cpSync(nodePath.join(__dirname, 'engine'), nodePath.join(app, 'engine'), { recursive: true, filter: (f) => !f.endsWith('.test.js') });
  return (CONTROL_APP = app);
}

/* A copy of the app whose keychainwall.js is replaced by `body`. */
function brokenApp(dirName, body) {
  const app = nodePath.join(SANDBOX, dirName);
  fs.cpSync(nodePath.join(__dirname, 'bin'), nodePath.join(app, 'bin'), { recursive: true });
  fs.cpSync(nodePath.join(__dirname, 'engine'), nodePath.join(app, 'engine'), { recursive: true, filter: (f) => !f.endsWith('.test.js') });
  if (body === null) fs.rmSync(nodePath.join(app, 'engine', 'keychainwall.js'));
  else fs.writeFileSync(nodePath.join(app, 'engine', 'keychainwall.js'), body);
  return nodePath.join(app, 'bin', 'agent-supervisor.sh');
}
const SILENT = brokenApp('app-silent', 'process.exit(0);\n');      // as a node that was killed would
const THROWS = brokenApp('app-throws', "throw new Error('broken engine');\n");   // an engine that cannot load
const MISSING = brokenApp('app-missing', null);                                      // no engine file at all
// The engine loads, then throws part-way through the decision.
// The engine and the store both cannot load: nothing in node can read the list, so the shell reads it.
const NOSTORE = (() => { const sup = brokenApp('app-nostore', "throw new Error('broken engine');\n"); fs.writeFileSync(nodePath.join(nodePath.dirname(sup), '..', 'engine', 'store.js'), "throw new Error('broken store');\n"); return sup; })();
const MIDWAY = brokenApp('app-midway', fs.readFileSync(WALL, 'utf8') + "\nmodule.exports.ownHomeFor = () => { throw new Error('mid-way'); };\n");
/* A list that is there but cannot be read at all (here a folder in its place) stops every agy agent on the Mac, through
   the engine and through the shell's fallback (no engine to ask), since nothing says it does not name them. Another
   runner is never stopped by it. */
for (const [label, sup, expect] of [
  ['the engine reads it', SUP, /could not be read as a list of names, and it mentions this agent; it does not start/],
  ['there is no engine to ask', MISSING, /the list \(.*\) is there but cannot be read; it does not start/],
]) {
test(`the supervisor, when the list is there but unreadable and ${label}: an agy agent does not start`, { skip: SKIP_POSIX_SUPERVISOR || (!MAC && 'a home of its own is built for the Mac only') }, () => {
  const list = ask('require(process.argv[1]).wallFile()');
  setList(null, list);
  fs.mkdirSync(list, { recursive: true });
  try {
    const r = launch('agyseven', sup);
    assert.notEqual(r.code, 0, 'it does not start');
    assert.equal(r.words.length, 0, 'nothing was launched');
    assert.match(r.out, expect);
  } finally { fs.rmSync(list, { recursive: true, force: true }); }
  // CONTROL: with the list gone, the same agent starts through the same supervisor.
  const ctl = launch('agyseven', sup);
  assert.equal(ctl.code, 0, ctl.out);
  assert.ok(ctl.words.length > 0, 'with no list it starts');
});
}

for (const [label, env, sup, expect, list0 = ['agyfive']] of [
  ['the engine ends without a word (store folder set)', ENV, SILENT, /the check could not run, or ended without an answer\), and the list names it/],
  ['the engine ends without a word (store derived from HOME)', ENV_NO_DATA, SILENT, /the check could not run, or ended without an answer\), and the list names it/],
  ['the engine cannot load', ENV, THROWS, /could not set up the home of its own for this agent \(broken engine\)/],
  ['the engine cannot load and the list is damaged but names the agent', ENV, THROWS, /could not set up the home of its own for this agent \(broken engine\)/, '{"agents": ["agyfive", 5'],
  ['the engine throws part-way and the list cannot be parsed but names the agent', ENV, MIDWAY, /could not set up the home of its own for this agent \(mid-way\)/, '{"agents": ["agyfive", '],
  ['neither the engine nor the store can load', ENV, NOSTORE, /the check could not run, or ended without an answer\), and the list names it/],
  ['there is no engine file to ask', ENV, MISSING, /the check could not run, or ended without an answer\), and the list names it/],
]) {
test(`the supervisor, when ${label}: a listed agy agent does not start, and an unlisted one does`, { skip: SKIP_POSIX_SUPERVISOR || (!MAC && 'a home of its own is built for the Mac only') }, () => {
  const list = ask('require(process.argv[1]).wallFile()', env);
  setList(list0, list);
  try {
    const listed = launch('agyfive', sup, env);
    assert.notEqual(listed.code, 0, 'a listed agent does not start');
    assert.equal(listed.words.length, 0, 'nothing was launched');
    assert.match(listed.out, expect);
    const other = launch('agysix', sup, env);
    assert.equal(other.code, 0, other.out);
    assert.ok(other.words.length > 0, 'an agent the list does not name still starts');
  } finally { setList(null, list); }
});
}

test('kosmos-kc compiles, and refuses a missing file and bad usage without touching a keychain', { skip: MAC ? (spawnSync('/usr/bin/xcrun', ['--find', 'swiftc'], { encoding: 'utf8' }).status === 0 ? false : 'no swiftc here') : 'the helper is for the Mac' }, () => {
  const out = nodePath.join(SANDBOX, 'kosmos-kc');
  const b = spawnSync('/usr/bin/xcrun', ['swiftc', '-O', nodePath.join(__dirname, 'native-kc', 'main.swift'), '-o', out], { encoding: 'utf8', timeout: 300000 });
  assert.equal(b.status, 0, b.stderr);
  const usage = spawnSync(out, [], { encoding: 'utf8' });
  assert.equal(usage.status, 1); assert.match(usage.stderr, /usage: kosmos-kc status/);
  const missing = spawnSync(out, ['status', nodePath.join(SANDBOX, 'no-such.keychain-db')], { encoding: 'utf8' });
  assert.equal(missing.status, 1); assert.match(missing.stderr, /no keychain at/); assert.equal(missing.stdout, '');
  // Its one job, measured on a keychain of the test's own (a password-protected one, not named login, under a home
  // of the test's own so nothing is added to the account's search list): locked, then unlocked, then locked again.
  const home = fs.mkdtempSync(nodePath.join(SANDBOX, 'kc-home-'));
  const kc = nodePath.join(home, 'probe.keychain-db');
  const sec = (args) => spawnSync('/usr/bin/security', args, { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 10000 });
  const before = accountKeychains();
  try {
    assert.equal(sec(['create-keychain', '-p', 'probe-pw', kc]).status, 0);
    assert.equal(sec(['lock-keychain', kc]).status, 0);
    const locked = spawnSync(out, ['status', kc], { encoding: 'utf8', timeout: 10000 });
    assert.equal(locked.status, 0, locked.stderr); assert.equal(locked.stdout, 'locked\n');
    assert.equal(sec(['unlock-keychain', '-p', 'probe-pw', kc]).status, 0);
    const unlocked = spawnSync(out, ['status', kc], { encoding: 'utf8', timeout: 10000 });
    assert.equal(unlocked.status, 0, unlocked.stderr); assert.equal(unlocked.stdout, 'unlocked\n');
    assert.equal(sec(['lock-keychain', kc]).status, 0);
    assert.equal(spawnSync(out, ['status', kc], { encoding: 'utf8', timeout: 10000 }).stdout, 'locked\n');
  } finally {
    sec(['delete-keychain', kc]);
    assert.deepEqual(accountKeychains(), before, 'the account\'s own default keychain and search list are unchanged');
  }
});

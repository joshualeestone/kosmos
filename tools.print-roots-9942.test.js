'use strict';
/**
 * kosmos#9942: tools/print-roots.js prints every folder a board started with a given environment would use, and flags
 * the ones that are the real install's while the environment is sandboxed. Pure (report() reads only the env handed to
 * it); the CLI arm runs the script as a child with a throwaway environment and reads its exit code.
 * Windows-only arms (the task-file folder, the update anchor) skip elsewhere, with their reason.
 *
 *   node --test tools.print-roots-9942.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const roots = require('./tools/print-roots');

const WIN = process.platform === 'win32';
const skipUnlessWin = WIN ? false : 'the update anchor and the task-file folder are Windows folders';
/* A Linux report reads its folders with Linux path rules, and these tests build the sandbox from this host's temp
   folder. On Windows that is C:\..., which Linux rules read as a relative path, so every folder would be unresolved.
   The Ubuntu test job and the Mac run these with real paths. */
const skipLinuxReportOnWin = WIN ? 'a Linux report needs Linux paths, and this host\'s temp folders are Windows paths (the Ubuntu and Mac jobs run it)' : false;
const base = { ...process.env };
for (const k of Object.keys(base)) if (/^AGENT_WORKFORCE_/.test(k)) delete base[k];
delete base.CLAUDE_CONFIG_DIR;
delete base.TMUX_TMPDIR;   // never inherit the runner's own socket folder
// nor its sign-ins (CI sets GH_TOKEN), its KOSMOS_ settings (a launcher's tmux pick, a port) or its folder settings
for (const k of Object.keys(base)) if (roots.SIGNIN_VARS.includes(k) || roots.SIGNIN_SHAPE.test(k) || /^KOSMOS_/.test(k)) delete base[k];
for (const [names] of roots.SETTING_FOLDERS) for (const k of names) delete base[k];

/* Review 6: an inert tmux is an existing SMALL file (a stub script); a missing path or a bare name runs the real one. One
   shared stub, outside every sandbox folder, so "writes nothing into the sandbox" still sees an empty folder. */
const STUB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-stub-'));
const TMUX_STUB = path.join(STUB_DIR, 'tmux');
fs.writeFileSync(TMUX_STUB, '#!/bin/sh\nexit 0\n');
function sandboxEnv(dir) {
  const home = path.join(dir, 'home');
  return {
    ...base,
    HOME: home, USERPROFILE: home, AGENT_WORKFORCE_HOME: home, KOSMOS_PORT: '29999', KOSMOS_HOME: path.join(home, 'kosmos-install'),
    AGENT_WORKFORCE_DATA: path.join(dir, 'data'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'projects'),
    AGENT_WORKFORCE_WORKERS: path.join(dir, 'workers'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'launch'), AGENT_WORKFORCE_TMUX_BIN: TMUX_STUB,   // review 3/6: a stub, as a whole sandbox has
    TMPDIR: path.join(dir, 'home', 'tmp'), TEMP: path.join(dir, 'home', 'tmp'), TMP: path.join(dir, 'home', 'tmp'), APPDATA: path.join(dir, 'home', 'AppData', 'Roaming'),   // kosmos#10018: a temp folder of its own
    TMUX_TMPDIR: path.join(dir, 'data', 'tmux'),   // PigeonPete: and its own socket folder, the one thing that decides its server without running anything
    PORT: '29999', PATH: STUB_DIR + path.delimiter + '/usr/bin' + path.delimiter + '/bin',   // round 4: a port of its own, and the stub is the tmux on PATH
  };
}
/* The same sandbox with no socket folder of its own: its tmux server is decided by AGENT_WORKFORCE_TMUX_BIN alone. */
/* What every full sandbox shares by design, and says so: on Windows the account's Claude folder (tasks run under the
   account). (On a Mac the Keychain sign-in was listed here until kosmos#10210: see UNDECIDED below.) */
const MAC = process.platform === 'darwin';
/* A PATH of the places the engine looks for the real tmux, and whether one is installed here (CI's Linux has one). */
const REAL_PATH = ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin', '/usr/bin', '/bin'].join(':');
const REAL_TMUX_HERE = roots.REAL_TMUX_PLACES.some((f) => fs.existsSync(f));
const SHARED = (WIN ? ['claude', 'credman'] : []).concat('account');   // the Linux account row, wherever a Linux report is judged
/* kosmos#10210: the Mac Keychain sign-in is no longer called shared from its name. Run plainly (no process started) a
   sandbox with a HOME of its own reads CANNOT TELL for it, on every Mac, by design: --read-keychain decides it. */
const UNDECIDED = MAC ? ['login'] : [];
/* What the tool found, less the rows every sandbox under the person's account shares by design (SHARED): 'shared',
   'undecided' (something could not be told) or 'nothing found'. Never a pass: the tool exits 2 for both of the last two. */
const found = (r) => { const f = r.flagged.filter((x) => !SHARED.includes(x.key)); return !r.sandboxed || f.length ? 'shared' : r.unknown && r.unknown.filter((x) => !UNDECIDED.includes(x.key)).length ? 'undecided' : 'nothing found'; };'use strict';
function sandboxNoSock(dir) { const e = sandboxEnv(dir); delete e.TMUX_TMPDIR; return e; }
const inside = (p, dir) => String(p).toLowerCase().startsWith(String(dir).toLowerCase());

test('kosmos#9942: the product environment is not sandboxed and flags nothing', () => {
  const r = roots.report(roots.withoutSandbox(base));
  assert.equal(r.sandboxed, false);
  assert.deepEqual(r.flagged, []);
  assert.ok(r.rows.find((x) => x.key === 'data'), 'no data row');
  // Round 5: the real install is never a sandbox, so the product's own environment exits 1 and says so.
  assert.equal(roots.exitCodeOf(r), 1, 'the real install exited 0, a pass the tool never gives');
  const out = []; roots.print(r, (l) => out.push(l));
  assert.match(out[out.length - 1], /^NOT A SANDBOX/);
});

test('kosmos#9942: a fully redirected sandbox names only its own folders, except, on Windows, the account\'s Claude folder its agents use', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir), process.platform, { accountHasInstall: true });   // the person's install exists (a CI runner has none)
  assert.equal(r.sandboxed, true);
  // Review 1: on Windows the agents run as tasks under the account, so its own .claude is what they use.
  assert.deepEqual(r.flagged.map((x) => x.key).filter((k) => k !== 'credman'), SHARED.filter((k) => (k !== 'account' || process.platform === 'linux') && k !== 'credman'), 'flags: ' + JSON.stringify(r.flagged.map((x) => x.key)));
  for (const row of r.rows) if (!(WIN && row.key === 'claude')) assert.ok(inside(row.value, dir), row.key + ' is outside the sandbox: ' + row.value);
});

test('kosmos#9942 review 1: an AGENT_WORKFORCE_HOME-only sandbox keeps the REAL projects (and, on Windows, the real anchor)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...base, AGENT_WORKFORCE_HOME: path.join(dir, 'h'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') });
  const keys = r.flagged.map((x) => x.key);
  assert.ok(keys.includes('projects'), 'projects (os.homedir(), not AGENT_WORKFORCE_HOME) was not flagged: ' + JSON.stringify(keys));
  if (WIN) assert.ok(keys.includes('anchor'), 'the anchor (os.homedir()) was not flagged: ' + JSON.stringify(keys));
  assert.ok(!keys.includes('data'), 'data (which AGENT_WORKFORCE_HOME does move) was flagged');
});

test('kosmos#9942 review 1: the real folder spelled differently is still the real folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realWorkers = roots.rootsFor(roots.withoutSandbox(base), process.platform, roots.accountProfile()).find((x) => x.key === 'workers').value;
  const spelled = WIN ? realWorkers.replace(/\\/g, '/') + '/' : realWorkers + '/';
  const e = { ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: spelled };
  const keys = roots.report(e).flagged.map((x) => x.key);
  assert.ok(keys.includes('workers'), 'the real workers folder, spelled ' + spelled + ', went unflagged');
  assert.equal(roots.samePath('C:\\A\\b\\', 'c:/a/B', 'win32'), true);
  assert.equal(roots.samePath('/a/b/', '/a/b', 'linux'), true);
  assert.equal(roots.samePath('/a/b', '/a/B', 'linux'), false);
});

test('kosmos#9942: a half-sandboxed environment flags each folder still the real install\'s (control for the above)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...base, AGENT_WORKFORCE_DATA: path.join(dir, 'data') });
  assert.equal(r.sandboxed, true);
  const keys = r.flagged.map((x) => x.key);
  for (const k of ['workers', 'projects', 'claude']) assert.ok(keys.includes(k), k + ' was not flagged: ' + JSON.stringify(keys));
  assert.ok(!keys.includes('data'), 'the redirected data store was flagged');
});

test('kosmos#9942: a sandbox that shares the Claude account says so', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = sandboxEnv(dir);
  delete e.HOME; delete e.USERPROFILE; delete e.AGENT_WORKFORCE_HOME;   // HOME not redirected, as a sandbox that signs in with the person's Claude
  const r = roots.report({ ...base, ...e });
  { const k = r.flagged.map((x) => x.key); assert.ok(k.includes('claude') && k.includes('board-home'), JSON.stringify(k)); }   // review 4: its home is not moved either, and the board reads it
});

test('kosmos#9942 (Windows): the task-file folder moves with AGENT_WORKFORCE_LAUNCH, and the notes name the two Windows traps', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir), 'win32');
  const tf = r.rows.find((x) => x.key === 'taskfiles');
  assert.equal(tf.value, path.win32.join(dir, 'launch', 'win32-tasks'));
  assert.match(tf.source, /9891/);
  const real = roots.report(roots.withoutSandbox(base), 'win32');
  assert.match(real.rows.find((x) => x.key === 'taskfiles').value, /System32[\\/]Tasks$/i);
  assert.ok(real.notes.some((n) => /real Task Scheduler/.test(n)));
  assert.ok(real.notes.some((n) => /9985/.test(n)), 'the LOCALAPPDATA hand-off trap is not named');
  assert.match(real.rows.find((x) => x.key === 'anchor').value, /AppData[\\/]Local[\\/]Kosmos[\\/]runtime$/i);
});

test('kosmos#9942: the command exits 1 when it finds something shared and 2 when it finds nothing, never 0, and writes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const run = (env) => cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'print-roots.js')], { env, encoding: 'utf8' });
  const ok = run(sandboxEnv(dir));
  assert.notEqual(ok.status, 0, 'kosmos#10018: the tool exited 0, a pass it may never give');
  assert.doesNotMatch(ok.stdout, /Isolated/i, 'kosmos#10018: the tool printed a safe verdict');
  if (WIN) {
    // Windows: the default-account agents run as tasks under the account and use its own .claude (win32launch.childEnv
    // sets no CLAUDE_CONFIG_DIR for them), so even a fully redirected sandbox shares that one folder, and says so.
    assert.equal(ok.status, 1, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /SHARED: \d+ of these/);
    assert.match(ok.stdout, /default Claude account's folder the agents use[^\n]*REAL install/);
  } else if (MAC) {
    // Round 4 said a Mac sandbox shares the Keychain sign-in. kosmos#10210: only its NAME is shared; whether the agents
    // can read it follows their HOME, and a plain run does not make that read, so it says it cannot tell, and how to.
    assert.equal(ok.status, 2, ok.stdout + ok.stderr);
    assert.doesNotMatch(ok.stdout, /SHARED: \d+ of these/);
    assert.match(ok.stdout, /Keychain item[^\n]*--read-keychain[^\n]*CANNOT TELL/);
    assert.match(ok.stdout, /NO SHARED FOLDER FOUND in \d+ checks \(1 could not be decided, marked above\)/);
  } else if (ok.status === 1) {
    // Linux, an account with something of the person's (a Kosmos install, ~/.ssh, a Claude folder or a session bus).
    assert.match(ok.stdout, /SHARED: \d+ of these/);
    assert.match(ok.stdout, /what this account shares[^\n]*REAL install/);
  } else {
    assert.equal(ok.status, 2, ok.stdout + ok.stderr);   // an account with nothing of the person's (a bare CI runner)
    assert.match(ok.stdout, /NO SHARED FOLDER FOUND in \d+ checks\. This is not proof of isolation/);
  }
  if (!WIN) {
    // A stub with no socket folder of its own: reading the file cannot say whether it runs the real tmux.
    const noSock = { ...sandboxEnv(dir) }; delete noSock.TMUX_TMPDIR;
    const unsure = run(noSock);
    // kosmos#10210: a Mac no longer flags the sign-in from its name, so it ends 2 there. kosmos#10142: elsewhere it is
    // what the first run found for this account (1 on an account with something of the person's, as a hosted
    // runner's has; 2 on one with nothing).
    assert.equal(unsure.status, MAC ? 2 : ok.status, unsure.stdout + unsure.stderr);
    if (unsure.status === 2) assert.match(unsure.stdout, MAC ? /\(2 could not be decided/ : /\(1 could not be decided/, 'the tmux row, and on a Mac the Keychain row');
    assert.match(unsure.stdout, /CANNOT TELL/);
    assert.doesNotMatch(unsure.stdout, /Isolated/i);
  }
  const half = run({ ...base, AGENT_WORKFORCE_DATA: path.join(dir, 'data') });
  assert.equal(half.status, 1, half.stdout + half.stderr);
  assert.match(half.stdout, /SHARED/);
  assert.deepEqual(fs.readdirSync(dir), [], 'the command wrote into the sandbox it was asked about');
});

test('kosmos#9942 review 2 (Windows): the agents\' own folders are listed, and a sandbox with no AGENT_WORKFORCE_DATA gives them the REAL ones', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  // HOME moved, PROJECTS/LAUNCH set, but no DATA: no roots file, so the agents' tasks resolve from the account profile.
  const e = { ...base, HOME: path.join(dir, 'h'), USERPROFILE: path.join(dir, 'h'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'p'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') };
  const keys = roots.report(e, 'win32').flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(keys.includes(k), k + ' was not flagged: ' + JSON.stringify(keys));
  // Control: with DATA (and so the roots file), the agents' folders follow the sandbox.
  const full = roots.report(sandboxEnv(dir), 'win32').flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(!full.includes(k), k + ' flagged in a full sandbox: ' + JSON.stringify(full));
});

test('kosmos#9942 review 2 (Mac/Linux): the board\'s CLAUDE_CONFIG_DIR does not isolate the agents\' Claude folder', { skip: WIN ? 'the Mac/Linux agents\' HOME rule' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...base, CLAUDE_CONFIG_DIR: path.join(dir, 'c'), AGENT_WORKFORCE_DATA: path.join(dir, 'd'), AGENT_WORKFORCE_PROJECTS: path.join(dir, 'p'), AGENT_WORKFORCE_WORKERS: path.join(dir, 'w'), AGENT_WORKFORCE_LAUNCH: path.join(dir, 'l') };
  assert.ok(roots.report(e).flagged.map((x) => x.key).includes('claude'), 'a sandbox with only the board\'s CLAUDE_CONFIG_DIR moved went unflagged');
});

test('kosmos#9942 review 3: a sandbox that moves only the profile folders (no AGENT_WORKFORCE_*) is still a sandbox, and is flagged', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...base, USERPROFILE: path.join(dir, 'p'), HOME: path.join(dir, 'p'), APPDATA: path.join(dir, 'r'), LOCALAPPDATA: path.join(dir, 'l') };
  const r = roots.report(e, 'win32');
  assert.equal(r.sandboxed, true, 'moved profile folders read as the product\'s own');
  const keys = r.flagged.map((x) => x.key);
  for (const k of ['agent-data', 'agent-workers', 'agent-projects']) assert.ok(keys.includes(k), k + ' not flagged: ' + JSON.stringify(keys));
});

test('kosmos#9942 review 3 (Mac/Linux): a sandbox on the real tmux server is flagged', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const e = { ...sandboxEnv(dir) };
  delete e.AGENT_WORKFORCE_TMUX_BIN; delete e.TMUX_TMPDIR;
  const r = roots.report(e);
  assert.ok(r.flagged.some((x) => x.key === 'tmux'), 'a sandbox on the real tmux server went unflagged');
  // Round 4: with a socket folder of its own, even the real tmux program is a server of its own.
  const own = { ...sandboxEnv(dir) }; delete own.AGENT_WORKFORCE_TMUX_BIN;
  assert.equal(roots.report(own).tmux.verdict, 'no-real-found', 'CONTROL');
});

test('kosmos#9942 review 5: a link to a real folder is the real folder, and an unresolved folder is never quiet', { skip: skipUnlessWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realWorkers = roots.rootsFor(roots.withoutSandbox(base), 'win32', roots.accountProfile()).find((x) => x.key === 'workers').value;
  const link = path.join(dir, 'link-to-real-workers');
  let linked = true;
  try { fs.symlinkSync(realWorkers, link, 'junction'); } catch { linked = false; }   // a junction needs no admin rights
  assert.ok(linked, 'premise: a junction could not be made, so the link arm would not run');
  if (linked) {
    const keys = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: link }, 'win32').flagged.map((x) => x.key);
    /* With the real folder there, the link IS the real workers folder. On a CI runner it does not exist, so the
       junction points at nothing; the tool follows it to the real path and names the sandbox folder itself. Either
       way it is flagged, and each case asks for its own key. */
    const want = fs.existsSync(realWorkers) ? 'workers' : 'own:AGENT_WORKFORCE_WORKERS';
    try {
      assert.ok(keys.includes(want), 'a junction to the real workers folder went unflagged (wanted ' + want + '): ' + JSON.stringify(keys));
    } finally { fs.rmdirSync(link); }   // removes the junction only, never its target
  }
  // CONTROL: a junction to a folder of the sandbox's own is neither.
  const mine = path.join(dir, 'mine-workers'); fs.mkdirSync(mine);
  const ownLink = path.join(dir, 'link-to-own-workers');
  fs.symlinkSync(mine, ownLink, 'junction');
  try {
    const ownKeys = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: ownLink }, 'win32').flagged.map((x) => x.key);
    assert.ok(!ownKeys.includes('workers') && !ownKeys.includes('own:AGENT_WORKFORCE_WORKERS'), 'CONTROL: a junction to the sandbox\'s own folder was flagged: ' + JSON.stringify(ownKeys));
  } finally { fs.rmdirSync(ownLink); }
  // An unresolved folder is "cannot tell" (the unknown list, which exits 2 like a find), never quiet.
  const r2 = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_DATA: 'relative-data' }, 'win32');
  const keys2 = { f: r2.flagged.map((x) => x.key), u: r2.unknown.map((x) => x.key) };
  assert.ok(keys2.u.includes('data'), 'an unresolved data store was quiet: ' + JSON.stringify(keys2));
  // CONTROL: the sandbox's own absolute data store is neither.
  const r3 = roots.report(sandboxEnv(dir), 'win32');
  assert.ok(!r3.unknown.some((x) => x.key === 'data') && !r3.flagged.some((x) => x.key === 'data'), 'CONTROL: an absolute data store of its own was not read: ' + JSON.stringify({ f: r3.flagged.map((x) => x.key), u: r3.unknown.map((x) => x.key) }));
});

test('kosmos#9942 (PigeonPete): a tmux program cannot be judged by reading it; a private socket decides; --probe-tmux asks it', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const noSock = { ...sandboxEnv(dir) }; delete noSock.TMUX_TMPDIR;
  for (const bin of [TMUX_STUB, path.join(dir, 'big')]) {
    if (bin.endsWith('big')) fs.writeFileSync(bin, Buffer.alloc(128 * 1024));   // the size that rounds 5 to 8 guessed from
    const r = roots.report({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: bin });
    assert.ok(r.unknown.some((x) => x.key === 'tmux'), 'a program was judged by reading it: ' + JSON.stringify(r.tmux));
    assert.equal(found(r), 'undecided');
  }
  assert.equal(found(roots.report(sandboxEnv(dir))), 'nothing found', 'CONTROL: the same sandbox with its own socket folder is not flagged');
  // --probe-tmux, with the two list-sessions answers stood in: shared names are the real server, none shared is its own.
  const REAL = '/nowhere/real-tmux';   // stands in for the real tmux's place; never run
  const answers = (mine, real) => (bin) => (mine === 'fail' && bin !== REAL ? { status: 1, stdout: '' } : { status: 0, stdout: (bin === REAL ? real : mine).join('\n') });
  const probe = (mine, real) => (env) => roots.probeTmux(env, answers(mine, real), [REAL], () => true);
  const asked = (mine, real) => roots.report(noSock, process.platform, { probeTmux: true, probe: probe(mine, real) });
  assert.ok(asked(['claudebot-discord', 'x'], ['claudebot-discord', 'mikey']).flagged.some((x) => x.key === 'tmux'), 'a wrapper listing the real sessions passed');
  assert.equal(found(asked([], ['claudebot-discord'])), 'nothing found', 'a stub listing nothing, beside a real server with sessions, finds none of the real server\'s sessions');
  assert.equal(found(asked(['a'], [])), 'undecided', 'with no real session to compare, it cannot tell');
  assert.equal(found(asked('fail', ['claudebot-discord'])), 'undecided', 'round 1: a probe that failed was read as finding nothing');
  // Round 1: the real tmux is found by its own places, never through the sandbox's PATH, and a stub that IS that file is real.
  const realHere = path.join(dir, 'placed-tmux'); fs.writeFileSync(realHere, '#!/bin/sh\nexit 0\n');
  const same = roots.probeTmux({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: realHere }, () => { throw new Error('ran a program to compare a file with itself'); }, [realHere]);
  assert.equal(same.verdict, 'real');
  assert.equal(roots.probeTmux(noSock, () => ({ status: 0, stdout: '' }), [path.join(dir, 'none-here')]).verdict, 'unknown', 'no real tmux to compare with');
  // Without the flag nothing is run (the stand-in would throw if called).
  let ran = 0;
  const quiet = roots.report(noSock, process.platform, { probe: () => { ran += 1; return { verdict: 'no-real-found', why: 'x' }; } });
  assert.equal(ran, 0, 'the probe ran without --probe-tmux');
  assert.equal(quiet.tmux.verdict, 'unknown');
  assert.equal(roots.report(noSock, process.platform, { probeTmux: true, probe: () => { ran += 1; return { verdict: 'no-real-found', why: 'x' }; } }).tmux.verdict, 'no-real-found');
  assert.equal(ran, 1, 'CONTROL: with the flag the probe runs');
});

test('kosmos#9942 review 6: the Mac case fold, and a bare tmux name, and the real Mac board (its CLI exports the real tmux) is the product', () => {
  assert.equal(roots.samePath('/Users/Me/work/workers', '/users/me/work/workers/', 'darwin'), true, 'APFS ignores case');
  assert.equal(roots.samePath('/home/me/w', '/home/Me/w', 'linux'), false, 'Linux keeps case (control)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  if (!WIN) {
    if (REAL_TMUX_HERE) {
      const bare = roots.report({ ...sandboxNoSock(dir), PATH: REAL_PATH, AGENT_WORKFORCE_TMUX_BIN: 'tmux' });
      assert.ok(bare.flagged.some((x) => x.key === 'tmux'), 'a bare tmux name (the real one on PATH) went unflagged');
    }
    // Round 4: a bare tmux found on PATH is whatever file is there: the stub first on PATH is not the real tmux.
    assert.notEqual(roots.report({ ...sandboxNoSock(dir), AGENT_WORKFORCE_TMUX_BIN: 'tmux' }).tmux.verdict, 'real', 'the stub on PATH read as the real tmux');
    // Review 8 NIT: a 128 KB file stands in for the real program (macOS has no /usr/bin/tmux, so a missing path tested nothing).
    const big = path.join(dir, 'real-tmux');
    fs.writeFileSync(big, Buffer.alloc(128 * 1024));
    const product = roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: big });
    assert.equal(product.sandboxed, false, 'the real board (with the CLI\'s real tmux) read as a sandbox');
    const shim = roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: TMUX_STUB });
    assert.equal(shim.sandboxed, false, 'round 9: the real board with a person\'s small tmux shim read as a sandbox');
  }
});

test('kosmos#9942 review 7: an inherited TMUX_TMPDIR is the real server; a stub alone marks a sandbox; a missing stub path is real', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const inherited = roots.report({ ...sandboxNoSock(dir), AGENT_WORKFORCE_TMUX_BIN: 'tmux', TMUX_TMPDIR: '/tmp/someones-own' });
  assert.notEqual(inherited.tmux.verdict, 'no-real-found', 'a TMUX_TMPDIR outside the sandbox passed as private');
  // PigeonPete: a tmux program alone no longer marks a sandbox (round 9: a person's small shim is the product). A stub-only
  // environment uses every real folder, so it is the product's own, and nothing is called safe.
  const stubOnly = roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: TMUX_STUB });
  assert.equal(stubOnly.sandboxed, false);
  assert.ok(stubOnly.rows.every((r) => r.realInstall), 'a stub-only environment named a folder that is not the real one');
  const missing = roots.report({ ...sandboxNoSock(dir), AGENT_WORKFORCE_TMUX_BIN: path.join(dir, 'no-such-tmux') });
  assert.ok(missing.flagged.some((x) => x.key === 'tmux'), 'a missing stub path passed as a stub');
});

test('kosmos#9942 review 8 (Mac/Linux): a small tmux the launcher picked is the real board, and a stub over an inherited pick marker is the real server', { skip: WIN ? 'tmux is the Mac/Linux terminal server' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  // An asdf-style shim (a small file) that the launcher picked and marked: the real board, not a sandbox.
  const shim = path.join(dir, 'asdf-tmux');
  fs.writeFileSync(shim, '#!/bin/sh\nexec asdf exec tmux "$@"\n');
  const picked = { ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: shim, KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: shim };
  assert.equal(roots.report(picked).sandboxed, false, 'the real board with a launcher-picked small shim read as a sandbox');
  // Round 9: the same small file with no marker is the product too (a person may choose a shim).
  assert.equal(roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_TMUX_BIN: shim }).sandboxed, false, 'a person\'s own small shim read as a sandbox');
  assert.equal(roots.report({ ...roots.withoutSandbox(base), AGENT_WORKFORCE_DATA: path.join(dir, 'd') }).sandboxed, true, 'CONTROL: a moved folder is a sandbox');
  // A whole sandbox with a stub, but the marker inherited from an agent's pane (PICKED_AS names another tmux): the CLI
  // re-picks the real tmux, so it is the real server, and a note says why.
  const inherited = roots.report({ ...sandboxNoSock(dir), KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: '/opt/homebrew/bin/tmux' });
  assert.ok(inherited.flagged.some((x) => x.key === 'tmux'), 'a stub over an inherited pick marker went unflagged');
  assert.ok(inherited.notes.some((n) => /KOSMOS_TMUX_BIN_PICKED/.test(n)), 'no note names the inherited marker');
  // Control: the same sandbox without the marker keeps its stub and is not flagged for tmux.
  const clean = roots.report(sandboxEnv(dir));
  assert.ok(!clean.flagged.some((x) => x.key === 'tmux'), 'a clean stub sandbox flagged for tmux (control)');
  assert.ok(!clean.notes.some((n) => /KOSMOS_TMUX_BIN_PICKED/.test(n)), 'a clean sandbox carries the marker note (control)');
});

test('kosmos#9942 round 9 blocker 1: a folder inside the real one is the real one, and a named Kosmos is judged by the roots before it', () => {
  const plat = WIN ? 'win32' : process.platform;
  const real = Object.fromEntries(roots.rootsFor(roots.withoutSandbox(base), plat, roots.accountProfile()).map((r) => [r.key, r.value]));
  const j = WIN ? path.win32 : path.posix;
  assert.equal(roots.relation(j.join(real.data, 'worlds', 'w1'), real.data, plat), 'inside');
  assert.equal(roots.relation(real.data, j.join(real.data, 'worlds', 'w1'), plat), 'around');
  assert.equal(roots.relation(real.data + '-other', real.data, plat), null, 'CONTROL: a sibling with the same prefix is not inside');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  // Nested, with no marker (a tester pointing a "sandbox" inside the real tree): every nested folder is flagged.
  const nested = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_DATA: j.join(real.data, 'worlds', 'sb'), AGENT_WORKFORCE_WORKERS: j.join(real.workers, 'sb') });
  for (const k of ['data', 'workers']) assert.ok(nested.flagged.some((x) => x.key === k), k + ' inside the real one went unflagged');
  assert.ok(!nested.flagged.some((x) => x.key === 'projects'), 'CONTROL: the sandbox\'s own projects folder was flagged');
  // A pane in a named Kosmos of the REAL install: the world's roots sit under the real ones, and a marker records the
  // roots before it (none were set). That is the product, not a sandbox.
  const worlds = require('./engine/worlds');
  const wenv = { ...roots.withoutSandbox(base), AGENT_WORKFORCE_DATA: j.join(real.data, 'worlds', 'w1'), AGENT_WORKFORCE_WORKERS: j.join(real.data, 'worlds', 'w1', 'workers'),
    AGENT_WORKFORCE_PROJECTS: j.join(real.data, 'worlds', 'w1', 'projects'), KOSMOS_WORLD: 'w1',
    [worlds.PRE_WORLD_ROOTS_ENV_VAR]: JSON.stringify({ world: 'w1', roots: { AGENT_WORKFORCE_DATA: null, AGENT_WORKFORCE_PROJECTS: null, AGENT_WORKFORCE_WORKERS: null } }) };
  const w = roots.report(wenv, plat);
  assert.equal(w.sandboxed, false, 'a named Kosmos of the real install read as a sandbox');
  assert.equal(roots.exitCodeOf(w), 1, 'the real install is not a sandbox (it finds the real install itself)');
  assert.ok(w.notes.some((n) => /named Kosmos/.test(n) && /this install/.test(n)), JSON.stringify(w.notes));
  // CONTROL: the same world roots with no marker are a "sandbox" inside the real tree, and are flagged.
  const nomark = { ...wenv }; delete nomark[worlds.PRE_WORLD_ROOTS_ENV_VAR];
  assert.ok(roots.report(nomark, plat).flagged.some((x) => x.key === 'data'), 'world roots with no marker went unflagged');
  // A named Kosmos of a SANDBOX is that sandbox, and not flagged when it is.
  const sb = sandboxEnv(dir);
  // The world's roots as the engine sets them (worlds.envOverridesFor: all three move under the sandbox's data root).
  const sbRoot = require('./engine/store').dataRootFor(plat, sb.AGENT_WORKFORCE_HOME || sb.HOME, sb);
  const sw = { ...sb, ...worlds.envOverridesFor(sbRoot, { id: 'w2' }), KOSMOS_WORLD: 'w2',
    [worlds.PRE_WORLD_ROOTS_ENV_VAR]: JSON.stringify({ world: 'w2', roots: { AGENT_WORKFORCE_DATA: sb.AGENT_WORKFORCE_DATA, AGENT_WORKFORCE_PROJECTS: sb.AGENT_WORKFORCE_PROJECTS, AGENT_WORKFORCE_WORKERS: sb.AGENT_WORKFORCE_WORKERS } }) };
  const swr = roots.report(sw, plat);
  assert.equal(swr.sandboxed, true);
  if (!WIN) assert.equal(found(swr), 'nothing found', JSON.stringify([swr.flagged, swr.unknown]));
  assert.ok(swr.notes.some((n) => /named Kosmos \(w2\) of a sandbox/.test(n)), JSON.stringify(swr.notes));
  // Round 2 BLOCKER: a tester's own roots set over an INHERITED marker of the real install's world are the roots the
  // board uses, so the marker is not put back, and the real launch folder left in place is caught.
  const over = { ...wenv, AGENT_WORKFORCE_DATA: sb.AGENT_WORKFORCE_DATA, AGENT_WORKFORCE_PROJECTS: sb.AGENT_WORKFORCE_PROJECTS, AGENT_WORKFORCE_WORKERS: sb.AGENT_WORKFORCE_WORKERS };
  const ovr = roots.report(over, plat);
  assert.equal(ovr.sandboxed, true, 'a half-sandbox over an inherited world marker read as the product');
  assert.ok(ovr.flagged.some((x) => x.key === (WIN ? 'anchor' : 'launch') || x.key === 'claude' || x.key === 'board-home'), JSON.stringify(ovr.flagged));
  assert.notEqual(found(ovr), 'nothing found');
  assert.ok(ovr.notes.some((n) => /set over it/.test(n)), JSON.stringify(ovr.notes));
});

test('kosmos#9942 round 9 blocker 2 (Linux rule): AGENT_WORKFORCE_SYSTEMD_DIR turns real systemctl --user back on, by linuxjob\'s own rule', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const lj = require('./engine/linuxjob');
  const sb = sandboxEnv(dir);
  const withDir = { ...sb, AGENT_WORKFORCE_SYSTEMD_DIR: path.join(dir, 'units') };
  assert.equal(lj.sandboxedWithoutSystemdFor(withDir), false, 'premise: the engine acts on real units here');
  assert.ok(roots.report(withDir, 'linux').flagged.some((x) => x.key === 'systemd'), 'a sandbox that re-enables real systemctl passed');
  assert.ok(!roots.report(sb, 'linux').flagged.some((x) => x.key === 'systemd'), 'CONTROL: LAUNCH alone keeps the board off real units');
  assert.ok(!roots.report(withDir, 'darwin').flagged.some((x) => x.key === 'systemd'), 'CONTROL: no systemd row off Linux');
});

test('kosmos#9942 (PigeonPete round 1): a relative folder is unresolved, never quiet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: 'work/workers', AGENT_WORKFORCE_PROJECTS: 'Kosmos/Projects' });
  for (const k of ['workers', 'projects']) assert.ok(r.unknown.some((x) => x.key === k && /relative/.test(x.value)), k + ': ' + JSON.stringify(r.unknown));
  assert.equal(found(r), 'undecided', 'round 2: a relative folder cannot be told, so exit 2, not 1');
  assert.ok(!roots.report(sandboxEnv(dir)).flagged.some((x) => x.key === 'workers'), 'CONTROL: an absolute sandbox folder flagged');
});

test('a relative folder reads the same wherever the tool is run from (the 0.8.49 cut ran it from the temp folder)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const env = { ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: 'work/workers', AGENT_WORKFORCE_PROJECTS: 'Kosmos/Projects' };
  const was = process.cwd();
  const from = (d) => { process.chdir(d); try { return roots.report(env); } finally { process.chdir(was); } };
  /* A release tree is built at <the account's temp folder>/kosmos-release.<x>, and a kosmos-* entry directly under the
     temp folder is the product's own (kosmos#10018). So this one is made there, by that name, and removed below. */
  const m = /^((?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T)(?:\/|$)/.exec(os.tmpdir());
  const tree = fs.mkdtempSync(path.join(m ? m[1] : os.tmpdir(), 'kosmos-release.rootscwd-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  const inTemp = from(tree);
  assert.equal(found(inTemp), 'undecided', 'run from the temp folder: ' + JSON.stringify(inTemp.flagged.map((x) => x.key)));
  assert.equal(found(from(os.homedir())), 'undecided', 'run from the home folder');
  assert.ok(!inTemp.flagged.some((x) => /^own:/.test(x.key)), 'a relative folder was judged against the tool\'s own folder');
  for (const k of ['AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_PROJECTS']) assert.ok(inTemp.unknown.some((x) => x.key === 'own:' + k), k + ' is not said to be unresolved');
  // CONTROL: an absolute sandbox folder that is the real home is still judged by the same check, from that tree too.
  const badEnv = { ...sandboxEnv(dir), AGENT_WORKFORCE_WORKERS: os.homedir() };
  process.chdir(tree); let bad; try { bad = roots.report(badEnv); } finally { process.chdir(was); }
  assert.ok(bad.flagged.some((x) => x.key === 'own:AGENT_WORKFORCE_WORKERS'), 'CONTROL: the absolute folder was not judged: ' + JSON.stringify(bad.flagged.map((x) => x.key)));
  assert.equal(found(bad), 'shared', 'CONTROL: an absolute folder that is the real home is flagged');
  /* review 1: a relative value of a variable that has NO row of its own must not vanish. On Windows the board's home
     has none once the three folders under it are set, so it is asked about as Windows from here. */
  const w = 'C:\\sbx';
  const winEnv = { USERPROFILE: w + '\\home', LOCALAPPDATA: w + '\\local', APPDATA: w + '\\roaming', TEMP: w + '\\tmp', TMP: w + '\\tmp', KOSMOS_PORT: '29999', PORT: '29999',
    AGENT_WORKFORCE_HOME: 'rel\\x', AGENT_WORKFORCE_DATA: w + '\\data', AGENT_WORKFORCE_WORKERS: w + '\\workers', AGENT_WORKFORCE_PROJECTS: w + '\\projects', AGENT_WORKFORCE_LAUNCH: w + '\\launch' };
  const win = roots.report(winEnv, 'win32');
  if (win.sandboxed) assert.ok(win.unknown.some((x) => x.key === 'own:AGENT_WORKFORCE_HOME'), 'a relative board home on Windows left no trace: ' + JSON.stringify(win.unknown.map((x) => x.key)));
});

test('kosmos#9942 (PigeonPete round 2): on a Mac, the launchd labels a sandbox board would register', { skip: process.platform !== 'darwin' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  assert.ok(!roots.report(sb).flagged.some((x) => x.key === 'labels'), 'CONTROL: an empty sandbox launch folder gets its own scoped labels');
  fs.mkdirSync(sb.AGENT_WORKFORCE_LAUNCH, { recursive: true });
  fs.writeFileSync(path.join(sb.AGENT_WORKFORCE_LAUNCH, 'com.kosmos.agent.angel.plist'), '');
  const bare = roots.report(sb);
  assert.ok(bare.flagged.some((x) => x.key === 'labels' && /real board/.test(x.value)), 'a folder holding a bare job keeps bare labels: ' + JSON.stringify(bare.flagged));
  assert.equal(found(bare), 'shared');
});

test('kosmos#9942 (PigeonPete round 2): a home around the real one is the real one; one inside it is not', () => {
  const plat = WIN ? 'win32' : process.platform;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realHome = roots.accountProfile();
  const key = WIN ? 'USERPROFILE' : 'HOME';
  const around = roots.report({ ...sandboxEnv(dir), [key]: path.dirname(realHome) }, plat);
  assert.ok(around.flagged.some((x) => x.key === 'board-home'), JSON.stringify(around.flagged));
  const inside = roots.report({ ...sandboxEnv(dir), [key]: path.join(realHome, 'kosmos-sandbox-home') }, plat);
  assert.ok(!inside.flagged.some((x) => x.key === 'board-home'), 'CONTROL: a home inside the real one flagged');
});

test('kosmos#9942 (PigeonPete round 2): the probe lists the real server on the person\'s own TMUX_TMPDIR', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const fleet = path.join(dir, 'person-tmux');
  const env = { ...sandboxNoSock(dir), TMUX_TMPDIR: fleet };
  const seen = [];
  roots.probeTmux(env, (bin, args, o) => { seen.push(o.env.TMUX_TMPDIR); return { status: 0, stdout: 'x' }; }, ['/nowhere/real-tmux'], () => true);
  assert.deepEqual(seen, [fleet, fleet], 'the real listing used another socket than the one the board shares');
  const own = { ...sandboxNoSock(dir), TMUX_TMPDIR: path.join(sandboxNoSock(dir).AGENT_WORKFORCE_DATA, 'tmux') };
  const seen2 = [];
  roots.probeTmux(own, (bin, args, o) => { seen2.push(o.env.TMUX_TMPDIR); return { status: 0, stdout: 'x' }; }, ['/nowhere/real-tmux'], () => true);
  assert.equal(seen2[1], undefined, 'CONTROL: the sandbox\'s own socket folder was used for the real server');
});

test('kosmos#9942 (PigeonPete round 3): the Claude folder the board itself reads is real unless it sits in the sandbox', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const realish = path.join(roots.accountProfile(), '.claude-some-account');
  for (const k of ['CLAUDE_CONFIG_DIR', 'AGENT_WORKFORCE_CONFIG_ROOT']) {
    const r = roots.report({ ...sb, [k]: realish });
    assert.ok(r.flagged.some((x) => x.key === 'board-claude' && x.value === realish), k + ': ' + JSON.stringify(r.flagged));
    assert.equal(found(r), 'shared', k);
  }
  // AGENT_WORKFORCE_CONFIG_ROOT wins over CLAUDE_CONFIG_DIR only in engine/status.js configRoots (the board-claude row);
  // trust.js, orgchartfile.js and status.js read CLAUDE_CONFIG_DIR directly, so a real one is flagged anyway (round 9).
  const both = roots.report({ ...sb, CLAUDE_CONFIG_DIR: realish, AGENT_WORKFORCE_CONFIG_ROOT: path.join(dir, 'home', '.claude') });
  assert.ok(!both.flagged.some((x) => x.key === 'board-claude'), 'configRoots\' pick is the sandbox\'s: ' + JSON.stringify(both.flagged));
  assert.ok(both.flagged.some((x) => x.key === 'set:CLAUDE_CONFIG_DIR'), 'a real CLAUDE_CONFIG_DIR behind a sandbox config root passed');
  const own = roots.report({ ...sb, CLAUDE_CONFIG_DIR: path.join(dir, 'home', '.claude') });
  assert.ok(!own.flagged.some((x) => x.key === 'board-claude'), 'CONTROL: a Claude folder inside the sandbox flagged');
  assert.equal(found(own), 'nothing found');
});

test('kosmos#9942 (PigeonPete round 3): a bare program name other than tmux cannot be told; tmux itself is real', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const fakeBin = path.join(dir, 'fakebin'); fs.mkdirSync(fakeBin);
  fs.writeFileSync(path.join(fakeBin, 'fake-tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const noSock = { ...sandboxNoSock(dir), PATH: fakeBin };   // the program is on PATH, and no tmux is
  assert.equal(roots.report({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: 'fake-tmux' }).tmux.verdict, 'unknown');
  // Round 4: a name found nowhere runs the tmux in the known places (bin/agent-supervisor.sh), so it is real.
  assert.equal(roots.report({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: 'not-installed-anywhere' }).tmux.verdict, 'real');
  if (REAL_TMUX_HERE) assert.equal(roots.report({ ...noSock, PATH: REAL_PATH, AGENT_WORKFORCE_TMUX_BIN: 'tmux' }).tmux.verdict, 'real', 'CONTROL');
  assert.equal(roots.report({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: 'fake-tmux' }, process.platform, { probeTmux: true, probe: () => ({ verdict: 'no-real-found', why: 'x' }) }).tmux.verdict, 'no-real-found', 'the probe was not asked about a bare name');
  // Its own socket folder decides before a launcher re-pick: a re-picked real tmux on the sandbox's socket is its own server.
  assert.equal(roots.report({ ...sandboxEnv(dir), KOSMOS_TMUX_BIN_PICKED: '1' }).tmux.verdict, 'no-real-found');
});

test('kosmos#9942 (PigeonPete round 3): on a Mac, a sandbox in a named world the real install does not have keeps its own labels', { skip: process.platform !== 'darwin' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...sandboxEnv(dir), KOSMOS_WORLD: 'zz9942none' });
  assert.ok(!r.flagged.some((x) => x.key === 'labels') && !r.unknown.some((x) => x.key === 'labels'), JSON.stringify([r.flagged, r.unknown]));
});

test('kosmos#9942 (PigeonPete round 4): a folder not made yet under a link into the real tree is the real tree', { skip: WIN ? 'links on Windows are covered above' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const realHome = roots.accountProfile();
  const lnk = path.join(dir, 'lnk'); fs.symlinkSync(realHome, lnk);
  const under = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_PROJECTS: path.join(lnk, 'Kosmos', 'Projects', 'zz-9942-not-there') });
  assert.ok(under.flagged.some((x) => x.key === 'projects'), 'a new folder under a link to the real home passed: ' + JSON.stringify(under.flagged.map((x) => x.key)));
  const plain = path.join(dir, 'plain'); fs.mkdirSync(plain);
  const own = roots.report({ ...sandboxEnv(dir), AGENT_WORKFORCE_PROJECTS: path.join(plain, 'Kosmos', 'Projects', 'zz-9942-not-there') });
  assert.ok(!own.flagged.some((x) => x.key === 'projects'), 'CONTROL: the same path under a plain folder flagged');
});

test('kosmos#9942 (PigeonPete round 4): every folder setting the board honours is real unless it sits in the sandbox', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const outside = path.join(roots.accountProfile(), '.zz-9942-setting');
  const all = ['AGENT_WORKFORCE_CLAUDE_CONFIG', 'AGENT_WORKFORCE_CLAUDE_SETTINGS', 'AGENT_WORKFORCE_CLAUDE_CONFIG_DIR', 'AGENT_WORKFORCE_SKILLS_DIR',
    'AGENT_WORKFORCE_CODEX_HOME', 'CODEX_HOME', 'AGENT_WORKFORCE_GEMINI_HOME', 'GEMINI_CLI_HOME', 'AGENT_WORKFORCE_GROK_HOME', 'GROK_HOME',
    'AGENT_WORKFORCE_AGY_HOME', 'AGENT_WORKFORCE_GH_CONFIG_DIR', 'GH_CONFIG_DIR', 'AGENT_WORKFORCE_VERCEL_CONFIG_DIR', 'AGENT_WORKFORCE_TRASH',
    'AGENT_WORKFORCE_RUNNERS_DIR', 'AGENT_WORKFORCE_TUNNEL_STATE', 'KOSMOS_HOME', 'KOSMOS_INSTALLED_HOME', 'KOSMOS_HOWHINT_ROOT', 'SECRETS_DIR',
    'XDG_CONFIG_HOME', 'XDG_DATA_HOME'];
  for (const k of all) delete sb[k];
  for (const k of all) {
    assert.ok(roots.report({ ...sb, [k]: outside }).flagged.some((x) => x.key === 'set:' + k), k + ' outside the sandbox passed');
    assert.ok(!roots.report({ ...sb, [k]: path.join(dir, 'home', 'x') }).flagged.some((x) => x.key === 'set:' + k), 'CONTROL: ' + k + ' inside flagged');
  }
  // Round 5: the engine's own name wins over the vendor's, so a real folder behind it is flagged even with the vendor's inside.
  const both = roots.report({ ...sb, AGENT_WORKFORCE_CODEX_HOME: outside, CODEX_HOME: path.join(dir, 'home', 'c') });
  assert.ok(both.flagged.some((x) => x.key === 'set:AGENT_WORKFORCE_CODEX_HOME'), 'AGENT_WORKFORCE_CODEX_HOME was not the one judged');
  // Round 6: the vendor's name is judged too, even behind the engine's: a codex the board starts reads CODEX_HOME itself.
  const vendor = roots.report({ ...sb, AGENT_WORKFORCE_CODEX_HOME: path.join(dir, 'home', 'c'), CODEX_HOME: outside });
  assert.deepEqual(vendor.flagged.filter((x) => x.key.startsWith('set:')).map((x) => x.key), ['set:CODEX_HOME'], 'a real CODEX_HOME behind the engine\'s name passed');
  assert.ok(!roots.report({ ...sb, AGENT_WORKFORCE_CODEX_HOME: path.join(dir, 'home', 'c'), CODEX_HOME: path.join(dir, 'home', 'd') }).flagged.some((x) => x.key.startsWith('set:')), 'CONTROL: two sandbox names flagged');
  const scan = roots.report({ ...sb, AGENT_WORKFORCE_SCAN_ROOTS: [path.join(dir, 'home', 'a'), outside].join(WIN ? ';' : ':') });
  assert.deepEqual(scan.flagged.filter((x) => x.key.startsWith('set:')).map((x) => x.key), ['set:AGENT_WORKFORCE_SCAN_ROOTS#2'], 'each scan root is judged on its own');
});

test('kosmos#9942 (PigeonPete round 4): the shared Mac sign-in and the real board\'s port are named', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  // kosmos#10210: read plainly, the Mac Keychain sign-in is undecided (never flagged from its name), and only on a Mac.
  assert.ok(!roots.report(sb).flagged.some((x) => x.key === 'login'), 'the Keychain sign-in was called shared without a read');
  assert.equal(roots.report(sb).unknown.some((x) => x.key === 'login'), MAC, 'the Mac Keychain sign-in is undecided until it is read');
  assert.ok(!roots.report(sb, 'linux', { uid: 1000 }).flagged.some((x) => x.key === 'login'), 'CONTROL: Linux has no shared Keychain sign-in');
  const noPort = { ...sb }; delete noPort.PORT;
  assert.ok(roots.report(noPort).flagged.some((x) => x.key === 'port'), 'no PORT is the real board\'s 16180');
  assert.ok(roots.report({ ...sb, PORT: '16180' }).flagged.some((x) => x.key === 'port'));
  assert.ok(!roots.report(sb).flagged.some((x) => x.key === 'port'), 'CONTROL: a port of its own flagged');
});

test('kosmos#9942 (PigeonPete round 4): the real tmux on PATH is the real server even beside a stub (engine/runningas.js uses a bare tmux)', { skip: WIN || !REAL_TMUX_HERE ? 'needs a real tmux in a known place' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report({ ...sandboxNoSock(dir), PATH: REAL_PATH }, process.platform, { probeTmux: true, probe: () => ({ verdict: 'no-real-found', why: 'stub lists nothing' }) });
  assert.equal(r.tmux.verdict, 'real', JSON.stringify(r.tmux));
  assert.match(r.tmux.why, /runningas/);
  assert.equal(roots.report(sandboxEnv(dir)).tmux.verdict, 'no-real-found', 'CONTROL: with a socket folder of its own, no sign of the real server is found');
});

test('kosmos#9942 (PigeonPete round 6): a sandbox folder set at, around or inside the real install trusts nothing under it', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const prof = roots.accountProfile();
  const sb = sandboxEnv(dir);
  const real = (extra) => roots.report({ ...sb, ...extra }, 'linux');
  // The launch folder at the real home, with the real Claude and GitHub folders: every one is flagged, and so is the folder.
  const atHome = real({ AGENT_WORKFORCE_LAUNCH: prof, CLAUDE_CONFIG_DIR: path.join(prof, '.claude'), GH_CONFIG_DIR: path.join(prof, '.config', 'gh') });
  for (const k of ['own:AGENT_WORKFORCE_LAUNCH', 'board-claude', 'set:GH_CONFIG_DIR']) assert.ok(atHome.flagged.some((x) => x.key === k), k + ' passed: ' + JSON.stringify(atHome.flagged.map((x) => x.key)));
  assert.equal(found(atHome), 'shared');
  // The data folder at /, around everything.
  assert.ok(real({ AGENT_WORKFORCE_DATA: '/' }).flagged.some((x) => x.key === 'own:AGENT_WORKFORCE_DATA'), 'a sandbox at / passed');
  // tmux's default socket folder /tmp, even as a sandbox folder, is the person's real server.
  const tmp = roots.report({ ...sandboxNoSock(dir), AGENT_WORKFORCE_DATA: '/tmp', TMUX_TMPDIR: '/tmp' });
  assert.notEqual(tmp.tmux && tmp.tmux.verdict, 'no-real-found', 'TMUX_TMPDIR=/tmp read as a socket folder of its own');
  // Inside a product folder (not around the home): only the product-folder check sees it.
  const realData = roots.rootsFor(roots.withoutSandbox(base), 'linux', prof).find((x) => x.key === 'data').value;
  const inData = real({ AGENT_WORKFORCE_LAUNCH: path.join(realData, 'zz-9942-sb') });
  assert.ok(inData.flagged.some((x) => x.key === 'own:AGENT_WORKFORCE_LAUNCH'), 'a sandbox folder inside the real data folder was trusted');
  // CONTROL: the sandbox's own folders are trusted, and a full Linux sandbox has nothing flagged on any host.
  const clean = real({});
  assert.deepEqual(clean.flagged.filter((x) => x.key.startsWith('own:')), [], 'CONTROL: a sandbox under a temp folder was distrusted');
  const keep = roots.report({ ...sb, AGENT_WORKFORCE_LAUNCH: path.join(prof, 'zz-9942-sandbox-launch') }, 'linux');
  assert.ok(!keep.flagged.some((x) => x.key === 'own:AGENT_WORKFORCE_LAUNCH'), 'CONTROL: a new folder inside the home (not a product folder) was distrusted');
});

/* This host's own paths, so it runs everywhere: on Windows it is the profile and temp handling only that host reaches. */
test('kosmos#9942 (PigeonPete round 6): the profile check on its own: the home, and around it, are never own', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const prof = roots.accountProfile();
  // The profile check on its own, as when no product folder could be resolved: the home, and around it, are never own.
  const none = { profile: prof, real: [] };
  assert.equal(roots.trustedOwn(prof, none, process.platform), false, 'the home itself was trusted');
  assert.equal(roots.trustedOwn(path.dirname(prof), none, process.platform), false, 'a folder around the home was trusted');
  assert.equal(roots.trustedOwn(dir, none, process.platform), true, 'CONTROL: a temp folder was distrusted');
});

test('kosmos#9942: a full Linux sandbox has nothing to fix but the account it shares; another account finds nothing (never a pass)', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const r = roots.report(sandboxEnv(dir), 'linux');
  assert.equal(found(r), 'nothing found', JSON.stringify({ flagged: r.flagged, unknown: r.unknown }));
  const out = []; roots.print({ ...r, flagged: [] }, (l) => out.push(l));
  assert.match(out[out.length - 1], /^NO SHARED FOLDER FOUND in \d+ checks\. This is not proof of isolation/, 'kosmos#10018: the line a sandbox under another account prints');
  assert.equal(roots.exitCodeOf({ ...r, flagged: [], unknown: [] }), 2, 'kosmos#10018: nothing found is exit 2, never 0');
});

test('kosmos#9942 (PigeonPete round 7): the real board\'s port is per account, and a PORT the agents cannot use points them at 16180', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const port = (p, uid) => roots.report({ ...sb, PORT: p }, 'linux', { uid }).flagged.some((x) => x.key === 'port');
  assert.ok(port('17181', 1000), 'uid 1000\'s real board (16181 + 1000 % 3999) passed');
  assert.ok(port('16180', 1000), 'uid 501\'s board on 16180 passed');
  assert.ok(port('0', 1000), 'PORT=0 (the agents call 16180) passed');
  assert.ok(port('abc', 501), 'a word for PORT passed');
  assert.ok(port('17181', 501), 'kosmos#10018: uid 1000\'s board (another account\'s, the case a sandbox under another account is for) passed from uid 501');
  assert.ok(port('20179', 501) && !port('20180', 501), 'the range install/kosmos hands out ends at 20179 (CONTROL: 20180 flagged)');
  assert.ok(!port('29999', 1000), 'CONTROL: a port of its own flagged');
});

test('kosmos#9942 (PigeonPete round 7): the sandbox\'s own home is its own', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = { ...sandboxEnv(dir), HOME: path.join(dir, 'h2') }; delete sb.AGENT_WORKFORCE_RUNNERS_DIR;   // HOME apart from every sandbox variable
  const r = roots.report(sb, 'linux');
  const runners = r.rows.find((x) => x.key === 'runners');
  assert.ok(runners && runners.value.startsWith(sb.HOME), 'premise: the runners folder is under the sandbox home: ' + JSON.stringify(runners));
  assert.ok(!r.flagged.some((x) => x.key === 'runners'), 'the runners folder under the sandbox\'s own home was flagged');
});

test('kosmos#9942 (PigeonPete round 7): a drive root is around everything on it', () => {
  assert.equal(roots.relation('C:\\', 'C:\\Users\\a', 'win32'), 'around', 'a drive root was not around the profile');
  assert.equal(roots.trustedOwn('C:\\', { profile: 'C:\\Users\\a', real: [] }, 'win32'), false, 'a sandbox at a drive root was trusted');
  assert.equal(roots.trustedOwn('D:\\sb', { profile: 'C:\\Users\\a', real: [] }, 'win32'), true, 'CONTROL: another drive distrusted');
});

test('kosmos#9942 (PigeonPete round 8): a sandbox folder in the account\'s config or data trees trusts nothing under it', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const prof = roots.accountProfile();
  const sb = sandboxEnv(dir);
  const lin = (extra) => roots.report({ ...sb, ...extra }, 'linux', { uid: 1000 });
  const a = lin({ AGENT_WORKFORCE_DATA: path.join(prof, '.local', 'share'), AGENT_WORKFORCE_RUNNERS_DIR: path.join(prof, '.local', 'share', 'kosmos', 'runners') });
  assert.notEqual(found(a), 'nothing found', 'the real runners folder under a sandbox at ~/.local/share went unflagged');
  assert.ok(a.flagged.some((x) => x.key === 'own:AGENT_WORKFORCE_DATA'), JSON.stringify(a.flagged.map((x) => x.key)));
  const b = lin({ AGENT_WORKFORCE_DATA: path.join(prof, '.local'), XDG_DATA_HOME: path.join(prof, '.local', 'share') });
  assert.ok(b.flagged.some((x) => x.key === 'set:XDG_DATA_HOME'), 'the real data home under a sandbox at ~/.local passed');
  assert.equal(found(lin({})), 'nothing found', 'CONTROL: the full sandbox under a temp folder has nothing flagged');
});

test('kosmos#9942 (PigeonPete round 8): a sign-in in the environment, KOSMOS_PORT, and a board the engine refuses', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const lin = (extra) => roots.report({ ...sb, ...extra }, 'linux', { uid: 1000 });
  const tok = lin({ GH_TOKEN: 'zz9942secretvalue' });
  assert.ok(tok.flagged.some((x) => x.key === 'token:GH_TOKEN'), 'an inherited GH_TOKEN passed');
  assert.ok(!JSON.stringify(tok).includes('zz9942secretvalue'), 'the token value was printed');
  for (const k of roots.SIGNIN_VARS) assert.ok(lin({ [k]: 'x' }).flagged.some((x) => x.key === 'token:' + k), k);
  assert.ok(lin({ KOSMOS_PORT: '17181' }).flagged.some((x) => x.key === 'port'), 'KOSMOS_PORT on this account\'s board passed');
  const noKp = { ...sb }; delete noKp.KOSMOS_PORT;
  assert.ok(roots.report(noKp, 'linux', { uid: 1000 }).flagged.some((x) => x.key === 'port'), 'with no KOSMOS_PORT, started through kosmos it listens on this account\'s port');
  assert.ok(!lin({ KOSMOS_PORT: '29999' }).flagged.some((x) => x.key === 'port'), 'CONTROL: a KOSMOS_PORT of its own flagged');
  const half = { ...sb }; delete half.AGENT_WORKFORCE_TMUX_BIN;
  const r = roots.report(half, 'linux', { uid: 1000 });
  assert.equal(Boolean(r.sandboxAudit && r.sandboxAudit.partial), true, 'premise: the engine calls it a half sandbox');
  assert.equal(found(r), 'undecided', 'a board the engine refuses to start went unflagged: ' + JSON.stringify({ f: r.flagged.map((x) => x.key), u: r.unknown.map((x) => x.key) }));
});

test('kosmos#9942 (PigeonPete round 9): the tool run as a person runs it starts no process and writes no file anywhere', { skip: WIN ? 'the same code path; spawning node there is slow' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const pre = path.join(dir, 'log.js'), out = path.join(dir, 'log.txt');
  fs.writeFileSync(pre, `const cp = require('node:child_process'), fs = require('node:fs'), fd = fs.openSync(${JSON.stringify(out)}, 'a'), ap = (_o, t) => fs.writeSync(fd, t);   // opened before any wrapping
for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) { const o = cp[k]; cp[k] = function (...a) { ap(0, 'SPAWN ' + a[0] + '\\n'); return o.apply(this, a); }; }
for (const k of ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'unlinkSync', 'rmSync', 'writeFile', 'mkdir', 'copyFileSync', 'symlinkSync']) { const o = fs[k]; fs[k] = function (...a) { ap(0, 'WRITE ' + k + ' ' + a[0] + '\\n'); return o.apply(this, a); }; }
const oo = fs.openSync; fs.openSync = function (...a) { if (/[wa+]/.test(String(a[1] || ''))) ap(0, 'WRITE openSync ' + a[0] + '\\n'); return oo.apply(this, a); };`);
  fs.writeFileSync(out, '');
  const run = (e) => require('node:child_process').spawnSync(process.execPath, ['-r', pre, path.join(__dirname, 'tools', 'print-roots.js')], { env: e, encoding: 'utf8' });
  const sb = run(sandboxEnv(dir));
  assert.match(sb.stdout, /^Kosmos folders for this environment/, 'the tool did not run: ' + sb.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), '', 'the tool spawned or wrote');
  run(roots.withoutSandbox(base));
  assert.equal(fs.readFileSync(out, 'utf8'), '', 'the product run spawned or wrote');
  // CONTROL: the same logger records a script that does write and spawn.
  const doer = path.join(dir, 'doer.js');
  fs.writeFileSync(doer, `require('node:fs').writeFileSync(${JSON.stringify(path.join(dir, 'x.txt'))}, 'x'); require('node:child_process').spawnSync(${JSON.stringify(process.execPath)}, ['--version']);`);
  require('node:child_process').spawnSync(process.execPath, ['-r', pre, doer], { encoding: 'utf8' });
  const log = fs.readFileSync(out, 'utf8');
  assert.match(log, /WRITE writeFileSync .*x\.txt/, 'CONTROL: the logger missed a write: ' + log);
  assert.match(log, /SPAWN /, 'CONTROL: the logger missed a spawn: ' + log);
});

test('kosmos#9942 (PigeonPete round 10): no KOSMOS_HOME means the kosmos command starts the real install; every sign-in variable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const noKh = { ...sb }; delete noKh.KOSMOS_HOME;
  const r = roots.report(noKh, 'linux', { uid: 1000 });
  assert.ok(r.flagged.some((x) => x.key === 'kosmos-home'), 'no KOSMOS_HOME read as the sandbox\'s own install');
  assert.ok(!roots.report(sb, 'linux', { uid: 1000 }).flagged.some((x) => x.key === 'kosmos-home'), 'CONTROL: a KOSMOS_HOME of its own flagged');
  for (const k of ['ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'XAI_API_KEY']) {
    assert.ok(roots.report({ ...sb, [k]: 'x' }, 'linux', { uid: 1000 }).flagged.some((x) => x.key === 'token:' + k), k + ' passed');
  }
});

test('kosmos#9942: any variable shaped like a key or token is a sign-in; the tests do not inherit the runner\'s folder settings', { skip: skipLinuxReportOnWin }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  for (const k of ['CODEX_API_KEY', 'GOOGLE_API_KEY', 'VERCEL_TOKEN', 'GITLAB_TOKEN', 'AWS_SECRET_ACCESS_KEY']) {
    assert.ok(roots.report({ ...sb, [k]: 'x' }, 'linux', { uid: 1000 }).flagged.some((x) => x.key === 'token:' + k), k + ' passed');
  }
  assert.equal(found(roots.report({ ...sb, TOKENIZER: 'x', KEYBOARD: 'x' }, 'linux', { uid: 1000 })), 'nothing found', 'CONTROL: a name merely containing TOKEN or KEY flagged');
  for (const [names] of roots.SETTING_FOLDERS) for (const k of names) assert.equal(base[k], undefined, 'the test base kept the runner\'s ' + k);
});

test('kosmos#9942: a link under the sandbox\'s home to a real sign-in place, more sign-in names, the kosmos command\'s PATH', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const lin = (e) => roots.report(e, 'linux', { uid: 1000 });
  assert.equal(found(lin(sb)), 'nothing found', 'premise: the sandbox has nothing flagged');
  const realCodex = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realcodex-'));   // stands in for ~/.codex
  fs.mkdirSync(sb.HOME, { recursive: true });
  fs.symlinkSync(realCodex, path.join(sb.HOME, '.codex'));
  const r = lin(sb);
  assert.ok(r.flagged.some((x) => x.key === 'link:' + path.join(sb.HOME, '.codex')), 'a link out to a sign-in folder passed: ' + JSON.stringify(r.flagged));
  fs.unlinkSync(path.join(sb.HOME, '.codex'));
  fs.mkdirSync(path.join(sb.HOME, 'mine'));
  fs.symlinkSync(path.join(sb.HOME, 'mine'), path.join(sb.HOME, '.codex'));
  assert.equal(found(lin(sb)), 'nothing found', 'CONTROL: a link that stays inside the sandbox flagged');
  for (const k of ['SSH_AUTH_SOCK', 'GITHUB_PAT', 'OPENAI_KEY', 'DB_PASSWORD']) assert.ok(lin({ ...sb, [k]: 'x' }).flagged.some((x) => x.key === 'token:' + k), k);
  assert.ok(lin({ ...sb, GIT_CONFIG_GLOBAL: path.join(realCodex, 'gitconfig') }).flagged.some((x) => x.key === 'set:GIT_CONFIG_GLOBAL'), 'a real gitconfig passed');
  assert.equal(found(lin({ ...sb, GIT_CONFIG_GLOBAL: path.join(sb.HOME, '.gitconfig') })), 'nothing found', 'CONTROL: a gitconfig of its own flagged');
  // the kosmos command puts the stub's folder first on PATH: a real tmux beside the stub is what runningas.js runs then.
  const real = roots.REAL_TMUX_PLACES.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  if (real) {
    const stubs = path.join(dir, 'stubs'); fs.mkdirSync(stubs);
    fs.writeFileSync(path.join(stubs, 'faketmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.symlinkSync(real, path.join(stubs, 'tmux'));
    const noSock = { ...sb, AGENT_WORKFORCE_TMUX_BIN: path.join(stubs, 'faketmux'), PATH: '/nowhere' }; delete noSock.TMUX_TMPDIR;
    const says = () => ({ verdict: 'no-real-found', why: 'a probe that lists no sessions' });
    assert.equal(roots.tmuxVerdict(noSock, says).verdict, 'real', 'the real tmux beside the stub passed');
    const alone = path.join(dir, 'alone'); fs.mkdirSync(alone); fs.copyFileSync(path.join(stubs, 'faketmux'), path.join(alone, 'faketmux'));
    assert.equal(roots.tmuxVerdict({ ...noSock, AGENT_WORKFORCE_TMUX_BIN: path.join(alone, 'faketmux') }, says).verdict, 'no-real-found', 'CONTROL: a stub alone in its folder');
  }
});

test('kosmos#9942: a link deep inside a sign-in place, a link to nothing, more sign-in files, a home in the config trees', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const lin = (e) => roots.report(e, 'linux', { uid: 1000 });
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realcred-'));   // stands in for the real login
  fs.writeFileSync(path.join(outside, 'cred.json'), '{}');
  fs.mkdirSync(path.join(sb.HOME, '.claude'), { recursive: true });
  const deep = path.join(sb.HOME, '.claude', '.credentials.json');
  fs.symlinkSync(path.join(outside, 'cred.json'), deep);
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + deep), 'a link to the real credentials inside .claude passed');
  fs.unlinkSync(deep);
  fs.symlinkSync(path.join(outside, 'not-yet.json'), deep);
  const dang = lin(sb);
  assert.ok(dang.unknown.some((x) => x.key === 'link:' + deep) && found(dang) === 'undecided', 'a link to nothing went unflagged');
  fs.unlinkSync(deep);
  fs.writeFileSync(path.join(sb.HOME, 'mine.json'), '{}');
  fs.symlinkSync(path.join(sb.HOME, 'mine.json'), deep);
  assert.equal(found(lin(sb)), 'nothing found', 'CONTROL: a link that stays inside the sandbox flagged');
  const codex = path.join(sb.HOME, 'codexhome'); fs.mkdirSync(codex);
  fs.symlinkSync(path.join(outside, 'cred.json'), path.join(codex, 'auth.json'));
  assert.ok(lin({ ...sb, CODEX_HOME: codex }).flagged.some((x) => x.key === 'link:' + path.join(codex, 'auth.json')), 'a link inside a sandbox CODEX_HOME passed');
  for (const k of ['KUBECONFIG', 'AWS_SHARED_CREDENTIALS_FILE', 'NETRC', 'XDG_RUNTIME_DIR']) {
    assert.ok(lin({ ...sb, [k]: path.join(outside, 'x') }).flagged.some((x) => x.key === 'set:' + k), k + ' outside the sandbox passed');
  }
  for (const k of ['AWS_ACCESS_KEY_ID', 'GIT_SSH_COMMAND', 'AWS_PROFILE']) assert.ok(lin({ ...sb, [k]: 'x' }).flagged.some((x) => x.key === 'token:' + k), k);
  const trees = lin({ ...sb, HOME: path.join(roots.accountProfile(), '.ssh') });
  assert.ok(trees.flagged.some((x) => x.key === 'own:HOME'), 'a HOME inside the account\'s config trees passed: ' + JSON.stringify(trees.flagged.map((x) => x.key)));
});

test('kosmos#9942: Linux names what the account shares; links followed through the sandbox; depth; the bundled tmux; the socket', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const lin = (e) => roots.report(e, 'linux', { uid: 1000 });
  const r0 = roots.report(sb, 'linux', { uid: 1000, accountHasInstall: true });
  assert.deepEqual(r0.flagged.map((x) => x.key), ['account'], 'a Linux sandbox under an account with a real install names the shared account, and only that');
  assert.equal(roots.exitCodeOf(r0), 1);
  assert.equal(roots.exitCodeOf(roots.report(sb, 'linux', { uid: 1000, accountHasInstall: false })), 2, 'CONTROL: an account with nothing of the person\'s finds nothing (exit 2, never 0)');
  { const rm = roots.report(sb, 'darwin'); const mac = rm.flagged.concat(rm.unknown).map((x) => x.key); assert.ok(mac.includes('login') && !mac.includes('account'), 'the Mac has its own row (login), not the Linux one: ' + JSON.stringify(mac)); }
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realcred-'));
  fs.writeFileSync(path.join(outside, 'auth.json'), '{}');
  const hop = path.join(sb.AGENT_WORKFORCE_DATA, 'codex'); fs.mkdirSync(hop, { recursive: true });
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(hop, 'auth.json'));
  fs.mkdirSync(sb.HOME, { recursive: true });
  fs.symlinkSync(hop, path.join(sb.HOME, '.codex'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(fs.realpathSync(hop), 'auth.json')), 'a link out reached through a link inside passed: ' + JSON.stringify(lin(sb).flagged.map((x) => x.key)));
  fs.unlinkSync(path.join(hop, 'auth.json'));
  assert.equal(found(lin(sb)), 'nothing found', 'CONTROL: a link inside to a folder with nothing out flagged');
  let d = path.join(sb.HOME, '.config'); for (let i = 0; i < 9; i++) d = path.join(d, 'n' + i);
  fs.mkdirSync(d, { recursive: true });
  const deepR = lin(sb);
  assert.ok(deepR.unknown.some((x) => x.key === 'link-depth'), 'a folder past the depth limit was silently skipped');
  fs.rmSync(path.join(sb.HOME, '.config', 'n0'), { recursive: true });
  assert.equal(found(lin(sb)), 'nothing found', 'CONTROL: no deep folder, no cannot-tell');
  /* kosmos#10018 items 1 and 2: a runner's package tree, deeper than the limit, is not walked and is named in a note;
     the same depth under any other name still reads cannot tell (the arm above), and a link out beside it still flags. */
  let pk = path.join(sb.HOME, '.local', 'share', 'kosmos', 'runners', 'r1', 'node_modules'); const pkTop = pk;
  for (let i = 0; i < 9; i++) pk = path.join(pk, 'p' + i);
  fs.mkdirSync(pk, { recursive: true });
  const pkR = lin(sb);
  assert.ok(!pkR.unknown.some((x) => x.key === 'link-depth'), 'a deep package tree still read cannot tell: ' + JSON.stringify(pkR.unknown.map((x) => x.key)));
  assert.equal(found(pkR), 'nothing found');
  assert.ok(pkR.notes.some((n) => /^Links: 1 node_modules folder was checked only at the top level/.test(n)), 'the cut-short package tree was not named: ' + JSON.stringify(pkR.notes));
  fs.writeFileSync(path.join(outside, 'auth.json'), '{}');
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(path.dirname(pkTop), 'auth.json'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(path.dirname(pkTop), 'auth.json')), 'CONTROL: a link out beside the package tree passed');
  fs.unlinkSync(path.join(path.dirname(pkTop), 'auth.json'));
  // Review round 1, W1: a link out put straight into a package folder is still judged (its top level is read).
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(pkTop, 'auth.json'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(pkTop, 'auth.json')), 'a link out at the top of a package folder passed');
  fs.unlinkSync(path.join(pkTop, 'auth.json'));
  // Deeper in a package folder is not read: the documented cost, stated in the note.
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(pkTop, 'p0', 'auth.json'));
  assert.equal(found(lin(sb)), 'nothing found', 'the levels below a package folder\'s top were read after all (update the note)');
  fs.unlinkSync(path.join(pkTop, 'p0', 'auth.json'));
  // Review round 2, W1: a scoped package linked out (npm link to a real global install) is judged.
  fs.mkdirSync(path.join(pkTop, '@scope'));
  fs.symlinkSync(outside, path.join(pkTop, '@scope', 'pkg'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(pkTop, '@scope', 'pkg')), 'a scoped package linked out of the sandbox passed');
  fs.rmSync(path.join(pkTop, '@scope'), { recursive: true });
  // Review round 5, W2: a package folder's entries are charged to the folder budget, so a huge one reads cannot tell.
  const huge = path.join(pkTop, '@huge'); fs.mkdirSync(huge);
  for (let i = 0; i <= 20000; i++) fs.writeFileSync(path.join(huge, 'f' + i), '');
  assert.ok(lin(sb).unknown.some((x) => x.key === 'link-walk'), 'a package folder past the folder budget was read without a bound');
  fs.rmSync(huge, { recursive: true });
  // Review round 4, W2: .bin is the folder of links; one linked to a real global install is judged.
  fs.mkdirSync(path.join(pkTop, '.bin'));
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(pkTop, '.bin', 'claude'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(pkTop, '.bin', 'claude')), 'a .bin link out of the sandbox passed');
  fs.rmSync(path.join(pkTop, '.bin'), { recursive: true });
  // Review round 2, W2: a workspace link from a package folder into the sandbox is followed, and a link out there flags.
  const ws = path.join(sb.HOME, 'src', 'kosmos'); fs.mkdirSync(ws, { recursive: true });
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(ws, 'auth.json'));
  fs.symlinkSync(ws, path.join(pkTop, 'kosmos-cli'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(fs.realpathSync(ws), 'auth.json')), 'a link out reached through a workspace link passed: ' + JSON.stringify(lin(sb).flagged.map((x) => x.key)));
  fs.unlinkSync(path.join(pkTop, 'kosmos-cli'));
  // ...while a link into another package folder (the pnpm store shape) is not followed into its depths.
  const store = path.join(pkTop, '.pnpm', 'pkg@1', 'node_modules', 'pkg'); let sd = store; for (let i = 0; i < 9; i++) sd = path.join(sd, 's' + i);
  fs.mkdirSync(sd, { recursive: true });
  fs.symlinkSync(store, path.join(pkTop, 'pkg'));
  assert.ok(!lin(sb).unknown.some((x) => x.key === 'link-depth'), 'a pnpm store link was followed into its depths');
  fs.unlinkSync(path.join(pkTop, 'pkg')); fs.rmSync(path.join(pkTop, '.pnpm'), { recursive: true });
  fs.rmSync(path.join(sb.HOME, 'src'), { recursive: true });
  // Two package folders count as two, and one reached by two starts (.local and .local/share) counts once.
  const pk2 = path.join(sb.HOME, '.config', 'tool', 'node_modules'); fs.mkdirSync(pk2, { recursive: true });
  assert.ok(lin(sb).notes.some((n) => /^Links: 1 node_modules folder /.test(n)), 'round 3: an empty package folder, with nothing left unread, was counted: ' + JSON.stringify(lin(sb).notes));
  // Review round 6, W2: a .bin link that lands on a file leaves nothing unread, so it does not count either.
  fs.writeFileSync(path.join(pk2, 'x.js'), ''); fs.mkdirSync(path.join(pk2, '.bin')); fs.symlinkSync(path.join(pk2, 'x.js'), path.join(pk2, '.bin', 'x'));
  assert.ok(lin(sb).notes.some((n) => /^Links: 1 node_modules folder /.test(n)), 'round 6: a .bin link to a file counted its folder as cut short: ' + JSON.stringify(lin(sb).notes));
  fs.mkdirSync(path.join(pk2, 'dep'));
  assert.ok(lin(sb).notes.some((n) => /^Links: 2 node_modules folders were checked/.test(n)), 'two package folders miscounted: ' + JSON.stringify(lin(sb).notes));
  fs.rmSync(path.join(sb.HOME, '.config', 'tool'), { recursive: true });
  // Review round 1, W2: a folder the person chose is walked whole even when it is named node_modules.
  const chosen = path.join(sb.HOME, 'node_modules'); let cd = chosen; for (let i = 0; i < 9; i++) cd = path.join(cd, 'c' + i);
  fs.mkdirSync(cd, { recursive: true });
  const chR = lin({ ...sb, CODEX_HOME: chosen });
  assert.ok(chR.unknown.some((x) => x.key === 'link-depth'), 'a chosen folder named node_modules was cut short: ' + JSON.stringify(chR.unknown.map((x) => x.key)));
  fs.rmSync(chosen, { recursive: true });
  // Review round 7, W1: a node_modules reached at the depth limit is cut like any folder there (cannot tell).
  let atLimit = path.join(sb.HOME, '.config'); for (let i = 0; i < 7; i++) atLimit = path.join(atLimit, 'L' + i);
  fs.mkdirSync(path.join(atLimit, 'node_modules', 'pkg'), { recursive: true });
  assert.ok(lin(sb).unknown.some((x) => x.key === 'link-depth'), 'a node_modules at the depth limit was read instead of cut');
  fs.rmSync(path.join(sb.HOME, '.config', 'L0'), { recursive: true });
  // Review round 8, BLOCKER (the reviewer's repro): a workspace link in an @scope folder of a node_modules near the
  // limit is followed at depth -1; it must read cannot tell, never a clean nothing found.
  let near = path.join(sb.HOME, '.config'); for (let i = 0; i < 6; i++) near = path.join(near, 'M' + i);
  const nearScope = path.join(near, 'node_modules', '@scope'); fs.mkdirSync(nearScope, { recursive: true });
  const ws3 = path.join(sb.HOME, 'src3', 'ws'); fs.mkdirSync(ws3, { recursive: true });
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(ws3, 'auth.json'));
  fs.symlinkSync(ws3, path.join(nearScope, 'ws'));
  { const r8 = lin(sb); assert.ok(r8.unknown.some((x) => x.key === 'link-depth') || r8.flagged.some((x) => x.key.startsWith('link:')), 'a link out behind a workspace link near the limit read as nothing found: ' + JSON.stringify({ u: r8.unknown.map((x) => x.key), f: r8.flagged.map((x) => x.key) })); }
  fs.rmSync(path.join(sb.HOME, '.config', 'M0'), { recursive: true }); fs.rmSync(path.join(sb.HOME, 'src3'), { recursive: true });
  // Review round 3, W1: a sandbox that itself sits under a node_modules path still follows a workspace link.
  const under = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'roots-10018-')), 'node_modules', '.cache', 'sb');
  const sb2 = sandboxEnv(under);
  const pk3 = path.join(sb2.HOME, '.local', 'share', 'kosmos', 'runners', 'r1', 'node_modules'); fs.mkdirSync(pk3, { recursive: true });
  const ws2 = path.join(sb2.HOME, 'pkgs', 'ws'); fs.mkdirSync(ws2, { recursive: true });
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(ws2, 'auth.json'));
  fs.symlinkSync(ws2, path.join(pk3, 'ws'));
  assert.ok(lin(sb2).flagged.some((x) => x.key === 'link:' + path.join(fs.realpathSync(ws2), 'auth.json')), 'a sandbox under a node_modules path lost its workspace links: ' + JSON.stringify(lin(sb2).flagged.map((x) => x.key)));
  fs.renameSync(pkTop, path.join(path.dirname(pkTop), 'vendor'));
  assert.ok(lin(sb).unknown.some((x) => x.key === 'link-depth'), 'CONTROL: the same tree under another name was not judged too deep');
  fs.rmSync(path.join(sb.HOME, '.local', 'share', 'kosmos'), { recursive: true });
  const real = roots.REAL_TMUX_PLACES.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  if (real) {
    const stubs = path.join(dir, 'stubs2'); fs.mkdirSync(stubs);
    fs.writeFileSync(path.join(stubs, 'faketmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const kh = path.join(sb.HOME, 'kh'); fs.mkdirSync(path.join(kh, 'tmux', 'bin'), { recursive: true });
    fs.symlinkSync(real, path.join(kh, 'tmux', 'bin', 'tmux'));
    const e = { ...sb, KOSMOS_HOME: kh, AGENT_WORKFORCE_TMUX_BIN: path.join(stubs, 'faketmux'), PATH: '/nowhere' }; delete e.TMUX_TMPDIR;
    const says = () => ({ verdict: 'no-real-found', why: 'a probe that lists no sessions' });
    assert.equal(roots.tmuxVerdict(e, says).verdict, 'real', 'the bundled real tmux the kosmos command puts on PATH passed');
    assert.equal(roots.tmuxVerdict({ ...e, KOSMOS_HOME: path.join(sb.HOME, 'nokh') }, says).verdict, 'no-real-found', 'CONTROL: no bundled tmux');
  }
  const sock = path.join(sb.TMUX_TMPDIR, 'tmux-1000'); fs.mkdirSync(sock, { recursive: true });
  fs.symlinkSync(path.join(outside, 'auth.json'), path.join(sock, 'default'));
  assert.ok(lin(sb).flagged.some((x) => x.key === 'link:' + path.join(sock, 'default')), 'a link to a socket outside, in its own socket folder, passed');
  for (const k of ['AWS_BEARER_TOKEN_BEDROCK', 'ANTHROPIC_CUSTOM_HEADERS']) assert.ok(lin({ ...sb, [k]: 'x' }).flagged.some((x) => x.key === 'token:' + k), k);
});

test('kosmos#10018: on Windows a folder inside the account temp folder (AppData\\Local\\Temp) is the sandbox own; the rest of AppData is not', () => {
  // The Windows CI runner's os.tmpdir() is under AppData, so every sandbox the other arms make sat in an "account tree".
  const p = 'C:\\Users\\tester';
  const anchors = { profile: p, real: [p + '\\AppData\\Local\\Kosmos'], trees: [p + '\\AppData', p + '\\.ssh'], temp: p + '\\AppData\\Local\\Temp' };
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp\\kpr-sb\\data', anchors, 'win32'), true, 'a sandbox under the temp folder was not trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp', anchors, 'win32'), false, 'the temp folder itself was trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Roaming\\kpr-sb', anchors, 'win32'), false, 'the rest of AppData was trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\TempX\\sb', anchors, 'win32'), false, 'a sibling named like Temp was trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local', anchors, 'win32'), false, 'a folder around the temp folder was trusted');
  // The product's own temp folders (kosmos-*) are never the sandbox's, at the folder or inside it, in any case.
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp\\kosmos-agent-browser', anchors, 'win32'), false, 'the agent browser output folder was trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp\\Kosmos-Report-Throttle\\x', anchors, 'win32'), false, 'a folder inside the report throttle folder was trusted');
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp\\roots-kosmos-sb', anchors, 'win32'), true, 'CONTROL: a sandbox merely containing kosmos- in its name was refused');
  // A product folder under temp is still the product's: the real anchors are checked first.
  const inTempReal = Object.assign({}, anchors, { real: [p + '\\AppData\\Local\\Temp\\Kosmos'] });
  assert.equal(roots.trustedOwn(p + '\\AppData\\Local\\Temp\\Kosmos\\data', inTempReal, 'win32'), false, 'a real folder under temp was trusted');
  // Mac and Linux have no temp exception: their temp is outside the trees.
  const posix = { profile: '/home/t', real: [], trees: ['/home/t/.config', '/home/t/Library'], temp: null };
  assert.equal(roots.trustedOwn('/tmp/kpr-sb', posix, 'linux'), true);
  assert.equal(roots.trustedOwn('/home/t/.config/sb', posix, 'linux'), false);
});

test('kosmos#10018 review: on Windows a junction in the sandbox home (under the account temp folder) to a real sign-in folder is flagged', { skip: !WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const win = (e) => roots.report(e, 'win32');
  assert.equal(found(win(sb)), 'nothing found', 'premise: the sandbox under the temp folder has nothing flagged');
  const realSsh = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realssh-'));   // stands in for the real ~\.ssh
  fs.mkdirSync(sb.USERPROFILE, { recursive: true });
  fs.symlinkSync(realSsh, path.join(sb.USERPROFILE, '.ssh'), 'junction');   // a junction needs no admin rights
  const r = win(sb);
  assert.ok(r.flagged.some((x) => x.key === 'link:' + path.join(sb.USERPROFILE, '.ssh')), 'a junction out to a sign-in folder passed: ' + JSON.stringify(r.flagged));
  assert.equal(roots.exitCodeOf(r), 1, 'the junction out was not found');
  fs.rmdirSync(path.join(sb.USERPROFILE, '.ssh'));
  fs.mkdirSync(path.join(sb.USERPROFILE, 'mine'));
  fs.symlinkSync(path.join(sb.USERPROFILE, 'mine'), path.join(sb.USERPROFILE, '.ssh'), 'junction');
  assert.equal(found(win(sb)), 'nothing found', 'CONTROL: a junction that stays inside the sandbox flagged');
});

test('kosmos#10018 (Homer): every folder the real board keeps in the temp folder is refused, by name, on Windows, Mac and Linux', () => {
  const FIXED = ['kosmos-report-throttle', 'kosmos-agent-browser', 'kosmos-agy-throttle', 'kosmos-grok', 'kosmos-orgchart-read'];
  const PER_RUN = ['kosmos-agy-check-ab12', 'kosmos-agy-install-ab12', 'kosmos-agy-usage-ab12', 'kosmos-setup-ab12', 'kosmos-muse-install-ab12',
    'kosmos-pdfcount-ab12', 'kosmos-pdfpage-ab12', 'kosmos-preview-work-ab12', 'kosmos-orgchart-codex-ab12'];
  const p = 'C:\\Users\\tester'; const wt = p + '\\AppData\\Local\\Temp';
  const win = { profile: p, real: [], trees: [p + '\\AppData'], temp: wt, temps: [wt] };
  const posix = { profile: '/home/t', real: [], trees: ['/home/t/.config'], temp: null, temps: ['/tmp', '/var/folders/zz/T'] };
  for (const n of [...FIXED, ...PER_RUN]) {
    assert.equal(roots.trustedOwn(wt + '\\' + n, win, 'win32'), false, 'Windows: ' + n + ' was trusted');
    assert.equal(roots.trustedOwn(wt + '\\' + n + '\\sb', win, 'win32'), false, 'Windows: inside ' + n + ' was trusted');
    assert.equal(roots.trustedOwn(wt + '\\' + n.toUpperCase(), win, 'win32'), false, 'Windows: ' + n + ' in capitals was trusted');
    for (const t of posix.temps) {
      assert.equal(roots.trustedOwn(t + '/' + n, posix, 'linux'), false, t + ': ' + n + ' was trusted');
      assert.equal(roots.trustedOwn(t + '/' + n + '/sb', posix, 'linux'), false, t + ': inside ' + n + ' was trusted');
    }
  }
  // The temp folder itself, and around it, are refused everywhere.
  assert.equal(roots.trustedOwn(wt, win, 'win32'), false, 'the Windows temp folder was trusted');
  assert.equal(roots.trustedOwn('/tmp', posix, 'linux'), false, '/tmp was trusted');
  assert.equal(roots.trustedOwn('/var/folders/zz', posix, 'linux'), false, 'a folder around the temp folder was trusted');
  // CONTROLS: a sandbox of its own under temp passes, even with kosmos in its name further in.
  assert.equal(roots.trustedOwn(wt + '\\roots-9942-ab\\kosmos-data', win, 'win32'), true, 'CONTROL: Windows sandbox refused');
  assert.equal(roots.trustedOwn('/tmp/roots-9942-ab/kosmos-data', posix, 'linux'), true, 'CONTROL: Linux sandbox refused');
  assert.equal(roots.trustedOwn('/tmp/notkosmos-x', posix, 'linux'), true, 'CONTROL: a name merely containing kosmos refused');
});

test('kosmos#10018 review: the temp folders come from the platform (the Windows account temp folder; os.tmpdir() and /tmp elsewhere)', () => {
  const w = roots.realAnchors({ ...base }, 'win32');
  assert.equal(w.temp, path.win32.join(w.profile, 'AppData', 'Local', 'Temp'), 'the Windows temp folder moved');
  assert.ok(w.temps.some((t) => roots.samePath(t, w.temp, 'win32')), 'the Windows temp folder is not a temp folder: ' + JSON.stringify(w.temps));
  for (const plat of WIN ? [] : ['linux', 'darwin']) {   // os.tmpdir() counts only on a host of the same family
    const a = roots.realAnchors({ ...base }, plat);
    assert.equal(a.temp, null, plat + ' has a temp exception');
    assert.ok(a.temps.includes('/tmp') && a.temps.includes(os.tmpdir()), plat + ' temps: ' + JSON.stringify(a.temps));
  }
});

test('kosmos#10018 review 3: the Mac account temp folder whatever TMPDIR says, and the tmux socket folders, are refused', () => {
  const posix = { profile: '/Users/t', real: [], trees: [], temp: null, temps: ['/somewhere/else'] };   // a caller TMPDIR elsewhere
  for (const t of ['/var/folders/ab/cd1234/T', '/private/var/folders/ab/cd1234/T']) {
    for (const n of ['kosmos-grok', 'kosmos-report-throttle/x', 'tmux-501', 'TMUX-501/default']) {
      assert.equal(roots.trustedOwn(t + '/' + n, posix, 'darwin'), false, t + '/' + n + ' was trusted');
    }
    assert.equal(roots.trustedOwn(t, posix, 'darwin'), false, t + ' itself was trusted');
    assert.equal(roots.trustedOwn(t + '/roots-9942-ab/data', posix, 'darwin'), true, 'CONTROL: a sandbox under ' + t + ' refused');
  }
  for (const a of ['/var/folders', '/var/folders/ab', '/private/var/folders/ab/cd1234']) assert.equal(roots.trustedOwn(a, posix, 'darwin'), false, a + ' (around a temp folder) was trusted');
  for (const t of ['/tmp', '/private/tmp', '/var/tmp']) {
    assert.equal(roots.trustedOwn(t + '/tmux-1000', posix, 'linux'), false, t + '/tmux-1000 was trusted');
    assert.equal(roots.trustedOwn(t + '/roots-9942-x', posix, 'linux'), true, 'CONTROL: a sandbox under ' + t + ' refused');
  }
  assert.equal(roots.trustedOwn('/tmp/mytmux-x', posix, 'linux'), true, 'CONTROL: a name merely containing tmux refused');
});

test('kosmos#10018 review 3: on Windows a junction in the sandbox home\'s AppData (gh\'s sign-in) to a real folder is flagged', { skip: !WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const realGh = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realgh-'));
  const roam = path.join(sb.USERPROFILE, 'AppData', 'Roaming'); fs.mkdirSync(roam, { recursive: true });
  fs.symlinkSync(realGh, path.join(roam, 'GitHub CLI'), 'junction');
  const r = roots.report(sb, 'win32');
  assert.ok(r.flagged.some((x) => x.key === 'link:' + path.join(roam, 'GitHub CLI')), 'a junction out from AppData passed: ' + JSON.stringify(r.flagged));
});

test('kosmos#10018 review 4: the Mac temp folder in any spelling, the caller temp folders, a Windows sandbox judged off Windows, Credential Manager', () => {
  const posix = { profile: '/Users/t', real: [], trees: [], temp: null, temps: ['/somewhere/else'] };
  for (const s of ['/var/folders/ab/cd1234/t/kosmos-grok', '/var//folders/ab/cd1234/T/kosmos-grok', '/var/./folders/ab/cd1234/T/kosmos-grok', '/VAR/folders/ab'])
    assert.equal(roots.trustedOwn(s, posix, 'darwin'), false, s + ' was trusted');
  if (MAC) {   // a link into the account temp folder is read where it lands (only on a Mac host, which can resolve it)
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-')));
    const t = dir.match(/^(\/private)?\/var\/folders\/[^/]+\/[^/]+\/T/);
    if (t) {
      const lnk = path.join(dir, 'lnk');
      fs.symlinkSync(t[0], lnk);
      try {
        assert.equal(roots.trustedOwn(path.join(lnk, 'kosmos-grok'), posix, 'darwin'), false, 'a link into the temp folder was trusted');
      } finally { fs.unlinkSync(lnk); }
    }
  }
  // Caller temp folders: a company TEMP on Windows counts; a TMPDIR inside the sandbox does not make the sandbox a temp folder.
  const w = roots.realAnchors({ ...base, TEMP: 'D:\\Temp', AGENT_WORKFORCE_DATA: 'D:\\sb\\data' }, 'win32');
  assert.ok(w.temps.includes('D:\\Temp'), 'a company TEMP was left out: ' + JSON.stringify(w.temps));
  assert.equal(roots.trustedOwn('D:\\Temp\\kosmos-agent-browser\\x', w, 'win32'), false, 'a kosmos folder in the company TEMP was trusted');
  const l = roots.realAnchors({ ...base, TMPDIR: '/home/t/sbx/tmp', AGENT_WORKFORCE_HOME: '/home/t/sbx' }, 'linux');
  assert.ok(!l.temps.includes('/home/t/sbx/tmp'), 'a TMPDIR inside the sandbox counted as a temp folder');
  assert.ok(l.temps.includes('/tmp'), 'the fixed /tmp was dropped');
  const l2 = roots.realAnchors({ ...base, TMPDIR: '/srv/tmp' }, 'linux');
  assert.ok(l2.temps.includes('/srv/tmp'), 'CONTROL: a TMPDIR outside the sandbox was left out');
  // A Windows sandbox judged from another host is cannot tell, never quiet; Credential Manager is the account's.
  if (!WIN) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
    const r = roots.report(sandboxEnv(dir), 'win32', { accountHasInstall: true });
    assert.ok(r.unknown.some((x) => x.key === 'link-host'), 'judged off Windows, the links were not marked cannot tell');
    assert.ok(r.flagged.some((x) => x.key === 'credman'), 'Credential Manager was not named');
    assert.equal(roots.exitCodeOf(r), 1);
    assert.ok(!roots.report(sandboxEnv(dir), 'win32', { accountHasInstall: false }).flagged.some((x) => x.key === 'credman'), 'CONTROL: credman flagged with no install on the account');
    assert.ok(!roots.report(sandboxEnv(dir), 'linux', { uid: 1000 }).unknown.some((x) => x.key === 'link-host'), 'CONTROL: link-host on the host platform');
  }
});

test('kosmos#10018 review 4: on Windows a junction in the sandbox AppData that stays inside the sandbox is not flagged (control)', { skip: !WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const roam = path.join(sb.USERPROFILE, 'AppData', 'Roaming'); fs.mkdirSync(path.join(sb.USERPROFILE, 'mine'), { recursive: true }); fs.mkdirSync(roam, { recursive: true });
  fs.symlinkSync(path.join(sb.USERPROFILE, 'mine'), path.join(roam, 'GitHub CLI'), 'junction');
  assert.ok(!roots.report(sb, 'win32').flagged.some((x) => String(x.key).startsWith('link:')), 'a junction that stays inside was flagged');
});

test('kosmos#10018 review 5: a link named anything into a kosmos-* or tmux-* folder in /tmp is judged where it lands', { skip: WIN }, () => {
  const anchors = roots.realAnchors({ ...base }, process.platform);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const into = (target) => { const l = path.join(dir, 'l' + Math.random().toString(16).slice(2)); fs.symlinkSync(target, l); return l; };
  assert.equal(roots.trustedOwn(into('/tmp/kosmos-agent-browser'), anchors, process.platform), false, 'a link into /tmp/kosmos-agent-browser was trusted');
  assert.equal(roots.trustedOwn(path.join(into('/tmp/kosmos-agent-browser'), 'x'), anchors, process.platform), false, 'inside a link into it was trusted');
  assert.equal(roots.trustedOwn(into('/tmp/tmux-' + (process.getuid ? process.getuid() : 0)), anchors, process.platform), false, 'a link into the tmux socket folder was trusted');
  const own = fs.mkdtempSync('/tmp/roots-9942-own-');
  assert.equal(roots.trustedOwn(into(own), anchors, process.platform), true, 'CONTROL: a link into a sandbox folder of its own under /tmp was refused');
});

test('kosmos#10018 review 6: a link to a folder not made yet is judged where it lands, everywhere; a chain past 40 links is never own', { skip: WIN }, () => {
  const anchors = roots.realAnchors({ ...base }, process.platform);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-')));
  const at = (name, target) => { const l = path.join(dir, name); fs.symlinkSync(target, l); return l; };
  if (MAC) {
    const t = dir.match(/^(\/private)?\/var\/folders\/[^/]+\/[^/]+\/T/);
    if (t) assert.equal(roots.trustedOwn(at('macT', path.join(t[0], 'kosmos-grok-not-made-' + process.pid)), { ...anchors, temps: ['/somewhere/else'] }, 'darwin'), false, 'a link to a Mac temp kosmos folder not made yet was trusted');
  }
  const cfg = path.join(roots.accountProfile(), '.config', 'roots-9942-not-made-' + process.pid);   // the passwd home, as the tool reads it
  assert.equal(roots.trustedOwn(at('cfg', cfg), anchors, process.platform), false, 'a link to a folder not made yet in ~/.config was trusted');
  // 41 links in a chain, the last to a folder of its own: past the limit it is refused, under the limit it is own.
  const own = path.join(dir, 'own'); fs.mkdirSync(own);
  let prev = own; for (let i = 0; i < 41; i++) prev = at('c' + i, prev);
  assert.equal(roots.trustedOwn(path.join(prev, 'not-made'), anchors, process.platform), false, 'a chain of 41 links was trusted');
  assert.equal(roots.trustedOwn(path.join(at('short', own), 'not-made'), anchors, process.platform), true, 'CONTROL: one link into its own folder refused');
});

test('kosmos#10018 review 6: a sandbox whose board writes in the account temp folder shares the real board\'s live folders there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  for (const plat of WIN ? ['win32'] : ['linux', 'darwin', 'win32']) {   // POSIX rules cannot read a Windows host's paths
    const v = plat === 'win32' ? ['TEMP', 'TMP'] : ['TMPDIR'];
    const sb = sandboxEnv(dir);
    const judge = (e) => roots.report(e, plat, { uid: 1000, accountHasInstall: false }).flagged.some((x) => String(x.key).startsWith('tmpdir'));
    assert.equal(judge(sb), false, plat + ' CONTROL: a temp folder inside the sandbox flagged');
    const none = { ...sb }; for (const k of v) delete none[k];
    assert.equal(judge(none), true, plat + ': no temp folder set (the account default) passed');
    const shared = { ...sb }; for (const k of v) shared[k] = plat === 'win32' ? 'C:\\Users\\t\\AppData\\Local\\Temp' : '/tmp';
    assert.equal(judge(shared), true, plat + ': the account temp folder passed');
  }
});

test('kosmos#10018 review 7: TEMP and TMP each judged on Windows, APPDATA judged, and a link resolved from where its parent really is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  if (!WIN) {   // Windows rules over this host's paths are judged by key only
    const sb = sandboxEnv(dir);
    const keys = (e) => roots.report(e, 'win32', { accountHasInstall: false }).flagged.map((x) => x.key);
    assert.ok(!keys(sb).includes('tmpdir:TMP') && !keys(sb).includes('appdata'), 'CONTROL: a sandbox with its own TEMP, TMP and APPDATA flagged: ' + JSON.stringify(keys(sb)));
    assert.ok(keys({ ...sb, TMP: 'C:\\Users\\t\\AppData\\Local\\Temp' }).includes('tmpdir:TMP'), 'TMP at the account temp folder passed while TEMP was the sandbox\'s');
    const noApp = { ...sb }; delete noApp.APPDATA;
    assert.ok(keys(noApp).includes('appdata'), 'an APPDATA left at the account default passed');
    assert.ok(!roots.report(sb, 'linux', { uid: 1000, accountHasInstall: false }).flagged.some((x) => x.key === 'appdata'), 'CONTROL: appdata judged off Windows');
    assert.ok(roots.report({ ...sb, TMP: '/tmp' }, 'linux', { uid: 1000, accountHasInstall: false }).flagged.some((x) => x.key === 'tmpdir:TMP'), 'a TMP outside the sandbox passed on Linux');
  }
  if (!WIN) {
    // S/A is a link to a deep folder; S/A/L is a link to ../../outside/new, not made yet. The OS resolves .. from A's
    // real place, which lands outside the sandbox; read from S it would land inside.
    const anchors = roots.realAnchors({ ...base }, process.platform);
    const real = fs.realpathSync(dir);
    const deep = path.join(real, 'far', 'deep', 'dir'); fs.mkdirSync(deep, { recursive: true });
    const out = path.join(real, 'far', 'outside'); fs.mkdirSync(out);
    const S = path.join(real, 'S'); fs.mkdirSync(S);
    fs.symlinkSync(deep, path.join(S, 'A'));
    fs.symlinkSync(path.join('..', '..', 'outside', 'new'), path.join(deep, 'L'));
    const lands = path.join(S, 'A', 'L');
    // stand-in for the real install: the folder the link really reaches is a product folder
    const withReal = { ...anchors, real: [...anchors.real, out] };
    assert.equal(roots.trustedOwn(lands, withReal, process.platform), false, 'a link resolved from its lexical parent reached a real folder and was trusted');
    assert.equal(roots.trustedOwn(lands, anchors, process.platform), true, 'CONTROL: with nothing real there it was refused');
  }
});

test('kosmos#10018 review 8: a link whose target runs through another link and then .. lands where the disk takes it', { skip: WIN }, () => {
  const anchors = roots.realAnchors({ ...base }, process.platform);
  const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-')));
  const realData = path.join(real, 'realdata', 'deep'); fs.mkdirSync(realData, { recursive: true });   // stands in for the real install's data
  const sb = path.join(real, 'sb'); fs.mkdirSync(sb);
  fs.symlinkSync(realData, path.join(sb, 'B'));
  fs.symlinkSync('B/../newsub', path.join(sb, 'L'));   // the disk: realdata/newsub; by text: sb/newsub
  const withReal = { ...anchors, real: [...anchors.real, path.join(real, 'realdata')] };
  assert.equal(roots.trustedOwn(path.join(sb, 'L', 'x'), withReal, process.platform), false, 'a link through B/.. into the real data was trusted');
  assert.equal(roots.trustedOwn(path.join(sb, 'L', 'x'), anchors, process.platform), true, 'CONTROL: with nothing real there it was refused');
  fs.unlinkSync(path.join(sb, 'L')); fs.symlinkSync('../sb/own/newsub', path.join(sb, 'L')); fs.mkdirSync(path.join(sb, 'own'));
  assert.equal(roots.trustedOwn(path.join(sb, 'L', 'x'), withReal, process.platform), true, 'CONTROL: a relative link that stays in the sandbox was refused');
});

test('kosmos#10018 review 8: a sandbox variable AT the caller temp folder (pam_tmpdir) is refused; strictly inside it is a tester\'s', () => {
  const a = roots.realAnchors({ ...base, TMPDIR: '/tmp/user/1000', AGENT_WORKFORCE_DATA: '/tmp/user/1000' }, 'linux');
  assert.ok(a.temps.includes('/tmp/user/1000'), 'the caller temp folder was dropped when a sandbox variable sat at it');
  assert.equal(roots.trustedOwn('/tmp/user/1000', a, 'linux'), false, 'a sandbox folder at the pam_tmpdir folder was trusted');
  const b = roots.realAnchors({ ...base, TMPDIR: '/home/t/sbx/tmp', AGENT_WORKFORCE_HOME: '/home/t/sbx' }, 'linux');
  assert.ok(!b.temps.includes('/home/t/sbx/tmp'), 'CONTROL: a TMPDIR strictly inside the sandbox counted');
});

test('kosmos#10018 review 9: a KUBECONFIG list, names in any case, more key shapes, and a dangling link on a judged folder', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const lin = (extra) => roots.report({ ...sb, ...extra }, 'linux', { uid: 1000, accountHasInstall: false });
  const keys = (extra) => lin(extra).flagged.map((x) => x.key);
  const own = path.join(sb.HOME, 'kube');
  assert.ok(keys({ KUBECONFIG: own + ':/home/u/.kube/config' }).includes('set:KUBECONFIG#2'), 'the real second KUBECONFIG file passed');
  assert.ok(!keys({ KUBECONFIG: own + ':' + path.join(sb.HOME, 'k2') }).some((k) => k.startsWith('set:KUBECONFIG')), 'CONTROL: two files of its own flagged');
  assert.ok(keys({ npm_config_userconfig: '/home/u/.npmrc' }).includes('set:npm_config_userconfig'), 'npm_config_userconfig in lowercase passed');
  for (const k of ['github_token', 'OPENAI_APIKEY', 'DOCKER_AUTH_CONFIG', 'npm_config_//registry.npmjs.org/:_authToken']) assert.ok(keys({ [k]: 'x' }).includes('token:' + k), k + ' passed');
  assert.ok(!keys({ GITHUB_TOKENISH_NOTE: 'x' }).some((k) => k.startsWith('token:')), 'CONTROL: a name that only contains TOKEN flagged');
  // a TMPDIR whose path runs through a link to a real folder not made yet is not the sandbox's
  fs.mkdirSync(sb.HOME, { recursive: true });
  const realNotMade = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-real-'))), 'not-made');
  fs.symlinkSync(realNotMade, path.join(sb.HOME, 'lnk'));
  const host = (extra) => roots.report({ ...sb, ...extra }, process.platform, { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);   // links are read on the host only
  assert.ok(host({ TMPDIR: path.join(sb.HOME, 'lnk', 'tmp') }).includes('tmpdir:TMPDIR'), 'a TMPDIR through a dangling link out of the sandbox passed');
  fs.mkdirSync(path.join(sb.HOME, 'mine'));
  fs.unlinkSync(path.join(sb.HOME, 'lnk')); fs.symlinkSync(path.join(sb.HOME, 'mine', 'not-made'), path.join(sb.HOME, 'lnk'));
  assert.ok(!host({ TMPDIR: path.join(sb.HOME, 'lnk', 'tmp') }).includes('tmpdir:TMPDIR'), 'CONTROL: a dangling link that stays in the sandbox flagged');
});

test('kosmos#10018 review 10: the session bus, and the sign-in places a clean account still has (.gnupg)', { skip: WIN }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const keys = (extra) => roots.report({ ...sb, ...extra }, 'linux', { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
  assert.ok(keys({ DBUS_SESSION_BUS_ADDRESS: 'unix:abstract=/tmp/dbus-AbCd,guid=1' }).includes('dbus'), 'an abstract session bus passed');
  assert.ok(keys({ DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus' }).includes('dbus'), 'the person\'s bus passed');
  assert.ok(!keys({ DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + path.join(sb.HOME, 'bus') }).includes('dbus'), 'CONTROL: a bus of its own flagged');
  assert.ok(!keys({}).includes('dbus'), 'CONTROL: no bus flagged');
  const realGpg = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realgpg-'));
  fs.mkdirSync(sb.HOME, { recursive: true });
  fs.symlinkSync(realGpg, path.join(sb.HOME, '.gnupg'));
  const host = roots.report(sb, process.platform, { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);   // links are read on the host only
  assert.ok(host.includes('link:' + path.join(sb.HOME, '.gnupg')), 'a link from the sandbox home to the real .gnupg passed: ' + JSON.stringify(host));
});

test('kosmos#10018 item 4: a link from each added sign-in place, and from ~/.local/state, to a real folder is flagged', { skip: WIN }, () => {
  const added = ['.gem', '.cloudflared', '.wrangler', '.vercel', '.terraform.d', '.cache/huggingface', '.local/state'];
  for (const rel of [...added, '.not-a-sign-in-place']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
    const sb = sandboxEnv(dir);
    const real = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-real-'));
    const at = path.join(sb.HOME, rel);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(real, at);
    const host = roots.report(sb, process.platform, { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
    if (rel === '.not-a-sign-in-place') assert.ok(!host.includes('link:' + at), 'CONTROL: a folder outside the list was walked, so the list decides nothing: ' + JSON.stringify(host));
    else assert.ok(host.includes('link:' + at), `a link from the sandbox's ${rel} to a real folder passed: ` + JSON.stringify(host));
  }
  // Review 2 (measured): the whole ~/.cache linked to the real one, the common way the Hugging Face token is shared.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb = sandboxEnv(dir);
  const realCache = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-realcache-'));
  fs.mkdirSync(path.join(realCache, 'huggingface'));
  fs.writeFileSync(path.join(realCache, 'huggingface', 'token'), 'x');
  fs.mkdirSync(sb.HOME, { recursive: true });
  fs.symlinkSync(realCache, path.join(sb.HOME, '.cache'));
  const host = roots.report(sb, process.platform, { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
  assert.ok(host.includes('link:' + path.join(sb.HOME, '.cache')), 'a sandbox whose ~/.cache links to the real one passed: ' + JSON.stringify(host));
  // Review 2: a variable that moves a sign-in place, pointed at the real one, is judged as a setting.
  for (const name of ['HF_HOME', 'HF_TOKEN_PATH', 'CARGO_HOME', 'GEM_HOME', 'AZURE_CONFIG_DIR', 'PASSWORD_STORE_DIR', 'PGPASSFILE', 'TUNNEL_ORIGIN_CERT', 'TF_CLI_CONFIG_FILE']) {   // the last two: kosmos#10018, cloudflared's certificate and Terraform's settings
    const out = roots.report({ ...sb, [name]: realCache }, 'linux', { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
    assert.ok(out.includes('set:' + name), `${name} at a real folder passed: ` + JSON.stringify(out));
    const inside = roots.report({ ...sb, [name]: path.join(sb.HOME, 'own') }, 'linux', { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
    assert.ok(!inside.includes('set:' + name), `CONTROL: ${name} inside the sandbox was flagged`);
  }
  // Review 3: a ~/.cache link that leads nowhere yet is "cannot tell", never passed.
  const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb3 = sandboxEnv(dir3);
  fs.mkdirSync(sb3.HOME, { recursive: true });
  fs.symlinkSync(path.join(dir3, 'not-made-yet'), path.join(sb3.HOME, '.cache'));
  const un = roots.report(sb3, process.platform, { uid: 1000, accountHasInstall: false }).unknown.map((x) => x.key);
  assert.ok(un.includes('link:' + path.join(sb3.HOME, '.cache')), 'a ~/.cache link to nothing was not cannot tell: ' + JSON.stringify(un));
  // CONTROL: a ~/.cache link that stays inside the sandbox is not flagged.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const sb2 = sandboxEnv(dir2);
  fs.mkdirSync(path.join(sb2.HOME, 'mycache', 'huggingface'), { recursive: true });
  fs.symlinkSync(path.join(sb2.HOME, 'mycache'), path.join(sb2.HOME, '.cache'));
  const host2 = roots.report(sb2, process.platform, { uid: 1000, accountHasInstall: false }).flagged.map((x) => x.key);
  assert.ok(!host2.some((k) => k.startsWith('link:')), 'CONTROL: a ~/.cache link inside the sandbox was flagged: ' + JSON.stringify(host2));
});

test('kosmos#10018 review 4: a sandbox under the real ~/.cache is the sandbox\'s own; ~/.cache/huggingface is not', { skip: WIN }, () => {
  const prof = roots.accountProfile();
  const a = roots.realAnchors({ PATH: process.env.PATH }, process.platform);   // nothing is made under the real home
  assert.equal(roots.trustedOwn(path.join(prof, '.cache', 'kosmos-sb'), a, process.platform), true, 'a sandbox under ~/.cache read as an account tree');
  assert.equal(roots.trustedOwn(path.join(prof, '.cache', 'huggingface', 'x'), a, process.platform), false, 'a folder in the real Hugging Face place was trusted');
  assert.equal(roots.trustedOwn(path.join(prof, '.config', 'x'), a, process.platform), false, 'CONTROL: a folder in ~/.config was trusted');
});

test('kosmos#10018 short loop: --json carries the outcome and the not-proof sentence; NOT A SANDBOX says stop', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const run = (env) => cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'print-roots.js'), '--json'], { env, encoding: 'utf8' });
  const j = JSON.parse(run(sandboxEnv(dir)).stdout);
  assert.ok(['SHARED', 'NO SHARED FOLDER FOUND'].includes(j.result) && [1, 2].includes(j.exit), JSON.stringify({ result: j.result, exit: j.exit }));
  assert.match(j.notProof, /not proof of isolation/);
  const nothing = { ...roots.report(sandboxEnv(dir), 'linux', { uid: 1000, accountHasInstall: false }), flagged: [] };
  const out = []; roots.print(nothing, (l) => out.push(l));
  assert.ok(out[out.length - 1].endsWith(JSON.parse(run(sandboxEnv(dir)).stdout).notProof), 'the text and the JSON say the same sentence');
  const bare = JSON.parse(run(base).stdout);
  assert.equal(bare.result, 'NOT A SANDBOX'); assert.equal(bare.exit, 1);
  const o2 = []; roots.print(roots.report(base), (l) => o2.push(l));
  assert.match(o2[o2.length - 1], /^NOT A SANDBOX: .* Stop:/);
});

test('kosmos#10122: a sandbox folder at a known per-user or system temp folder keeps the temp folder inside it real', () => {
  const has = (r, k) => r.flagged.some((x) => x.key === k);
  /* Linux, pam_tmpdir: the person's TMPDIR is /tmp/user/<uid>. A sandbox data folder set around it made that temp folder
     read as the sandbox's own (a strictly-inside temp folder is dropped from the real ones), a false safe. */
  const lx = { PATH: '/usr/bin:/bin', HOME: '/srv/zz10122/home', AGENT_WORKFORCE_PROJECTS: '/srv/zz10122/p', AGENT_WORKFORCE_WORKERS: '/srv/zz10122/w', AGENT_WORKFORCE_LAUNCH: '/srv/zz10122/l', PORT: '29999', KOSMOS_PORT: '29999' };
  const pam = roots.report({ ...lx, AGENT_WORKFORCE_DATA: '/tmp/user', TMPDIR: '/tmp/user/1000' }, 'linux');
  assert.ok(has(pam, 'tmpdir:TMPDIR'), 'pam_tmpdir: the person\'s /tmp/user/<uid> read as the sandbox\'s own temp folder');
  assert.ok(has(pam, 'own:AGENT_WORKFORCE_DATA'), 'pam_tmpdir: a data folder at /tmp/user passed as the sandbox\'s own');
  // control: a temp folder inside a data folder of its own stays the sandbox's (the advice on the TMPDIR row)
  const lxOwn = roots.report({ ...lx, AGENT_WORKFORCE_DATA: '/srv/zz10122/data', TMPDIR: '/srv/zz10122/data/tmp' }, 'linux');
  assert.ok(!has(lxOwn, 'tmpdir:TMPDIR') && !has(lxOwn, 'own:AGENT_WORKFORCE_DATA'), 'CONTROL: a temp folder inside the sandbox\'s own data folder read as real');
  // review 2: and a sandbox INSIDE the new anchor is still its own (only at or around it is refused)
  const lxIn = roots.report({ ...lx, AGENT_WORKFORCE_DATA: '/tmp/user/1000/sb', TMPDIR: '/tmp/user/1000/sb/tmp' }, 'linux');
  assert.ok(!has(lxIn, 'tmpdir:TMPDIR') && !has(lxIn, 'own:AGENT_WORKFORCE_DATA'), 'CONTROL: a sandbox inside /tmp/user/<uid> was refused');
  /* Windows: a company C:\Temp, and the system's own Temp folder, each with the person's TEMP inside. */
  const w = { PATH: 'C:\\Windows\\system32', USERPROFILE: 'D:\\zz10122\\home', HOME: 'D:\\zz10122\\home', APPDATA: 'D:\\zz10122\\home\\AppData\\Roaming', LOCALAPPDATA: 'D:\\zz10122\\home\\AppData\\Local', SystemRoot: 'C:\\Windows', PORT: '29999', KOSMOS_PORT: '29999', AGENT_WORKFORCE_PROJECTS: 'D:\\zz10122\\p', AGENT_WORKFORCE_WORKERS: 'D:\\zz10122\\w', AGENT_WORKFORCE_LAUNCH: 'D:\\zz10122\\l' };
  for (const at of ['C:\\Temp', 'C:\\Windows\\Temp']) {
    const r = roots.report({ ...w, AGENT_WORKFORCE_DATA: at, TEMP: at + '\\me', TMP: at + '\\me' }, 'win32');
    assert.ok(has(r, 'tmpdir:TEMP') && has(r, 'tmpdir:TMP'), at + '\\me read as the sandbox\'s own temp folder');
    assert.ok(has(r, 'own:AGENT_WORKFORCE_DATA'), 'a data folder at ' + at + ' passed as the sandbox\'s own');
  }
  const wOwn = roots.report({ ...w, AGENT_WORKFORCE_DATA: 'D:\\zz10122\\data', TEMP: 'D:\\zz10122\\data\\tmp', TMP: 'D:\\zz10122\\data\\tmp' }, 'win32');
  assert.ok(!has(wOwn, 'tmpdir:TEMP') && !has(wOwn, 'own:AGENT_WORKFORCE_DATA'), 'CONTROL: a TEMP inside the sandbox\'s own data folder read as real');
  for (const inside of ['C:\\Temp\\x', 'C:\\Windows\\Temp\\x']) {   // review 2: inside an anchor stays the sandbox's own
    const r = roots.report({ ...w, AGENT_WORKFORCE_DATA: inside, TEMP: inside + '\\tmp', TMP: inside + '\\tmp' }, 'win32');
    assert.ok(!has(r, 'tmpdir:TEMP') && !has(r, 'own:AGENT_WORKFORCE_DATA'), 'CONTROL: a sandbox inside ' + inside + ' was refused');
  }
  // review 2: the system drive's Temp when it is not C:
  const sd = roots.report({ ...w, SystemDrive: 'D:', AGENT_WORKFORCE_DATA: 'D:\\Temp', TEMP: 'D:\\Temp\\me', TMP: 'D:\\Temp\\me' }, 'win32');
  assert.ok(has(sd, 'tmpdir:TEMP'), 'SystemDrive D: its Temp folder was not refused');
  // the system Temp follows SystemRoot when it is a drive path, and C:\\Windows\\Temp is refused whatever SystemRoot says
  const moved = roots.report({ ...w, SystemRoot: 'E:\\Win', AGENT_WORKFORCE_DATA: 'E:\\Win\\Temp', TEMP: 'E:\\Win\\Temp\\me', TMP: 'E:\\Win\\Temp\\me' }, 'win32');
  assert.ok(has(moved, 'tmpdir:TEMP'), 'a SystemRoot on another drive: its Temp folder was not refused');
  for (const sr of ['E:\\Win', '\\Windows', 'Windows', '', undefined]) {   // review 1: a rooted SystemRoot with no drive matched nothing
    const e = { ...w, AGENT_WORKFORCE_DATA: 'C:\\Windows\\Temp', TEMP: 'C:\\Windows\\Temp\\me', TMP: 'C:\\Windows\\Temp\\me' };
    if (sr === undefined) delete e.SystemRoot; else e.SystemRoot = sr;
    assert.ok(has(roots.report(e, 'win32'), 'tmpdir:TEMP'), 'SystemRoot ' + JSON.stringify(sr) + ': C:\\Windows\\Temp\\me read as the sandbox\'s own');
  }
});

/* kosmos#10210. A sandboxed board's default-account agents were said to use "the real" Claude sign-in because the
   Keychain item's name is the same for every board. Claude Code reads it with /usr/bin/security, which searches the
   keychains of HOME: under a sandbox HOME the read finds nothing. No test here reads the real Keychain: the read is
   given (opts.keychainRead) or made by a stand-in program (KOSMOS_PRINT_ROOTS_SECURITY_BIN). */
test('kosmos#10210: the Keychain sign-in is called real only where the read finds it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-10210-'));
  const sb = sandboxEnv(dir);
  const calls = [];
  // `answer` is what the read with the agents' HOME gives; `own` what the same read with the account's own HOME gives.
  const rep = (answer, env = sb, own = { bytes: 701 }) => roots.report(env, 'darwin', { readKeychain: true, keychainRead: (home, item) => { calls.push([home, item]); return home === env.AGENT_WORKFORCE_HOME ? answer : own; } });
  const NONE = /Claude sign-in: no Keychain sign-in for default-account agents/;
  // found nothing, and the control finds the item: not shared, not undecided, and said in a note
  const none = rep({ bytes: 0 });
  assert.ok(!none.flagged.some((x) => x.key === 'login') && !none.unknown.some((x) => x.key === 'login'), JSON.stringify([none.flagged, none.unknown]));
  assert.ok(none.notes.some((n) => NONE.test(n) && n.includes(sb.AGENT_WORKFORCE_HOME) && /\(the control\)/.test(n)), JSON.stringify(none.notes));
  assert.deepEqual(calls, [[sb.AGENT_WORKFORCE_HOME, 'Claude Code-credentials'], [roots.accountProfile(), 'Claude Code-credentials']], 'the read with the HOME the agents get, then the control with the account\'s own');
  // review 2: found nothing and the control finds nothing either (a session that cannot reach the Keychain): undecided, never "none"
  for (const [own, says] of [[{ bytes: 0 }, /finds nothing either/], [{ error: 'security ended with 36' }, /the control, gave no answer \(security ended with 36\)/], [null, /gave no answer \(no reading\)/], [{ bytes: 701, standIn: '/x/fake' }, /gave no answer/]]) {
    const r = rep({ bytes: 0 }, sb, own);
    assert.ok(r.unknown.some((x) => x.key === 'login' && says.test(x.source)) && !r.notes.some((n) => NONE.test(n)) && !r.flagged.some((x) => x.key === 'login'), JSON.stringify([own, r.unknown.filter((x) => x.key === 'login')]));
  }
  // ... and a control that did not answer is never worded as "finds nothing either" (review 3)
  assert.ok(!rep({ bytes: 0 }, sb, { error: 'no answer in 5 seconds' }).unknown.some((x) => /finds nothing either/.test(x.source)));
  // review 2: a reader that throws is no reading, and the report still comes
  assert.ok(roots.report(sb, 'darwin', { readKeychain: true, keychainRead: () => { throw new Error('boom'); } }).unknown.some((x) => x.key === 'login' && /the read threw/.test(x.source)));
  // CONTROL: found: flagged, with the count and never the item
  const there = rep({ bytes: 701 });
  const row = there.flagged.find((x) => x.key === 'login');
  assert.ok(row && row.value === 'the real one' && /701 bytes, not shown/.test(row.source), JSON.stringify(there.flagged));
  assert.ok(!there.notes.some((n) => NONE.test(n)));
  // no answer: undecided, with why; never flagged, never "none"
  const dunno = rep({ error: 'no answer in 5 seconds' });
  assert.ok(dunno.unknown.some((x) => x.key === 'login' && /no answer in 5 seconds/.test(x.source)) && !dunno.flagged.some((x) => x.key === 'login') && !dunno.notes.some((n) => NONE.test(n)));
  for (const odd of [null, undefined, {}, { bytes: NaN }, { bytes: -1 }]) assert.ok(rep(odd).unknown.some((x) => x.key === 'login'), 'an answer that is no reading is undecided: ' + JSON.stringify(odd));
  // review 1: a stand-in program's answer is never a reading, whatever it says
  for (const a of [{ bytes: 0, standIn: '/x/fake' }, { bytes: 701, standIn: '/x/fake' }, { error: 'e', standIn: '/x/fake' }]) {
    const r = rep(a);
    assert.ok(r.unknown.some((x) => x.key === 'login' && /\/x\/fake was asked in place of \/usr\/bin\/security/.test(x.source)) && !r.flagged.some((x) => x.key === 'login') && !r.notes.some((n) => NONE.test(n)), JSON.stringify(a));
  }
  // review 1: with the flag and the account's own HOME, an answer that is no reading is undecided, never "not read here"
  { const own = { ...sb, HOME: roots.accountProfile(), AGENT_WORKFORCE_HOME: roots.accountProfile() }; const r = rep(null, own); assert.ok(r.unknown.some((x) => x.key === 'login') && !r.flagged.some((x) => x.key === 'login'), JSON.stringify(r.flagged)); }
  // without the flag nothing is read, even when a reader is given
  const n0 = calls.length;
  const plain = roots.report(sb, 'darwin', { keychainRead: () => { calls.push('x'); return { bytes: 701 }; } });
  assert.equal(calls.length, n0, 'a plain report made the read');
  assert.ok(plain.unknown.some((x) => x.key === 'login' && /--read-keychain/.test(x.source)) && !plain.flagged.some((x) => x.key === 'login'));
  // a sandbox that kept the account's own HOME: the read is the account's own, so it is flagged without reading
  const kept = { ...sb, HOME: roots.accountProfile(), AGENT_WORKFORCE_HOME: roots.accountProfile() };
  const k = roots.report(kept, 'darwin');
  assert.ok(k.flagged.some((x) => x.key === 'login' && /is the account's own/.test(x.source)), JSON.stringify([k.flagged.map((x) => x.key), k.unknown.map((x) => x.key)]));
  // ... and with the flag there: found is flagged; nothing found has no control to stand on, so it is undecided (review 2)
  assert.ok(rep({ bytes: 9 }, kept).flagged.some((x) => x.key === 'login'));
  { const r = rep({ bytes: 0 }, kept); assert.ok(r.unknown.some((x) => x.key === 'login' && /no second read to compare/.test(x.source)) && !r.flagged.some((x) => x.key === 'login') && !r.notes.some((n) => NONE.test(n)), JSON.stringify([r.flagged, r.notes])); }
  // CONTROL: Linux and the product's own environment have no such row at all
  // Not on a Windows host: a Mac report reads folders with Mac path rules, under which this host's own C:\ folders are
  // relative, so every environment here reads as a sandbox (the same limit as skipLinuxReportOnWin; the Mac and Ubuntu
  // jobs run this control). Measured on #10215's first Windows run, where this assertion alone went red.
  if (!WIN) { let asked = 0; const pr = roots.report(roots.withoutSandbox(base), 'darwin', { readKeychain: true, keychainRead: () => { asked += 1; return { bytes: 701 }; } });
    assert.ok(asked === 0 && !pr.flagged.concat(pr.unknown).some((x) => x.key === 'login'), 'the product\'s own environment has no such row, and no read is made for it'); }
  { let asked = 0; const lr = roots.report(sb, 'linux', { uid: 1000, readKeychain: true, keychainRead: () => { asked += 1; return { bytes: 701 }; } });
    assert.ok(asked === 0 && !lr.flagged.concat(lr.unknown).some((x) => x.key === 'login'), 'Linux has no such row, and no read is made for it'); }
  // review 3: a HOME that is not a full path is never read with (it means another folder to an agent), and is undecided
  { let asked = 0; const rr = roots.report({ ...sb, AGENT_WORKFORCE_HOME: '../..' }, 'darwin', { readKeychain: true, keychainRead: () => { asked += 1; return { bytes: 0 }; } });
    assert.ok(asked === 0 && rr.unknown.some((x) => x.key === 'login' && /not a full path/.test(x.source)) && !rr.notes.some((n) => NONE.test(n)), JSON.stringify(rr.unknown.map((x) => x.key))); }
});

test('kosmos#10210: the read itself: what each answer of the program means, and the item is never kept', () => {
  const seen = [];
  const run = (res) => (bin, args, o) => { seen.push([bin, args, o.env.HOME, o.stdio]); return res; };
  const item = Buffer.from('secret-value\n');
  assert.deepEqual(roots.readKeychainItem('/h', 'It', { PATH: '/usr/bin' }, run({ status: 0, signal: null, stdout: item })), { bytes: 12 });
  assert.ok(item.every((b) => b === 0), 'the item was left in memory');
  assert.deepEqual(seen[0], ['/usr/bin/security', ['find-generic-password', '-s', 'It', '-w'], '/h', ['ignore', 'pipe', 'ignore']], 'the read Claude Code makes, with the given HOME, stderr not read');
  assert.deepEqual(roots.readKeychainItem('/h', 'It', {}, run({ status: 44, signal: null, stdout: Buffer.alloc(0) })), { bytes: 0 }, 'exit 44 is "no such item"');
  assert.match(roots.readKeychainItem('/h', 'It', {}, run({ status: 0, signal: null, stdout: Buffer.alloc(0) })).error, /found, and it is empty/, 'review 1: found and empty is not "none"');
  assert.deepEqual(roots.readKeychainItem('/h', 'It', {}, run({ status: 0, signal: null, stdout: Buffer.from('ab\r\n') })), { bytes: 2 }, 'the line end is not counted');
  assert.deepEqual(roots.readKeychainItem('/h', 'It', {}, run({ status: 0, signal: null, stdout: Buffer.from([0xc3, 0xa9, 10]) })), { bytes: 2 }, 'bytes, not characters');
  assert.match(roots.readKeychainItem('/h', 'It', {}, run({ status: 36, signal: null, stdout: Buffer.alloc(0) })).error, /ended with 36/, 'another exit is no reading, never "none"');
  assert.match(roots.readKeychainItem('/h', 'It', {}, run({ status: null, signal: 'SIGTERM', stdout: Buffer.alloc(0), error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) })).error, /no answer in 5 seconds/);
  assert.match(roots.readKeychainItem('/h', 'It', {}, run({ status: null, signal: null, stdout: null, error: Object.assign(new Error('n'), { code: 'ENOENT' }) })).error, /is not on this computer/);
  assert.match(roots.readKeychainItem('/h', 'It', {}, () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); }).error, /could not be started \(EACCES\)/);
  // review 1: a stand-in program is used when named, and every answer of it is marked as a stand-in's
  assert.deepEqual(roots.readKeychainItem('/h', 'It', { KOSMOS_PRINT_ROOTS_SECURITY_BIN: '/x/fake' }, run({ status: 44, stdout: null })), { bytes: 0, standIn: '/x/fake' });
  assert.equal(seen[seen.length - 1][0], '/x/fake');
  assert.equal(roots.readKeychainItem('/h', 'It', { KOSMOS_PRINT_ROOTS_SECURITY_BIN: '/x/fake' }, run({ status: 0, stdout: Buffer.from('x\n') })).standIn, '/x/fake');
  assert.equal(roots.readKeychainItem('/h', 'It', { KOSMOS_PRINT_ROOTS_SECURITY_BIN: '/x/fake' }, () => { throw new Error('x'); }).standIn, '/x/fake');
  assert.equal(roots.readKeychainItem('/h', 'It', {}, run({ status: 44, stdout: null })).standIn, undefined, 'CONTROL: the real program\'s answer is not marked');
  assert.deepEqual(roots.readKeychainItem('/h', 'It', {}, run({ status: 0, stdout: 'ab\n' })), { bytes: 2 }, 'text handed back by a caller\'s run is counted too');
});

test('kosmos#10210: --read-keychain on the command line: the read is made with the agents\' HOME, its answer reaches the row, and the item is never printed', { skip: WIN ? 'a #!/bin/sh stand-in for /usr/bin/security; the row is macOS-only' : !MAC ? 'the tool reports this row for the platform it runs on, and it is macOS-only' : false }, () => {
  /* The command line can only be driven with a stand-in program (no test reads the real Keychain), and a stand-in's
     answer is never taken as a reading (review 1), so what this shows is the wiring: the flag starts the read, with the
     agents' HOME, and what it answers is said. The three real outcomes are shown above with a given read. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-10210-'));
  const fake = path.join(dir, 'security');
  const run = (script, flags = ['--read-keychain']) => {
    fs.writeFileSync(fake, '#!/bin/sh\n' + script + '\n', { mode: 0o755 });
    return require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'tools', 'print-roots.js'), ...flags], { env: { ...sandboxEnv(dir), KOSMOS_PRINT_ROOTS_SECURITY_BIN: fake }, encoding: 'utf8' });
  };
  try {
    const none = run('printf "%s" "$HOME" > "' + path.join(dir, 'asked.txt') + '"; exit 44');
    assert.equal(none.status, 2, none.stdout + none.stderr);
    assert.equal(fs.readFileSync(path.join(dir, 'asked.txt'), 'utf8'), path.join(dir, 'home'), 'the stand-in is asked with the agents\' HOME');
    assert.match(none.stdout, /Keychain item[^\n]*was asked in place of \/usr\/bin\/security[^\n]*answered: nothing found[^\n]*CANNOT TELL/);
    assert.doesNotMatch(none.stdout, /no Keychain sign-in for default-account agents/, 'a stand-in\'s "nothing" was taken as the Keychain\'s');
    const there = run('printf "TOPSECRETITEM\\n"');
    assert.equal(there.status, 2, there.stdout + there.stderr);
    assert.match(there.stdout, /answered: the item is there \(13 bytes, not shown\)[^\n]*CANNOT TELL/);
    assert.doesNotMatch(there.stdout, /SHARED: \d/);
    assert.ok(!(there.stdout + there.stderr).includes('TOPSECRETITEM'), 'the item was printed');
    const js = run('printf "TOPSECRETITEM\\n"', ['--read-keychain', '--json']);
    assert.ok(!(js.stdout + js.stderr).includes('TOPSECRETITEM') && /13 bytes, not shown/.test(js.stdout), 'the item reached the JSON, or its count did not');
    // CONTROL: without the flag the stand-in is never started
    fs.rmSync(path.join(dir, 'asked.txt'));
    const plain = run('printf x > "' + path.join(dir, 'asked.txt') + '"; exit 44', []);
    assert.equal(plain.status, 2);
    assert.ok(!fs.existsSync(path.join(dir, 'asked.txt')), 'a plain run started the read');
    assert.match(plain.stdout, /Not read in this run[^\n]*--read-keychain[^\n]*CANNOT TELL/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('kosmos#10128: on Windows a long-path or admin-share spelling of a folder is judged as the drive path it names', () => {
  const keys = (r) => r.flagged.map((x) => x.key).sort();
  const forms = {
    'long path': (d) => '\\\\?\\' + d,
    'long UNC': (d) => '\\\\?\\UNC\\localhost\\' + d[0] + '$' + d.slice(2),
    'admin share': (d) => '\\\\localhost\\' + d[0] + '$' + d.slice(2),
    'admin share by address': (d) => '\\\\127.0.0.1\\' + d[0].toLowerCase() + '$' + d.slice(2),
    'forward slashes': (d) => '//?/' + d.replace(/\\/g, '/'),
    'device path': (d) => '\\\\.\\' + d,
  };
  for (const [name, f] of Object.entries(forms)) assert.equal(roots.winLocalForm(f('C:\\Temp\\me').replace(/\//g, '\\')).toLowerCase(), 'c:\\temp\\me', name);
  const w = { PATH: 'C:\\Windows\\system32', USERPROFILE: 'D:\\zz10128\\home', HOME: 'D:\\zz10128\\home', APPDATA: 'D:\\zz10128\\home\\AppData\\Roaming', LOCALAPPDATA: 'D:\\zz10128\\home\\AppData\\Local', SystemRoot: 'C:\\Windows', PORT: '29999', KOSMOS_PORT: '29999', AGENT_WORKFORCE_PROJECTS: 'D:\\zz10128\\p', AGENT_WORKFORCE_WORKERS: 'D:\\zz10128\\w', AGENT_WORKFORCE_LAUNCH: 'D:\\zz10128\\l' };
  /* Each case is written plainly (the CONTROL, which must flag what the case is about, or must flag nothing for a
     sandbox of its own), then in every other spelling, which must flag exactly the same rows. */
  const cases = [
    ['a data folder at C:\\Temp with TEMP inside it', { AGENT_WORKFORCE_DATA: 'C:\\Temp', TEMP: 'C:\\Temp\\me', TMP: 'C:\\Temp\\me' }, ['own:AGENT_WORKFORCE_DATA', 'tmpdir:TEMP', 'tmpdir:TMP']],
    ['a data folder at the system Temp, on another drive', { SystemRoot: 'E:\\Win', AGENT_WORKFORCE_DATA: 'E:\\Win\\Temp', TEMP: 'E:\\Win\\Temp\\me', TMP: 'E:\\Win\\Temp\\me' }, ['own:AGENT_WORKFORCE_DATA', 'tmpdir:TEMP', 'tmpdir:TMP']],
    // review 2: caught only as 'around' (C:\\Windows holds the system Temp), so relation()'s own mapping is guarded too
    ['a data folder around the system Temp', { AGENT_WORKFORCE_DATA: 'C:\\Windows', TEMP: 'D:\\zz10128\\data\\tmp', TMP: 'D:\\zz10128\\data\\tmp' }, ['own:AGENT_WORKFORCE_DATA']],
    ['a sandbox of its own', { AGENT_WORKFORCE_DATA: 'D:\\zz10128\\data', TEMP: 'D:\\zz10128\\data\\tmp', TMP: 'D:\\zz10128\\data\\tmp' }, []],
  ];
  for (const [what, vars, must] of cases) {
    const plain = keys(roots.report({ ...w, ...vars }, 'win32'));
    for (const k of must) assert.ok(plain.includes(k), 'CONTROL, ' + what + ': the plain spelling did not flag ' + k + ': ' + JSON.stringify(plain));
    if (!must.length) assert.ok(!plain.some((k) => k.startsWith('own:') || k.startsWith('tmpdir:')), 'CONTROL, ' + what + ': ' + JSON.stringify(plain));
    for (const [name, f] of Object.entries(forms)) {
      const spelled = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, k === 'SystemRoot' ? v : f(v)]));   // Windows sets SystemRoot plainly
      assert.deepEqual(keys(roots.report({ ...w, ...spelled }, 'win32')), plain, what + ', every folder written as ' + name);
    }
  }
  /* review 1: the product's own temp folders (kosmos-*) are refused by NAME under a temp folder; that name must be read in
     the mapped spelling too, or a sandbox folder written as \\?\C:\Temp\kosmos-x reads as the sandbox's own. */
  const real = roots.realAnchors({ USERPROFILE: 'D:\\zz10128\\home', SystemRoot: 'C:\\Windows' }, 'win32');
  assert.equal(roots.trustedOwn('C:\\Temp\\kosmos-x', real, 'win32'), false, 'CONTROL: the plain kosmos-x is refused');
  assert.equal(roots.trustedOwn('C:\\Temp\\mine', real, 'win32'), true, 'CONTROL: a folder of the tester\'s own under C:\\Temp is accepted');
  for (const [name, f] of Object.entries(forms)) {
    assert.equal(roots.trustedOwn(f('C:\\Temp\\kosmos-x'), real, 'win32'), false, 'kosmos-x written as ' + name);
    assert.equal(roots.trustedOwn(f('C:\\Temp\\mine'), real, 'win32'), true, 'mine written as ' + name);
  }
  /* review 2: spellings of this computer are never the sandbox's own: refused by the mapping (a bare \\?\C: is the
     drive's root, loopback shares), or by winUnmapped when no drive path can be read from them. CONTROL: another computer's share and a plain sandbox. */
  for (const s of ['\\\\?\\C:', '\\\\.\\C:', '\\\\.\\UNC\\localhost\\C$\\Temp\\kosmos-x', '\\\\localhost\\ADMIN$\\Temp\\mine', '\\\\127.0.0.2\\C$\\Temp\\kosmos-x', '\\\\localhost.\\C$\\Temp\\kosmos-x', '\\\\127.1\\C$\\Temp\\kosmos-x', '\\\\0-0-0-0-0-0-0-1.ipv6-literal.net\\C$\\Temp\\kosmos-x', '\\\\--1.ipv6-literal.net\\ADMIN$\\x', '\\\\?\\Volume{0}\\Temp\\mine', '\\\\?\\GLOBALROOT\\Device\\x']) {
    assert.equal(roots.trustedOwn(s, real, 'win32'), false, JSON.stringify(s) + ' passed as the sandbox\'s own');
  }
  assert.equal(roots.winLocalForm('\\\\?\\C:'), 'C:\\', 'a bare \\\\?\\C: is the root');
  assert.equal(roots.winLocalForm('\\??\\C:\\Temp'), 'C:\\Temp', 'review 4: the NT spelling');
  // review 4: a SystemRoot in the long-path form still names its Temp folder
  assert.ok(roots.realAnchors({ USERPROFILE: 'D:\\zz10128\\home', SystemRoot: '\\\\?\\E:\\Win' }, 'win32').temps.some((x) => roots.samePath(x, 'E:\\Win\\Temp', 'win32')), 'SystemRoot \\\\?\\E:\\Win: no E:\\Win\\Temp');
  // kosmos#10018: a share whose name ends in $ (a drive's admin share, ADMIN$), on ANY host, is never the sandbox's
  // own, because this computer's own name (\\MYPC\C$) cannot be told from another computer's. The long UNC spelling
  // goes the same way. The second list (review 1) is the same share as Windows reads it: a doubled or mixed
  // separator, a dot or a space ending the share's name, a doubled separator after the long UNC prefix, a bare root.
  for (const s of ['\\\\MYPC\\C$\\Temp\\mine', '\\\\mypc\\c$\\Temp\\mine', '\\\\MYPC\\C$', '\\\\localhost2\\C$\\Temp\\mine', '\\\\127host\\C$\\Temp\\mine', '\\\\?\\UNC\\MYPC\\C$\\Temp\\mine', '//MYPC/C$/Temp/mine', '\\\\2130706433\\D$\\zz10128\\data',
    '\\\\MYPC\\\\C$\\Temp\\mine', '\\\\MYPC//C$/Temp/mine', '\\\\MYPC\\C$.\\Temp\\mine', '\\\\MYPC\\C$ \\Temp\\mine', '\\\\?\\UNC\\\\MYPC\\C$\\Temp\\mine', '\\\\MYPC\\ADMIN$\\Temp\\mine', '\\\\MYPC\\D$. .\\zz10128\\data', '\\\\MYPC\\C$\\',
    // review 2: three or more separators at the start (before a long-path prefix, a device prefix, a host, or nothing);
    // a `.` or `..` name; a stream suffix after the $; a loopback host that ends in a dot or a space
    '\\\\\\?\\UNC\\MYPC\\C$\\x', '\\\\\\\\?\\UNC\\MYPC\\C$\\x', '\\\\\\.\\UNC\\MYPC\\C$\\x', '\\\\\\?\\D:\\zz10128\\data', '\\\\\\.\\D:\\zz10128\\data', '\\\\\\C$\\x', '\\\\\\MYPC\\C$\\x',
    '\\\\MYPC\\.\\C$\\x', '\\\\MYPC\\share\\..\\C$\\x', '\\\\MYPC\\C$::$DATA\\x', '\\\\MYPC\\C$:\\x', '\\\\localhost \\share\\zz', '\\\\localhost..\\share\\zz', '\\\\127.0.0.1.\\share\\zz']) {
    assert.equal(roots.trustedOwn(s, real, 'win32'), false, JSON.stringify(s) + ' (a $ share, or a spelling that is not judged) passed as the sandbox\'s own');
  }
  // CONTROL: a share whose name does not end in $, on another computer, however its separators are written and with
  // a separator ending the path; a $ only deeper in the path or inside a name; a host that only STARTS like a loopback
  // name (review 2: the one check that `localhost2` is not read as `localhost`); and a plain sandbox. All still pass.
  for (const s of ['\\\\server\\share\\mine', '\\\\server\\C$x\\mine', '\\\\server\\share\\C$\\mine', '\\\\server\\\\share\\C$\\mine', '\\\\server\\share.\\mine', '\\\\server\\share\\mine\\', '\\\\server\\sh$are\\mine', '\\\\localhost2\\share\\mine', '\\\\127host\\share\\mine', 'D:\\zz10128\\data', 'D:\\C$\\data', '\\\\?\\D:\\zz10128\\data']) assert.equal(roots.trustedOwn(s, real, 'win32'), true, 'CONTROL: ' + JSON.stringify(s));
  // Left as written: a share on another computer, a share that is not a drive's admin share, a volume path.
  for (const s of ['\\\\server\\C$\\Temp', '\\\\localhost\\share\\Temp', '\\\\?\\Volume{0}\\Temp']) assert.equal(roots.winLocalForm(s), s);
});

test('kosmos#9942 (measured 12-05): the TMPDIR row says where a temp folder of its own goes, and a TMPDIR only inside a moved HOME stays real', { skip: WIN ? 'the test folders sit in AppData\\Local\\Temp, an account tree' : false }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roots-9942-'));
  const env = sandboxEnv(dir); delete env.AGENT_WORKFORCE_HOME;   // a tester who moves HOME alone
  const keys = (out) => JSON.parse(out).flagged.filter((x) => !SHARED.includes(x.key)).map((x) => x.key);
  const cli = (e) => { fs.mkdirSync(e.TMPDIR, { recursive: true }); return cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'print-roots.js'), '--json'], { env: e, encoding: 'utf8' }); };
  // 1. following the row's advice (inside a SANDBOX_VARS folder) is a temp folder of its own, from the command line
  const t1 = path.join(env.AGENT_WORKFORCE_DATA, 'tmp');
  assert.deepEqual(keys(cli({ ...env, TMPDIR: t1, TEMP: t1, TMP: t1 }).stdout), [], 'a TMPDIR inside AGENT_WORKFORCE_DATA read as shared');
  // 2. a TMPDIR only inside the moved HOME stays a real temp folder: it cannot be told from one the shell already had
  //    (review 2: a rule that trusted it called a person's inherited pam_tmpdir or company temp folder safe)
  const r2 = keys(cli(env).stdout);
  assert.ok(r2.some((k) => /^tmpdir:/.test(k)), 'a TMPDIR only inside a moved HOME was taken as the sandbox\'s own: ' + r2.join(', '));
  // 3. the row names where to put it, and the advice is true for every folder it names (review 3: "AGENT_WORKFORCE_*
  //    folders" was wider than the code, RUNNERS_DIR still read shared)
  const r3 = roots.report(env);
  const row = r3.flagged.find((x) => x.key === 'tmpdir:TMPDIR') || (r3.rows || []).find((x) => x.key === 'tmpdir:TMPDIR');
  const named = roots.SANDBOX_VARS.filter((k) => row && row.source.includes(k));
  assert.deepEqual(named, roots.SANDBOX_VARS, 'the TMPDIR row does not name every folder a temp folder of its own may go in');
  // review 4: and it names no other variable, which the loop below would never check
  const others = (row.source.match(/\bAGENT_WORKFORCE_[A-Z_]+/g) || []).filter((v) => !roots.SANDBOX_VARS.includes(v));
  assert.deepEqual(others, [], 'the TMPDIR row names a folder the advice was never checked for');
  for (const k of named) {
    const e = { ...env, [k]: env[k] || path.join(dir, 'own-' + k.toLowerCase()) };
    const t = path.join(e[k], 'tmp-' + k.toLowerCase());
    const tmpRows = keys(cli({ ...e, TMPDIR: t, TEMP: t, TMP: t }).stdout).filter((x) => /^tmpdir:/.test(x));
    assert.deepEqual(tmpRows, [], 'the row says ' + k + ', and a TMPDIR inside it still read as a real temp folder');
  }
});

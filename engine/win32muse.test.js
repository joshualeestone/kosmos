'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #5953: Meta Muse agents on Windows, one `muse exec` turn per message through the per-turn supervisor
 * (engine/win32muse.js over engine/muserun.js). The pure arms run on any platform. The arms marked "a Windows host"
 * run muserun's real Windows spawner against test-support/fake-muse.js (node itself, the fake loaded through
 * NODE_OPTIONS), so the argv, cwd, environment, pipes and the tree kill are what muse.exe would get.
 *
 *   node --require <no-schtasks-preload> --test engine/win32muse.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-win32muse-')));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
const XDG = path.join(SANDBOX, 'xdg');
process.env.XDG_CONFIG_HOME = XDG;   // never the real auth.json
delete process.env.AGENT_WORKFORCE_MUSE_BIN;

const wm = require('./win32muse');
const muserun = require('./muserun');
const musestatus = require('./musestatus');
const musefront = require('./musefront');
const gate = require('./live-execution');
const { superviseCodexStreaming } = require('./win32codexsup');
const win32launch = require('./win32launch');
const codexlive = require('./win32codexlive');

const FAKE = path.join(__dirname, '..', 'test-support', 'fake-muse.js');
const WINDOWS = process.platform === 'win32';
test.after(() => { gate.resetForTests(); muserun.resetForTests(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function agentFolder(name) { const d = path.join(SANDBOX, 'agents', name); fs.mkdirSync(d, { recursive: true }); return d; }

/* ---- the environment -------------------------------------------------------------------------- */

test('museEnv: the person\'s own Muse config folder, the file credential store, no auto-update, and a sign-in only when asked', () => {
  // A base that spells the variable in another case (Windows names are case-insensitive): one key afterwards.
  const base = { Path: 'C:\\W', xdg_config_home: 'C:\\somewhere-else', MUSE_LOGIN: '1' };
  const env = wm.museEnv(base);
  assert.equal(env.XDG_CONFIG_HOME, musestatus.configHome(), 'Muse was not given the folder Kosmos reads');
  assert.equal(musestatus.configHome(), XDG, 'configHome is XDG_CONFIG_HOME when it is set');
  assert.equal(path.dirname(path.dirname(musestatus.authFile())), musestatus.configHome(), 'authFile and configHome are one derivation');
  assert.equal(Object.keys(env).filter((k) => k.toUpperCase() === 'XDG_CONFIG_HOME').length, 1, 'two spellings of one variable');
  assert.equal(env.TBH_CREDENTIAL_BACKEND, 'file');
  assert.equal(env.MUSE_NO_AUTO_UPDATE, '1');
  assert.equal(env.MUSE_NO_MODIFY_PATH, '1');
  assert.equal(env.MUSE_LOGIN, '0', 'a turn must never start a sign-in');
  assert.equal(wm.museEnv(base, { forLogin: true }).MUSE_LOGIN, '1');
  assert.equal(base.MUSE_LOGIN, '1', 'the base was changed');
  delete process.env.XDG_CONFIG_HOME;
  try { assert.equal(musestatus.configHome(), path.join(SANDBOX, '.config'), 'unset, it is <home>\\.config'); }
  finally { process.env.XDG_CONFIG_HOME = XDG; }
});

test('turnEnv: Muse\'s variables on the supervisor\'s env, no Claude account, KOSMOS_PER_TURN', () => {
  const env = wm.turnEnv({ Path: 'C:\\W', CLAUDE_CONFIG_DIR: 'C:\\acct', KOSMOS_AGENT_TOKEN: 'tok' });
  assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
  assert.equal(env.KOSMOS_PER_TURN, '1');
  assert.equal(env.KOSMOS_AGENT_TOKEN, 'tok', 'the agent\'s own token was dropped');
  assert.equal(env.TBH_CREDENTIAL_BACKEND, 'file');
  assert.equal(env.MUSE_LOGIN, '0');
});

/* ---- the adapter ------------------------------------------------------------------------------ */

test('runMuseTurn: the session kept in the agent\'s folder, every turn on it, the model kept, and the answer in the supervisor\'s shape', async () => {
  const cwd = agentFolder('Ada');
  const seen = [];
  const runTurn = async (input) => {
    seen.push(input);
    input.onModel('muse-spark-x');
    return { ok: true, text: '  the answer  ', model: 'muse-spark-x', done: true };
  };
  const env = { A: '1' };
  const r1 = await wm.runMuseTurn({ cwd, message: 'hello', env, runTurn });
  const kept = fs.readFileSync(musefront.sessionFile(cwd), 'utf8').trim();
  assert.ok(muserun.turnArgs({ workspace: cwd, sessionId: kept, prompt: 'x' }).args, 'the kept session id is not one Muse takes');
  assert.deepEqual(r1, { ok: true, response: 'the answer', sessionId: kept });
  assert.equal(seen[0].sessionId, kept);
  assert.equal(seen[0].workspace, cwd);
  assert.equal(seen[0].prompt, 'hello');
  assert.equal(seen[0].approvalMode, 'never', 'an unattended agent was left on Muse\'s ask-first default');
  assert.equal(seen[0].env, env, 'the supervisor\'s env did not reach the turn');
  assert.equal(fs.readFileSync(musefront.modelFile(cwd), 'utf8').trim(), 'muse-spark-x', 'the model was not kept for whoami');
  // The next turn: the supervisor hands back the id it was given; a restart (no id) reads the same one from the folder.
  await wm.runMuseTurn({ cwd, message: 'again', sessionId: r1.sessionId, runTurn });
  await wm.runMuseTurn({ cwd, message: 'after a restart', runTurn });
  assert.deepEqual(seen.map((s) => s.sessionId), [kept, kept, kept], 'a turn ran on another conversation');
});

test('runMuseTurn: signed out is said in words and marked; another failure keeps its own words; the stop reaches the turn', async () => {
  const cwd = agentFolder('Bea');
  const out = await wm.runMuseTurn({ cwd, message: 'hi', runTurn: async () => ({ ok: false, text: '', because: muserun.NOT_SIGNED_IN }) });
  assert.equal(out.ok, false);
  assert.equal(out.signedOut, true);
  assert.equal(out.error, wm.SIGNED_OUT_WORDS);
  assert.match(out.error, /Sign in to Meta in Kosmos/);
  const busy = await wm.runMuseTurn({ cwd, message: 'hi', runTurn: async () => ({ ok: false, text: 'part', because: muserun.BUSY }) });
  assert.deepEqual([busy.signedOut, busy.error, busy.response], [undefined, muserun.BUSY, 'part']);
  const threw = await wm.runMuseTurn({ cwd, message: 'hi', runTurn: async () => { throw new Error('boom'); } });
  assert.equal(threw.ok, false, 'a throwing turn rejected instead of answering');
  // Stop: the supervisor calls kill() on what onSpawn gave it, which must end the turn.
  let stopped = 0; let handed = null;
  const p = wm.runMuseTurn({ cwd, message: 'long', onSpawn: (c) => { handed = c; },
    runTurn: (input) => new Promise((resolve) => input.onStop(() => { stopped += 1; resolve({ ok: false, text: '', because: muserun.STOPPED }); })) });
  await new Promise((r) => setImmediate(r));
  assert.ok(handed && typeof handed.kill === 'function', 'the supervisor got nothing to stop');
  handed.kill();
  const s = await p;
  assert.equal(stopped, 1);
  assert.equal(s.error, muserun.STOPPED);
});

/* ---- the LocalLow sweep ----------------------------------------------------------------------- */

/* Rebuild (12-01): the LocalLow sweep is dropped (decided on kosmos#5953: a live folder cannot be told from a leftover),
   so nothing here removes anything. Pinned: the module has no sweep to call. */
test('kosmos#5953: no LocalLow sweep (decided on the card: Kosmos leaves Muse\'s empty sandbox folders)', () => {
  assert.equal(typeof wm.sweepSandboxLeftovers, 'undefined');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 'win32muse.js'), 'utf8'), /rmdir|\.rm\(|rmSync|unlink|promises/, 'review 2: any removal, sync or not');
});

test('the per-turn supervisor runs a muse spec through win32muse, with its env, and keeps the conversation it answered', { timeout: 30000 }, async () => {
  const realRun = wm.runMuseTurn; const realEnv = wm.turnEnv;
  const calls = [];
  wm.runMuseTurn = async (t) => { calls.push(t); return { ok: true, response: 'ok', sessionId: '33333333-3333-4333-8333-333333333333' }; };
  wm.turnEnv = (base) => Object.assign({}, base, { MUSE_MARK: 'yes' });
  try {
    const cwd = agentFolder('Cal');
    const events = [];
    const h = superviseCodexStreaming({ name: 'Cal', cwd, runner: 'muse', claudeBin: 'C:\\K\\muse.exe' }, {
      bin: 'C:\\K\\muse.exe',
      prepare: () => ({ ok: true, sessionId: '11111111-1111-4111-8111-111111111111', token: 'tok', instance: null }),
      cliDir: null,
      sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
      onEvent: (e) => events.push(e.action),
    });
    await new Promise((res) => h.send('first', res));
    while (!events.includes('turn')) await new Promise((res) => setTimeout(res, 10));
    await new Promise((res) => h.send('second', res));
    while (events.filter((e) => e === 'turn').length < 2) await new Promise((res) => setTimeout(res, 10));
    h.stop();
    assert.equal(calls.length, 2, 'the muse spec did not run through win32muse');
    assert.equal(calls[0].env.MUSE_MARK, 'yes', 'win32muse.turnEnv was not applied');
    assert.equal(calls[0].env.KOSMOS_AGENT_TOKEN, 'tok', 'the turn env lost the agent\'s token');
    assert.equal(calls[0].sessionId, undefined, 'the first turn named a conversation it was never given');
    assert.equal(calls[1].sessionId, '33333333-3333-4333-8333-333333333333', 'the second turn did not continue the first');
    assert.equal(calls[0].cwd, cwd);
  } finally { wm.runMuseTurn = realRun; wm.turnEnv = realEnv; }
});

test('the Windows launch pieces know muse: the PowerShell policy for kosmos reply, the bare name, a per-turn live row', () => {
  const env = win32launch.childEnv({ Path: 'C:\\W' }, 'tok', null, null, 'muse');
  assert.equal(env.PSExecutionPolicyPreference, 'Bypass', 'Muse\'s shell on Windows is PowerShell');
  assert.equal(win32launch.binFor({ runner: 'muse' }), 'muse');
  const sid = '22222222-2222-4222-8222-222222222222';
  const rows = codexlive.liveSessions({
    record: { read: () => ({ [sid]: { name: 'Dot', runner: 'muse' } }) },
    identity: () => ({ pid: process.pid, sessionId: sid }),
    pidAlive: () => true,
  });
  assert.deepEqual(rows.map((r) => [r.name, r.runner]), [['Dot', 'muse']], 'a running Muse agent is not seen as live');
});

/* ---- a real turn on a Windows host ------------------------------------------------------------ */

/* Point muse at node itself, with the fake loaded first in the child (its NODE_OPTIONS). */
/* Review 4: node's NODE_OPTIONS parser treats a backslash inside double quotes as an escape, so a quoted Windows path
   (C:\a\kosmos\...) loses its backslashes; review 3's plain quotes broke every Windows arm. JSON.stringify doubles them and
   still quotes a path with a space. */
function requireOption(file) { return '--require ' + JSON.stringify(file); }
function fakeMuseEnv(extra) {
  const env = wm.turnEnv(Object.assign({}, process.env, extra || {}));
  env.NODE_OPTIONS = ((process.env.NODE_OPTIONS || '') + ' ' + requireOption(FAKE)).trim();
  return env;
}
function withFakeBin(fn) {
  return async () => {
    process.env.AGENT_WORKFORCE_MUSE_BIN = process.execPath;
    gate.allowLiveExecution();
    try { await fn(); } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); muserun.resetForTests(); }
  };
}

test('a Windows host: a real turn runs in the agent\'s folder with Muse\'s env and answers', { skip: !WINDOWS && 'a Windows host', timeout: 60000 }, withFakeBin(async () => {
  const cwd = agentFolder('Eve');
  const rec = path.join(SANDBOX, 'env-eve.jsonl');
  const r = await wm.runMuseTurn({ cwd, message: '-a message that starts with a dash', env: fakeMuseEnv({ FAKE_MUSE_MODE: 'ok', FAKE_MUSE_ENV_OUT: rec }) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.response, 'echo: -a message that starts with a dash');
  const seen = JSON.parse(fs.readFileSync(rec, 'utf8').trim());
  assert.equal(seen.command, 'exec');
  assert.equal(fs.realpathSync(seen.cwd), fs.realpathSync(cwd), 'the turn did not run in the agent\'s folder');
  assert.equal(seen.env.XDG_CONFIG_HOME, musestatus.configHome());
  assert.equal(seen.env.TBH_CREDENTIAL_BACKEND, 'file');
  assert.equal(seen.env.MUSE_LOGIN, '0');
  assert.ok(seen.args.includes('--disable-sandbox'), '#4569: Muse\'s sandbox blocks the agent\'s kosmos reply');
  assert.equal(fs.readFileSync(musefront.modelFile(cwd), 'utf8').trim(), 'muse-spark-test');
}));

test('a Windows host: a signed-out turn fails at once, in words, and GET /api/muse then says signed out', { skip: !WINDOWS && 'a Windows host', timeout: 60000 }, withFakeBin(async () => {
  const cwd = agentFolder('Fin');
  fs.rmSync(musestatus.eventsFolder(), { recursive: true, force: true });
  musestatus.markKosmosSignedIn(Date.now() - 60000);   // an earlier sign-in, so the refusal has something to end
  assert.equal(musestatus.signedIn().signedIn, true, 'CONTROL: signed in before the turn');
  const r = await wm.runMuseTurn({ cwd, message: 'hi', env: fakeMuseEnv({ FAKE_MUSE_MODE: 'signedout' }) });
  assert.equal(r.ok, false);
  assert.equal(r.signedOut, true);
  assert.equal(r.error, wm.SIGNED_OUT_WORDS);
  assert.equal(musestatus.signedIn().signedIn, false, 'the refusal did not end the signed-in answer');
  assert.equal(musestatus.refused(), true);
}));

test('a Windows host: a stop ends the turn\'s whole tree (Muse and what it started)', { skip: !WINDOWS && 'a Windows host', timeout: 60000 }, withFakeBin(async () => {
  const cwd = agentFolder('Gus');
  const pids = path.join(SANDBOX, 'pids-gus.txt');
  let handed = null;
  const p = wm.runMuseTurn({ cwd, message: 'long', env: fakeMuseEnv({ FAKE_MUSE_MODE: 'hang', FAKE_MUSE_PIDS: pids }), onSpawn: (c) => { handed = c; } });
  const until = Date.now() + 20000;
  // Review 3: until the file holds both pids (a plain write can be read half done).
  const both = () => { try { return /^\d+ \d+$/.test(fs.readFileSync(pids, 'utf8').trim()); } catch { return false; } };
  while (!both() && Date.now() < until) await new Promise((res) => setTimeout(res, 50));
  const [own, helper] = fs.readFileSync(pids, 'utf8').trim().split(' ').map(Number);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.ok(alive(own) && alive(helper), 'CONTROL: the tree is running');
  handed.kill();
  const r = await p;
  assert.equal(r.error, muserun.STOPPED);
  const gone = Date.now() + 15000;
  while ((alive(own) || alive(helper)) && Date.now() < gone) await new Promise((res) => setTimeout(res, 100));
  assert.equal(alive(own), false, 'Muse outlived the stop');
  assert.equal(alive(helper), false, 'what Muse started outlived the stop (a plain kill, not the tree)');
}));

/* kosmos#5953 slice 2 (rebuild, 12-01): the supervisor's real start cannot run in a test process (it is the production
   launch), so its two Muse lines are pinned in its source: muse is a per-turn runner there, and live execution is
   allowed at a Muse agent's real start, never in a test process. */
test('kosmos#5953: the Windows supervisor treats muse as per-turn and opens live execution only at a real start', () => {
  const src = fs.readFileSync(path.join(__dirname, 'win32supervisor.js'), 'utf8');
  assert.match(src, /const perTurn = [^;]*\|\| spec\.runner === 'muse';/, 'muse is not a per-turn runner in the supervisor');
  assert.match(src, /if \(spec\.runner === 'muse'\) \{\s*const gate = require\('\.\/live-execution'\);\s*if \(!gate\.inTestProcess\(\)\) gate\.allowLiveExecution\(\);\s*\}/,
    'live execution is not opened at a Muse agent\'s real start, or is opened in a test process');
});

test('kosmos#5953 review 4: the --require option for the fake survives a backslash and a space in its path (runs on any computer)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-reqopt-'));
  try {
    // A folder whose name holds a backslash and a space: on a Mac a backslash is an ordinary name character, so this
    // reproduces what a Windows path meets in NODE_OPTIONS.
    const odd = path.join(dir, process.platform === 'win32' ? 'a b' : 'a\\b c');
    fs.mkdirSync(odd);
    const pre = path.join(odd, 'pre.js');
    fs.writeFileSync(pre, "process.stdout.write('LOADED');\n");
    const run = (opt) => spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8', env: Object.assign({}, process.env, { NODE_OPTIONS: opt }) });
    assert.equal(run(requireOption(pre)).stdout, 'LOADED', 'the fake would not load from a path with a backslash or a space');
    if (process.platform !== 'win32') {
      assert.notEqual(run('--require "' + pre + '"').stdout, 'LOADED', 'CONTROL: plain quotes lose the backslash');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/* Review 5: the arm above tests requireOption; this pins that fakeMuseEnv uses it (an inlined plain-quoted --require would
   leave every Mac test green and break every Windows arm, review 4's regression). */
test('kosmos#5953 review 5: fakeMuseEnv builds its --require with requireOption', () => {
  const src = fs.readFileSync(__filename, 'utf8');
  const body = /function fakeMuseEnv\(extra\) \{([\s\S]*?)\n\}/.exec(src);
  assert.ok(body, 'fakeMuseEnv is not where this pin reads it');
  assert.match(body[1], /requireOption\(FAKE\)/);
  assert.doesNotMatch(body[1], /--require/, 'fakeMuseEnv spells --require itself again');
});

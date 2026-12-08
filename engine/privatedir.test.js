'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* engine/privatedir.js's ownedDir, the copy in bin/agy-report-bridge.js, and the Mac report hook's use of the rule.
 *   node --test engine/privatedir.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { ownedDir } = require('./privatedir');
const bridge = require('../bin/agy-report-bridge');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'privdir-'));
const posix = process.platform !== 'win32';
const mode = (p) => fs.lstatSync(p).mode & 0o777;

test('a new folder is made owner only and used', () => {
  const d = path.join(SB, 'new');
  assert.equal(ownedDir(d), d);
  if (posix) assert.equal(mode(d), 0o700);
});

test('a folder of ours made looser by an earlier version is tightened and used', { skip: !posix }, () => {
  const d = path.join(SB, 'loose');
  fs.mkdirSync(d); fs.chmodSync(d, 0o755);
  assert.equal(ownedDir(d), d);
  assert.equal(mode(d), 0o700);
});

test('a link, a file, and nothing at all are refused, and left as they were', () => {
  const target = path.join(SB, 'target'); fs.mkdirSync(target);
  const link = path.join(SB, 'link'); fs.symlinkSync(target, link);
  const file = path.join(SB, 'file'); fs.writeFileSync(file, 'x');
  assert.equal(ownedDir(link), null);
  assert.equal(ownedDir(file), null);
  assert.equal(ownedDir(''), null);
  assert.equal(ownedDir(undefined), null);
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'the link was replaced');
  assert.equal(fs.readFileSync(file, 'utf8'), 'x', 'the file was changed');
});

test('another user\'s folder is refused', { skip: !posix || process.getuid() === 0 }, () => {
  assert.equal(fs.statSync('/usr').uid === process.getuid(), false, 'precondition: /usr is not this user\'s');
  assert.equal(ownedDir('/usr'), null);
});

test('the bridge\'s copy gives the same answers, case by case, each on its own fixture', () => {
  const kinds = {
    fresh: (d) => d,
    loose: (d) => { fs.mkdirSync(d); if (posix) fs.chmodSync(d, 0o755); return d; },
    none: (d) => { fs.mkdirSync(d); if (posix) fs.chmodSync(d, 0o000); return d; },
    link: (d) => { const t = d + '-t'; fs.mkdirSync(t); fs.symlinkSync(t, d); return d; },
    file: (d) => { fs.writeFileSync(d, 'x'); return d; },
  };
  for (const [kind, make] of Object.entries(kinds)) {
    const a = make(path.join(SB, 'eq-engine-' + kind));
    const b = make(path.join(SB, 'eq-bridge-' + kind));
    const got = [ownedDir(a) === a, bridge.ownedDir(b) === b];
    assert.equal(got[0], got[1], 'they differ on a ' + kind + ' folder');
    if (posix && got[0]) assert.equal(mode(a), 0o700, 'a ' + kind + ' folder was used without being 0700');
  }
  assert.equal(bridge.ownedDir(''), ownedDir(''));
  if (posix && process.getuid() !== 0) assert.equal(bridge.ownedDir('/usr'), ownedDir('/usr'));
});

test('nothing can be made or written under a file, the place a refused folder points', () => {
  assert.throws(() => fs.mkdirSync(path.join(__filename, 'x'), { recursive: true }));
  assert.throws(() => fs.writeFileSync(path.join(__filename, 'x', 'y'), 'z'));
});

/* The Mac hook itself, with TMPDIR at a sandbox whose throttle folder is a link to another folder: the hook still
   exits 0, and nothing reaches the link's target. The control (a sandbox with no link) shows the same event does leave
   its mark in the throttle folder, so an empty target is not an event that writes nothing. */
const HOOK = path.join(__dirname, '..', 'install', 'kosmos-report-hook.sh');
function runHook(tmp, name = 'PreToolUse') {
  const cli = path.join(tmp, 'kosmos');
  /* kosmos#10476: never open this path for writing (ETXTBSY on Linux if a copy still runs); write a new file and rename
     it over the path. The inode check in the test below fails if it is written in place again. */
  const next = cli + '.' + process.pid + '.' + Date.now() + '.next';
  fs.writeFileSync(next, '#!/bin/bash\n[ "$1" = report ] && [ -z "${2:-}" ] && { echo "started working idle needs_you blocked stopped"; exit 0; }\nexit 0\n');
  fs.chmodSync(next, 0o755);
  fs.renameSync(next, cli);
  const event = { hook_event_name: name, tool_name: 'Bash', session_id: 's', cwd: '/w' };
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000,
    env: { ...process.env, KOSMOS_REPORT_CLI: cli, TMPDIR: tmp, KOSMOS_KILL_GUARD: 'off', TMUX_PANE: '%pd1', KOSMOS_AGENT_TOKEN: '', KOSMOS_WAIT_RETRY_S: '0' } });
  assert.equal(r.status, 0, 'the hook always exits 0: ' + r.stderr);
  return r;
}

test('the Mac report hook keeps no state in a throttle folder that is not ours', { skip: !posix }, async () => {
  const control = fs.mkdtempSync(path.join(SB, 'ctl-'));
  fs.mkdirSync(path.join(control, 'kosmos-report-throttle'), { mode: 0o755 });   // as an earlier version left it
  fs.chmodSync(path.join(control, 'kosmos-report-throttle'), 0o755);
  runHook(control);
  const cliIno = fs.statSync(path.join(control, 'kosmos')).ino;
  const kept = path.join(control, 'kosmos-report-throttle');
  assert.ok(fs.existsSync(kept) && fs.readdirSync(kept).length > 0, 'CONTROL: the event left no mark, so the arm below proves nothing');
  assert.equal(mode(kept), 0o700, 'the hook left its folder open to others (it was 0755)');
  /* A Stop's turn-end marks are written in the background: the control waits for one, and the arm below then waits
     as long again (and more) before saying nothing arrived. */
  const started = Date.now();
  runHook(control, 'Stop');
  assert.notEqual(fs.statSync(path.join(control, 'kosmos')).ino, cliIno,
    'kosmos#10476: the stand-in CLI was rewritten in place, which a still-running copy refuses on Linux (ETXTBSY)');
  const seen = path.join(kept, '_pd1.agentseen');
  while (!fs.existsSync(seen) && Date.now() - started < 5000) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(seen), 'CONTROL: the Stop left no background mark, so the Stop arm below proves nothing');
  const took = Date.now() - started;

  const tmp = fs.mkdtempSync(path.join(SB, 'arm-'));
  const elsewhere = fs.mkdtempSync(path.join(SB, 'elsewhere-'));
  fs.symlinkSync(elsewhere, path.join(tmp, 'kosmos-report-throttle'));
  for (const name of ['PreToolUse', 'Stop']) {
    const r = runHook(tmp, name);
    assert.doesNotMatch(r.stderr, /Not a directory/, 'the refused folder made the hook print errors on ' + name);
  }
  await new Promise((r) => setTimeout(r, took * 2 + 500));
  assert.deepEqual(fs.readdirSync(elsewhere), [], 'the hook wrote through a throttle folder that was a link');
});

/* The Node hook (Windows agents) and the Antigravity bridge, with TMPDIR at a sandbox whose folder is a link. */
async function withTmpdir(dir, fn) {
  const was = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try { return await fn(); } finally { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was; }
}
function linkedTmp(name) {
  const tmp = fs.mkdtempSync(path.join(SB, 'tl-'));
  const elsewhere = fs.mkdtempSync(path.join(SB, 'te-'));
  fs.symlinkSync(elsewhere, path.join(tmp, name));
  return { tmp, elsewhere };
}

test('the Node report hook keeps no state in a throttle folder that is not ours', { skip: !posix }, async () => {
  const hook = require('./kosmos-report-hook');
  const io = () => ({
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: 's', cwd: '/w' }),
    env: { TMUX_PANE: '%pd2' }, uid: -1, boardToken: null, now: () => 1000, url: 'http://127.0.0.1:16180',
    stdout: () => {}, stderr: () => {},
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"recorded":true}' }),
  });
  const control = fs.mkdtempSync(path.join(SB, 'nctl-'));
  await withTmpdir(control, () => hook.main(io()));
  const kept = path.join(control, 'kosmos-report-throttle');
  assert.ok(fs.existsSync(kept) && fs.readdirSync(kept).length > 0, 'CONTROL: the event left no mark, so the arm below proves nothing');
  assert.equal(mode(kept), 0o700);
  const { tmp, elsewhere } = linkedTmp('kosmos-report-throttle');
  assert.equal(await withTmpdir(tmp, () => hook.main(io())), 0, 'the hook did not exit 0');
  assert.deepEqual(fs.readdirSync(elsewhere), [], 'the hook wrote through a throttle folder that was a link');
});

test('the Antigravity bridge keeps its marker only in a folder of ours', { skip: !posix }, async () => {
  const control = fs.mkdtempSync(path.join(SB, 'bctl-'));
  const good = await withTmpdir(control, () => bridge.markerFile({}, 4242));
  assert.equal(path.dirname(good), path.join(control, 'kosmos-agy-throttle'), 'CONTROL: the marker is not in its folder');
  const { tmp } = linkedTmp('kosmos-agy-throttle');
  const bad = await withTmpdir(tmp, () => bridge.markerFile({}, 4242));
  assert.ok(!bad.startsWith(path.join(tmp, 'kosmos-agy-throttle')), 'the marker is under a folder that is a link: ' + bad);
  assert.throws(() => fs.writeFileSync(bad, 'x'), 'the marker could be written where it now points');
});

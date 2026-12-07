'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The startup script every agent runs is refreshed when the board starts.
 *
 * 🛑 A FIX TO IT REACHED NOBODY UNTIL SOMEBODY MADE A NEW AGENT. `installSupervisor`
 * had exactly two callers, agent creation and the login-job repair, so on an
 * install where nobody happens to create an agent, an update ships a new
 * supervisor into the bundle and every job goes on running the old copy. The
 * file's own header describes an update model it did not have.
 *
 * ⚠️ THIS RUNS THE REAL SERVER as a child process, because the behaviour under
 * test is a BOOT behaviour: it lives behind `require.main === module`, which is
 * unreachable from a require, and deliberately so.
 */

const SKIP_WIN_CHMOD = require('./test-support/skip-on-win32').skipOnWin32('it makes a file or folder unreadable or unwritable with chmod, which Windows does not enforce, so the failing read or write cannot be made there');   // kosmos#8378
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const REPO = __dirname;
const SOURCE = path.join(REPO, 'bin', 'agent-supervisor.sh');
const store = require('./engine/store');
const { runUntilBanner, whyNoBanner } = require('./test-support/board-child');

function boot(sandbox, extraEnv) {
  /* PORT=0 binds a free port, so a suite run cannot collide with a board the
     operator has open. The child is killed as soon as it has spoken. */
  const child = spawn(process.execPath, [...require('./test-support/faketmux-win').childArgs(), path.join(REPO, 'server.js')], {
    env: {
      ...process.env,
      PORT: '0',
      AGENT_WORKFORCE_DATA: path.join(sandbox, 'data'),
      AGENT_WORKFORCE_WORKERS: path.join(sandbox, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sandbox, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(sandbox, 'projects'), // sandboxed whole (#634)
      AGENT_WORKFORCE_DRY_RUN: '1',
      /* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only
         TMUX_BIN redirects one, so the whole-sandbox guard now requires it. */
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return runUntilBanner(child).then((r) => {
    assert.equal(r.dead, true, 'the board was still running, so deleting its sandbox now would race it');
    return r;
  });
}

test('starting the board puts the current script where the jobs point', async () => {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sup-'));
  const dest = path.join(sb, 'data', store.APP, 'bin', 'agent-supervisor.sh');
  assert.equal(fs.existsSync(dest), false, 'the control is not a control: it was there before we started');
  await boot(sb);
  assert.equal(fs.existsSync(dest), true, 'the board started without installing the script its agents run');
  assert.equal(fs.readFileSync(dest, 'utf8'), fs.readFileSync(SOURCE, 'utf8'));
  // kosmos#8378: Windows keeps no POSIX execute bit (a mode reads 0o666 there), so only the copy is checked on Windows.
  if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o111, 0o111, 'the script is not executable, so every job fails at once');
  fs.rmSync(sb, { recursive: true, force: true });
});

test('an old copy is replaced, which is the whole point', async () => {
  /* The update case: a previous version's script is already sitting there. */
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sup-'));
  const dest = path.join(sb, 'data', store.APP, 'bin', 'agent-supervisor.sh');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, '#!/bin/bash\n# a version from before the fix\n', { mode: 0o755 });
  const before = fs.statSync(dest, { bigint: true }).ino;   // exact: an NTFS id past 2^53 rounds as a number, and two files can read the same (kosmos#9459)
  await boot(sb);
  assert.equal(fs.readFileSync(dest, 'utf8'), fs.readFileSync(SOURCE, 'utf8'), 'the old script survived an update');
  /* ⚠️ A NEW INODE, not an overwrite. Every live agent's supervisor is a bash
     process reading that exact file by offset; rewriting it in place can make a
     running one execute whatever now sits at that offset. */
  assert.notEqual(fs.statSync(dest, { bigint: true }).ino, before, 'the file was rewritten in place under running agents');
  fs.rmSync(sb, { recursive: true, force: true });
});

test('a refresh it cannot do is said, and does not stop the board', { skip: SKIP_WIN_CHMOD }, async () => {
  /* ⚠️ THE FAILURE DIRECTION. A board that refuses to start because it could not
     refresh a script is strictly worse than one running with the previous copy,
     which is the state every install is in today. */
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sup-'));
  const binDir = path.join(sb, 'data', store.APP, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  fs.chmodSync(binDir, 0o500);
  const booted = await boot(sb);
  const { out, err } = booted;
  fs.chmodSync(binDir, 0o700);
  assert.match(out, /Kosmos on http/, whyNoBanner(booted, 'the board refused to start over a script it could not refresh'));
  assert.match(err, /keep the one they have/);
  fs.rmSync(sb, { recursive: true, force: true });
});

test('requiring the module writes nothing', () => {
  /* Same rule as the port: the routing tests require this module, and writing
     files as a side effect of an import is the same class as binding one. */
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sup-'));
  const r = spawnSync(process.execPath, [...require('./test-support/faketmux-win').childArgs(), '-e', `require(${JSON.stringify(path.join(REPO, 'server.js'))})`], {
    env: {
      ...process.env,
      AGENT_WORKFORCE_DATA: path.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: path.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(sb, 'projects'), // sandboxed whole (#634)
      AGENT_WORKFORCE_DRY_RUN: '1',
      /* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only
         TMUX_BIN redirects one, so the whole-sandbox guard now requires it. */
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
    },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(sb, 'data', store.APP, 'bin', 'agent-supervisor.sh')), false,
    'importing the server installed a file');
  fs.rmSync(sb, { recursive: true, force: true });
});

'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9559: a sandboxed board never restarts through the installed `kosmos` CLI. That CLI stops the board in its own
 * home's board.pid, so a sandbox started from a person's installed app would stop the person's board (the Mac/Linux
 * shape of #9557). A stand-in installed layout (bin/kosmos + app/server.js) is built in a temp folder; its bin/kosmos
 * writes a marker with its arguments, so "spawned" is seen, not assumed. The launchctl arm refuses here because the
 * sandbox's LaunchAgents folder holds no board plist, and the Linux arm refuses because the board is sandboxed, so the
 * CLI fallback is the only way the restart could go.
 *
 *   node --test engine/boardrestart-sandbox-9559.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const LAUNCH = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-launch-'));
process.env.AGENT_WORKFORCE_LAUNCH = LAUNCH;   // a sandbox: the board's own job folder is a temp one, with no plist
delete process.env.AGENT_WORKFORCE_SYSTEMD_DIR;

const ROOT = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-restartsandbox-9559-install-'));
const MARK = nodePath.join(ROOT, 'spawned.txt');
fs.mkdirSync(nodePath.join(ROOT, 'bin'));
fs.mkdirSync(nodePath.join(ROOT, 'app'));
fs.writeFileSync(nodePath.join(ROOT, 'app', 'server.js'), '// stand-in\n');
const CLI = nodePath.join(ROOT, 'bin', 'kosmos');
fs.writeFileSync(CLI, '#!/bin/sh\nprintf "%s\\n" "$*" >> "' + MARK + '"\n', { mode: 0o755 });

const board = require('./boardrestart');
const SANDBOX_KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_LAUNCH'];

async function spawnedAfter(ms) { await new Promise((r) => setTimeout(r, ms)); return fs.existsSync(MARK) ? fs.readFileSync(MARK, 'utf8') : ''; }

test('the default lookup finds no installed CLI for a sandbox, whichever folder makes it one; an unsandboxed board finds it', () => {
  assert.equal(board.defaultInstalledCli({}, ROOT), CLI, 'CONTROL: an unsandboxed board must find the stand-in CLI, or this file proves nothing');
  for (const k of SANDBOX_KEYS) assert.equal(board.defaultInstalledCli({ [k]: '/tmp/x' }, ROOT), null, k + ' alone made a sandbox that still found the installed CLI');
});

for (const platform of ['darwin', 'linux']) {
  test(`${platform}: a sandboxed board refuses to restart, says why, and never runs the installed kosmos`, async () => {
    fs.rmSync(MARK, { force: true });
    board.setInstalledCli(() => board.defaultInstalledCli(process.env, ROOT));   // the real rule, pointed at the stand-in
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, false, JSON.stringify(can));
    const r = board.selfRestart(platform, {});
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.equal(await spawnedAfter(400), '', 'the installed kosmos ran from a sandboxed board');
  });

  test(`${platform}: CONTROL, the same board unsandboxed restarts through the installed kosmos (restart --force)`, async () => {
    fs.rmSync(MARK, { force: true });
    board.setInstalledCli(() => board.defaultInstalledCli({}, ROOT));
    const can = board.canSelfRestart(platform);
    assert.equal(can.canRestart, true, JSON.stringify(can));
    assert.equal(can.via, 'kosmos');
    const r = board.selfRestart(platform, {});
    assert.equal(r.ok, true, JSON.stringify(r));
    let seen = '';
    for (let i = 0; i < 40 && !seen; i++) seen = await spawnedAfter(100);
    assert.equal(seen.trim(), 'restart --force', 'the control never ran the stand-in, so the refusal above could be vacuous');
  });
}

test('with the real lookup (nothing injected), a sandboxed board says the sandbox is why, on Mac and Linux', () => {
  // A fresh copy of the module, so no earlier setInstalledCli is in force.
  delete require.cache[require.resolve('./boardrestart')];
  const fresh = require('./boardrestart');
  for (const platform of ['darwin', 'linux']) {
    const can = fresh.canSelfRestart(platform);
    assert.equal(can.canRestart, false, platform + ': ' + JSON.stringify(can));
    assert.equal(can.because, fresh.SANDBOX_NO_RESTART, platform + ': ' + JSON.stringify(can));
  }
});

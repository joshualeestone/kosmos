'use strict';
/* kosmos#10846: setup.sh's uninstall stops, disables and removes this install's agent units, and only those.
   The helper is lifted out of setup.sh (it cannot be sourced: it installs) and RUN against a sandboxed units folder
   and a stub systemctl that records its calls, never the real user manager. The units are written by linuxjob's own
   unitFor, so the ownership match reads the ExecStart form the product writes, not a hand-written copy of it. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const create = require('./create');
const linuxjob = require('./linuxjob');

const SKIP = skipOnWin32('it runs setup.sh\'s uninstall through /bin/bash by an absolute POSIX path, which Windows cannot run');

function shellFns(names) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'install', 'setup.sh'), 'utf8');
  return names.map((n) => {
    const m = src.match(new RegExp('^' + n + '\\(\\) \\{\\n[\\s\\S]*?^\\}$', 'm'));
    assert.ok(m, 'premise: ' + n + ' is in setup.sh');
    return m[0];
  }).join('\n');
}

function run(unitsDir, stubBin, supervisor, extraEnv) {
  const fns = shellFns(['_kosmos_linux_remove_agent_units']);
  return spawnSync('/bin/bash', ['-c', 'info() { printf "%s\\n" "$*"; }\n' + fns +
    '\n_agents_stopped=""\n_kosmos_linux_remove_agent_units "$1"\nprintf "stopped=%s\\n" "$_agents_stopped"', 'sh', supervisor], {
    env: Object.assign({ PATH: stubBin + ':/bin:/usr/bin', HOME: '/nowhere', AGENT_WORKFORCE_SYSTEMD_DIR: unitsDir }, extraEnv || {}),
    encoding: 'utf8',
  });
}

test('the uninstall disables and removes its own agent units and leaves another install\'s', { skip: SKIP }, () => {
  const units = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-bin-'));
  try {
    const log = path.join(bin, 'calls');
    fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "' + log + '"\nexit 0\n', { mode: 0o755 });
    // Ours: the unit linuxjob writes today, so its ExecStart names create.supervisorPath().
    const ours = linuxjob.unitName('Leo');
    fs.writeFileSync(path.join(units, ours), linuxjob.unitFor('Leo', '/usr/bin/claude', '/usr/bin/tmux', '', '', 'claude'));
    fs.mkdirSync(path.join(units, 'default.target.wants'));
    fs.symlinkSync(path.join(units, ours), path.join(units, 'default.target.wants', ours));
    // Another install's: same shape, another supervisor.
    const theirs = 'kosmos-agent-Mona.service';
    const other = fs.readFileSync(path.join(units, ours), 'utf8').split(create.supervisorPath()).join('/srv/other/bin/agent-supervisor.sh');
    assert.notEqual(other, fs.readFileSync(path.join(units, ours), 'utf8'), 'premise: the unit names the supervisor');
    fs.writeFileSync(path.join(units, theirs), other);

    const r = run(units, bin, create.supervisorPath());
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /stopped=yes/);
    assert.ok(!fs.existsSync(path.join(units, ours)), 'our unit is removed');
    assert.ok(!fs.existsSync(path.join(units, 'default.target.wants', ours)) &&
      !fs.lstatSync(path.join(units, 'default.target.wants')).isFile(), 'its enable link is removed');
    assert.ok(fs.existsSync(path.join(units, theirs)), 'another install\'s unit is left');
    assert.match(r.stdout, /leaving the background service for Mona/);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.deepEqual(calls, ['--user disable --now ' + ours, '--user daemon-reload'], calls.join(' | '));
  } finally {
    fs.rmSync(units, { recursive: true, force: true });
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test('a sandboxed run with only AGENT_WORKFORCE_LAUNCH set never calls systemctl, and still removes the sandbox\'s files', { skip: SKIP }, () => {
  const units = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-sb-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-sbbin-'));
  try {
    const log = path.join(bin, 'calls');
    fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "' + log + '"\nexit 0\n', { mode: 0o755 });
    const ours = linuxjob.unitName('Leo');
    fs.writeFileSync(path.join(units, ours), linuxjob.unitFor('Leo', '/usr/bin/claude', '/usr/bin/tmux', '', '', 'claude'));
    // HOME points the default units folder at the sandbox, and AGENT_WORKFORCE_SYSTEMD_DIR is unset: the gate that
    // keeps a sandboxed uninstall away from the real user manager.
    const fns = shellFns(['_kosmos_linux_remove_agent_units']);
    fs.mkdirSync(path.join(units, '.config', 'systemd', 'user'), { recursive: true });
    fs.renameSync(path.join(units, ours), path.join(units, '.config', 'systemd', 'user', ours));
    const r = spawnSync('/bin/bash', ['-c', 'info() { :; }\n' + fns + '\n_kosmos_linux_remove_agent_units "$1"', 'sh', create.supervisorPath()], {
      env: { PATH: bin + ':/bin:/usr/bin', HOME: units, AGENT_WORKFORCE_LAUNCH: units }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!fs.existsSync(path.join(units, '.config', 'systemd', 'user', ours)), 'the sandbox\'s unit file is removed');
    assert.ok(!fs.existsSync(log), 'systemctl was called: ' + (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''));
  } finally {
    fs.rmSync(units, { recursive: true, force: true });
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

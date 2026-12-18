'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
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
  const fns = shellFns(['_kosmos_unit_session_name', '_kosmos_linux_remove_agent_units']);
  // set -eu, as setup.sh runs (line 102): a step that aborts the uninstall must fail here too.
  return spawnSync('/bin/bash', ['-c', 'set -eu; set -o pipefail\ninfo() { printf "%s\\n" "$*"; }\n' + fns +
    '\n_agents_stopped=""\n_kosmos_linux_remove_agent_units "$1"\nprintf "stopped=%s\\n" "$_agents_stopped"\nprintf "other=[%s]\\n" "${_kt_other:-}"\nprintf "gone=[%s]\\n" "${_kt_unitgone:-}"', 'sh', supervisor], {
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
    // readdir, not existsSync: the link dangles once the unit file is gone, and existsSync follows it (review 1).
    assert.deepEqual(fs.readdirSync(path.join(units, 'default.target.wants')), [], 'its enable link is removed');
    assert.ok(fs.existsSync(path.join(units, theirs)), 'another install\'s unit is left');
    assert.match(r.stdout, /leaving the background service for Mona: it does not run this install's supervisor/);
    // kosmos#11447: its session is kept from the session sweep (its unit would start it again); ours is not.
    assert.match(r.stdout, /other=\[Mona\n\]/, 'another install\'s unit did not keep its session from the sweep');
    assert.match(r.stdout, /gone=\[Leo\n\]/, 'the removed unit\'s session is not recorded, so the sweep says it had no job');
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.deepEqual(calls, ['--user disable --now ' + ours, '--user daemon-reload'], calls.join(' | '));
  } finally {
    fs.rmSync(units, { recursive: true, force: true });
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test('a sandboxed run with only AGENT_WORKFORCE_LAUNCH set reads only the sandbox\'s units folder and never calls systemctl', { skip: SKIP }, () => {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-sb-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-home-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-sbbin-'));
  try {
    const log = path.join(bin, 'calls');
    fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "' + log + '"\nexit 0\n', { mode: 0o755 });
    const ours = linuxjob.unitName('Leo');
    const unit = linuxjob.unitFor('Leo', '/usr/bin/claude', '/usr/bin/tmux', '', '', 'claude');
    // The sandbox's own folder, where linuxjob.defaultSystemdDir puts a sandbox's units (review 1).
    const sbDir = path.join(sb, 'systemd', 'user');
    fs.mkdirSync(sbDir, { recursive: true });
    fs.writeFileSync(path.join(sbDir, ours), unit);
    // The person's REAL folder, with a unit of the same name naming the same supervisor: it must not be read at all.
    const realDir = path.join(home, '.config', 'systemd', 'user');
    fs.mkdirSync(realDir, { recursive: true });
    fs.writeFileSync(path.join(realDir, ours), unit);
    const fns = shellFns(['_kosmos_unit_session_name', '_kosmos_linux_remove_agent_units']);
    const r = spawnSync('/bin/bash', ['-c', 'set -eu; set -o pipefail\ninfo() { printf "%s\\n" "$*"; }\n' + fns + '\n_kosmos_linux_remove_agent_units "$1"', 'sh', create.supervisorPath()], {
      env: { PATH: bin + ':/bin:/usr/bin', HOME: home, AGENT_WORKFORCE_LAUNCH: sb }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!fs.existsSync(path.join(sbDir, ours)), 'the sandbox\'s unit file is removed');
    assert.ok(fs.existsSync(path.join(realDir, ours)), 'the real folder\'s unit is untouched');
    assert.doesNotMatch(r.stdout, /leaving/, 'the real folder was read: ' + r.stdout);
    assert.ok(!fs.existsSync(log), 'systemctl was called: ' + (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''));
  } finally {
    for (const d of [sb, home, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});

for (const c of [
  { why: 'the user bus is unreachable', rc: 1, err: 'Failed to connect to bus: No such file or directory', kept: true },
  { why: 'systemd says it has no such unit (exit 5)', rc: 5, err: 'Failed to disable unit: something', kept: false },
  { why: 'systemd says the unit file does not exist', rc: 1, err: 'Failed to disable unit: Unit file kosmos-agent-Leo.service does not exist.', kept: false },
  // Review 3: more than one word between "Unit" and the phrase is not systemd saying it lacks the unit.
  { why: 'the phrase is not right after the unit name', rc: 1, err: 'Unit kosmos-agent-Leo.service is masked; another thing not found', kept: true },
  { why: 'the name and the phrase are on two lines', rc: 1, err: 'Unit kosmos-agent-Leo.service is masked\\nother not found', kept: true },
]) {
  test('a failed stop keeps the unit only when the unit may still be running: ' + c.why, { skip: SKIP }, () => {
    const units = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-f-'));
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'unitstop-10846-fbin-'));
    try {
      const log = path.join(bin, 'calls');
      fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "' + log + '"\ncase "$*" in *disable*) printf \'%b\\n\' \'' + c.err + '\' >&2; exit ' + c.rc + ';; esac\nexit 0\n', { mode: 0o755 });
      const ours = linuxjob.unitName('Leo');
      fs.writeFileSync(path.join(units, ours), linuxjob.unitFor('Leo', '/usr/bin/claude', '/usr/bin/tmux', '', '', 'claude'));
      // A timeout in the stub folder records that the stop is capped at 30 s, then runs the command it was given.
      fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\nprintf \'timeout %s\\n\' "$1" >> "' + log + '"\nshift\nexec "$@"\n', { mode: 0o755 });
      const r = run(units, bin, create.supervisorPath());
      assert.equal(r.status, 0, 'the uninstall goes on under set -eu: ' + r.stderr);
      assert.equal(fs.readFileSync(log, 'utf8').split('\n')[0], 'timeout 30', 'the stop is capped at 30 s');
      assert.ok(r.stdout.indexOf('stopping the background service for Leo') > -1 &&
        r.stdout.indexOf('stopping the background service for Leo') < r.stdout.search(/could not stop|removing the background/), 'it says it is stopping before it waits');
      assert.equal(fs.existsSync(path.join(units, ours)), c.kept, r.stdout);
      if (c.kept) {
        assert.match(r.stdout, /could not stop the background service for Leo, so it is kept/);
        assert.match(r.stdout, /other=\[Leo\n\]/, 'kosmos#11447: a kept unit keeps its session from the sweep');
        assert.match(r.stdout, /stopped=yes/, 'a kept unit still counts as this install\'s, as the plist loop does');
        assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['timeout 30', '--user disable --now ' + ours], 'no daemon-reload when nothing was removed');
      } else {
        assert.match(r.stdout, /removing the background service for Leo/);
        assert.match(r.stdout, /other=\[\]/, 'a removed unit leaves its session to the sweep');
      }
    } finally {
      fs.rmSync(units, { recursive: true, force: true });
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
}

test('the uninstall calls the step on Linux with this install\'s supervisor (review 1: the lifted function alone does not prove the call)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'install', 'setup.sh'), 'utf8');
  const sup = src.match(/^\s*_supervisor_ours="(.+)"$/m);
  assert.ok(sup && /agent-supervisor\.sh$/.test(sup[1]), 'premise: setup.sh names this install\'s supervisor');
  assert.match(src, /if \[ "\$\(uname -s\)" = "Linux" \]; then _kosmos_linux_remove_agent_units "\$_supervisor_ours"; fi/);
  assert.ok(src.indexOf('_supervisor_ours="') < src.lastIndexOf('_kosmos_linux_remove_agent_units "$_supervisor_ours"'), 'the call comes after the supervisor is named');
});

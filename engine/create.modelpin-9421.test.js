'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9421: a MODEL switch rewrites a Codex agent's launch job, and the switch restarts it on the program that job
 * names. Once Kosmos's pinned Codex is installed (resolveBin answers the managed Codex, present, not stale, not
 * installing), the switch writes THAT program, but only for a job whose own Codex reads OLDER than the pin, so a switch
 * to a model that older Codex refuses lands on the pin. Every other case keeps the job's own path. Tested on a real
 * launch job (test-support/jobfixture), read back with
 * create.readJob, which is what the supervisor runs.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-modelpin-9421-'));
for (const d of ['home', 'workers', 'launch', 'data', 'runners']) fs.mkdirSync(path.join(SANDBOX, d), { recursive: true });
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(SANDBOX, 'launch', 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
const test = require('node:test');
test.after(() => { require('../test-support/remove-tree').removeTree(SANDBOX); });
const assert = require('node:assert/strict');
const create = require('./create');
const runners = require('./runners');
const jobfix = require('../test-support/jobfixture');

const NPM = '/opt/homebrew/bin/codex';
const MANAGED = path.join(SANDBOX, 'runners', 'openai', 'codex');
const TMUX_BIN = path.join(SANDBOX, 'tmux');
fs.writeFileSync(TMUX_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const PLAT = process.platform;
const WIN = PLAT === 'win32';

function job(name, bin, model, runner = 'codex') {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, bin, TMUX_BIN, model, path.join(SANDBOX, 'home', '.codex-work'), runner), 'utf8');
}

/* The runner installer, stood in: resolveBin, installing and installedVersion answer for 'openai' ONLY, and the
   person's Codex version only for the path the fixture names, so a read under a wrong key throws instead of passing.
   `calls` counts every read, for the test that a Claude job asks nothing. */
let calls = 0;
const versionAsked = [];   // every path the version read was asked about
function withCodex(answer, installing, fn, versions, realVersionRead) {
  const v = Object.assign({ theirs: '0.149.1', pin: '0.169.0' }, versions);
  const saved = { rb: runners.resolveBin, inst: runners.installing, lv: runners.legacyCodexVersion, iv: runners.installedVersion };
  runners.resolveBin = (p) => { calls += 1; if (p !== 'openai') throw new Error(`resolveBin asked for ${p}`); return answer; };
  runners.installing = (p) => { calls += 1; if (p !== 'openai') throw new Error(`installing asked for ${p}`); return installing === true; };
  if (!realVersionRead) runners.legacyCodexVersion = (bin) => { calls += 1; versionAsked.push(bin); if (bin !== NPM) throw new Error(`version asked for ${bin}`); return v.theirs; };
  runners.installedVersion = (p) => { calls += 1; if (p !== 'openai') throw new Error(`installedVersion asked for ${p}`); return v.pin; };
  try { return fn(); } finally { runners.resolveBin = saved.rb; runners.installing = saved.inst; runners.legacyCodexVersion = saved.lv; runners.installedVersion = saved.iv; }
}
const PINNED = { bin: MANAGED, present: true, managed: true, overridden: false };

test('a model switch on a Codex job writes the pinned Codex once it is installed, and keeps the model and account', { skip: WIN }, () => {
  const n = 'mp9421-move';
  job(n, NPM, 'gpt-5.6-sol');
  const before = create.readJob(n);
  assert.equal(before.claude, NPM, 'CONTROL: the fixture names the person\'s Codex');
  const r = withCodex(PINNED, false, () => create.setModel(n, 'gpt-6-astra', { platform: PLAT }));
  assert.equal(r.outcome, 'created', r.because);
  const after = create.readJob(n);
  assert.equal(after.claude, MANAGED);
  assert.equal(after.model, 'gpt-6-astra');
  assert.equal(after.configDir, before.configDir);
  assert.equal(after.tmux, before.tmux);
  assert.equal(after.runner, 'codex');
});

test('CONTROLS: no managed Codex, a stale one, one still installing, an override, or a resolveBin that throws keeps the job\'s path', { skip: WIN }, () => {
  const cases = [
    ['absent', { bin: MANAGED, present: false, managed: true, overridden: false }, false],
    ['stale', { bin: MANAGED, present: true, managed: true, stale: true, overridden: false }, false],
    ['installing', PINNED, true],
    ['theirs', { bin: NPM, present: true, managed: false, overridden: false }, false],
    ['override-not-managed', { bin: '/x/codex', present: true, managed: false, overridden: true }, false],
    ['relative', { bin: 'codex', present: true, managed: true, overridden: false }, false],
  ];
  for (const [label, answer, installing] of cases) {
    const n = `mp9421-${label}`;
    job(n, NPM, 'gpt-5.6-sol');
    const r = withCodex(answer, installing, () => create.setModel(n, 'gpt-6-astra', { platform: PLAT }));
    assert.equal(r.outcome, 'created', `${label}: ${r.because}`);
    assert.equal(create.readJob(n).claude, NPM, label);
    assert.equal(create.readJob(n).model, 'gpt-6-astra', `${label}: the model still changes`);
  }
  // The person's Codex at or past the pin, or a version that cannot be read on either side: a working agent stays.
  for (const [label, versions] of [['newer', { theirs: '0.170.0' }], ['same', { theirs: '0.169.0' }], ['unreadable', { theirs: null }], ['no-installed-version', { pin: null }]]) {
    const m = `mp9421-v-${label}`;
    job(m, NPM, 'gpt-5.6-sol');
    assert.equal(withCodex(PINNED, false, () => create.setModel(m, 'gpt-6-astra', { platform: PLAT }), versions).outcome, 'created', label);
    assert.equal(create.readJob(m).claude, NPM, `version ${label}`);
  }
  const n = 'mp9421-throws';
  job(n, NPM, 'gpt-5.6-sol');
  const rb = runners.resolveBin;
  runners.resolveBin = () => { throw new Error('boom'); };
  try { assert.equal(create.setModel(n, 'gpt-6-astra', { platform: PLAT }).outcome, 'created'); } finally { runners.resolveBin = rb; }
  assert.equal(create.readJob(n).claude, NPM);
});

test('the provider-switch route\'s state: a job just pointed at a STALE managed Codex keeps it, and a relative job is never read', { skip: WIN }, () => {
  // server.js runs setProvider (binPaths -> resolveBin as it comes, a stale managed Codex included), then setModel.
  const n = 'mp9421-provider-stale';
  job(n, MANAGED, 'gpt-5.6-sol');
  const stale = { bin: MANAGED, present: true, managed: true, stale: true, overridden: false };
  assert.equal(withCodex(stale, false, () => create.setModel(n, 'gpt-6-astra', { platform: PLAT })).outcome, 'created');
  assert.equal(create.readJob(n).claude, MANAGED);
  // A job naming a bare `codex`: kept, and its version is never asked (the stub throws on any path but NPM).
  const r = 'mp9421-relative-job';
  job(r, 'codex', 'gpt-5.6-sol');
  versionAsked.length = 0;
  assert.equal(withCodex(PINNED, false, () => create.setModel(r, 'gpt-6-astra', { platform: PLAT })).outcome, 'created');
  assert.equal(create.readJob(r).claude, 'codex');
  assert.deepEqual(versionAsked, [], 'a relative path is never read for a version');
});

test('a Claude job\'s model switch never asks for or writes the Codex runner', { skip: WIN }, () => {
  const n = 'mp9421-claude';
  const CLAUDE = path.join(SANDBOX, 'claude-bin');
  job(n, CLAUDE, null, 'claude');
  const key = create.modelsFor('anthropic')[0].key;
  calls = 0;
  const r = withCodex(PINNED, false, () => create.setModel(n, key, { platform: PLAT }));
  assert.equal(r.outcome, 'created', r.because);
  assert.equal(create.readJob(n).claude, CLAUDE);
  assert.equal(calls, 0, 'nothing about the Codex runner was asked');
});

test('codexRunnerForSwitch: Windows and a missing job keep what the job names', () => {
  withCodex(PINNED, false, () => {
    // The same job and answers that move it off Windows (the control below): only the Windows rule keeps it.
    assert.equal(create.codexRunnerForSwitch({ runner: 'codex', claude: NPM }, 'win32'), NPM);
    assert.equal(create.codexRunnerForSwitch({ runner: 'codex', claude: NPM }, 'darwin'), MANAGED, 'CONTROL: the same job off Windows moves');
    assert.equal(create.codexRunnerForSwitch(null, 'darwin'), null);
  });
});

/* The real version read (runners.legacyCodexVersion) on a person's npm Codex laid out as npm lays it out, with the
   platform-suffixed version npm writes for a native build: older than the pin moves, newer stays. */
function npmCodex(version) {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'npm-'));
  const pkg = path.join(root, 'lib', 'node_modules', '@openai', 'codex');
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version }));
  fs.writeFileSync(path.join(pkg, 'bin', 'codex.js'), '#!/usr/bin/env node\n', { mode: 0o755 });
  fs.mkdirSync(path.join(root, 'bin'));
  fs.symlinkSync(path.join('..', 'lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), path.join(root, 'bin', 'codex'));
  return path.join(root, 'bin', 'codex');
}
test('end to end with the real version read: an npm Codex older than the pin moves, a newer one stays', { skip: WIN }, () => {
  for (const [label, version, moves] of [['old', '0.149.1', true], ['suffixed', '0.149.1-darwin-arm64', true], ['newer', '0.170.0', false]]) {
    const bin = npmCodex(version);
    assert.equal(runners.legacyCodexVersion(bin) === null, false, `CONTROL ${label}: the real read sees the fixture`);
    const n = `mp9421-e2e-${label}`;
    job(n, bin, 'gpt-5.6-sol');
    assert.equal(withCodex(PINNED, false, () => create.setModel(n, 'gpt-6-astra', { platform: PLAT }), {}, true).outcome, 'created', label);
    assert.equal(create.readJob(n).claude, moves ? MANAGED : bin, label);
  }
});

'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9880 review 3: the WHOLE sweep, not its parts. The real status.snapshot() over fixture panes
 * (test-support/fleet.js builds the pane lines, so the real parser reads them), a sandboxed store, and
 * Codex session files written the way codex-cli 0.149.1 wrote a refused turn on 2026-12-06.
 * The other #9880 file pins the rule; this one pins that the sweep applies it to a real card.
 *
 * Everything the engine reads or writes is under one sandbox folder, set before the engine loads.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-codexsweep-')));
process.env.AGENT_WORKFORCE_HOME = SB;
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, 'config');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SB, 'LaunchAgents');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(SB, 'LaunchAgents', 'systemd', 'user');
process.env.AGENT_WORKFORCE_CODEX_HOME = path.join(SB, 'codex-home');
process.env.KOSMOS_WORKERS_ROOT = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
delete process.env.CODEX_HOME;
delete process.env.TMUX;        // a test must not inherit the runner's tmux
delete process.env.TMUX_PANE;
for (const k of ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_CONFIG_ROOT', 'AGENT_WORKFORCE_LAUNCH', 'AGENT_WORKFORCE_CODEX_HOME', 'AGENT_WORKFORCE_WORKERS']) fs.mkdirSync(process.env[k], { recursive: true });

const jobfix = require('../test-support/jobfixture');
const fleet = require('../test-support/fleet');
const status = require('./status');
const create = require('./create');
const selfreport = require('./selfreport');
const subscription = require('./subscription');

const failedAtMs = Date.now() - 120 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const head = (name, wd) => [
  { type: 'session_meta', timestamp: iso(failedAtMs - 30000), payload: { session_id: 's-' + name, cwd: wd, cli_version: '0.149.1', model_provider: 'openai' } },
  { type: 'event_msg', timestamp: iso(failedAtMs - 20000), payload: { type: 'task_started', model_context_window: 272000 } },
];
const failedEnd = { type: 'event_msg', timestamp: iso(failedAtMs), payload: { type: 'task_complete', last_agent_message: null, error: { message: 'unexpected status 401 Unauthorized: a sentence from the API', codex_error_info: 'other' } } };
const goodEnd = { type: 'event_msg', timestamp: iso(failedAtMs), payload: { type: 'task_complete', last_agent_message: 'done' } };

function codexAgent(name, end) {
  const wd = create.workerDir(name);
  fs.mkdirSync(wd, { recursive: true });
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  const job = jobfix.jobPath(name);
  assert.ok(job.startsWith(SB), 'the job is written inside the sandbox');
  fs.writeFileSync(job, jobfix.jobFor(name, path.join(SB, 'claude'), path.join(SB, 'tmux'), null, null, 'codex'), 'utf8');
  const old = (failedAtMs - 3600 * 1000) / 1000;
  fs.utimesSync(job, old, old);   // the job is older than the session: only a restart could end the block
  const day = path.join(process.env.AGENT_WORKFORCE_CODEX_HOME, 'sessions', '2026', '12', '06');
  fs.mkdirSync(day, { recursive: true });
  const file = path.join(day, 'rollout-2026-12-06T21-56-00-' + name + '.jsonl');
  fs.writeFileSync(file, [...head(name, wd), end].map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
}

function sweep(specs, sessions) {
  const text = specs.map(fleet.line).join('\n');
  const screens = new Map(specs.map((s) => [s.session + ':' + s.pane, s.screen]));
  status.setPaneSource(() => text);
  status.setCreatedSource(() => []);
  status.setPaneCapture((target) => (screens.has(target) ? screens.get(target) : null));
  status.setSessionSource(() => sessions);
  return status.snapshot();
}
const cardOf = (snap, name) => snap.agents.find((a) => a.sessionName === name);

test('#9880: the sweep shows a Codex agent whose last turn failed as blocked, ends it at a restart or a new turn, and writes nothing', (t) => {
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  t.after(() => { try { fleet.restore(); } catch { /* nothing to restore */ } status.setSessionSource(null); subscription.setRunner(null); });

  const refusedFile = codexAgent('refused', failedEnd);
  codexAgent('healthy', goodEnd);
  codexAgent('restarted', failedEnd);
  const specs = ['refused', 'healthy', 'restarted'].map((n) => fleet.agent(n, { runner: 'codex', state: 'idle', command: 'codex' }));
  // The session is not named as the card is (the suffix every fleet agent's session carries), or this test would not
  // have seen review 2's defect.
  for (const s of specs) assert.notEqual(s.session, s.name, 'the fixture names sessions as it names cards; the restart arm below would prove nothing');
  const before = Math.floor((failedAtMs - 1800 * 1000) / 1000);
  const after = Math.floor((failedAtMs + 30 * 1000) / 1000);
  const sessions = specs.map((s) => s.session + '\t' + (s.name === 'restarted' ? after : before)).join('\n') + '\nrestarted\t' + before + '\n';

  let snap = sweep(specs, sessions);
  const refused = cardOf(snap, 'refused');
  assert.equal(refused.state, status.STATE.BLOCKED);
  assert.equal(refused.because, 'Its last turn failed, so it is not answering: 401 other');
  assert.equal(JSON.stringify(refused).includes('a sentence from the API'), false, 'the API sentence is nowhere on the card');
  // CONTROL: the same agent with a turn that ended well is not blocked.
  assert.notEqual(cardOf(snap, 'healthy').state, status.STATE.BLOCKED);
  // Restarted since the failure (its session is newer; a decoy session with the bare name is older): not blocked.
  assert.notEqual(cardOf(snap, 'restarted').state, status.STATE.BLOCKED);

  // A new turn starts: the block ends at the next sweep.
  fs.appendFileSync(refusedFile, JSON.stringify({ type: 'event_msg', timestamp: iso(Date.now()), payload: { type: 'task_started' } }) + '\n');
  snap = sweep(specs, sessions);
  assert.notEqual(cardOf(snap, 'refused').state, status.STATE.BLOCKED);

  // Nothing was filed in any agent's record.
  for (const n of ['refused', 'healthy', 'restarted']) assert.equal(selfreport.read(n).found, false, n);
});

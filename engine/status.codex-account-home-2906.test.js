'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #2906/#4592: the Codex Memory reader must resolve each agent's OWN runtime home.
 *
 * The status reader runs under the board process's CODEX_HOME. Before this fix
 * `status.readCodexSession` called `codexsession.read(dir)` with no home, so it
 * walked only the board process's sessions tree; a multi-account OpenAI agent,
 * whose rollout lives under its OWN account home, read `found:false` ("Not yet
 * read") even while active. #2906 threaded the target agent's account home into
 * the read. #4592 gives each managed agent a private runtime home, so the reader
 * now prefers that home after its first isolated launch and keeps the account
 * home only as a migration fallback before that directory exists.
 *
 * The sandbox keeps four DISTINCT homes so a wrong read is detectable:
 *   HOME_BOARD   the board process's own account (codexsession default HOME())
 *   HOME_DEFAULT the default-agent account (defaultAgentCodexHome())
 *   HOME_B/HOME_C two explicit per-agent account homes
 */

const test = require('node:test');
const jobfix = require('../test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'codexhome2906-')));
const HOME_BOARD = path.join(SB, '.codex-board');
const HOME_DEFAULT = path.join(SB, '.codex'); // = AGENT_WORKFORCE_HOME/.codex
const HOME_B = path.join(SB, '.codex-b');
const HOME_C = path.join(SB, '.codex-c');
const CONFIG_ROOT = path.join(SB, '.claude');
fs.mkdirSync(path.join(CONFIG_ROOT, 'projects'), { recursive: true });
const STORE = path.join(SB, 'Library', 'Application Support', 'AgentWorkforce');
fs.mkdirSync(STORE, { recursive: true });

/* Board HOME() must DIFFER from defaultAgentCodexHome() so test 3 is meaningful.
   codexupdate.defaultHome() reads AGENT_WORKFORCE_CODEX_HOME || CODEX_HOME || HOME/.codex;
   defaultAgentCodexHome() reads AGENT_WORKFORCE_CODEX_HOME || HOME/.codex. So leave
   AGENT_WORKFORCE_CODEX_HOME UNSET, point CODEX_HOME at the board account, and let
   AGENT_WORKFORCE_HOME drive the default-agent account. */
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
process.env.CODEX_HOME = HOME_BOARD;
process.env.AGENT_WORKFORCE_HOME = SB;
process.env.AGENT_WORKFORCE_CONFIG_ROOT = CONFIG_ROOT;
process.env.AGENT_WORKFORCE_DATA = STORE;
// #3347 (sibling of #3011): sandbox AGENT_WORKFORCE_LAUNCH so create.plistPath
// writes agent plists into the sandbox, never the operator's real
// ~/Library/LaunchAgents (which would spawn phantom codex* agents on the board).
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SB, 'LaunchAgents');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });

const store = require('./store');
const status = require('./status');
const codexsession = require('./codexsession');
const create = require('./create');
const codexruntime = require('./codexruntime');

const CLAUDE_BIN = path.join(SB, 'claude');
const TMUX_BIN = path.join(SB, 'tmux');

/** Write a rollout under `home` for launch folder `cwd`. `used` null = no completed turn. */
function writeRolloutIn(home, cwd, used, window) {
  const day = path.join(home, 'sessions', '2026', '09', '12');
  fs.mkdirSync(day, { recursive: true });
  const rows = [
    { type: 'session_meta', timestamp: '2026-09-12T10:00:00.000Z',
      payload: { session_id: `s-${path.basename(home)}-${used}`, cwd, cli_version: '0.149.0', model_provider: 'openai' } },
    { type: 'event_msg', timestamp: '2026-09-12T10:00:01.000Z',
      payload: { type: 'task_started', model_context_window: window } },
  ];
  if (used != null) {
    rows.push({ type: 'response_item', timestamp: '2026-09-12T10:00:02.000Z', payload: { type: 'message' } });
    rows.push({ type: 'event_msg', timestamp: '2026-09-12T10:00:03.000Z',
      payload: { type: 'token_count', info: {
        total_token_usage: { input_tokens: used, total_tokens: used + 5 },
        last_token_usage: { input_tokens: used, total_tokens: used + 5 } } } });
  }
  /* Deterministic per (home, cwd): one rollout file per session, so re-writing the
     same session with a completed turn OVERWRITES it (test 7), matching how a real
     rollout is a single appended-to file rather than a new file per turn. Distinct
     homes and distinct workdirs still get distinct files. */
  const file = path.join(day, `rollout-2026-09-12T10-00-00-${path.basename(home)}-${path.basename(cwd)}.jsonl`);
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
}

/** Give `name` a resolvable workdir (profile) and a codex launch job (configDir = its account home, or null). */
function codexAgent(name, workdir, configDir) {
  fs.mkdirSync(workdir, { recursive: true });
  store.writeProfile(name, { dir: workdir, provider: 'openai' });
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.writeFileSync(
    jobfix.jobPath(name),
    jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, configDir, 'codex'),
    'utf8',
  );
}

function runtimeHome(name) { return codexruntime.forAgent(name); }

test('#4592: a relaunched agent reads its private runtime rollout, never the account-home decoy', () => {
  const wd = path.join(SB, 'work', 'runtimeprobe');
  codexAgent('runtimeprobe', wd, HOME_B);
  writeRolloutIn(runtimeHome('runtimeprobe'), wd, 15459, 258400);
  writeRolloutIn(HOME_B, wd, 99999, 258400);
  const ctx = status.readCodexContext('runtimeprobe');
  assert.equal(ctx.tokens, 15459, 'read the private runtime home, not the selected account home');
});

test('#4592: an existing agent not relaunched yet falls back to its selected account home', () => {
  const wd = path.join(SB, 'work', 'legacyprobe');
  codexAgent('legacyprobe', wd, HOME_C);
  writeRolloutIn(HOME_C, wd, 24591, 258400);
  assert.equal(fs.existsSync(runtimeHome('legacyprobe')), false, 'premise: runtime home has not been created');
  assert.equal(status.readCodexContext('legacyprobe').tokens, 24591);
});

test('#2906/1: an explicit account home reads only that home, never the board process account', () => {
  const wd = path.join(SB, 'work', 'beta');
  codexAgent('beta', wd, HOME_B);
  writeRolloutIn(HOME_B, wd, 44504, 258400);      // the truth, under beta's own account
  writeRolloutIn(HOME_BOARD, wd, 99999, 258400);  // a decoy at the SAME workdir in the board account
  const ctx = status.readCodexContext('beta');
  assert.equal(ctx.tokens, 44504, 'read beta account (B), not the board account decoy');
  assert.equal(ctx.notYet, false);
});

test('#2906/2: two Codex agents on separate homes each get their own usage in one snapshot', () => {
  const wg = path.join(SB, 'work', 'gamma');
  const wd = path.join(SB, 'work', 'delta');
  codexAgent('gamma', wg, HOME_B);
  codexAgent('delta', wd, HOME_C);
  writeRolloutIn(HOME_B, wg, 11111, 258400);
  writeRolloutIn(HOME_C, wd, 22222, 258400);
  assert.equal(status.readCodexContext('gamma').tokens, 11111, 'gamma reads HOME_B');
  assert.equal(status.readCodexContext('delta').tokens, 22222, 'delta reads HOME_C');
});

test('#2906/3: a null-configDir agent resolves through defaultAgentCodexHome(), not the board CODEX_HOME', () => {
  // Guard the premise: the board home and the default-agent home are genuinely different.
  assert.notEqual(create.defaultAgentCodexHome(), HOME_BOARD, 'test needs distinct board vs default homes');
  const wd = path.join(SB, 'work', 'echo');
  codexAgent('echo', wd, null);                    // default-account agent
  writeRolloutIn(HOME_DEFAULT, wd, 33333, 258400); // truth under the default-agent account
  writeRolloutIn(HOME_BOARD, wd, 88888, 258400);   // decoy under the board account
  const ctx = status.readCodexContext('echo');
  assert.equal(ctx.tokens, 33333, 'read defaultAgentCodexHome(), not the board CODEX_HOME');
});

test('#2906/4: a missing or malformed launch job FAILS CLOSED and never reads the board account', () => {
  // No plist at all -> readJob returns null.
  const wd = path.join(SB, 'work', 'foxtrot');
  fs.mkdirSync(wd, { recursive: true });
  store.writeProfile('foxtrot', { dir: wd, provider: 'openai' });
  writeRolloutIn(HOME_BOARD, wd, 77777, 258400);   // a real rollout in the board account
  const ctx = status.readCodexContext('foxtrot');
  assert.equal(ctx.tokens, null, 'no job -> no leak of the board account rollout');

  // A malformed plist (readJob refuses it) -> also fail closed.
  const wm = path.join(SB, 'work', 'malformed');
  fs.mkdirSync(wm, { recursive: true });
  store.writeProfile('malformed', { dir: wm, provider: 'openai' });
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.writeFileSync(jobfix.jobPath('malformed'), '<plist/>', 'utf8');
  writeRolloutIn(HOME_BOARD, wm, 66666, 258400);
  assert.equal(status.readCodexContext('malformed').tokens, null, 'malformed job -> no board-account leak');
});

test('#2906/5: backward compatibility - codexsession.read with no home keeps the process-default home', () => {
  const wd = path.join(SB, 'work', 'compat');
  fs.mkdirSync(wd, { recursive: true });
  writeRolloutIn(HOME_BOARD, wd, 55500, 258400);   // under the process default (board) home
  const r = codexsession.read(wd);                 // no home arg
  assert.equal(r.found, true, 'the default home is still read when no home is passed');
  assert.equal(r.contextUsed, 55500);
  // And an explicit home reads ONLY that home: HOME_B has no rollout for wd, so the read
  // is found:false -- it does NOT fall back to the board default (where 55500 does exist).
  const r2 = codexsession.read(wd, HOME_B);
  assert.equal(r2.found, false, 'an explicit home reads only that home, never falling back to the board default');
});

test('#2906/6: no cross-account bleed - same workdir metadata in two non-board homes reads only the agent account', () => {
  const wd = path.join(SB, 'work', 'golf');
  codexAgent('golf', wd, HOME_B);
  writeRolloutIn(HOME_B, wd, 55555, 258400);       // golf's own account
  writeRolloutIn(HOME_C, wd, 66666, 258400);       // an identical-workdir rollout in ANOTHER account
  assert.equal(status.readCodexContext('golf').tokens, 55555, 'read HOME_B only, never HOME_C');
});

test('#2906/7: a matched rollout with no token count is "not yet measured", then gains usage after a turn', () => {
  const wd = path.join(SB, 'work', 'hotel');
  codexAgent('hotel', wd, HOME_B);
  writeRolloutIn(HOME_B, wd, null, 258400);        // matched, but no completed turn
  const before = status.readCodexContext('hotel');
  assert.equal(before.tokens, null, 'found but unmeasured -> no wrong number');
  assert.equal(before.notYet, true, 'a matched-but-unmeasured session is the legitimate not-yet state');
  // First completed turn arrives (a fresh rollout with usage, newer name).
  writeRolloutIn(HOME_B, wd, 12345, 258400);
  const after = status.readCodexContext('hotel');
  assert.equal(after.tokens, 12345, 'usage appears once a turn completes');
  assert.equal(after.notYet, false);
});

test('#2906/8: a NON-codex runner FAILS CLOSED and never reads a codex rollout under any home', () => {
  // The guard is `job.runner !== 'codex'`. A claude-runner agent must never be attributed a
  // codex rollout, even one sitting in the board account home under its exact workdir.
  const wd = path.join(SB, 'work', 'india');
  fs.mkdirSync(wd, { recursive: true });
  store.writeProfile('india', { dir: wd, provider: 'anthropic' });
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.writeFileSync(
    jobfix.jobPath('india'),
    jobfix.jobFor('india', CLAUDE_BIN, TMUX_BIN, null, null, 'claude'), // runner = claude, not codex
    'utf8',
  );
  writeRolloutIn(HOME_BOARD, wd, 99999, 258400);   // a real codex rollout in the board account
  assert.equal(status.readCodexContext('india').tokens, null, 'a non-codex runner -> no codex read, no board-account leak');
});

test('#2906/9: if workerDir throws, the reader FAILS CLOSED (the !dir arm)', () => {
  // The guard is `try { dir = create.workerDir(name); } catch { dir = null; } if (!dir || ...)`.
  // create.workerDir currently always returns a string for any name (it never returns falsy and
  // never throws for a plain string), so the ONLY way to reach the !dir arm is workerDir itself
  // throwing -- e.g. its internal agentDirRecorded()/workersDir() failing. Force that and assert
  // the reader reads nothing, using a positive control so the stub is provably the only variable.
  const wd = path.join(SB, 'work', 'juliet');
  codexAgent('juliet', wd, HOME_B);                // a valid codex agent + a matching rollout
  writeRolloutIn(HOME_B, wd, 88888, 258400);
  // CONTROL: with workerDir working, this exact setup DOES read the rollout.
  assert.equal(status.readCodexContext('juliet').tokens, 88888, 'control: a resolvable workdir reads the rollout');
  // ...so a throwing workerDir is the only difference, and it must fail closed rather than read.
  const origWorkerDir = create.workerDir;
  create.workerDir = () => { throw new Error('simulated workerDir failure'); };
  try {
    assert.equal(status.readCodexContext('juliet').tokens, null, 'workerDir throw -> dir null -> fail closed, no read');
  } finally {
    create.workerDir = origWorkerDir;
  }
});

// kosmos#9496: the answer check's reading of a Codex agent's session goes through the same place as the Memory reader.
test('#9496: codexAnswerTo reads the agent\'s OWN session for the message and the turn end, and nothing for another runner', () => {
  const wd = path.join(SB, 'work', 'kilo');
  codexAgent('kilo', wd, HOME_B);
  const need = 'Answer check c0a1b2c3d,';
  const put = (home, rows) => {
    const day = path.join(home, 'sessions', '2026', '12', '05');
    fs.mkdirSync(day, { recursive: true });
    const all = [{ type: 'session_meta', timestamp: '2026-12-05T13:00:00.000Z', payload: { session_id: 's-' + path.basename(home), cwd: wd, cli_version: '0.149.0', model_provider: 'openai' } }].concat(rows);
    fs.writeFileSync(path.join(day, 'rollout-2026-12-05T13-00-00-' + path.basename(home) + '-kilo.jsonl'), all.map((r) => JSON.stringify(r)).join('\n') + '\n');
  };
  const user = { type: 'response_item', timestamp: '2026-12-05T13:00:01.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: need + ' asked for by Writer' }] } };
  const said = { type: 'response_item', timestamp: '2026-12-05T13:00:03.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] } };
  const done = { type: 'event_msg', timestamp: '2026-12-05T13:00:04.000Z', payload: { type: 'task_complete' } };
  put(HOME_B, [user]);                 // the truth: taken in, not finished
  put(HOME_BOARD, [user, said, done]);       // a decoy at the same folder in the board's account: finished
  assert.deepEqual(status.codexAnswerTo('kilo', need), { found: true, receivedAt: '2026-12-05T13:00:01.000Z', completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  put(HOME_B, [user, said, done]);
  assert.deepEqual(status.codexAnswerTo('kilo', need), { found: true, receivedAt: '2026-12-05T13:00:01.000Z', completeAt: '2026-12-05T13:00:04.000Z', failedAt: null, quietAt: null, abortedAt: null });
  // An agent with no Codex job has no session to read, whatever lies in the board's account.
  assert.deepEqual(status.codexAnswerTo('nobody-here', need), { found: false });
});

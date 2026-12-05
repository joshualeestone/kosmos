'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * Reading a Codex session (#244).
 *
 * 🔑 THE FIXTURE IS THE REAL FORMAT, captured from an actual Codex 0.149.0
 * session on 2026-08-22, not invented from documentation -- which does not
 * describe this file at all. Every field asserted below was observed.
 *
 * ⚠️ A SANDBOXED CODEX HOME, set before the module loads. The real one holds
 * whatever the operator has said to Codex, and a test that walked it would be
 * reading somebody's conversations to check a path join.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-'));
process.env.AGENT_WORKFORCE_CODEX_HOME = nodePath.join(SANDBOX, '.codex');
const codex = require('./codexsession');

const WORKDIR = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-wd-'));

function writeRollout(name, cwd, rows) {
  const dir = nodePath.join(SANDBOX, '.codex', 'sessions', '2026', '08', '21');
  fs.mkdirSync(dir, { recursive: true });
  const file = nodePath.join(dir, name);
  const meta = {
    timestamp: '2026-08-22T04:47:23.150Z', ordinal: 0, type: 'session_meta',
    payload: {
      session_id: '01a027cb-800c-7963-b6e6-7fe4821e3ee5',
      cwd, originator: 'codex_exec', cli_version: '0.149.0',
      source: 'exec', model_provider: 'openai',
    },
  };
  fs.writeFileSync(file, [meta].concat(rows).map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
}

const TASK_STARTED = {
  timestamp: '2026-08-22T04:47:24.000Z', ordinal: 1, type: 'event_msg',
  payload: { type: 'task_started', turn_id: 't1', started_at: 1, model_context_window: 272000 },
};
const A_MESSAGE = { timestamp: '2026-08-22T04:47:25.000Z', ordinal: 2, type: 'response_item', payload: {} };
const TASK_DONE = {
  timestamp: '2026-08-22T04:47:40.000Z', ordinal: 3, type: 'event_msg',
  payload: { type: 'task_complete', turn_id: 't1', last_agent_message: 'kosmos-probe-ok', duration_ms: 17129 },
};

test('a session is found by the folder it was launched in', () => {
  writeRollout('rollout-2026-08-21T23-47-23-aaa.jsonl', WORKDIR, [TASK_STARTED, A_MESSAGE, TASK_DONE]);
  const r = codex.read(WORKDIR);
  assert.equal(r.found, true, r.because);
  /* 🔑 The launch folder is the one fact Kosmos CONTROLS -- it chooses the
     directory it starts an agent in. A name, a title or a pane id is a
     coincidence the agent could change. Same key the Claude reader uses. */
  assert.equal(r.provider, 'openai');
  assert.equal(r.cliVersion, '0.149.0');
  assert.equal(r.lastAgentMessage, 'kosmos-probe-ok');
});

test('the context LIMIT is read from the tool rather than assumed', () => {
  writeRollout('rollout-2026-08-21T23-47-23-bbb.jsonl', WORKDIR, [TASK_STARTED, A_MESSAGE]);
  const r = codex.read(WORKDIR);
  /**
   * ⭐ THE INCUMBENT IS THE ONE THAT GUESSES. status.js carries
   * `ASSUMED_LIMIT` for Claude and the card says so out loud: "against a limit
   * we have assumed rather than watched". Codex STATES its window on
   * task_started, so this provider's ring rests on a measured denominator.
   * 🛑 Worth pinning precisely because the temptation runs the other way: a
   * builder making the two look alike would port the assumption across and
   * throw away the better number.
   */
  assert.equal(r.contextWindow, 272000);
});

test('the USED half is null when no turn has reported usage yet, and null is the answer rather than a placeholder', () => {
  writeRollout('rollout-2026-08-21T23-47-23-ccc.jsonl', WORKDIR, [TASK_STARTED, A_MESSAGE]);
  const r = codex.read(WORKDIR);
  /* ⭐ The USED half IS measured now (#2257): a completed turn reports a
     `token_count` event carrying `info.last_token_usage.input_tokens` -- the
     current window occupancy. THIS fixture has no such event (only task_started +
     a message), so `contextUsed` is correctly null -- "we could not tell", the
     honest answer, until a turn reports usage. See `codexsession.js` and the
     `status.openai-ring-2257.test.js` fixture that exercises a real token_count. */
  assert.equal(r.contextUsed, null);
});

const TOKEN_COUNT = {
  timestamp: '2026-08-22T04:47:39.000Z', ordinal: 3, type: 'event_msg',
  payload: { type: 'token_count', info: {
    total_token_usage: { input_tokens: 20000, total_tokens: 20005 },
    last_token_usage: { input_tokens: 11700, total_tokens: 11705 } } },
};

test('#2413: contextUsedAt is the epoch-ms timestamp of the token_count that set contextUsed', () => {
  const wd = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-wd-usedat-'));
  writeRollout('rollout-2026-08-21T23-47-23-usedat.jsonl', wd, [TASK_STARTED, A_MESSAGE, TOKEN_COUNT]);
  const r = codex.read(wd);
  assert.equal(r.contextUsed, 11700, 'the used half comes from last_token_usage.input_tokens');
  /* 🔑 WHY THIS FIELD EXISTS: a token_count carrying a real last_token_usage is a turn
     that ran to completion, which a dead-credential 401 reconnect loop never emits
     (#2790). The OpenAI liveness overlay records an observed `ok` from it, gated on
     THIS timestamp's freshness, so a live sign-in greens from real traffic while an
     old completion greys again on its own -- never a permanent green over a dead
     credential (#874). */
  assert.equal(r.contextUsedAt, Date.parse('2026-08-22T04:47:39.000Z'),
    'contextUsedAt must be the completing token_count row timestamp, as epoch ms');
});

test('#2413: contextUsedAt is null when no completed turn has reported usage', () => {
  const wd = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-wd-nousedat-'));
  writeRollout('rollout-2026-08-21T23-47-23-nousedat.jsonl', wd, [TASK_STARTED, A_MESSAGE]);
  const r = codex.read(wd);
  assert.equal(r.contextUsedAt, null,
    'no token_count -> no completion timestamp, so the overlay cannot claim a witnessed ok');
});

test('a folder Codex has never run in is NOT an error', () => {
  const never = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-never-'));
  const r = codex.read(never);
  assert.equal(r.found, false);
  /* ⚠️ The distinction the Claude reader learned the hard way: "has not started
     yet" and "something is wrong" are different facts, and a brand-new agent
     sitting at its prompt must not be told its session could not be read. */
  assert.equal(r.because, require('./status').NO_READING.NO_TRANSCRIPT,
    'the Codex path invented its own words for a condition the Claude path already names');
});

test('the newest session wins when a folder has several', () => {
  writeRollout('rollout-2026-08-21T10-00-00-old.jsonl', WORKDIR, [TASK_STARTED]);
  writeRollout('rollout-2026-08-21T23-59-59-new.jsonl', WORKDIR, [
    TASK_STARTED, { ...TASK_DONE, payload: { ...TASK_DONE.payload, last_agent_message: 'the newer one' } },
  ]);
  assert.equal(codex.read(WORKDIR).lastAgentMessage, 'the newer one');
});

test('a symlinked folder still matches, because /tmp is one on macOS', { skip: fs.realpathSync(os.tmpdir()) === os.tmpdir() && 'needs os.tmpdir() reached through a symlink, as on macOS; here it is not (#4919)' }, () => {
  /* 🛑 MEASURED, NOT ANTICIPATED: every session in this suite is under /tmp,
     which is a symlink to /private/tmp, so a string compare of the two paths
     misses every one of them. The reader resolves both sides.
     ⚠️ ITS OWN FOLDER, AND THAT IS THE WHOLE TEST. The first version reused
     WORKDIR, where earlier tests had already written rollouts carrying the
     LITERAL path -- so deleting the realpath resolution changed nothing and
     this passed green. The fixture was supplying the premise: `read` found a
     literally-matching session and never had to resolve anything. A fresh
     folder whose ONLY session records the resolved path is the only shape
     that can fail. */
  const own = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-sym-'));
  const real = fs.realpathSync(own);
  assert.notEqual(real, own, 'the premise: this platform symlinks the temp dir');
  writeRollout('rollout-2026-08-21T23-00-00-sym.jsonl', real, [TASK_STARTED]);
  assert.equal(codex.read(own).found, true, 'a symlinked launch folder was not recognised');
});

test('a corrupt line does not lose the session', () => {
  const dir = nodePath.join(SANDBOX, '.codex', 'sessions', '2026', '08', '21');
  const file = writeRollout('rollout-2026-08-21T23-30-00-bad.jsonl', WORKDIR, [TASK_STARTED, A_MESSAGE]);
  fs.appendFileSync(file, 'this is not json\n');
  void dir;
  const r = codex.read(WORKDIR);
  assert.equal(r.found, true, 'one unparseable line threw the whole session away');
  assert.equal(r.contextWindow, 272000);
});

test('a file that is not a session_meta at all is skipped, not guessed at', () => {
  const dir = nodePath.join(SANDBOX, '.codex', 'sessions', '2026', '08', '21');
  fs.writeFileSync(nodePath.join(dir, 'rollout-2026-08-21T23-58-00-notmeta.jsonl'),
    JSON.stringify({ type: 'event_msg', payload: {} }) + '\n');
  // The newest-first scan meets this one first and must not crash or claim it.
  assert.equal(codex.read(WORKDIR).found, true);
});

test('both providers say the SAME sentence about the same condition', () => {
  /**
   * 🔑 A PERSON MUST NOT BE ABLE TO TELL WHICH PROVIDER AN AGENT RUNS ON FROM
   * AN ERROR MESSAGE. The reasons are about the AGENT, not the runtime, and the
   * moment the two paths phrase one condition differently the board speaks two
   * dialects about one fact. (Mona Lisa's principle for the whole OpenAI phase,
   * not a copy nit.)
   *
   * ⚠️ ASSERTED AS A SHARED SOURCE rather than by comparing two string
   * literals, because two literals that happen to match today drift the first
   * time somebody edits one of them -- which is exactly the failure this is
   * for.
   */
  const status = require('./status');
  const src = fs.readFileSync(nodePath.join(__dirname, 'codexsession.js'), 'utf8');
  assert.ok(src.includes("require('./status')"), 'the Codex path stopped sharing the reasons');
  for (const key of Object.keys(status.NO_READING)) {
    assert.ok(src.includes('NO_READING.' + key), 'NO_READING.' + key + ' is no longer used by the Codex path');
  }
  /* 🛑 AND NO PRODUCT NAME IN A REASON. Somebody chose a provider on one screen
     an hour ago; they did not sign up to learn what Codex calls its files. */
  const reasons = [...src.matchAll(/because: '([^']+)'/g)].map((m) => m[1]);
  for (const r of reasons) {
    assert.ok(!/codex|claude|openai|anthropic/i.test(r),
      'a reason names the runtime: ' + JSON.stringify(r));
  }
});

test('#2417: a case-divergent launch folder still matches its rollout (canonicalOnDisk, not plain realpathSync)', (t) => {
  /* The bug this guards: `want` is the folder Kosmos DERIVES to launch in; `meta.cwd` is the
     ON-DISK spelling codex wrote via std::fs::canonicalize. Plain fs.realpathSync resolves the
     /private twin but PRESERVES case on macOS, so a case-divergent launch folder never matched
     its rollout and the OpenAI ring read "not yet". canonicalOnDisk (realpathSync.native) folds
     case exactly as codex's canonicalize did, so the two match.

     Only meaningful on a case-INSENSITIVE filesystem (the macOS default, and the target). On a
     case-sensitive fs the two spellings are genuinely different directories and SHOULD NOT match,
     so the test skips itself there -- detected by creating one case and probing the other. */
  const base = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-case-'));
  const onDisk = nodePath.join(base, 'CaseVar');           // the on-disk spelling codex would record
  fs.mkdirSync(onDisk);
  const lower = nodePath.join(base, 'casevar');            // the spelling Kosmos might derive/hardcode
  if (!fs.existsSync(lower)) { t.skip('case-sensitive filesystem: the two spellings are different dirs'); return; }

  writeRollout('rollout-2026-08-21T23-59-00-case.jsonl', onDisk, [TASK_STARTED, A_MESSAGE, TASK_DONE]);
  const found = codex.forWorkdir(lower);
  assert.ok(found, 'a case-variant launch folder did not match its rollout');
  assert.equal(found.meta.cwd, onDisk, 'matched the wrong rollout');
});

// kosmos#9496: the session file's own record of a message taken in and the turn end after it (measured 12-05).
test('answerTo: a message the agent was given, then a turn end after it', () => {
  const wd = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-ans-'));
  const t = (s) => new Date(Date.parse('2026-12-05T13:11:00.000Z') + s * 1000).toISOString();
  const ev = (s, type) => ({ timestamp: t(s), type: 'event_msg', payload: { type } });
  const user = (s, text) => ({ timestamp: t(s), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
  const said = (s, text) => ({ timestamp: t(s), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } });
  const count = (s) => ({ timestamp: t(s), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 5 } } } });
  const need = 'Answer check c0123abcd,';
  let n = 0;
  const read = (rows) => { n += 1; writeRollout('rollout-2026-12-05T13-11-0' + n + '-ans.jsonl', wd, rows); codex._resetForTests(); return codex.answerTo(wd, undefined, need); };
  // As measured: a mark from the turn in flight lands BEFORE the message; the turn end comes after the answer.
  assert.deepEqual(read([ev(0, 'task_started'), user(1, 'Run sleep 20'), count(12.767), user(12.773, need + ' asked for by Writer'), said(52.376, 'ok'), count(52.38), ev(52.386, 'task_complete')]),
    { found: true, receivedAt: t(12.773), completeAt: t(52.386) });
  // Taken in, the turn not over: marks and words after it are not a turn end.
  assert.deepEqual(read([ev(0, 'task_started'), user(1, need), count(2), said(3, 'working on it: task_complete soon')]), { found: true, receivedAt: t(1), completeAt: null });
  // A turn that ended BEFORE the message is not its answer; nor is a mark newer than it.
  assert.deepEqual(read([ev(0, 'task_started'), ev(1, 'task_complete'), user(2, need), count(3)]), { found: true, receivedAt: t(2), completeAt: null });
  // Not in the file: another check's message, the agent's own words quoting the id, an event naming it.
  assert.deepEqual(read([user(1, 'Answer check c9999ffff, asked'), said(2, need), { timestamp: t(3), type: 'event_msg', payload: { type: 'user_message', message: need } }, ev(4, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null });
  // Only words the agent was GIVEN: not its own, whatever the part is called, and not a part that is not typed text.
  assert.deepEqual(read([{ timestamp: t(1), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'input_text', text: need }] } }, ev(2, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null });
  assert.deepEqual(read([{ timestamp: t(1), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_image', text: need }] } }, ev(2, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null });
  // A row with no readable time is not counted either way.
  assert.deepEqual(read([{ type: 'response_item', payload: user(1, need).payload }, ev(2, 'task_complete')]), { found: true, receivedAt: null, completeAt: null });
  // No session for the folder, or nothing to look for.
  assert.deepEqual(codex.answerTo(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-none-')), undefined, need), { found: false });
  assert.deepEqual(codex.answerTo(wd, undefined, ''), { found: false });
});

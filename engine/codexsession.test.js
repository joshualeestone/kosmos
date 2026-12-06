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
const ANS_T = (s) => new Date(Date.parse('2026-12-05T13:11:00.000Z') + s * 1000).toISOString();
const ansEv = (s, type) => ({ timestamp: ANS_T(s), type: 'event_msg', payload: { type } });
const ansUser = (s, text) => ({ timestamp: ANS_T(s), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
const ansSaid = (s, text) => ({ timestamp: ANS_T(s), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } });
// The shape all 106 real count rows have: what the last reply used, and the running total.
const ansCount = (s, total) => ({ timestamp: ANS_T(s), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 5, output_tokens: 7 }, total_token_usage: { input_tokens: 50, output_tokens: total === undefined ? Math.round(s * 1000) : total } } } });
const NEED = 'Answer check c0123abcd,';
let ansFiles = 0;
function ansFolder() { return fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-codex-ans-')); }
// Each call writes one more session for the folder, later by name than the last.
function ansWrite(wd, rows) { ansFiles += 1; codex._resetForTests(); return writeRollout('rollout-2026-12-05T13-11-' + String(ansFiles).padStart(2, '0') + '-ans.jsonl', wd, rows); }
const ansRead = (rows) => { const wd = ansFolder(); ansWrite(wd, rows); return codex.answerTo(wd, undefined, NEED); };

test('answerTo: a message the agent was given, then its words, then a turn end', () => {
  const t = ANS_T;
  // As measured: a mark from the turn in flight lands BEFORE the message; the turn end comes after the answer.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, 'Run sleep 20'), ansCount(12.767), ansUser(12.773, NEED + ' asked for by Writer'), ansSaid(52.376, 'ok'), ansCount(52.38), ansEv(52.386, 'task_complete')]),
    { found: true, receivedAt: t(12.773), completeAt: t(52.386), failedAt: null, quietAt: null, abortedAt: null });
  // Taken in, the turn not over: marks and words after it are not a turn end.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansCount(2), ansSaid(3, 'working on it: task_complete soon')]), { found: true, receivedAt: t(1), completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // A turn that ended BEFORE the message is not its answer; nor is a mark newer than it.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansSaid(0.5, 'earlier'), ansEv(1, 'task_complete'), ansUser(2, NEED), ansCount(3)]), { found: true, receivedAt: t(2), completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // Not in the file: another check's message, the agent's own words quoting the id, an event naming it.
  assert.deepEqual(ansRead([ansUser(1, 'Answer check c9999ffff, asked'), ansSaid(2, NEED), { timestamp: t(3), type: 'event_msg', payload: { type: 'user_message', message: NEED } }, ansEv(4, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // Only words the agent was GIVEN: not its own, whatever the part is called, and not a part that is not typed text.
  assert.deepEqual(ansRead([{ timestamp: t(1), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'input_text', text: NEED }] } }, ansSaid(1.5, 'x'), ansEv(2, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  assert.deepEqual(ansRead([{ timestamp: t(1), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_image', text: NEED }] } }, ansSaid(1.5, 'x'), ansEv(2, 'task_complete')]),
    { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // A row with no readable time is not counted either way.
  assert.deepEqual(ansRead([{ type: 'response_item', payload: ansUser(1, NEED).payload }, ansSaid(1.5, 'x'), ansEv(2, 'task_complete')]), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // No session for the folder, or nothing to look for.
  assert.deepEqual(codex.answerTo(ansFolder(), undefined, NEED), { found: false });
  const wd = ansFolder(); ansWrite(wd, [ansUser(1, NEED)]);
  assert.deepEqual(codex.answerTo(wd, undefined, ''), { found: false });
  assert.deepEqual(codex.answerTo('', undefined, NEED), { found: false });
});

// Review 1 and 2. The failure row here is the one Codex writes (measured on 35 real session files, 12-05): a task_complete
// carrying an `error` object. The `error` and `stream_error` event rows further down are INVENTED: none was seen.
const ansFailed = (s) => ({ timestamp: ANS_T(s), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: null, error: { message: 'unexpected status 401 Unauthorized', codex_error_info: 'other' } } });
test('answerTo: a turn that failed, was interrupted, or ended with no words from the agent is not an answer', () => {
  const t = ANS_T;
  const got = (s, failed, quiet, cut) => ({ found: true, receivedAt: t(s), completeAt: null, failedAt: failed == null ? null : t(failed), quietAt: quiet == null ? null : t(quiet), abortedAt: cut == null ? null : t(cut) });
  // As measured: started, the message, a failed end. And the healthy control beside it, whose end has no error key.
  assert.deepEqual(ansRead([ansEv(0.9, 'task_started'), ansUser(1, NEED), ansFailed(1.2)]), got(1, 1.2));
  assert.deepEqual(ansRead([ansEv(0.9, 'task_started'), ansUser(1, NEED), ansSaid(1.1, 'ok'), { timestamp: t(1.2), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: null } }]),
    { found: true, receivedAt: t(1), completeAt: t(1.2), failedAt: null, quietAt: null, abortedAt: null }, 'a healthy end with no last message is still an end (3 real ones)');
  // The message lands in a running turn, the agent says something, then the turn fails.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(0.1, 'a job'), ansSaid(0.5, 'on it'), ansUser(1, NEED), ansSaid(2, 'more'), ansFailed(3)]), got(1, 3));
  // Words from an interrupted turn do not count for the end of a later, failed or wordless, one.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansEv(3, 'turn_aborted'), ansEv(4, 'task_started'), ansUser(5, 'hello'), ansFailed(6)]), got(1, 6));
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansEv(3, 'turn_aborted'), ansEv(4, 'task_started'), ansUser(5, 'hello'), ansEv(6, 'task_complete')]), got(1, null, 6));
  // Nor words from a turn that failed, for the wordless end of the next.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansFailed(3), ansEv(4, 'task_started'), ansUser(5, 'hello'), ansEv(6, 'task_complete')]), got(1, null, 6));
  // The same two with no turn start written between (the start row is not what clears the words).
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansEv(3, 'turn_aborted'), ansUser(5, 'hello'), ansEv(6, 'task_complete')]), got(1, null, 6));
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansFailed(3), ansUser(5, 'hello'), ansEv(6, 'task_complete')]), got(1, null, 6));
  // No words at all, and the agent's words from BEFORE the message.
  assert.deepEqual(ansRead([ansUser(1, NEED), ansEv(1.2, 'task_complete')]), got(1, null, 1.2));
  assert.deepEqual(ansRead([ansSaid(0.5, 'earlier'), ansUser(1, NEED), ansEv(1.2, 'task_complete')]), got(1, null, 1.2));
  // Words, the turn dies with no end written, a new turn starts and ends with nothing said: the new start cleared them.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansEv(0.5, 'turn_aborted'), ansEv(0.9, 'task_started'), ansUser(1, NEED), ansSaid(2, 'x'), ansEv(4, 'task_started'), ansEv(6, 'task_complete')]), got(1, null, 6));
  // A turn end with no readable time is no end (its time is what the answer is timed by).
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), { type: 'event_msg', payload: { type: 'task_complete' } }]), got(1));
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), { timestamp: 'soon', type: 'event_msg', payload: { type: 'task_complete' } }]), got(1));
  // A later turn that ends well is an answer (the agent is back).
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansFailed(1.2), ansEv(4, 'task_started'), ansUser(5, 'hello'), ansSaid(6, 'hi'), ansEv(7, 'task_complete')]),
    { found: true, receivedAt: t(1), completeAt: t(7), failedAt: null, quietAt: null, abortedAt: null });
  // INVENTED rows, kept as a guard: an event whose type names an error clears the words.
  assert.deepEqual(ansRead([ansUser(1, NEED), ansSaid(1.05, 'let me'), ansEv(1.1, 'stream_error'), ansEv(1.2, 'task_complete')]), got(1, null, 1.2));
  assert.deepEqual(ansRead([ansUser(1, NEED), ansSaid(1.05, 'let me'), ansEv(1.1, 'error'), ansEv(1.2, 'task_complete')]), got(1, null, 1.2));
});

// Review 2 and 3: a Codex that names its turn ends otherwise reads as "cannot tell"; a turn that died does not.
test('answerTo: a new turn over an open one means the reader is blind only when the file shows no turn end it knows', () => {
  const t = ANS_T;
  const otherEnd = (s) => ansEv(s, 'turn_finished');   // a name this reader does not know
  const got = (s, failed, quiet, cut) => ({ found: true, receivedAt: t(s), completeAt: null, failedAt: failed == null ? null : t(failed), quietAt: quiet == null ? null : t(quiet), abortedAt: cut == null ? null : t(cut) });
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), otherEnd(3), ansEv(9, 'task_started'), ansUser(10, 'next'), ansSaid(11, 'ok'), otherEnd(12)]), { found: false });
  // The control: the same rows with the end this reader knows.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete'), ansEv(9, 'task_started'), ansUser(10, 'next')]), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null });
  // One open turn alone is an agent that has not finished, which is what a hung one looks like: still a missing answer.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), otherEnd(3)]), got(1));
  // A turn that died without writing its end, then a new one, in a file that shows a known end BEFORE the message:
  // this reader does see ends here, so that is a hung agent, not a blind reader.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansSaid(0.2, 'x'), ansEv(0.5, 'task_complete'), ansEv(0.9, 'task_started'), ansUser(1, NEED), ansEv(4, 'task_started'), ansUser(5, 'continue')]), got(1));
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansEv(0.5, 'turn_aborted'), ansEv(0.9, 'task_started'), ansUser(1, NEED), ansEv(4, 'task_started'), ansUser(5, 'continue')]), got(1));
  // The agent's words NAMING a turn end before the message are not one.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansSaid(0.2, 'task_complete and turn_aborted'), ansUser(1, NEED), ansEv(4, 'task_started'), ansUser(5, 'continue')]), { found: false });
  // A known end seen AFTER the start over an open turn says the same: not blind.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_started'), ansSaid(2.5, 'x'), ansEv(3, 'turn_aborted'), ansEv(4, 'task_started'), ansUser(5, 'x')]), got(1));
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_started'), ansFailed(3), ansEv(4, 'task_started'), ansUser(5, 'x')]), { found: true, receivedAt: t(1), completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // An interrupted turn, then a new one: ends ARE seen.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(3, 'turn_aborted'), ansEv(4, 'task_started'), ansUser(5, 'x')]), got(1));
  // Unknown ends, then a known good one: an answer after all.
  assert.deepEqual(ansRead([ansEv(0, 'task_started'), ansUser(1, NEED), otherEnd(3), ansEv(4, 'task_started'), ansUser(5, 'x'), ansSaid(6, 'ok'), ansEv(7, 'task_complete')]), { found: true, receivedAt: t(1), completeAt: t(7), failedAt: null, quietAt: null, abortedAt: null });
});

// Review 6: the check told the agent there was nothing to reply (it asks for one word now; an agent may still say nothing). A count of what its model sent back stands in for words.
test('answerTo: a turn that ended with no words but a count of what the model sent back is an answer', () => {
  const t = ANS_T;
  const count = (s, info) => (info === undefined ? ansCount(s) : { timestamp: t(s), type: 'event_msg', payload: { type: 'token_count', info } });
  const end = (rows) => { const a = ansRead(rows); return [a.completeAt, a.failedAt, a.quietAt]; };
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2), ansEv(3, 'task_complete')]), [t(3), null, null]);
  // The control: no count, no words.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  // A count that names nothing sent back is not one.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2, null), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2, { total_token_usage: { output_tokens: 9 } }), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2, { last_token_usage: { output_tokens: 0 }, total_token_usage: { output_tokens: 9 } }), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  // A count from before the message, or from a turn that was interrupted or died, is not this turn's.
  assert.deepEqual(end([ansEv(0, 'task_started'), count(0.5), ansUser(1, NEED), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2), ansEv(3, 'turn_aborted'), ansEv(4, 'task_started'), ansEv(5, 'task_complete')]), [null, null, t(5)]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2), ansEv(4, 'task_started'), ansEv(5, 'task_complete')]), [null, null, t(5)]);
  // A count, then the turn fails: not an answer.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2), ansFailed(3)]), [null, t(3), null]);
  // Review 7: Codex writes the last count again with no new reply (9 of 106 real rows). A repeat is not the model coming back.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(0.2, 'a job'), ansSaid(0.5, 'on it'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(1.003, 40), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  // The control: the same rows with a count that moved.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(0.2, 'a job'), ansSaid(0.5, 'on it'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(1.003, 41), ansEv(3, 'task_complete')]), [t(3), null, null]);
  // A repeat, then one that moved.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(1.003, 40), ansCount(2, 44), ansEv(3, 'task_complete')]), [t(3), null, null]);
  // One that moved, then repeats of it: still the model's reply.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(2, 44), ansCount(2.5, 44), ansEv(3, 'task_complete')]), [t(3), null, null]);
  // Invented order (in the 9 real cases the repeat comes just before the interruption): a repeat after an interrupted turn is no reply.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(2, 44), ansEv(2.5, 'turn_aborted'), ansEv(2.6, 'task_started'), ansCount(2.7, 44), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  // A count with no running total cannot be told from a repeat: not taken.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), count(2, { last_token_usage: { output_tokens: 12 } }), ansEv(3, 'task_complete')]), [null, null, t(3)]);
  // A read that does not start at the file's start, with no count before the message in it: the first one may be a repeat.
  {
    const wd = ansFolder();
    const file = ansWrite(wd, [ansEv(0, 'task_started'), ansCount(0.9, 40), ansUser(1, NEED), ansCount(1.003, 40), ansEv(3, 'task_complete')]);
    const text = fs.readFileSync(file, 'utf8');
    const fromUser = Buffer.byteLength(text) - Buffer.byteLength(text.slice(0, text.indexOf('{"timestamp":"' + t(1))));
    const cut = codex.answerTo(wd, undefined, NEED, fromUser);
    assert.deepEqual([cut.receivedAt, cut.completeAt, cut.quietAt], [t(1), null, t(3)]);
    const whole = codex.answerTo(wd, undefined, NEED);
    assert.deepEqual([whole.receivedAt, whole.completeAt, whole.quietAt], [t(1), null, t(3)], 'read whole, it is seen to be a repeat');
    const wd2 = ansFolder();
    const file2 = ansWrite(wd2, [ansEv(0, 'task_started'), ansUser(1, NEED), ansCount(1.5, 40), ansEv(3, 'task_complete')]);
    const text2 = fs.readFileSync(file2, 'utf8');
    const fromUser2 = Buffer.byteLength(text2) - Buffer.byteLength(text2.slice(0, text2.indexOf('{"timestamp":"' + t(1))));
    assert.equal(codex.answerTo(wd2, undefined, NEED, fromUser2).completeAt, null, 'cut: the first count is not taken');
    assert.equal(codex.answerTo(wd2, undefined, NEED).completeAt, t(3), 'control: whole, the first count of the file is the reply');
  }
  // A response_item that merely holds the word is not a count.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), { ...ansCount(2), type: 'response_item' }, ansEv(3, 'task_complete')]), [null, null, t(3)]);
});

// Review 7: a session not written since the message was sent cannot hold it, and does not use up the five.
test('answerTo: sessions not written since the send are passed over and not counted', () => {
  const t = ANS_T;
  const wd = ansFolder();
  const mine = ansWrite(wd, [ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete')]);
  const old = [];
  for (let i = 0; i < 5; i += 1) old.push(ansWrite(wd, [ansEv(0, 'task_started'), ansUser(1, 'a finished run'), ansSaid(2, 'ok'), ansEv(3, 'task_complete')]));
  const sent = Date.now();
  for (const f of old) fs.utimesSync(f, new Date(sent - 600000), new Date(sent - 600000));
  assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null }, 'control: with no send time the five newer ones are all that is read');
  assert.equal(codex.answerTo(wd, undefined, NEED, undefined, sent).completeAt, t(3));
  // The agent's own session not written since the send either: the message cannot be in it, so it is "not there"
  // (an agent the message never reached), not "cannot tell".
  fs.utimesSync(mine, new Date(sent - 600000), new Date(sent - 600000));
  assert.deepEqual(codex.answerTo(wd, undefined, NEED, undefined, sent), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // Review 8: an OLD session that cannot be opened hides nothing; one written since the check began still does.
  const realOpen = fs.openSync;
  const blocked = ansWrite(wd, [ansEv(0, 'task_started'), ansUser(1, 'another run')]);
  try {
    fs.openSync = (f, ...rest) => { if (f === blocked) throw new Error('no access'); return realOpen(f, ...rest); };
    codex._resetForTests();
    assert.deepEqual(codex.answerTo(wd, undefined, NEED, undefined, sent), { found: false }, 'control: written since, cannot be opened');
    fs.utimesSync(blocked, new Date(sent - 600000), new Date(sent - 600000));
    codex._resetForTests();
    assert.deepEqual(codex.answerTo(wd, undefined, NEED, undefined, sent), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  } finally { fs.openSync = realOpen; codex._resetForTests(); fs.unlinkSync(blocked); }
  // Within the minute allowed for clocks, a file is still read.
  fs.utimesSync(mine, new Date(sent - 30000), new Date(sent - 30000));
  assert.equal(codex.answerTo(wd, undefined, NEED, undefined, sent).completeAt, t(3));
});

// Review 3 and 4: which end it was, and the guards no wider than they say.
test('answerTo: failedAt and quietAt name the last end only while nothing has happened since; other event names clear nothing', () => {
  const t = ANS_T;
  const end = (rows) => { const a = ansRead(rows); return [a.completeAt, a.failedAt, a.quietAt, a.abortedAt || null]; };
  // A failed end, then an interrupted turn: no longer "ended with an error".
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansFailed(2), ansEv(3, 'task_started'), ansEv(4, 'turn_aborted')]), [null, null, null, t(4)]);
  // A failed end, then a wordless good one: the error is not the last end, the quiet one is.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansFailed(2), ansEv(3, 'task_started'), ansEv(4, 'task_complete')]), [null, null, t(4), null]);
  // A quiet end, then a failed one: the other way round.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_complete'), ansEv(3, 'task_started'), ansFailed(4)]), [null, t(4), null, null]);
  // A failed or a quiet end, then a new turn now running: the agent is working again, neither is said.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansFailed(2), ansEv(3, 'task_started'), ansUser(4, 'x'), ansSaid(5, 'on it')]), [null, null, null, null]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_complete'), ansEv(3, 'task_started'), ansUser(4, 'x')]), [null, null, null, null]);
  // A quiet end, then an interrupted turn.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_complete'), ansEv(3, 'task_started'), ansEv(4, 'turn_aborted')]), [null, null, null, t(4)]);
  // The same with no turn start written between (the start row is not the only thing that clears them).
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_complete'), ansEv(4, 'turn_aborted')]), [null, null, null, t(4)]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'task_complete'), ansFailed(4)]), [null, t(4), null, null]);
  // An interrupted turn, then a failed or a quiet end with no start written between: the later end is the one named.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'turn_aborted'), ansFailed(4)]), [null, t(4), null, null]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'turn_aborted'), ansEv(4, 'task_complete')]), [null, null, t(4), null]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'turn_aborted'), ansSaid(3, 'ok'), ansEv(4, 'task_complete')]), [t(4), null, null, null]);
  // An interrupted turn, then a new one now running: not said.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(1.5, 'x'), ansEv(2, 'turn_aborted'), ansEv(3, 'task_started'), ansUser(4, 'x')]), [null, null, null, null]);
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansEv(2, 'turn_aborted'), ansEv(3, 'task_started'), ansSaid(4, 'ok'), ansEv(5, 'task_complete')]), [t(5), null, null, null]);
  // A good end after either clears both.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansFailed(2), ansEv(3, 'task_started'), ansSaid(4, 'ok'), ansEv(5, 'task_complete')]), [t(5), null, null, null]);
  // An error of null is a healthy end (the key present, nothing in it).
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), { timestamp: t(3), type: 'event_msg', payload: { type: 'task_complete', error: null } }]), [t(3), null, null, null]);
  // An event whose name merely holds the word does not clear the agent's words.
  assert.deepEqual(end([ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(2.5, 'error_recovered'), ansEv(3, 'task_complete')]), [t(3), null, null, null]);
});

// Review 4: a session that cannot be read is passed over, and nothing is then claimed about a message not found.
test('answerTo: an unreadable session does not end the search, and "not there" is not said past one', () => {
  const t = ANS_T;
  const wd = ansFolder();
  const older = ansWrite(wd, [ansEv(0, 'task_started'), ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete')]);
  const newer = ansWrite(wd, [ansEv(9, 'task_started'), ansUser(10, 'something else')]);
  const real = fs.statSync;
  const failing = (bad) => { fs.statSync = (f, ...rest) => { if (f === bad) throw new Error('unreadable'); return real(f, ...rest); }; };
  try {
    assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null }, 'control: both read');
    failing(newer);   // the newest cannot be read: the older one still answers
    assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null });
    failing(older);   // the one that may hold it cannot be read: nothing is claimed
    assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: false });
  } finally { fs.statSync = real; }
  // Review 6: a file that was read and is no session start (empty here) is passed over: "not there" is still said.
  const empty = nodePath.join(nodePath.dirname(newer), 'rollout-2026-12-06T00-00-00-empty.jsonl');
  fs.writeFileSync(empty, '');
  codex._resetForTests();
  assert.deepEqual(codex.answerTo(wd, undefined, 'Answer check cffffffff,'), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  fs.unlinkSync(empty);
  // Review 5: the same when the session cannot be OPENED and its head is not already known (a board just started).
  const realOpen = fs.openSync;
  try {
    codex._resetForTests();
    fs.openSync = (f, ...rest) => { if (f === older) throw new Error('no access'); return realOpen(f, ...rest); };
    assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: false }, 'the one that may hold it cannot be opened');
    codex._resetForTests();
    fs.openSync = (f, ...rest) => { if (f === newer) throw new Error('no access'); return realOpen(f, ...rest); };
    assert.equal(codex.answerTo(wd, undefined, NEED).completeAt, t(3), 'the newest cannot be opened: the older still answers');
  } finally { fs.openSync = realOpen; codex._resetForTests(); }
  assert.deepEqual(codex.answerTo(wd, undefined, 'Answer check cffffffff,'), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null }, 'control: all read, not there');
});

// Review 1: a newer session for the same folder (a run the agent started there) must not hide the one holding the message.
test('answerTo: the message is looked for in the next few sessions for the folder, not only the newest', () => {
  const t = ANS_T;
  const wd = ansFolder();
  ansWrite(wd, [ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete')]);
  ansWrite(wd, [ansUser(10, 'something else'), ansSaid(11, 'ok'), ansEv(12, 'task_complete')]);
  assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null });
  // The newest that holds it wins: a later session with the message not yet answered is the live one.
  ansWrite(wd, [ansUser(20, NEED)]);
  assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: t(20), completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // Another folder's session is never read, however new.
  const other = ansFolder();
  ansWrite(other, [ansUser(30, 'not it')]);
  assert.deepEqual(codex.answerTo(other, undefined, NEED), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // Five at most: with the message six sessions back it reads as not there.
  const deep = ansFolder();
  ansWrite(deep, [ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete')]);
  for (let i = 0; i < 4; i += 1) ansWrite(deep, [ansUser(40 + i, 'later')]);
  assert.equal(codex.answerTo(deep, undefined, NEED).receivedAt, t(1), 'the fifth file back is read');
  ansWrite(deep, [ansUser(50, 'later still')]);
  assert.deepEqual(codex.answerTo(deep, undefined, NEED), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
});

// Review 1: only the end of a long file is read.
test('answerTo: only the end of the file is read, and a line cut at the start of that is not a row', () => {
  const t = ANS_T;
  const wd = ansFolder();
  const pad = ansUser(4, 'x'.repeat(3000));
  const file = ansWrite(wd, [ansUser(1, NEED), ansSaid(2, 'ok'), ansEv(3, 'task_complete'), pad]);
  assert.deepEqual(codex.answerTo(wd, undefined, NEED), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null }, 'control: the whole file holds it');
  // Past the part that is read: not there.
  assert.deepEqual(codex.answerTo(wd, undefined, NEED, 2000), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  // A read that starts INSIDE the message's own line does not take the rest of that line for a row.
  const size = fs.statSync(file).size;
  const startOfUser = fs.readFileSync(file, 'utf8').indexOf(JSON.stringify(ansUser(1, NEED)));
  assert.ok(startOfUser > 0);
  assert.deepEqual(codex.answerTo(wd, undefined, NEED, size - startOfUser - 5), { found: true, receivedAt: null, completeAt: null, failedAt: null, quietAt: null, abortedAt: null });
  assert.deepEqual(codex.answerTo(wd, undefined, NEED, size - startOfUser), { found: true, receivedAt: t(1), completeAt: t(3), failedAt: null, quietAt: null, abortedAt: null }, 'a read starting exactly on the line reads the whole row');
});

/* kosmos#9880: the last turn ended in an error. The failed end below is the SHAPE codex-cli 0.149.1 wrote on
   2026-12-06 for a key the API refused (the sentence shortened, its ids left out). */
const failedEnd9880 = (s, error) => ({ timestamp: ANS_T(s), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: null,
  error: error === undefined ? { message: 'unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://api.example/v1/responses', codex_error_info: 'other' } : error } });
const goodEnd9880 = (s) => ({ timestamp: ANS_T(s), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'done' } });
const read9880 = (rows) => { const wd = ansFolder(); ansWrite(wd, rows); return codex.read(wd); };

test('#9880: a last turn that ended in an error is read, with its time and a short code, and never the API sentence', () => {
  const r = read9880([ansEv(1, 'task_started'), failedEnd9880(17)]);
  assert.equal(r.found, true);
  assert.equal(r.turnFailedAt, ANS_T(17));
  assert.equal(r.turnFailedCode, '401 other');
  assert.equal(JSON.stringify(r).includes('Unauthorized'), false, 'the sentence is nowhere in what is returned');
  // CONTROL: a turn that ended well, and a session with no turn end at all, say nothing failed.
  for (const rows of [[ansEv(1, 'task_started'), goodEnd9880(5)], [ansEv(1, 'task_started')], []]) {
    const ok = read9880(rows);
    assert.equal(ok.turnFailedAt, null);
    assert.equal(ok.turnFailedCode, null);
  }
});

test('#9880: a failed turn stands only while nothing has happened since', () => {
  const failed = [ansEv(1, 'task_started'), failedEnd9880(17)];
  assert.equal(read9880([...failed, ansEv(30, 'task_started')]).turnFailedAt, null, 'a new turn has started');
  assert.equal(read9880([...failed, ansEv(30, 'task_started'), goodEnd9880(40)]).turnFailedAt, null, 'a later turn ended well');
  assert.equal(read9880([...failed, ansEv(30, 'turn_aborted')]).turnFailedAt, null, 'an interruption');
  assert.equal(read9880([...failed, goodEnd9880(40)]).turnFailedAt, null, 'a good end with no start row seen before it');
  assert.equal(read9880([...failed, ansEv(30, 'task_started'), failedEnd9880(45)]).turnFailedAt, ANS_T(45), 'the newest failure is the one named');
  // Rows that are not a turn starting or ending change nothing (a count, the agent's words, an unknown event).
  assert.equal(read9880([...failed, ansCount(20, 5), ansSaid(21, 'x'), ansEv(22, 'something_new')]).turnFailedAt, ANS_T(17));
  assert.equal(read9880([ansEv(1, 'task_started'), goodEnd9880(5), ansEv(6, 'task_started'), failedEnd9880(9)]).turnFailedAt, ANS_T(9));
});

test('#9880: the short code is a status number and a plain word only', () => {
  const code = (error) => read9880([ansEv(1, 'task_started'), failedEnd9880(3, error)]).turnFailedCode;
  assert.equal(code({ message: 'unexpected status 429 Too Many Requests: x', codex_error_info: 'usage_limit_exceeded' }), '429 usage_limit_exceeded');
  assert.equal(code({ message: 'stream disconnected before completion', codex_error_info: 'other' }), 'other');
  assert.equal(code({ message: 'the person wrote unexpected status 503 in a prompt' }), '', 'the number only where Codex writes it, at the start');
  assert.equal(code({ message: 'unexpected status 4013 x' }), '');
  assert.equal(code({ message: 'unexpected status 601 x' }), '');
  assert.equal(code({ message: 'unexpected status 500 x', codex_error_info: 'Has Spaces and Capitals' }), '500');
  assert.equal(code({ message: 'unexpected status 500 x', codex_error_info: { http: 500 } }), '500', 'a kind that is not a word is left out');
  assert.equal(code({ message: 'unexpected status 500 x', codex_error_info: 'a'.repeat(41) }), '500');
  // Any value but null is a failure (the same rule answerTo uses); one that is not an object has no code.
  for (const odd of ['a string', true, 0]) {
    const r = read9880([ansEv(1, 'task_started'), failedEnd9880(3, odd)]);
    assert.equal(r.turnFailedAt, ANS_T(3)); assert.equal(r.turnFailedCode, '');
  }
  assert.equal(read9880([ansEv(1, 'task_started'), failedEnd9880(3, null)]).turnFailedAt, null, 'an error of null is a healthy end');
});

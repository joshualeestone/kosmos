'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * #3939 slice 2: engine/muserun.js. A fake `muse` in a sandboxed home prints events in the shape
 * Homer captured on card #3939; the real Muse Code is never run here.
 *
 *   node --test engine/muserun.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeRunnerStub } = require('../test-support/runnerstub');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-run-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
// #3939 3c-1: every turn now reads Muse's own file (fileAtStart), so never the real one (round 7).
process.env.XDG_CONFIG_HOME = path.join(SANDBOX, 'xdg');
delete process.env.AGENT_WORKFORCE_MUSE_BIN;
const run = require('./muserun');
const gate = require('./live-execution');
test.after(() => { gate.resetForTests(); run.resetForTests(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const BIN = path.join(SANDBOX, '.local', 'bin', 'muse');
const WORK = path.join(SANDBOX, 'agent-folder');
fs.mkdirSync(WORK, { recursive: true });
const SID = '60c4a188-6411-4e4d-8863-b8f7e94d27f8';
const ev = (seq, type, payload) => JSON.stringify({ schema_version: 1, stream: { kind: 'session', id: SID }, sequence: seq, payload_type: type, payload });
const TURN = [
  ev(1, 'runtime.command.accepted', { kind: 'command_accepted' }),
  ev(3, 'run.model.configured', { kind: 'run_model_configured', provider_id: 'meta', model_id: 'muse-spark-1.3-contributor' }),
  ev(81, 'run.output.delta', { kind: 'run_output_delta', text: 'Appended' }),
  ev(82, 'run.output.delta', { kind: 'run_output_delta', text: ' the line.' }),
  ev(90, 'run.terminal.completed', { kind: 'run_terminal_completed', text: 'DONE', terminal: 'completed' }),
].join('\n') + '\n';

function fakeMuse(body) {
  fs.mkdirSync(path.dirname(BIN), { recursive: true });
  fs.writeFileSync(BIN, '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
}

test('#3939: turnArgs passes the workspace (real path) on every turn, the session, and the prompt last', () => {
  const link = path.join(SANDBOX, 'via-link');
  // 'junction': a folder link Windows makes without elevation; macOS and Linux ignore the type (kosmos#8378).
  try { fs.symlinkSync(WORK, link, 'junction'); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const t = run.turnArgs({ workspace: link, sessionId: SID, prompt: '-x looks like a flag' });
  assert.equal(t.error, undefined, JSON.stringify(t));
  assert.equal(t.workspace, fs.realpathSync(WORK), 'the workspace was not resolved through the symlink (a precaution: Muse refused a data folder through one)');
  const a = t.args;
  assert.deepEqual(a.slice(0, 2), ['exec', '--json']);
  assert.equal(a[a.indexOf('--workspace') + 1], t.workspace);
  assert.equal(a[a.indexOf('--session-id') + 1], SID);
  assert.equal(a[a.indexOf('--approval-mode') + 1], 'on-request', 'the default approval mode is not on-request');
  // #4569: Muse's default sandbox blocks 127.0.0.1, so without this the agent's kosmos reply never reaches the board.
  assert.ok(a.includes('--disable-sandbox'), 'Muse is launched with its sandbox on: kosmos reply cannot reach the board (#4569)');
  assert.ok(a.indexOf('--disable-sandbox') < a.indexOf('--'), 'the sandbox flag is after --, so Muse would read it as the prompt');
  assert.ok(a.includes('--user-input-auto-resolve') && a.includes('--trust-workspace') && a.includes('--no-foreign-personal-context'));
  assert.deepEqual(a.slice(-2), ['--', '-x looks like a flag'], 'the prompt is not last, after --');
});

test('#3939: turnArgs refuses what Kosmos will not hand Muse', () => {
  assert.match(run.turnArgs({ workspace: WORK, sessionId: SID, prompt: '  ' }).error, /nothing to send/);
  assert.match(run.turnArgs({ workspace: WORK, sessionId: 'not-a-uuid', prompt: 'hi' }).error, /session id/);
  assert.match(run.turnArgs({ workspace: WORK, sessionId: SID, prompt: 'hi', approvalMode: 'yolo' }).error, /approval mode/);
  assert.match(run.turnArgs({ workspace: path.join(SANDBOX, 'nowhere'), sessionId: SID, prompt: 'hi' }).error, /not there/);
  assert.match(run.turnArgs({ workspace: 'agent-folder', sessionId: SID, prompt: 'hi' }).error, /not there/, 'a relative folder was taken (round 1)');
  const file = path.join(SANDBOX, 'a-file'); fs.writeFileSync(file, 'x');
  assert.match(run.turnArgs({ workspace: file, sessionId: SID, prompt: 'hi' }).error, /not a folder/);
});

test('#3939: parseEvents reads the session, the model, the answer and whether the turn finished', () => {
  const p = run.parseEvents(TURN);
  assert.equal(p.sessionId, SID);
  assert.equal(p.model, 'muse-spark-1.3-contributor');
  assert.equal(p.text, 'DONE', 'the final answer did not win over the deltas');
  assert.equal(p.done, true);
  assert.equal(p.terminal, 'completed');
  assert.equal(p.events, 5);
  const cut = run.parseEvents(TURN.split('\n').slice(0, 4).join('\n') + '\nnot json\n');
  assert.equal(cut.done, false, 'a turn with no terminal event read as finished');
  assert.equal(cut.text, 'Appended the line.', 'the deltas were not joined when there is no final answer');
  assert.equal(cut.unreadable, 1, 'a line that is not JSON was not counted');
  assert.deepEqual(run.parseEvents(''), { sessionId: null, model: null, text: '', done: false, terminal: null, events: 0, unreadable: 0 });
  // Round 1: a terminal event that is not "completed" is not a finished turn.
  const failed = run.parseEvents(TURN.split('\n').slice(0, 4).join('\n') + '\n' + ev(90, 'run.terminal.completed', { kind: 'run_terminal_completed', terminal: 'failed', reason: 'x' }));
  assert.equal(failed.done, false, 'a failed run read as done');
  assert.equal(failed.terminal, 'failed');
});

test('#3939: runTurn runs the launcher it found, in the agent\'s folder, and reports a finished turn', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const argsFile = path.join(SANDBOX, 'args.txt'); const cwdFile = path.join(SANDBOX, 'cwd.txt');
  fs.writeFileSync(path.join(SANDBOX, 'turn.jsonl'), TURN);
  fakeMuse('printf "%s\\n" "$@" > "' + argsFile + '"\npwd -P > "' + cwdFile + '"\ncat "' + path.join(SANDBOX, 'turn.jsonl') + '"');
  gate.allowLiveExecution();
  try {
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'Append a line' });
    assert.deepEqual({ ok: r.ok, exitCode: r.exitCode, sessionId: r.sessionId, text: r.text, because: r.because },
      { ok: true, exitCode: 0, sessionId: SID, text: 'DONE', because: null });
    assert.equal(fs.readFileSync(cwdFile, 'utf8').trim(), fs.realpathSync(WORK), 'the turn did not run in the agent\'s folder');
    assert.match(fs.readFileSync(argsFile, 'utf8'), /^exec\n--json\n--workspace\n/);
  } finally { gate.resetForTests(); }
});

test('#3939: runTurn says why in words: a busy session, no sign-in, a turn that stopped early', { timeout: 20000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  gate.allowLiveExecution();
  run.setForTests({ turnTimeoutMs: 2000, hardCapMs: 4000 });   // round 3: a regression fails here, not after ten minutes
  try {
    fakeMuse('echo "session ' + SID + ' is already in use" >&2\nexit 1');
    let r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, false); assert.equal(r.exitCode, 1); assert.match(r.because, /still working/);
    fakeMuse('echo "missing meta credentials: run muse login or set META_API_KEY" >&2\nexit 1');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.match(r.because, /not signed in/);
    fakeMuse('echo "missing meta credential in /x/auth.json: run muse login" >&2\nexit 1');   // Homer's singular line
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.match(r.because, /not signed in/, 'the singular credential line was not read as not signed in');
    fakeMuse('kill -SEGV $$');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN, 'a crash was reported as a timeout (round 1)');
    fakeMuse('cat > /dev/null\ncat "' + path.join(SANDBOX, 'turn.jsonl') + '"');   // reads its input to the end
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, true, 'a Muse that reads its input waited on it (input must be closed, round 1)');
    fakeMuse("echo '" + TURN.split('\n')[2] + "'");   // a delta, then exit 0 with no terminal event
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, false, 'an exit 0 with no finished turn read as ok');
    assert.match(r.because, /stopped before finishing/);
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('kosmos#7615 item 4: quotaLine reads only a sentence that says Meta\'s quota refused the run, and quotes only its words', () => {
  // Each refusal, and exactly what is quoted from it.
  for (const [line, words] of [
    ['429 Subscription quota exhausted. Resets at 2026-11-02T00:00:00Z', 'Subscription quota exhausted (resets 2026-11-02T00:00:00Z)'],
    ['429 Subscription quota exhausted, resets 2026-11-02 00:00 UTC', 'Subscription quota exhausted (resets 2026-11-02 00:00 UTC)'],
    ['error: monthly usage quota exceeded; try again later', 'usage quota exceeded'],
    ['You have exhausted your usage quota', 'exhausted your usage quota'],
    ['You exceeded your current subscription quota, please check your plan', 'exceeded your current subscription quota'],
    ['subscription_quota_exceeded', 'subscription_quota_exceeded'], ['insufficient_quota', 'insufficient_quota'],
    ['Usage quota has been exhausted until 23:00 UTC', 'Usage quota has been exhausted (resets 23:00 UTC)'],
    ['429 Subscription quota exhausted (100% used). Retry at 2026-11-02 00:00 UTC', 'Subscription quota exhausted (resets 2026-11-02 00:00 UTC)'],
    ['429 Subscription quota exhausted (retry-after: 21600s)', 'Subscription quota exhausted'],   // six hours: a reset, not a rate
    ['Subscription quota exhausted: 0% remaining', 'Subscription quota exhausted'],
    ['usage  quota\texhausted', 'usage quota exhausted'],
  ]) assert.equal(run.quotaLine(line, true), words, line);
  // Not a refusal. Each line names the subscription or usage quota and a refusal word, so only the rule in its comment
  // refuses it (a mutation sweep switches each rule off in turn).
  for (const no of [
    '', '429 Too Many Requests', 'Request failed with status code 429', 'HTTP 429: quota', 'your quota has been exhausted',
    'You exceeded your current quota', 'QuotaExceeded', 'RESOURCE_EXHAUSTED: quota', 'You are out of quota',
    'Error: max_tokens exceeded: subscription quota of 8k tokens',       // the refusal word must sit beside the quota
    'You have not exceeded your subscription quota', 'You have not yet exhausted your usage quota',             // negation
    'usage: 3 sessions. quota exhausted', 'Subscription plan quota exhausted',     // the quota must follow its name at once
    '{"usage_quota_exceeded": false, "status": 429}', 'usage_quota_exceeded=0',                                   // a false flag
    'note: 80% of monthly usage quota exceeded', '429 Usage quota exceeded 80 %', 'Subscription quota exceeded 90 percent',
    '429 usage quota exceeded threshold',                                                                          // a share
    '429: rate usage quota exceeded', '429 usage quota exceeded (burst)', '429 usage quota exceeded: too many parallel sessions',
    '429 usage quota exceeded, concurrency 4', 'usage quota exceeded per minute', '429 tokens per minute usage quota exceeded',
    'usage quota exceeded, requests-per-day', 'usage quota exceeded (rpm)', 'subscription quota exceeded, throttled',  // a rate
    'warn: subscription quota exhausted for model large, falling back to small', 'usage quota exceeded, switching to small',
    'usage quota exceeded, continuing', 'subscription quota exhausted; fallback model in use',                        // a fallback
    'usage quota exceeded for tool web_search',                                                                     // a tool's
    'write /Users/x/.muse/session.db: disk usage quota exceeded', 'EDQUOT: usage quota exceeded',
    'IndexedDB storage usage quota exceeded',                                                                       // this computer
    '429 usage quota exceeded, try again in 2s', '429 usage quota exceeded. Retry-After: 30', 'usage quota exceeded, wait 500ms',
    'usage quota exceeded, retry in 59 minutes',                                                                    // a short wait
  ]) assert.equal(run.quotaLine(no, true), null, no);
  // A URL's "%3A" is not a share, and "100%" is not a notice.
  assert.equal(run.quotaLine('Usage quota exhausted, details at https://x/q?t=10%3A00', true), 'Usage quota exhausted');
  // A wait of an hour or more is a reset, whatever its unit.
  assert.equal(run.quotaLine('Usage quota exhausted, retry in 90 minutes', true), 'Usage quota exhausted');
  // Only a time after the refusal is its reset.
  assert.equal(run.quotaLine('Job until 01:00 queued. Usage quota exhausted', true), 'Usage quota exhausted');
  // "retrying" and "retried" are skipped only when asked (stderr), never in a run failure's own words.
  const retrying = 'warn: usage quota exceeded, retrying';
  assert.equal(run.quotaLine(retrying, true), null);
  assert.equal(run.quotaLine(retrying), 'usage quota exceeded');
  assert.equal(run.quotaLine('usage quota exhausted, retried twice', true), null, 'review 3: "retried" is a retry too');
  // Review 6 BLOCKER: nothing else on the line reaches the person, however it is written.
  for (const line of [
    '429 usage quota exhausted auth_token=ATOK client_secret=CS refresh_token=RT id_token=IT',
    'request to https://graph.meta.ai/v1?client_secret=SEKRIT&refresh_token=RTOK: 429 usage quota exhausted',
    'Error at /Users/josh/proj/secret-plan/x.js:12: 429 usage quota exhausted, Authorization: abc123rawtoken',
    '429 usage quota exhausted for josh@example.com EAABwbhfSECRET X-Amz-Signature=deadbeef password%3Dhunter2',
    '429 usage quota exhausted {"api_key": "abc def ghi"} see /Users/agent1/.muse/logs',
  ]) assert.equal(run.quotaLine(line), 'usage quota exhausted', line);
  // A reset time is quoted only as digits and its separators.
  assert.equal(run.quotaLine('usage quota exhausted, resets at sk-live_ABCDEF123456'), 'usage quota exhausted');
  // Review 8: each of these is something other than a used-up quota, so none is claimed.
  for (const no of [
    '429 Subscription quota exhausted. Retry after 30 seconds', '429 Subscription quota exhausted. Try again after 5 seconds',
    'Subscription quota exhausted, resets in 30 seconds', 'Usage quota exceeded. Try again in a few seconds',
    'Usage quota exceeded; retry_after=30', 'Subscription quota exhausted, back shortly',                         // a short wait
    'rate_limit_exceeded: usage quota exceeded', 'RateLimitError: Subscription quota exhausted',
    'x-ratelimit-remaining: 0; usage quota exceeded', 'usage quota exceeded for the current minute',
    'usage quota exceeded (10 req/min)',                                                                         // a rate
    '429 Too Many Requests. If you have exceeded your usage quota, check your plan', 'You haven\'t exceeded your usage quota',
    'You never exceeded your usage quota', 'Check whether you exceeded your usage quota',                          // not a refusal
    'subscription_quota_exceeded_count: 0', 'usage_quota_exhausted_at: null',                                      // a field
  ]) assert.equal(run.quotaLine(no, true), null, no);
  // An hour or more, in any unit, is a reset.
  assert.equal(run.quotaLine('Usage quota exhausted, retry in 2 hours', true), 'Usage quota exhausted');
  // Review 8: the reset time only from the refusal's own clause, and never with a zone it would drop.
  for (const [line, words] of [
    ['Usage quota exhausted. Session valid until 2026-12-01', 'Usage quota exhausted'],
    ['usage quota exhausted until 2026-11-02T00:00:00+05:30', 'usage quota exhausted'],
    ['Subscription quota exhausted, resets at 00:00 PST', 'Subscription quota exhausted'],
    ['Subscription quota exhausted (100% used); resets at 00:00 UTC', 'Subscription quota exhausted (resets 00:00 UTC)'],
  ]) assert.equal(run.quotaLine(line, true), words, line);
  // The LAST refusal, not the first (review 1).
  assert.equal(run.quotaLine('usage quota exceeded until 01:00\nusage quota exhausted, resets 02:00'), 'usage quota exhausted (resets 02:00)');
});

test('kosmos#7615 item 4: failureWords reads only a failure event\'s own words, never JSON or a tool\'s output', () => {
  const lines = [
    ev(5, 'run.tool.result', { kind: 'x', message: '429 quota exceeded at /Users/agent1/x TOKEN=sk-abc' }),
    ev(6, 'run.output.delta', { kind: 'x', text: 'quota exhausted 429' }),
    ev(7, 'run.terminal.completed', { kind: 'x', terminal: 'completed', text: 'quota exhausted' }),
    ev(8, 'run.terminal.completed', { kind: 'x', terminal: 'failed', reason: 'provider_error', error: { code: 429, message: 'Subscription quota exhausted' } }),
    ev(9, 'run.failed', { kind: 'x', message: 'boom' }),
    // Not a run failure, so its words are never read, even in a field a failure's would be read from (review 2: a
    // tool's failure is a tool's, and carries a command's output).
    ev(10, 'run.tool.result', { kind: 'x', message: '429 quota exceeded from a file it read' }),
    ev(11, 'run.tool.failed', { kind: 'x', error: 'curl: 429 quota exceeded https://x?key=sk-SECRET' }),
    ev(12, 'run.tool.call.error', { kind: 'x', message: '429 quota exhausted TOKEN=abc' }),
    // Deeper than error.message is never read (review 2: request headers live there).
    ev(13, 'run.error', { kind: 'x', error: { details: [{ request: 'Authorization: Bearer sk-x quota exceeded' }] } }),
    'not json at all: quota exhausted',
  ].join('\n');
  assert.equal(run.failureWords(lines), 'Subscription quota exhausted\nprovider_error\nboom');
  assert.equal(run.quotaRefusal('', lines), 'Subscription quota exhausted', 'a nested error.message was not read (review 1)');
  // A failure event's words win over stderr (review 1)...
  assert.equal(run.quotaRefusal('quota exhausted on stderr', lines), 'Subscription quota exhausted');
  // ...and when a run failure names ANOTHER cause, an earlier stderr quota warning is not read at all (review 2).
  const panic = ev(9, 'run.terminal.completed', { kind: 'x', terminal: 'failed', error: 'panic: index out of range' });
  assert.equal(run.quotaRefusal('warn: free-tier quota exceeded, using paid tier', panic), null);
  assert.equal(run.quotaRefusal('429 Subscription quota exhausted. Resets 00:00', panic), null, 'a sentence of its own is never overridden by stderr');
  // stderr is the fallback when no run failure has words, retry lines skipped there.
  assert.equal(run.quotaRefusal('429 usage quota exhausted', ''), 'usage quota exhausted');
  assert.equal(run.quotaRefusal('warn: usage quota exceeded, retrying', ''), null);
  // Review 3: a run failure that says only a code names no cause, so stderr is still read...
  const coded = ev(9, 'run.terminal.completed', { kind: 'x', terminal: 'failed', reason: 'provider_error' });
  assert.equal(run.quotaRefusal('429 Subscription quota exhausted. Resets 00:00', coded), 'Subscription quota exhausted (resets 00:00)');
  // ...but a code that names its own cause is that cause (review 8), and a sentence of its own still wins, as above.
  for (const reason of ['context_length_exceeded', 'rate_limit_exceeded', 'disk_quota_exceeded', 'max_tokens']) {
    const named = ev(9, 'run.terminal.completed', { kind: 'x', terminal: 'failed', reason });
    assert.equal(run.quotaRefusal('429 Subscription quota exhausted. Resets 00:00', named), null, reason);
  }
  for (const reason of ['error', 'unknown', '500', 'internal_server_error']) {
    const generic = ev(9, 'run.terminal.completed', { kind: 'x', terminal: 'failed', reason });
    assert.equal(run.quotaRefusal('429 Subscription quota exhausted', generic), 'Subscription quota exhausted', reason);
  }
  // A tool's output alone is never read, however it is worded.
  assert.equal(run.quotaRefusal('', lines.split('\n')[0]), null);
});

test('kosmos#7615 item 4: a turn refused for quota says so, with Meta\'s own sentence', { timeout: 20000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  gate.allowLiveExecution();
  run.setForTests({ turnTimeoutMs: 2000, hardCapMs: 4000 });
  try {
    const LINE = '429 Subscription quota exhausted, resets 2026-11-02 00:00 UTC';
    const SAID = 'Subscription quota exhausted (resets 2026-11-02 00:00 UTC)';   // only Meta's words for it, and the time
    fakeMuse('echo "' + LINE + '" >&2\nexit 1');
    let r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, false);
    assert.equal(r.because, run.QUOTA_HEAD + '. Meta said: ' + SAID);
    // In the event stream: a terminal event that did not complete, exit 0, then the same exiting non-zero.
    const failed = ev(9, 'run.terminal.completed', { kind: 'run_terminal_completed', terminal: 'failed', error: LINE });
    fakeMuse("echo '" + failed + "'");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, false);
    assert.equal(r.because, run.QUOTA_HEAD + '. Meta said: ' + SAID, 'the event\'s own sentence, not its JSON');
    fakeMuse("echo '" + failed + "'\nexit 1");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.QUOTA_HEAD + '. Meta said: ' + SAID);
    // A retry Muse recovered from, then an unrelated crash: not a quota refusal (review 1).
    fakeMuse('echo "warn: usage quota exceeded, retrying" >&2\necho "panic: index out of range" >&2\nexit 1');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    // A tool's output naming a quota, then a crash: never read, never quoted (review 1).
    const tool = ev(5, 'run.tool.result', { kind: 'x', message: '429 usage quota exceeded TOKEN=sk-abc' });
    fakeMuse("echo '" + tool + "'\nexit 1");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    // The model's own words about a quota are not a refusal: a crash after them is still COULD_NOT_RUN, and an early
    // stop after them still says it stopped.
    const said = ev(81, 'run.output.delta', { kind: 'run_output_delta', text: 'The 429 usage quota exhausted error means...' });
    fakeMuse("echo '" + said + "'\nkill -SEGV $$");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    fakeMuse("echo '" + said + "'");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.match(r.because, /stopped before finishing/);
    // CONTROL: a completed turn whose text names a quota is ok, and the same followed by a crash is not a quota refusal.
    const done = ev(90, 'run.terminal.completed', { kind: 'run_terminal_completed', text: 'usage quota exhausted 429 explained', terminal: 'completed' });
    fakeMuse("echo '" + done + "'");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, true);
    fakeMuse("echo '" + done + "'\nexit 1");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    // Review 4: a turn Muse completed is never called a quota stop, even when it then exits non-zero after a refusal line.
    fakeMuse("echo '" + done + "'\necho '429 Subscription quota exhausted' >&2\nexit 1");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    // A turn that ran partway: its text stays, and the line says Muse Code stopped (not that the turn "did not run").
    const part = ev(81, 'run.output.delta', { kind: 'run_output_delta', text: 'Step 1 done.' });
    fakeMuse("echo '" + part + "'\necho '" + failed + "'\nexit 1");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.text, 'Step 1 done.');
    assert.match(r.because, /so Muse Code stopped\. Meta said: /);
    // Order (review 1): a sign-in failure that also mentions a quota still says not signed in.
    fakeMuse('echo "missing meta credential; usage quota exhausted" >&2\nexit 1');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.match(r.because, /not signed in/);
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('#3939: a turn that ignores TERM is stopped by SIGKILL at the timeout', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  fakeMuse("trap '' TERM\nexec sleep 7");
  run.setForTests({ turnTimeoutMs: 300, hardCapMs: 20000 });
  gate.allowLiveExecution();
  try {
    const t0 = Date.now();
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.ok(Date.now() - t0 < 5000, 'a child ignoring TERM kept the turn waiting');
    assert.match(r.because, /did not finish the turn in time/);
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('#3939: runTurn never hangs or rejects: no answer at all, a closed gate, nothing installed', { timeout: 5000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const marker = path.join(SANDBOX, 'ran.txt');
  fakeMuse('touch "' + marker + '"\nexit 0');
  run.setForTests({ runMuse: () => { /* never calls back */ }, hardCapMs: 200 });
  let r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
  assert.equal(r.because, run.TIMED_OUT);
  run.resetForTests();
  gate.resetForTests();
  fs.rmSync(marker, { force: true });
  r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });   // gate closed
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(marker), false, 'with the gate closed, muse ran anyway (round 1)');
  fs.rmSync(path.join(SANDBOX, '.local'), { recursive: true, force: true });
  r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
  assert.match(r.because, /not on this computer|not wired up/);
});

/* #4159: on a loaded machine a short timeout or cap can stop the launcher before it has started its child. Then there is
   no child and the case has not run, so the turn runs again, up to TRIES times; the stop itself is checked on a turn
   where the child did start. The child counts as started only when the file holds a real pid: the stop can also land
   after the shell created the file and before echo wrote to it, and Number('') is 0, which process.kill reads as this
   whole process group. No new turn starts after DEADLINE_MS, which leaves a slow turn room to finish inside the test's
   8 s timeout, so a machine too loaded to run the case gets the "did not run" message, not a bare timeout. */
const isRealPid = (p) => Number.isInteger(p) && p > 1;   // 0 is our own group, 1 is launchd
const readPid = (file) => {
  try { return Number(fs.readFileSync(file, 'utf8').trim()); } catch { return NaN; }
};
// Whether a process this test started is still running; if it is, it is stopped. A number that is not a real pid is
// never signalled. Only a PID this test started reaches here.
function stopIfAlive(pid) {
  if (!isRealPid(pid)) return false;
  try { process.kill(pid, 0); } catch { return false; }
  try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  return true;
}
async function turnThatStarted(pidFile) {
  const TRIES = 5;
  const DEADLINE_MS = 4000;
  const deadline = Date.now() + DEADLINE_MS;
  let r;
  let waited = 0;
  let pid = NaN;
  for (let i = 0; i < TRIES && Date.now() < deadline; i += 1) {
    fs.rmSync(pidFile, { force: true });
    const t0 = Date.now();
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    waited = Date.now() - t0;
    pid = readPid(pidFile);
    if (isRealPid(pid)) break;
  }
  assert.ok(isRealPid(pid), 'the launcher never started its child before the stop (' + TRIES + ' turns or ' + DEADLINE_MS / 1000 + ' s), so this case did not run');
  return { r, waited, pid };
}

test('#3939 round 1: at the timeout, what the launcher started is stopped too (its own process group)', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const pidFile = path.join(SANDBOX, 'child.pid');
  fakeMuse('sleep 6 &\necho $! > "' + pidFile + '"\nwait');   // a launcher that does NOT exec its binary
  run.setForTests({ turnTimeoutMs: 300, hardCapMs: 20000 });
  gate.allowLiveExecution();
  try {
    const { r, waited, pid } = await turnThatStarted(pidFile);
    // Without the group stop, the child holds the output open and the turn waits for it to end on its own.
    assert.ok(waited < 3000, 'the turn waited ' + waited + ' ms on a child the launcher started');
    assert.equal(r.because, run.TIMED_OUT);
    await new Promise((res) => setTimeout(res, 200));
    const alive = stopIfAlive(pid);
    assert.equal(alive, false, 'the launcher\'s child kept running after the timeout');
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('#3939 round 2: with the gate closed, the refusal names the command but never the person\'s prompt', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  fakeMuse('exit 0');
  const seen = [];
  const real = gate.refuseOrWarn;
  gate.refuseOrWarn = (mod, file, args) => { seen.push({ mod, file, args }); };
  gate.resetForTests();
  try {
    await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'my private plans for Tuesday' });
  } finally { gate.refuseOrWarn = real; }
  assert.equal(seen.length, 1, 'the closed gate was not asked (convention 3)');
  const said = JSON.stringify(seen[0]);
  assert.ok(!said.includes('my private plans'), 'the prompt reached the refusal log: ' + said);
  assert.equal(seen[0].args[seen[0].args.length - 1], '<prompt>');
  assert.equal(seen[0].args[0], 'exec', 'CONTROL: the rest of the command is still named');
});

test('#3939 round 2: the hard cap alone stops a running muse, not only answers for it', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const pidFile = path.join(SANDBOX, 'cap.pid');
  fakeMuse('echo $$ > "' + pidFile + '"\nexec sleep 7');
  run.setForTests({ turnTimeoutMs: 60000, hardCapMs: 300 });   // the turn's own timeout would come far later
  gate.allowLiveExecution();
  try {
    const { r, pid } = await turnThatStarted(pidFile);
    assert.equal(r.because, run.TIMED_OUT);
    await new Promise((res) => setTimeout(res, 300));
    const alive = stopIfAlive(pid);
    assert.equal(alive, false, 'the hard cap answered, but muse kept running behind the answer');
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('#3939 round 3: a turn that says more than Kosmos reads is stopped at once, and says so', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const pidFile = path.join(SANDBOX, 'over.pid');
  fakeMuse('echo $$ > "' + pidFile + '"\nhead -c 5000 /dev/zero | tr "\\0" x\nexec sleep 7');
  run.setForTests({ turnTimeoutMs: 60000, hardCapMs: 60000, maxBytes: 1024 });
  gate.allowLiveExecution();
  try {
    const t0 = Date.now();
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.ok(Date.now() - t0 < 3000, 'the turn kept running past the output cap');
    assert.match(r.because, /said more than Kosmos reads/);
    assert.equal(r.ok, false);
  } finally {
    stopIfAlive(readPid(pidFile));
    gate.resetForTests(); run.resetForTests();
  }
});

test('#3939 round 3: once the launcher has exited, its group is never signalled (the number may be someone else\'s)', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const pidFile = path.join(SANDBOX, 'launcher.pid'); const helperFile = path.join(SANDBOX, 'helper.pid');
  // A helper that leaves the group (a new session) keeps the output open after the launcher exits 0.
  fakeMuse('echo $$ > "' + pidFile + '"\nperl -MPOSIX -e \'setsid(); sleep 5\' &\necho $! > "' + helperFile + '"\nexit 0');
  run.setForTests({ turnTimeoutMs: 500, hardCapMs: 20000 });
  gate.allowLiveExecution();
  const realKill = process.kill; const groupSignals = []; const helpers = [];
  process.kill = function (pid, sig) { if (pid < 0 && sig) groupSignals.push(pid); return realKill.apply(process, arguments); };
  try {
    /* kosmos#9388: under load the stand-in launcher may not start (and write its pid) inside the 500 ms turn, and the
       control below then had nothing to measure. As turnThatStarted does for the other arms: try the turn again, a few
       times inside a deadline, until the launcher is seen to have run, each try from a clean slate. */
    let r; let waited = 0; let launcher = NaN;
    // Review: every try's helper is kept, as a failed try's may start late, and all are stopped in finally.
    helpers.length = 0;
    const deadline = Date.now() + 4000;
    for (let i = 0; i < 5 && Date.now() < deadline; i += 1) {
      fs.rmSync(pidFile, { force: true }); fs.rmSync(helperFile, { force: true });
      groupSignals.length = 0;
      const t0 = Date.now();
      r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
      waited = Date.now() - t0;
      launcher = readPid(pidFile);
      helpers.push(readPid(helperFile));
      if (isRealPid(launcher)) break;
    }
    assert.ok(isRealPid(launcher), 'CONTROL: the launcher ran (5 turns or 4 s)');
    assert.ok(waited < 3000, 'the turn waited on a helper outside the group');
    assert.equal(r.because, run.TIMED_OUT);
    assert.deepEqual(groupSignals.filter((g) => g === -launcher), [], 'the exited launcher\'s group number was signalled');
  } finally {
    process.kill = realKill;
    for (const h of helpers.concat(readPid(helperFile))) stopIfAlive(h);
    gate.resetForTests(); run.resetForTests();
  }
});

test('#3939 round 3: on anything but a Mac or Windows (kosmos#5953), runTurn refuses before running anything (the override bypasses slice 1\'s check)', { timeout: 5000 }, async () => {
  const marker = path.join(SANDBOX, 'win-ran.txt');
  fakeMuse('touch "' + marker + '"\nexit 0');
  process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
  run.setForTests({ platform: 'linux' });
  gate.allowLiveExecution();
  try {
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.NOT_WIRED_UP);
    assert.equal(fs.existsSync(marker), false, 'muse ran off a Mac');
  } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); run.resetForTests(); }
});

test('#3939 3c-1: a refused turn ends the signed-in answer; a crash does not; a sign-in during the turn survives; a completed turn restores it', { timeout: 30000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const musestatus = require('./musestatus');
  const markIn = () => { fs.mkdirSync(musestatus.signinFolder(), { recursive: true }); fs.writeFileSync(musestatus.signedInMarker(), '{}\n'); };
  const clean = () => { fs.rmSync(musestatus.signedInMarker(), { force: true }); fs.rmSync(musestatus.eventsFolder(), { recursive: true, force: true }); };
  const was = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = fs.mkdtempSync(path.join(SANDBOX, 'xdg-'));   // never the real auth.json (round 1)
  gate.allowLiveExecution();
  run.setForTests({ turnTimeoutMs: 4000, hardCapMs: 6000 });
  try {
    clean(); markIn();
    const old = Date.now() / 1000 - 60; fs.utimesSync(musestatus.signedInMarker(), old, old);   // signed in before the turns
    fakeMuse('kill -SEGV $$');
    await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(musestatus.signedIn().signedIn, true, 'a crash ended the sign-in (it says nothing about it)');
    fakeMuse('echo "session ' + SID + ' is already in use" >&2\nexit 1');
    await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(musestatus.signedIn().signedIn, true, 'a busy session ended the sign-in');
    fakeMuse('echo "missing meta credential in /x/auth.json: run muse login" >&2\nexit 1');
    let r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.match(r.because, /not signed in/, 'the turn\'s own answer changed');
    assert.equal(musestatus.signedIn().signedIn, false, 'a refused credential left Kosmos saying signed in');

    // The race (round 1): a turn that began signed out finishes AFTER the person signed in.
    clean();
    fakeMuse('sleep 1\necho "missing meta credential" >&2\nexit 1');
    const turn = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    await new Promise((res) => setTimeout(res, 300));
    markIn();                                            // Kosmos's sign-in finished mid-turn
    r = await turn;
    assert.match(r.because, /not signed in/, 'CONTROL: the slow turn was refused');
    assert.deepEqual(musestatus.signedIn(), { signedIn: true, how: 'kosmos' }, 'a refusal that began before the sign-in undid it');

    // A completed turn restores the answer after a refusal (a terminal muse login is seen only this way).
    clean();
    musestatus.markSignedOut(Date.now() - 5000);   // refused well before: a same-millisecond tie is signed out by design (round 3)
    assert.equal(musestatus.signedIn().signedIn, false, 'CONTROL: signed out before the good turn');
    fakeMuse('cat > /dev/null\ncat "' + path.join(SANDBOX, 'turn.jsonl') + '"');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, true, 'CONTROL: the turn completed');
    assert.deepEqual(musestatus.signedIn(), { signedIn: true, how: 'kosmos' }, 'a completed turn did not restore the answer');

    // Round 2: a slow success that began BEFORE another agent's refusal must not undo it.
    clean(); markIn();
    fakeMuse('sleep 1\ncat > /dev/null\ncat "' + path.join(SANDBOX, 'turn.jsonl') + '"');
    const slow = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    await new Promise((res) => setTimeout(res, 300));
    musestatus.markSignedOut();                        // another agent's turn was refused meanwhile
    r = await slow;
    assert.equal(r.ok, true, 'CONTROL: the slow turn completed');
    assert.equal(musestatus.signedIn().signedIn, false, 'a slow success from before the refusal undid it');

    // Round 7: a refusal that FINISHES after another agent's success began is not beaten by it (overlap).
    clean();
    fakeMuse('sleep 1\necho "missing meta credential" >&2\nexit 1');
    const refusing = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    await new Promise((res) => setTimeout(res, 300));
    musestatus.markTurnSignedIn(Date.now());            // another agent's turn began mid-refusal and completed
    r = await refusing;
    assert.match(r.because, /not signed in/, 'CONTROL: the slow turn was refused');
    assert.equal(musestatus.signedIn().signedIn, false, 'an overlapping success hid a refusal that finished after it');
  } finally {
    run.resetForTests(); clean();
    if (was === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = was;
  }
});

test('#3939 3c-3a: the caller\'s stop ends a running turn: Muse is stopped and the answer says Stopped', { timeout: 8000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  const pidFile = path.join(SANDBOX, 'stop.pid');
  fakeMuse('echo $$ > "' + pidFile + '"\nexec sleep 7');
  run.setForTests({ turnTimeoutMs: 60000, hardCapMs: 60000 });   // neither limit comes during this test
  gate.allowLiveExecution();
  try {
    let stop = null;
    const turn = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stop = f; } });
    assert.equal(typeof stop, 'function', 'the caller was not handed a stop');
    for (let i = 0; i < 250 && !isRealPid(readPid(pidFile)); i++) await new Promise((res) => setTimeout(res, 20));
    assert.ok(isRealPid(readPid(pidFile)), 'the fake muse never started, so this test cannot say anything about stop');
    stop();
    const r = await turn;
    assert.equal(r.ok, false);
    assert.equal(r.because, run.STOPPED);
    const pid = readPid(pidFile);
    await new Promise((res) => setTimeout(res, 300));
    const alive = stopIfAlive(pid);
    assert.equal(alive, false, 'Stopped was answered, but muse kept running behind it');
    assert.doesNotThrow(() => stop(), 'a second stop after the turn ended must do nothing');
  } finally { gate.resetForTests(); run.resetForTests(); }
});

/* #4603 (10-05 user diagnostic R7): the model is named while the turn runs, not only when it ends. */
test('#4603 R7: modelWatcher names the model from whole lines, across chunk and UTF-8 splits, and never throws', () => {
  const seen = [];
  const w = run.modelWatcher((m) => seen.push(m));
  const line = TURN.split('\n')[1] + '\n';   // the run.model.configured event
  const buf = Buffer.from('{"payload_type":"run.output.delta","payload":{"text":"café"}}\n' + line);
  // One byte at a time: the model line and a two-byte character are split everywhere they can be.
  for (let i = 0; i < buf.length; i++) w(buf.subarray(i, i + 1));
  assert.deepEqual(seen, ['muse-spark-1.3-contributor']);
  // A line that is not JSON, or names no model, is not a model.
  w(Buffer.from('run.model.configured but not json\n{"payload_type":"run.model.configured","payload":{}}\n'));
  assert.deepEqual(seen, ['muse-spark-1.3-contributor'], 'a line with no model_id was read as one');
  // A throwing callback does not cost the rest of the chunk: the next model line is still read.
  const after = [];
  let first = true;
  const wt = run.modelWatcher((m) => { if (first) { first = false; throw new Error('boom'); } after.push(m); });
  assert.doesNotThrow(() => wt(Buffer.from(line + line.replace('muse-spark-1.3-contributor', 'muse-spark-2'))));
  assert.deepEqual(after, ['muse-spark-2'], 'a throwing callback lost the next line in the same chunk');
  // A model event split by no newline yet is not read until its line ends.
  const w2seen = []; const w2 = run.modelWatcher((m) => w2seen.push(m));
  w2(Buffer.from(line.slice(0, -1)));
  assert.deepEqual(w2seen, [], 'a line was read before it ended');
  w2(Buffer.from('\n'));
  assert.deepEqual(w2seen, ['muse-spark-1.3-contributor']);
});

test('#4603 R7: a line longer than the cap is dropped whole, and the next line is still read', () => {
  const seen = [];
  const w = run.modelWatcher((m) => seen.push(m));
  // A model event that is only read if the whole over-long line was held: the cap is what keeps it out.
  const big = '{"payload_type":"run.model.configured","payload":{"model_id":"held-too-long","pad":"' + 'x'.repeat(70 * 1024) + '"}}';
  for (let i = 0; i < big.length; i += 4096) w(Buffer.from(big.slice(i, i + 4096)));
  w(Buffer.from('\n' + TURN.split('\n')[1] + '\n'));
  assert.deepEqual(seen, ['muse-spark-1.3-contributor'], 'the line after an over-long one was lost, or the long one was read');
  // The TAIL of an over-long line is itself shaped like a model event, so only the drop flag keeps it out: 65 KB of
  // padding in one chunk crosses the cap, then the rest of that same line arrives.
  const w3seen = []; const w3 = run.modelWatcher((m) => w3seen.push(m));
  w3(Buffer.from('x'.repeat(65 * 1024)));
  w3(Buffer.from('{"payload_type":"run.model.configured","payload":{"model_id":"tail-of-long"}}\n'));
  assert.deepEqual(w3seen, [], 'the tail of a dropped over-long line was read as its own line');
  // A whole over-long line that arrives in ONE chunk, newline included, is dropped too.
  w3(Buffer.from('{"payload_type":"run.model.configured","payload":{"model_id":"one-chunk-long","pad":"' + 'x'.repeat(65 * 1024) + '"}}\n'));
  assert.deepEqual(w3seen, [], 'a complete over-long line in one chunk was read');
});

test('#4603 R7: runTurn tells onModel while Muse still runs, and a stopped turn still carries the model', { timeout: 10000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  gate.allowLiveExecution();
  run.setForTests({ turnTimeoutMs: 8000, hardCapMs: 9000 });
  try {
    fakeMuse("echo '" + TURN.split('\n')[1] + "'\nexec sleep 7");
    let stopIt = null;
    let named = null;
    const gotModel = new Promise((ok) => { named = ok; });
    const p = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; }, onModel: (m) => named(m) });
    const m = await Promise.race([gotModel, new Promise((_, no) => setTimeout(() => no(new Error('onModel did not fire while the turn ran')), 4000).unref())]);
    assert.equal(m, 'muse-spark-1.3-contributor');
    stopIt();
    const r = await p;
    assert.equal(r.because, run.STOPPED);
    assert.equal(r.model, 'muse-spark-1.3-contributor', 'a stopped turn dropped the model its stream named');
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('#4603 R7 review 1: output that arrives after a turn was stopped never reaches onModel', { timeout: 5000 }, async () => {
  gate.allowLiveExecution();
  /* Only so the turn sees Muse installed; runMuse below is the fake, so any platform runs it. kosmos#8378: named by
     AGENT_WORKFORCE_MUSE_BIN (honoured on any platform, where the default place is a Mac's only) and written by
     writeRunnerStub (a .cmd beside it on Windows), so Windows counts it as installed too. */
  writeRunnerStub(path.dirname(BIN), path.basename(BIN));
  process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
  let late = null;
  run.setForTests({ platform: 'darwin', runMuse: (bin, args, opts) => { late = () => opts.onOut(Buffer.from(TURN.split('\n')[1] + '\n')); return () => {}; } });
  try {
    const named = [];
    let stopIt = null;
    const p = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; }, onModel: (m) => named.push(m) });
    stopIt();
    const r = await p;
    assert.equal(r.because, run.STOPPED);
    assert.ok(late, 'the fake Muse never started');
    late();   // the stopped child's buffered line, delivered after the turn settled
    assert.deepEqual(named, [], 'a stopped turn\'s late output wrote a model');
    // CONTROL: the same line delivered while a turn runs does reach onModel.
    const p2 = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; }, onModel: (m) => named.push(m) });
    late();
    stopIt();
    await p2;
    assert.deepEqual(named, ['muse-spark-1.3-contributor']);
  } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); run.resetForTests(); }
});

test('#4603 R7 review 3: a turn that times out still carries the model its stream named; a repeat is told once', { timeout: 5000 }, async () => {
  gate.allowLiveExecution();
  writeRunnerStub(path.dirname(BIN), path.basename(BIN));   // kosmos#8378: as the test above, so Windows counts Muse as installed
  process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
  const line = TURN.split('\n')[1] + '\n';
  run.setForTests({ platform: 'darwin', hardCapMs: 200, runMuse: (bin, args, opts) => { opts.onOut(Buffer.from(line + line)); return () => {}; } });
  try {
    const named = [];
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onModel: (m) => named.push(m) });
    assert.equal(r.because, run.TIMED_OUT);
    assert.equal(r.model, 'muse-spark-1.3-contributor', 'a timed-out turn dropped the model its stream named');
    assert.deepEqual(named, ['muse-spark-1.3-contributor'], 'the same model named twice was told twice');
  } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); run.resetForTests(); }
});

/* kosmos#5953 slice 2 (rebuild, 12-01): the Windows turn, on any computer through muserun's platform seam. The mutant run
   of slice 2 found these four untested: the platform gate letting win32 through, the env the supervisor hands a turn,
   the Windows spawn using it, and the tree kill. */
/* Review 2: POSIX only. It reaches the Windows branch through the platform seam, with a #!/bin/sh stand-in that Windows
   cannot run; on Windows the real-host arms in win32muse.test.js cover the same ground. */
test('kosmos#5953: a Windows turn runs (not "not wired up"), in the env the supervisor gave it, and its stop is a tree kill', { timeout: 20000, skip: process.platform === 'win32' && 'POSIX only: a #!/bin/sh stand-in through the platform seam' }, async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const mark = path.join(SANDBOX, 'win-env.txt');
  fakeMuse('printf "%s" "$MUSE_WIN_MARK" > "' + mark + '"\ncat "' + path.join(SANDBOX, 'win-turn.jsonl') + '"');
  fs.writeFileSync(path.join(SANDBOX, 'win-turn.jsonl'), TURN);
  process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
  const killed = [];
  run.setForTests({ platform: 'win32', treeKill: (child) => { killed.push(child.pid); try { child.kill('SIGKILL'); } catch { /* gone */ } } });
  gate.allowLiveExecution();
  try {
    const r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', env: Object.assign({}, process.env, { MUSE_WIN_MARK: 'from-the-supervisor' }) });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.notEqual(r.because, run.NOT_WIRED_UP);
    assert.equal(fs.readFileSync(mark, 'utf8'), 'from-the-supervisor', 'the turn did not run in the env the supervisor gave it');
    // A stop: the tree kill, never a POSIX group signal.
    fakeMuse('exec sleep 30');   // review 2: exec, so the tree kill's stand-in ends the sleep itself (no orphan holding the pipe)
    let stopIt = null;
    const p = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'long', onStop: (s) => { stopIt = s; } });
    await new Promise((r2) => setTimeout(r2, 300));
    stopIt();
    const stopped = await p;
    assert.equal(stopped.because, run.STOPPED);
    assert.equal(killed.length, 1, 'the Windows stop did not go through the tree kill');
    // CONTROL: on a Mac the same stop never calls the tree kill.
    killed.length = 0;
    run.setForTests({ platform: 'darwin' });
    const p2 = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'long', onStop: (s) => { stopIt = s; } });
    await new Promise((r2) => setTimeout(r2, 300));
    stopIt();
    assert.equal((await p2).because, run.STOPPED);
    assert.equal(killed.length, 0);
  } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); run.resetForTests(); }
});

/* kosmos#5953 slice 2 review 1: the Windows spawn's options cannot be seen from a Mac run (spawn is the module's own), so
   the Windows branch is pinned in the source: a hidden window, the supervisor's env, and never detached (a detached
   child on Windows gets its own console, which would flash on the person's desktop every turn). */
test('kosmos#5953: the Windows turn is spawned hidden, in the supervisor\'s env, and never detached', () => {
  const src = fs.readFileSync(path.join(__dirname, 'muserun.js'), 'utf8');
  const m = /child = windows\s*\?\s*spawn\(bin, args, \{([^}]*)\}\)\s*:\s*spawn\(bin, args, \{([^}]*)\}\);/.exec(src);
  assert.ok(m, 'the Windows and Mac spawns are no longer the two arms of one choice');
  assert.match(m[1], /windowsHide: true/);
  assert.match(m[1], /env: opts\.env \|\| process\.env/);
  assert.doesNotMatch(m[1], /detached/, 'the Windows turn is detached');
  assert.match(m[2], /detached: true/, 'CONTROL: the Mac turn keeps its own group');
});

test('#7535: runTurn tells onEdit each file Muse changed while the turn runs, and never after it was stopped', { timeout: 5000 }, async () => {
  gate.allowLiveExecution();
  writeRunnerStub(path.dirname(BIN), path.basename(BIN));   // kosmos#8378: as the tests above, so Windows counts Muse as installed
  process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
  // The shape of a real result (engine/muserun.edits-7535.test.js holds the captured lines whole).
  const result = JSON.stringify({ payload_type: 'tool.result', payload: { kind: 'tool_result', text: 'edited',
    edit_facts: { tool_name: 'edit_file', path: 'list.txt', added: 1, removed: 1 }, correlation_facts: { tool_name: 'edit_file', outcome: 'success' } } }) + '\n';
  let late = null;
  run.setForTests({ platform: 'darwin', runMuse: (bin, args, opts) => { late = () => opts.onOut(Buffer.from(result)); return () => {}; } });
  try {
    const edits = [];
    let stopIt = null;
    const p = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; }, onEdit: (f) => edits.push(f) });
    stopIt();
    assert.equal((await p).because, run.STOPPED);
    assert.ok(late, 'the fake Muse never started');
    late();
    assert.deepEqual(edits, [], 'a stopped turn\'s late output named a file');
    // CONTROL: the same line while a turn runs is told, and a callback that throws does not end the turn.
    let thrown = 0;
    const p2 = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; }, onEdit: (f) => { edits.push(f); thrown += 1; throw new Error('boom'); } });
    late(); late();
    stopIt();
    assert.equal((await p2).because, run.STOPPED);
    assert.deepEqual(edits, ['list.txt', 'list.txt']);
    assert.equal(thrown, 2);
    // With no onEdit (every caller before this card) the same output is simply not acted on.
    const p3 = run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi', onStop: (f) => { stopIt = f; } });
    assert.doesNotThrow(() => late());
    stopIt();
    await p3;
  } finally { delete process.env.AGENT_WORKFORCE_MUSE_BIN; gate.resetForTests(); run.resetForTests(); }
});

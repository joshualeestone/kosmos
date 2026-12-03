'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9817: Meta's refusal of a conversation whose sealed reasoning belongs to another Muse sign-in is said as that,
   with Meta's own words and request id, and counted as a refusal; any other failure keeps the generic sentence.
   A fake `muse` in a sandboxed home; the real Muse Code is never run here.

     node --test engine/muserun.sealed-9817.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-sealed-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.XDG_CONFIG_HOME = path.join(SANDBOX, 'xdg');   // never Muse's real file
delete process.env.AGENT_WORKFORCE_MUSE_BIN;
const run = require('./muserun');
const gate = require('./live-execution');

const BIN = path.join(SANDBOX, '.local', 'bin', 'muse');
const WORK = path.join(SANDBOX, 'agent-folder');
fs.mkdirSync(WORK, { recursive: true });
const SID = '60c4a188-6411-4e4d-8863-b8f7e94d27f8';
const ev = (seq, type, payload) => JSON.stringify({ schema_version: 1, stream: { kind: 'session', id: SID }, sequence: seq, payload_type: type, payload });
function fakeMuse(body) {
  fs.mkdirSync(path.dirname(BIN), { recursive: true });
  fs.writeFileSync(BIN, '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
}
const META = 'API error 400: reasoning encrypted_content was not issued to this caller';

test.after(() => { gate.resetForTests(); run.resetForTests(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('kosmos#9817: sealedLine quotes only Meta\'s sentence, its status and a request id', () => {
  assert.equal(run.sealedLine('error: ' + META), META);
  assert.equal(run.sealedLine('reasoning encrypted_content was not issued to this caller'), 'reasoning encrypted_content was not issued to this caller', 'without the status too');
  assert.equal(run.sealedLine('ERROR  ' + META + ' request_id=req_01ABCdef99 user=someone@example.com key=sk-SECRET'), META + ' (request req_01ABCdef99)',
    'nothing else on the line is quoted');
  assert.equal(run.sealedLine('{"error":"' + META + '","request-id": "0f3a-77bc_Z9"}'), META + ' (request 0f3a-77bc_Z9)');
  // The last such line is the one read; whitespace is folded.
  assert.equal(run.sealedLine(META + ' request id: aaaaaa1\nAPI  error 400:  reasoning encrypted_content was not issued to this caller request id: bbbbbb2'), META + ' (request bbbbbb2)');
  // CONTROLS: another 400, another sentence about encrypted content, a request id alone.
  assert.equal(run.sealedLine('API error 400: invalid request body request_id=req_01ABCdef99'), null);
  assert.equal(run.sealedLine('reasoning encrypted_content was issued to this caller'), null);
  assert.equal(run.sealedLine('encrypted_content missing'), null);
  assert.equal(run.sealedLine(''), null);
  // A request id of other characters is not quoted at all; the refusal still is.
  assert.equal(run.sealedLine(META + ' request_id=$(boom)'), META);
  assert.equal(run.sealedLine(META + ' request_id=abc'), META, 'too short to be an id');
});

test('kosmos#9817: sealedRefusal reads the run\'s own failure words first, then stderr, and never the rest of the run', () => {
  const failed = ev(9, 'run.failed', { error: { message: META } });
  assert.equal(run.sealedRefusal('', failed), META);
  // The run's own words are often only a status ("API error 400", "Bad Request"), with Meta's sentence on stderr:
  // then, and only then, stderr is read.
  for (const words of ['API error 400', 'Bad Request', '400 Bad Request', 'provider_error', 'API error 400: Bad Request', 'invalid_request_error']) {
    assert.equal(run.sealedRefusal(META, ev(9, 'run.terminal.completed', { terminal: 'failed', error: words })), META, words);
  }
  // Review 4: a run that names another cause is never overridden by stderr (a retry that recovered, an echo, a log line).
  for (const words of ['panic: index out of range', 'context_length_exceeded: the prompt is too long']) {
    assert.equal(run.sealedRefusal(META, ev(9, 'run.terminal.completed', { terminal: 'failed', error: words })), null, words);
  }
  // On stderr a retry notice does not count, and the sentence must come with Meta's status in front of it.
  assert.equal(run.sealedRefusal('warn: ' + META + '; retrying without saved reasoning', ''), null);
  assert.equal(run.sealedRefusal('error: turn failed for prompt "why does reasoning encrypted_content was not issued to this caller happen"', ''), null);
  assert.equal(run.sealedRefusal('ERROR ' + META, ''), META, 'CONTROL: the plain line on stderr is read');
  assert.equal(run.sealedRefusal('muse: error: ' + META, ''), META, 'CONTROL: after two short log words');
  // Review 5: a line that quotes the WHOLE sentence, status and all (an echoed prompt), is not Meta's answer.
  assert.equal(run.sealedRefusal('debug prompt: why did you say ' + META + '?', ''), null);
  assert.equal(run.sealedRefusal('some other trouble', ev(9, 'run.terminal.completed', { terminal: 'failed', error: 'Bad Request' })), null, 'CONTROL: stderr without the sentence');
  const generic = ev(9, 'run.failed', { error: 'provider_error' });
  assert.equal(run.sealedRefusal(META, generic), META, 'a generic code names no cause, so stderr is read');
  // Never a tool's output or the model's own words.
  const tool = ev(5, 'run.tool.failed', { error: 'curl: ' + META });
  const said = ev(81, 'run.output.delta', { text: META });
  assert.equal(run.sealedRefusal('', tool + '\n' + said), null);
});

test('kosmos#9817: a turn Meta refused this way says so and is marked refused; another failure keeps the generic sentence', { timeout: 20000, skip: process.platform !== 'darwin' && 'the Mac branch' }, async () => {
  gate.allowLiveExecution();
  run.setForTests({ turnTimeoutMs: 2000, hardCapMs: 4000 });
  try {
    fakeMuse('echo "error: ' + META + ' (request_id: req_9817abcDEF)" >&2\nexit 1');
    let r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, false);
    assert.equal(r.because, run.SEALED_HEAD + '. Meta said: ' + META + ' (request req_9817abcDEF)');
    assert.equal(r.refused, 'sealed');
    // In the event stream, exit 0: still the refusal.
    fakeMuse("echo '" + ev(9, 'run.terminal.completed', { terminal: 'failed', error: META }) + "'");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.SEALED_HEAD + '. Meta said: ' + META);
    assert.equal(r.refused, 'sealed');
    // CONTROL: a different failure is the generic sentence, and is not a refusal.
    fakeMuse('echo "API error 400: invalid request body" >&2\nexit 1');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.COULD_NOT_RUN);
    assert.equal(r.refused, null);
    // CONTROL: the quota is still the quota.
    fakeMuse('echo "429 Subscription quota exhausted" >&2\nexit 1');
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.because, run.QUOTA_HEAD + '. Meta said: Subscription quota exhausted');
    assert.equal(r.refused, 'quota');
    // CONTROL: a completed turn whose answer quotes the sentence is a good turn.
    fakeMuse("echo '" + ev(90, 'run.terminal.completed', { terminal: 'completed', text: META }) + "'");
    r = await run.runTurn({ workspace: WORK, sessionId: SID, prompt: 'hi' });
    assert.equal(r.ok, true);
    assert.equal(r.refused, null);
  } finally { gate.resetForTests(); run.resetForTests(); }
});

test('kosmos#9817 review 3: the shapes Meta\'s sentence may arrive in, and what is quoted from each', () => {
  const PLAIN = 'reasoning encrypted_content was not issued to this caller';
  // The field's real name has a dot, and may be in backticks.
  assert.equal(run.sealedLine('API error 400: reasoning.encrypted_content was not issued to this caller'), 'API error 400: reasoning.encrypted_content was not issued to this caller');
  assert.equal(run.sealedLine('`reasoning.encrypted_content` was not issued to this caller'), 'reasoning.encrypted_content was not issued to this caller');
  // Colour codes inside the sentence.
  assert.equal(run.sealedLine('\x1b[31mAPI error 400:\x1b[0m reasoning \x1b[1mencrypted_content\x1b[0m was not issued to this caller'), META);
  // Wrapped over two lines.
  assert.equal(run.sealedLine('API error 400: reasoning encrypted_content was not\n  issued to this caller'), META);
  // In the run's own failure words a retry notice still counts (the run gave up); on stderr it does not.
  assert.equal(run.sealedLine('retrying (2/3): ' + META + '\ngiving up'), META);
  assert.equal(run.sealedLine('retrying (2/3): ' + META + '\ngiving up', true), null);
  // Review 4: only two ADJACENT lines are read as one, and the request id comes from those lines alone.
  assert.equal(run.sealedLine('debug request_id: aaaaaa111111 GET /models ok\nmore\nAPI error 400: reasoning\n  encrypted_content was not issued to this caller'), META);
  assert.equal(run.sealedLine('API error 400: reasoning\n  encrypted_content was not issued to this caller request_id=bbbbbb222222'), META + ' (request bbbbbb222222)');
  // CONTROLS: near misses stay unrecognised, and nothing but the sentence and an id is quoted.
  assert.equal(run.sealedLine('reasoning summary was not issued to this caller'), null);
  assert.equal(run.sealedLine('encrypted_content was not issued to this caller'), null);
  assert.equal(run.sealedLine('reasoning encrypted_content was not\nsomething else\nissued to this caller'), null);
  assert.equal(run.sealedLine('secret=abc ' + PLAIN + ' and /Users/someone/file'), PLAIN);
});

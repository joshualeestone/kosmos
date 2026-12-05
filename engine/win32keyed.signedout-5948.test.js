'use strict';
/**
 * #5948 (Windows half, step 1): a Gemini or Grok turn that failed because the account is signed
 * out is told apart from every other failed turn. The fixtures are the CLIs' own output, MEASURED
 * on the Windows box on 2026-10-12 in throwaway homes (no account touched):
 *   grok 1.0.41 with no key and no sign-in, gemini 0.61.0 with no key, and gemini 0.61.0 with a key
 *   Google refuses. The quota fixture is Google's documented 429 shape (not induced: it needs a
 *   real account at its limit). Pure and seamed, so it runs on any platform.
 *
 *   node --test engine/win32keyed.signedout-5948.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const keyed = require('./win32keyed');

/* grok, stdout, exit 1 (measured). */
const GROK_SIGNED_OUT = '{"type":"error","message":"Not signed in. To authenticate without a browser, run:\\n  grok login --device-code\\n\\nAlternatively, set the XAI_API_KEY environment variable or run `grok login` on a machine with a browser."}\n';
/* gemini, stderr, exit 41 (measured; the home path shortened). */
const GEMINI_NO_KEY = 'YOLO mode is enabled. All tool calls will be automatically approved.\n{\n  "session_id": "11111111-2222-4333-8444-555555555556",\n  "error": {\n    "type": "Error",\n    "message": "Please set an Auth method in your C:\\\\Users\\\\u\\\\.gemini\\\\settings.json or specify one of the following environment variables before running: GEMINI_API_KEY, GOOGLE_GENAI_USE_VERTEXAI, GOOGLE_GENAI_USE_GCA",\n    "code": 41\n  }\n}\n';
/* gemini, stderr, a refused key (measured): Google's JSON arrives as a STRING inside the message. */
const googleBody = JSON.stringify({ error: { message: JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } }, null, 2) + '\n', code: 400, status: 'Bad Request' } });
const GEMINI_BAD_KEY = 'Error when talking to Gemini API Full report available at: C:\\t\\x.json _ApiError: ' + googleBody + '\n  status: 400\n}\n'
  + '{\n  "session_id": "s-9",\n  "error": {\n    "type": "Error",\n    "message": ' + JSON.stringify(googleBody) + ',\n    "code": 400\n  }\n}\n';
/* gemini, a quota refusal (Google's documented 429 shape). Its text even says "API key", which is
   exactly why quota must be ruled out before the sign-in patterns count. */
const GEMINI_QUOTA = '{\n  "session_id": "s-q",\n  "error": {\n    "type": "Error",\n    "message": "{\\"error\\":{\\"code\\":429,\\"message\\":\\"You exceeded your current quota for this API key, please check your plan and billing details.\\",\\"status\\":\\"RESOURCE_EXHAUSTED\\"}}",\n    "code": 429\n  }\n}\n';

test('#5948 grok: its measured "Not signed in" error is signed out, with grok\'s own sentence', () => {
  const r = keyed.parseTurn('grok', GROK_SIGNED_OUT);
  assert.equal(r.signedOut, true);
  assert.match(r.because, /^Not signed in\. To authenticate without a browser, run: grok login --device-code/);
  assert.ok(!/\n/.test(r.because), 'one readable line for the card');
});

test('#5948 grok: any other error is NOT signed out (control)', () => {
  const r = keyed.parseTurn('grok', '{"type":"error","message":"Model grok-9 not found"}\n');
  assert.equal(r.error, 'Model grok-9 not found');
  assert.equal(r.signedOut, undefined);
});

test('#5948 grok: a quota or rate-limit error is NOT signed out, it is its own outcome (quota)', () => {
  const r = keyed.parseTurn('grok', '{"type":"error","message":"429 Too Many Requests: rate limit exceeded for this team"}\n');
  assert.ok(r.error);
  assert.equal(r.signedOut, undefined);
  assert.equal(r.quota, true);
  assert.match(r.because, /rate limit exceeded/);
});

test('#5948 grok: the agent\'s own ANSWER saying "not signed in" is not the CLI failing', () => {
  const r = keyed.parseTurn('grok', JSON.stringify({ text: 'You are not signed in to the CRM, so I could not check.', stopReason: 'end_turn', sessionId: 'g1' }, null, 2));
  assert.equal(r.error, null);
  assert.equal(r.signedOut, undefined);
  assert.equal(r.quota, undefined);
});

test('#5948 the agent\'s own ANSWER mentioning its quota is not the CLI failing', () => {
  const g = keyed.parseTurn('grok', JSON.stringify({ text: 'The CRM said you exceeded your quota of 429 records.', stopReason: 'end_turn', sessionId: 'g1' }, null, 2));
  assert.equal(g.quota, undefined);
  const m = keyed.parseTurn('gemini', JSON.stringify({ session_id: 's', response: 'You have exhausted your daily quota on the CRM.' }, null, 2));
  assert.equal(m.quota, undefined);
  assert.equal(m.error, null);
});

test('#5948 gemini: no key (measured, exit 41) is signed out', () => {
  const r = keyed.parseTurn('gemini', GEMINI_NO_KEY);
  assert.equal(r.signedOut, true);
  assert.match(r.because, /^Please set an Auth method/);
});

test('#5948 gemini: a key Google refuses (measured) is signed out, with Google\'s sentence dug out of the nested JSON', () => {
  const r = keyed.parseTurn('gemini', GEMINI_BAD_KEY);
  assert.equal(r.signedOut, true);
  assert.equal(r.because, 'API key not valid. Please pass a valid API key.');
});

test('#5948 gemini: a QUOTA refusal is NOT signed out, it is its own outcome, with Google\'s sentence', () => {
  const r = keyed.parseTurn('gemini', GEMINI_QUOTA);
  assert.ok(r.error, 'it is still an error');
  assert.equal(r.signedOut, undefined);
  assert.equal(r.quota, true);
  assert.equal(r.because, 'You exceeded your current quota for this API key, please check your plan and billing details.');
});

test('#5948 gemini: the daily-quota wording Josh\'s box showed is quota', () => {
  const r = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "You have exhausted your daily quota on this model.",\n    "code": 1\n  }\n}\n');
  assert.equal(r.quota, true);
  assert.equal(r.signedOut, undefined);
});

test('#5948 gemini: an error object with code 429 is quota whatever its words', () => {
  const r = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "Too Many Requests",\n    "code": 429\n  }\n}\n');
  assert.equal(r.quota, true);
});

test('#5948 gemini: the no-key sentence names the settings file, not the person\'s user folder', () => {
  const r = keyed.parseTurn('gemini', GEMINI_NO_KEY);
  assert.ok(!/Users/.test(r.because), r.because);
  assert.match(r.because, /in your Gemini settings\.json or specify/);
});

test('#5948 gemini: any other error is NOT signed out (control)', () => {
  const r = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "fetch failed: ECONNRESET",\n    "code": 1\n  }\n}\n');
  assert.equal(r.error, 'fetch failed: ECONNRESET');
  assert.equal(r.signedOut, undefined);
});

/* ---- through runKeyedTurn, the supervisor's view ---- */

function fakeChild(stdout, code, stderr) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  setImmediate(() => {
    if (stdout) child.stdout.emit('data', Buffer.from(stdout));
    if (stderr) child.stderr.emit('data', Buffer.from(stderr));
    child.emit('close', code);
  });
  return child;
}

test('#5948 runKeyedTurn: a signed-out grok turn comes back { ok:false, signedOut:true, because }', async (t) => {
  t.after(() => keyed.setSpawn(null));
  keyed.setSpawn(() => fakeChild(GROK_SIGNED_OUT, 1, 'Error: Not signed in.\n'));
  const r = await keyed.runKeyedTurn({ runner: 'grok', bin: 'C:\\r\\grok.exe', message: 'hi', newSessionId: 'n1', platform: 'win32' });
  assert.equal(r.ok, false);
  assert.equal(r.signedOut, true);
  assert.match(r.because, /^Not signed in\./);
  assert.match(r.error, /^exit 1; Not signed in/);
});

test('#5948 runKeyedTurn: a signed-out gemini turn (error on stderr, exit 41) comes back signedOut', async (t) => {
  t.after(() => keyed.setSpawn(null));
  keyed.setSpawn(() => fakeChild('', 41, GEMINI_NO_KEY));
  const r = await keyed.runKeyedTurn({ runner: 'gemini', bin: 'C:\\r\\gemini.exe', message: 'hi', newSessionId: 'n2', platform: 'win32' });
  assert.equal(r.ok, false);
  assert.equal(r.signedOut, true);
});

test('#5948 runKeyedTurn: a gemini quota error with no JSON object (plain stderr) still comes back quota', async (t) => {
  t.after(() => keyed.setSpawn(null));
  keyed.setSpawn(() => fakeChild('', 1, 'TerminalQuotaError: You have exhausted your daily quota on this model.\n    at x (file:///b.js:1:1)\n'));
  const r = await keyed.runKeyedTurn({ runner: 'gemini', bin: 'C:\\r\\gemini.exe', message: 'hi', newSessionId: 'n4', platform: 'win32' });
  assert.equal(r.ok, false);
  assert.equal(r.quota, true);
  assert.match(r.because, /exhausted your daily quota/);
  assert.equal(r.signedOut, undefined);
});

test('#5948 runKeyedTurn: an ordinary failure carries no signedOut (control)', async (t) => {
  t.after(() => keyed.setSpawn(null));
  keyed.setSpawn(() => fakeChild('{"type":"error","message":"Model grok-9 not found"}\n', 1));
  const r = await keyed.runKeyedTurn({ runner: 'grok', bin: 'C:\\r\\grok.exe', message: 'hi', newSessionId: 'n3', platform: 'win32' });
  assert.equal(r.ok, false);
  assert.equal(r.signedOut, undefined);
  assert.equal(r.quota, undefined);
  assert.equal(r.because, undefined);
});

test('#5948 grok: a stray "quota" or "429" in some other error does not hold the agent', () => {
  for (const message of ['Disk quota exceeded while writing the session file', 'Tool exited 429 lines into the log', 'quota.json not found']) {
    const r = keyed.parseTurn('grok', JSON.stringify({ type: 'error', message }) + '\n');
    assert.equal(r.quota, undefined, message);
  }
  const real = keyed.parseTurn('grok', JSON.stringify({ type: 'error', message: 'You have exhausted your monthly credits for this team' }) + '\n');
  assert.equal(real.quota, true);
});

test('#5948 gemini: a passing 429 retry notice on stderr before an unrelated failure is NOT quota', async (t) => {
  t.after(() => keyed.setSpawn(null));
  keyed.setSpawn(() => fakeChild('', 1, 'Attempt 1 failed with status 429. Retrying with backoff... You exceeded your current quota\nError: tool crashed: ENOENT\n'));
  const r = await keyed.runKeyedTurn({ runner: 'gemini', bin: 'C:\\r\\gemini.exe', message: 'hi', newSessionId: 'n5', platform: 'win32' });
  assert.equal(r.ok, false);
  assert.equal(r.quota, undefined);
});

test('#5948 gemini: a disk-quota error is NOT a usage limit; Google\'s own "Quota exceeded for metric" is', () => {
  const disk = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "EDQUOT: disk quota exceeded, write",\n    "code": 1\n  }\n}\n');
  assert.equal(disk.quota, undefined);
  const google = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "Quota exceeded for quota metric \'Generate Content API requests per day\'",\n    "code": 1\n  }\n}\n');
  assert.equal(google.quota, true);
});

test('#5948 gemini: the settings path is dropped even when the user folder has a space in it', () => {
  const r = keyed.heldSentence('Please set an Auth method in your C:\\Users\\Jane Doe\\.gemini\\settings.json or specify one');
  assert.equal(r, 'Please set an Auth method in your Gemini settings.json or specify one');
});

test('#5948 the held reason describes the LAST error, the one the turn reports', () => {
  const twoErrors = '{"type":"error","message":"Not signed in."}\n{"type":"error","message":"Model grok-9 not found"}\n';
  const r = keyed.parseTurn('grok', twoErrors);
  assert.equal(r.error, 'Model grok-9 not found');
  assert.equal(r.signedOut, undefined, 'an earlier sign-in error does not hold a turn that failed for another reason');
  assert.equal(r.because, undefined);
});

test('#5948 a key echoed in a vendor sentence never reaches the card', () => {
  const r = keyed.heldSentence('API key not valid: AIzaSyA1234567890abcdefghijklmnopqrs (key=AIzaSyZZZZZZZZZZZZZZZZZZZZZZZZZ)');
  assert.ok(!/AIza/.test(r), r);
  assert.match(r, /^API key not valid: \[redacted\]/);
});

/* Review 2 (11-30): in the claude-shaped result line `result` can be the MODEL's own final text, so its words never hold
   the agent (a hold re-runs real model turns on the timer). Only the CLI's own {type:'error'} does (measured). */
test('#5948 grok: the claude-shaped result line is never a hold, whatever its text says (it can be the model\'s words)', () => {
  for (const text of ['Not signed in. Run grok login.', 'gh is not signed in, so I could not open the PR', 'The API is rate limited right now.']) {
    const r = keyed.parseTurn('grok', JSON.stringify({ type: 'result', is_error: true, result: text }) + '\n');
    assert.equal(r.signedOut, undefined, 'held as signed out on: ' + text);
    assert.equal(r.quota, undefined, 'held as out of usage on: ' + text);
    assert.equal(r.error, text, 'it still carries its error (parseTurn names it; runKeyedTurn decides ok from the exit): ' + text);
  }
  // Control: the CLI's own error object (the measured shape) still holds.
  const cli = keyed.parseTurn('grok', JSON.stringify({ type: 'error', message: 'Not signed in. Run grok login.' }) + '\n');
  assert.equal(cli.signedOut, true);
});

test('#5948 gemini: a tool\'s lower-case "unauthenticated" is not the account signed out; Google\'s UNAUTHENTICATED is', () => {
  const tool = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "MCP server crm: request unauthenticated",\n    "code": 1\n  }\n}\n');
  assert.equal(tool.signedOut, undefined);
  const google = keyed.parseTurn('gemini', '{\n  "session_id": "s",\n  "error": {\n    "type": "Error",\n    "message": "{\\"error\\":{\\"code\\":401,\\"status\\":\\"UNAUTHENTICATED\\",\\"message\\":\\"Request had invalid authentication credentials.\\"}}",\n    "code": 401\n  }\n}\n');
  assert.equal(google.signedOut, true);
});

/* A gemini turn that ANSWERED and also printed a 429 error object is never held: the plain-text fallback must not
   catch the object's fragments ("code": 429), which would replay a turn that already acted and put a fragment on the
   card. Control: a bare plain-text limit line with no JSON and no answer still holds. */
test('#5948 runKeyedTurn: an answered gemini turn with a 429 error object is not held; a bare plain-text limit is', async (t) => {
  t.after(() => keyed.setSpawn(null));
  const answered = '{\n  "session_id": "s1",\n  "response": "I posted the reply.",\n  "error": {\n    "type": "Error",\n'
    + '    "message": "You have exhausted your daily quota on this model.",\n    "code": 429\n  }\n}\n';
  keyed.setSpawn(() => fakeChild('', 1, answered));
  const r = await keyed.runKeyedTurn({ runner: 'gemini', bin: 'C:\\r\\gemini.exe', message: 'hi', newSessionId: 'n1', platform: 'win32' });
  assert.equal(r.quota, undefined, 'an answered turn was held for a replay: ' + JSON.stringify(r));
  assert.equal(r.signedOut, undefined);
  assert.doesNotMatch(String(r.because || ''), /"code"/, 'a JSON fragment would have reached the card');
  keyed.setSpawn(() => fakeChild('', 1, 'Quota exceeded for quota metric. You have exhausted your daily quota on this model.\n'));
  const plain = await keyed.runKeyedTurn({ runner: 'gemini', bin: 'C:\\r\\gemini.exe', message: 'hi', newSessionId: 'n2', platform: 'win32' });
  assert.equal(plain.quota, true, 'control: a plain-text limit with no JSON and no answer is still held: ' + JSON.stringify(plain));
});

/* grok's own error line followed by a closing result line (the claude-shaped pattern): the error line's hold stands. */
test('#5948 grok: an error line then a closing result line is still the sign-in hold', () => {
  const out = JSON.stringify({ type: 'error', message: 'Not signed in. Run grok login.' }) + '\n'
    + JSON.stringify({ type: 'result', is_error: true, result: 'Error: the turn ended' }) + '\n';
  const r = keyed.parseTurn('grok', out);
  assert.equal(r.signedOut, true, 'the closing result line undid the sign-in hold: ' + JSON.stringify(r));
});

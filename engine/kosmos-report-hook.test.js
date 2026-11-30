'use strict';
/**
 * The native-win32 Layer 1 report writer (#570): the node twin of the bash
 * hook. These tests drive the pure mapping (event -> report word + fields, the
 * #1058 source guard, the PreToolUse throttle) and the POST client (an injected
 * fetch asserts the URL, the two token headers, and the /api/report body) so no
 * test touches the network. The event->word table here is checked against the
 * bash hook's table verbatim; if the two ever drift, one of these fails.
 */
require('../test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Sandbox the data root BEFORE any require so boardauth/store resolve into it,
// never the dev box's real store.ROOT/board.token (the readBoardToken test reads
// through boardauth -> store.ROOT, and must be hermetic).
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-hooktest-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const test = require('node:test');
const assert = require('node:assert/strict');
const hook = require('./kosmos-report-hook');
const store = require('./store');
const attachStdinFor = hook.attachStdin;

const evt = (name, extra) => JSON.stringify({ hook_event_name: name, ...(extra || {}) });

test('reportFor maps every event to the bash hook word, with auto:true', () => {
  assert.equal(hook.reportFor({ hook_event_name: 'SessionStart', source: 'startup' }).state, 'started');
  assert.equal(hook.reportFor({ hook_event_name: 'UserPromptSubmit' }).state, 'working');
  assert.equal(hook.reportFor({ hook_event_name: 'Stop' }).state, 'idle');
  assert.equal(hook.reportFor({ hook_event_name: 'SessionEnd' }).state, 'stopped');
  /* kosmos#8877: the input Claude Code really sends (2.1.330): the kind is in `error`. */
  const real = hook.reportFor({ hook_event_name: 'StopFailure', error: 'rate_limit', error_details: 'usage_limit_reached', last_assistant_message: 'You\'ve hit your Fable limit · resets 4pm (America/Chicago)' });
  assert.equal(real.on, 'provider api (rate_limit)', 'a real usage-limit stop was not recorded as rate_limit (every real stop read as "an api error")');
  assert.equal(hook.reportFor({ hook_event_name: 'StopFailure', error: { type: 'x' }, matcher: 'rate_limit' }).on, 'provider api (rate_limit)', 'a non-string error hid the fallback');
  assert.equal(hook.reportFor({ hook_event_name: 'StopFailure' }).on, 'provider api (an api error)', 'CONTROL: no kind at all still reads as an api error');
  assert.equal(hook.reportFor({ hook_event_name: 'StopFailure', error: 429, matcher: 'rate_limit' }).on, 'provider api (rate_limit)', 'review 1: a number in error was taken for a kind');
  assert.equal(hook.reportFor({ hook_event_name: 'StopFailure', error: 'Line one\nline two' }).on, 'provider api (an api error)', 'review 1: a message with a newline reached the card');
  const blk = hook.reportFor({ hook_event_name: 'StopFailure', matcher: 'rate_limit' });   // the older shape, kept as a fallback
  assert.equal(blk.state, 'blocked');
  assert.equal(blk.on, 'provider api (rate_limit)');
  assert.equal(blk.owner, 'provider');
  // Every mapped report is machine-written.
  for (const e of ['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd', 'StopFailure']) {
    const r = hook.reportFor({ hook_event_name: e, source: 'startup' });
    assert.equal(r.auto, true, e + ' must send auto:true');
  }
});

test('PermissionRequest carries the tool and command in the sentence', () => {
  const r = hook.reportFor({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/x' } });
  assert.equal(r.state, 'needs_you');
  assert.equal(r.text, 'asking permission to use Bash: rm -rf /tmp/x');
  // No command field -> just the tool.
  const r2 = hook.reportFor({ hook_event_name: 'PermissionRequest', tool_name: 'Read' });
  assert.equal(r2.text, 'asking permission to use Read');
  // No tool at all -> "a tool", never blank.
  const r3 = hook.reportFor({ hook_event_name: 'PermissionRequest' });
  assert.equal(r3.text, 'asking permission to use a tool');
});

test('#1058 SessionStart source guard: startup or absent reports started; a continuation does not', () => {
  assert.ok(hook.reportFor({ hook_event_name: 'SessionStart', source: 'startup' }), 'startup must report');
  assert.ok(hook.reportFor({ hook_event_name: 'SessionStart' }), 'a missing source must still report (older Claude Code)');
  assert.equal(hook.reportFor({ hook_event_name: 'SessionStart', source: 'compact' }), null, 'a compaction must NOT clear a waiting state');
  assert.equal(hook.reportFor({ hook_event_name: 'SessionStart', source: 'resume' }), null, 'a resume must NOT clear a waiting state');
});

test('PreToolUse only reports when the heartbeat is due, and names the tool', () => {
  assert.equal(hook.reportFor({ hook_event_name: 'PreToolUse', tool_name: 'Edit' }, { heartbeatDue: false }), null);
  const r = hook.reportFor({ hook_event_name: 'PreToolUse', tool_name: 'Edit' }, { heartbeatDue: true });
  assert.equal(r.state, 'working');
  assert.equal(r.text, 'running Edit');
});

test('only SessionStart-started is loud; an unknown event maps to nothing', () => {
  assert.equal(hook.reportFor({ hook_event_name: 'SessionStart', source: 'startup' }).loud, true);
  assert.equal(hook.reportFor({ hook_event_name: 'Stop' }).loud, false);
  assert.equal(hook.reportFor({ hook_event_name: 'Notification' }), null);
  assert.equal(hook.reportFor({}), null);
});

test('resolvePort: KOSMOS_PORT wins; the uid fallback mirrors install/kosmos exactly; win32 (uid -1) -> default', () => {
  assert.equal(hook.resolvePort({ KOSMOS_PORT: '17777' }, 1000), 17777);
  // Mirrors the CLI's `id -u` branch: uid 501 -> the primary port, every other
  // real uid -> the per-uid offset. Measured against install/kosmos, not assumed.
  // Concrete expected values (not recomputed with the impl's own formula, which
  // a wrong-but-consistent formula would pass): 16180 + 1 + (uid % 3999).
  assert.equal(hook.resolvePort({}, 501), 16180, 'the primary account (uid 501) maps to the primary port, as the CLI does');
  assert.equal(hook.resolvePort({}, 1000), 17181, 'uid 1000 -> 16180+1+1000');
  assert.equal(hook.resolvePort({}, 0), 16181, 'uid 0 is NOT special-cased by the CLI (only 501 is) -> 16180+1+0');
  assert.equal(hook.resolvePort({}, -1), 16180, 'win32 uid -1 must not produce a negative-modulus port');
  assert.equal(hook.resolvePort({ KOSMOS_PORT: 'junk' }, 1000), 17181, 'a junk port is ignored, falling to the uid derivation');
});

test('agentToken accepts only a bare hex string', () => {
  assert.equal(hook.agentToken({ KOSMOS_AGENT_TOKEN: 'deadbeef00' }), 'deadbeef00');
  assert.equal(hook.agentToken({ KOSMOS_AGENT_TOKEN: 'NOT-HEX!' }), null);
  assert.equal(hook.agentToken({}), null);
});

test('readBoardToken reads the token through boardauth (single source), hermetically', () => {
  // Assert the delegation ACTUALLY works end-to-end: a token written at the path
  // boardauth owns (store.ROOT/board.token) must come back, and its absence must
  // read null. A broken require('./boardauth') or a diverged path formula would
  // return null on the present-token arm and fail this test -- which the old
  // `null || string` assertion could never do.
  const tokenPath = path.join(store.ROOT, 'board.token');
  fs.mkdirSync(store.ROOT, { recursive: true });
  fs.writeFileSync(tokenPath, '  cafef00dbeef\n');
  assert.equal(hook.readBoardToken(), 'cafef00dbeef', 'a present board.token must be read (and trimmed) via boardauth');
  fs.rmSync(tokenPath, { force: true });
  assert.equal(hook.readBoardToken(), null, 'an absent board.token must read null');
});

test('timeoutFor: SessionStart gets the full window, every other event a short one', () => {
  assert.equal(hook.timeoutFor({ loud: true }), hook.DEFAULT_TIMEOUT_MS);
  assert.equal(hook.timeoutFor({ loud: false }), hook.SHORT_TIMEOUT_MS);
  assert.ok(hook.SHORT_TIMEOUT_MS < hook.DEFAULT_TIMEOUT_MS, 'the fire-report window must be shorter');
});

test('throttleKey never writes the agent token verbatim (it is hashed for the filename)', () => {
  const tok = 'deadbeefcafef00d';
  const key = hook.throttleKey({ KOSMOS_AGENT_TOKEN: tok });
  assert.ok(!key.includes(tok), 'the raw token must not become a marker filename (#1970)');
  // Stable per agent.
  assert.equal(key, hook.throttleKey({ KOSMOS_AGENT_TOKEN: tok }));
  // A pane, when present, is used directly (sanitized).
  assert.equal(hook.throttleKey({ TMUX_PANE: '%3' }), '_3');
});

test('deliver POSTs to /api/report with the two token headers and the CLI body shape', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; };
  const report = { state: 'needs_you', text: 'asking', on: '', owner: '', until: '', project: '', auto: true };
  const v = await hook.deliver(report, { url: 'http://127.0.0.1:16180', boardToken: 'BT', agentToken: 'ff00', fetchImpl, fromPane: '%3' });
  assert.equal(v.ok, true);
  assert.equal(v.recorded, true);
  assert.equal(seen.url, 'http://127.0.0.1:16180/api/report');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['x-kosmos-board-token'], 'BT');
  assert.equal(seen.init.headers['x-kosmos-agent-token'], 'ff00');
  const body = JSON.parse(seen.init.body);
  assert.deepEqual(body, { state: 'needs_you', text: 'asking', on: '', owner: '', until: '', project: '', auto: true, from_pane: '%3' });
});

test('deliver omits a token header when the token is absent, and never throws on a network error', async () => {
  let headers = null;
  const okFetch = async (_u, init) => { headers = init.headers; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; };
  await hook.deliver({ state: 'idle', auto: true }, { url: 'http://x', fetchImpl: okFetch });
  assert.ok(!('x-kosmos-board-token' in headers), 'a null board token must omit the header');
  assert.ok(!('x-kosmos-agent-token' in headers), 'a null agent token must omit the header');
  // A throwing fetch is caught and reported, not raised.
  const v = await hook.deliver({ state: 'idle', auto: true }, { url: 'http://x', fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(v.ok, false);
  assert.match(v.error, /ECONNREFUSED/);
});

test('deliver reports ok:false when the board answers non-200 or does not record', async () => {
  const refused = async () => ({ ok: false, status: 403, text: async () => '{"error":"cross-account"}' });
  const v = await hook.deliver({ state: 'idle', auto: true }, { url: 'http://x', fetchImpl: refused });
  assert.equal(v.ok, false);
  assert.equal(v.status, 403);
  // 200 but not recorded (e.g. identity could not be matched) is still not ok.
  const notRecorded = async () => ({ ok: true, status: 200, text: async () => '{"recorded":false,"because":"no agent"}' });
  const v2 = await hook.deliver({ state: 'idle', auto: true }, { url: 'http://x', fetchImpl: notRecorded });
  assert.equal(v2.ok, false);
  assert.equal(v2.recorded, false);
});

function mainIo(input, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-hook-main-'));
  return {
    input,
    env: (extra && extra.env) || {},
    uid: -1,
    boardToken: null,          // injected: hermetic, never reads a real token
    throttleDir: path.join(dir, 'throttle'),
    now: (extra && extra.now) || (() => 1000),
    url: 'http://127.0.0.1:16180',
    ...(extra || {}),
  };
}

test('main: a mapped event POSTs the right word; SessionEnd -> stopped', async () => {
  let seen = null;
  const io = mainIo(evt('SessionEnd'), { fetchImpl: async (u, i) => { seen = { u, i }; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; } });
  const code = await hook.main(io);
  assert.equal(code, 0);
  assert.equal(seen.u, 'http://127.0.0.1:16180/api/report');
  assert.equal(JSON.parse(seen.i.body).state, 'stopped');
});

test('main: an empty/garbage stdin sends nothing and exits 0', async () => {
  let called = false;
  const io = mainIo('not json at all', { fetchImpl: async () => { called = true; return { ok: true, status: 200, text: async () => '{}' }; } });
  assert.equal(await hook.main(io), 0);
  assert.equal(called, false, 'no event -> no POST');
});

test('main: a compaction SessionStart sends nothing (source guard), a startup one POSTs started', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; };
  await hook.main(mainIo(evt('SessionStart', { source: 'compact' }), { fetchImpl }));
  assert.equal(n, 0, 'a compaction must not report');
  let seen = null;
  await hook.main(mainIo(evt('SessionStart', { source: 'startup' }), { fetchImpl: async (u, i) => { seen = i; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; } }));
  assert.equal(JSON.parse(seen.body).state, 'started');
});

test('main: SessionStart says reporting is OFF, out loud, when delivery fails', async () => {
  let msg = '';
  const io = mainIo(evt('SessionStart', { source: 'startup' }), {
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    stdout: (s) => { msg += s; },
  });
  await hook.main(io);
  const parsed = JSON.parse(msg);
  assert.match(parsed.systemMessage, /reporting is OFF/);
  assert.match(parsed.systemMessage, /ECONNREFUSED/);
  // kosmos#9422: the agent is told too (additionalContext reaches the model; a systemMessage is shown to the person only).
  assert.equal(parsed.hookSpecificOutput && parsed.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(parsed.hookSpecificOutput.additionalContext, require('./kosmos-report-hook').REPORT_OFF_NOTICE + parsed.systemMessage);
});

test('main: a 200-but-not-recorded SessionStart surfaces the server reason, not "answered 200"', async () => {
  let msg = '';
  const io = mainIo(evt('SessionStart', { source: 'startup' }), {
    // Enforcing board, missing agent token -> 200 with recorded:false + a because.
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"recorded":false,"because":"no agent matched this pane"}' }),
    stdout: (s) => { msg += s; },
  });
  await hook.main(io);
  const parsed = JSON.parse(msg);
  assert.match(parsed.systemMessage, /no agent matched this pane/, 'the actionable server reason must be surfaced');
  assert.doesNotMatch(parsed.systemMessage, /answered 200/, 'a not-recorded 200 must not read as success');
});

test('main: a NON-loud event stays silent on a delivery failure', async () => {
  let msg = '';
  const io = mainIo(evt('Stop'), {
    fetchImpl: async () => { throw new Error('down'); },
    stdout: (s) => { msg += s; },
  });
  assert.equal(await hook.main(io), 0);
  assert.equal(msg, '', 'a non-SessionStart failure must not print to the person');
});

test('main throttles PreToolUse: the first heartbeat fires, an immediate second does not', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; };
  // Shared throttle dir + fixed clock across the two calls.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-hook-thr-'));
  const base = { env: { TMUX_PANE: '%9' }, uid: -1, storeRoot: null, throttleDir: dir, now: () => 5000, url: 'http://127.0.0.1:16180', fetchImpl };
  await hook.main({ input: evt('PreToolUse', { tool_name: 'Edit' }), ...base });
  await hook.main({ input: evt('PreToolUse', { tool_name: 'Edit' }), ...base });
  assert.equal(n, 1, 'the second PreToolUse within the window must be throttled');
});

const EventEmitter = require('node:events');

test('attachStdin fires onDone once on END, accumulating data', () => {
  const s = new EventEmitter(); s.setEncoding = () => {};
  let got = null; let calls = 0;
  attachStdinFor(s, (input) => { got = input; calls += 1; });
  s.emit('data', '{"a":'); s.emit('data', '1}'); s.emit('end'); s.emit('end');
  assert.equal(got, '{"a":1}');
  assert.equal(calls, 1, 'onDone must fire exactly once');
});

test('attachStdin routes a stdin ERROR through onDone (exit-0 path), never an uncaught throw', () => {
  // A stdin error with no listener crashes Node non-zero -> breaks the agent.
  const s = new EventEmitter(); s.setEncoding = () => {};
  let calls = 0;
  attachStdinFor(s, () => { calls += 1; });
  // If no 'error' listener were attached, this emit would THROW here.
  assert.doesNotThrow(() => s.emit('error', new Error('EPIPE')));
  assert.equal(calls, 1, 'an error must still finish once, so the process can exit 0');
  // And a later end does not double-fire.
  s.emit('end');
  assert.equal(calls, 1);
});

test('attachStdin finishNow forces completion for a stdin that never ends, once', () => {
  const s = new EventEmitter(); s.setEncoding = () => {};
  let calls = 0;
  const h = attachStdinFor(s, () => { calls += 1; });
  h.finishNow(); h.finishNow(); s.emit('error', new Error('x'));
  assert.equal(calls, 1, 'finishNow + a later error must not double-fire');
});

test('throttleKey isolates by ppid when there is no pane and no token (no shared nopane collision)', () => {
  assert.equal(hook.throttleKey({}, 4321), 'p4321');
  assert.notEqual(hook.throttleKey({}, 4321), hook.throttleKey({}, 8765), 'different agent sessions must not collide');
  // 'nopane' only when there is truly nothing to key on.
  assert.equal(hook.throttleKey({}, 0), 'nopane');
  assert.equal(hook.throttleKey({}), 'nopane');
  // A token still wins over ppid (more specific), and a pane over both.
  assert.match(hook.throttleKey({ KOSMOS_AGENT_TOKEN: 'abcd' }, 4321), /^a/);
  assert.equal(hook.throttleKey({ TMUX_PANE: '%1' }, 4321), '_1');
});

/* #4491 slice 8: the Windows Claude report hook honours KOSMOS_AGENT_TOKEN_ONLY. Exactly '1' with a usable agent token
   sends that token alone (the injected board token is dropped, as the real one is then never read); every other case
   keeps the board token. */
test('#4491: token-only, main sends the agent\'s token alone; anything else keeps the board token', async () => {
  const tok = 'ab12'.repeat(16);
  const headersFor = async (env) => {
    let seen = null;
    const io = mainIo(evt('SessionEnd'), { env, boardToken: 'BT', fetchImpl: async (u, i) => { seen = i.headers; return { ok: true, status: 200, text: async () => '{"recorded":true}' }; } });
    assert.equal(await hook.main(io), 0);
    assert.ok(seen, 'nothing was sent');
    return seen;
  };
  const off = await headersFor({ KOSMOS_AGENT_TOKEN: tok });
  assert.deepEqual([off['x-kosmos-agent-token'], off['x-kosmos-board-token']], [tok, 'BT'], 'control: the switch off did not send both');
  const on = await headersFor({ KOSMOS_AGENT_TOKEN: tok, KOSMOS_AGENT_TOKEN_ONLY: '1' });
  assert.equal(on['x-kosmos-agent-token'], tok);
  assert.equal(on['x-kosmos-board-token'], undefined, 'token-only: the board token was still sent');
  for (const env of [{ KOSMOS_AGENT_TOKEN_ONLY: '1' }, { KOSMOS_AGENT_TOKEN: 'NOT-HEX', KOSMOS_AGENT_TOKEN_ONLY: '1' }, { KOSMOS_AGENT_TOKEN: tok, KOSMOS_AGENT_TOKEN_ONLY: 'true' }]) {
    assert.equal((await headersFor(env))['x-kosmos-board-token'], 'BT', 'the board token was dropped for ' + JSON.stringify(env));
  }
});

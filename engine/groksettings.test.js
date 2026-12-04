'use strict';

/* #3391: engine/groksettings.js (the report-hook file writer for a grok agent) and
   bin/grok-report-bridge.js (the event -> report mapping). Grok has no auth pre-seed
   (the env key suffices) and its hooks live in a file WE own, so this is simpler than
   the gemini pair: an idempotent write of our own file, never a merge into a shared
   one. */

require('../test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const groksettings = require('./groksettings');
const bridge = require('../bin/grok-report-bridge');

const BRIDGE = '/opt/kosmos/app/bin/grok-report-bridge.js';
/* The tests that pin the POSIX command text say so, so they hold on a Windows host too
   (where the default form is the win32 one, #4010). */
const POSIX = { platform: 'darwin' };

function tmpHookFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'groksettings-'));
  return { dir, file: path.join(dir, 'hooks', 'kosmos-report-bridge.json') };
}
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('a fresh hook file gets every report event wired to the bridge', () => {
  const { file } = tmpHookFile();
  const r = groksettings.ensurePrepared(file, BRIDGE, POSIX);
  assert.equal(r.prepared, true);
  assert.equal(r.changed, true);
  const s = readJSON(file);
  for (const ev of groksettings.HOOK_EVENTS) {
    assert.ok(Array.isArray(s.hooks[ev]), `${ev} missing`);
    assert.ok(s.hooks[ev].some((d) => d.hooks.some((h) => h.type === 'command' && h.command.includes('grok-report-bridge'))),
      `${ev} not pointed at the bridge`);
  }
  // The command is the posix shell form running node against the bridge.
  assert.equal(s.hooks.Stop[0].hooks[0].command, `node "${BRIDGE}"`);
});

test('CLAUDE.md #5: the writer\'s HOOK_EVENTS equal the bridge\'s mapped events, by shape', () => {
  // Two derivations of one fact (which events fire the bridge, and which events the
  // bridge maps to a state). Drift would silently drop a report or wire a dead hook.
  const writerEvents = [...groksettings.HOOK_EVENTS].sort();
  const bridgeEvents = Object.keys(bridge.STATE_FOR_EVENT).sort();
  assert.deepEqual(writerEvents, bridgeEvents,
    'groksettings.HOOK_EVENTS and grok-report-bridge STATE_FOR_EVENT keys have drifted');
});

test('a second run is a no-op (idempotent by content)', () => {
  const { file } = tmpHookFile();
  groksettings.ensurePrepared(file, BRIDGE);
  const before = fs.readFileSync(file, 'utf8');
  const r = groksettings.ensurePrepared(file, BRIDGE);
  assert.equal(r.prepared, true);
  assert.equal(r.changed, false);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'a no-op run must not rewrite the file');
});

test('our own file at a STALE bridge path is rewritten to the current one', () => {
  const { file } = tmpHookFile();
  const old = '/old/path/grok-report-bridge.js';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: `node "${old}"` }] }] } }, null, 2) + '\n');
  const r = groksettings.ensurePrepared(file, BRIDGE, POSIX);
  assert.equal(r.changed, true);
  const s = readJSON(file);
  const cmds = s.hooks.Stop.flatMap((d) => d.hooks.map((h) => h.command));
  assert.ok(cmds.includes(`node "${BRIDGE}"`), 'the stale entry was not repointed to the new bridge');
  assert.ok(!cmds.some((c) => c.includes(old)), 'the stale bridge path was left behind');
});

test('a file at our path that is NOT ours (no bridge marker) is left alone', () => {
  const { file } = tmpHookFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const theirs = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'my-own-thing' }] }] } }, null, 2);
  fs.writeFileSync(file, theirs);
  const r = groksettings.ensurePrepared(file, BRIDGE);
  assert.equal(r.prepared, false);
  assert.match(r.because, /not ours/);
  assert.equal(fs.readFileSync(file, 'utf8'), theirs, 'someone else\'s file at that path must not be overwritten');
});

test('a valid-JSON ARRAY or PRIMITIVE at our path is NOT ours and is left alone (#3391 iter3)', () => {
  // The ownership guard confirms our marker POSITIVELY; a valid-JSON array or a bare
  // primitive is not a plain object, so an "is it a plain object? then check marker"
  // shape would fall through to the rewrite and clobber it. Pin that it does not.
  for (const body of ['[1,2,3]', '"just a string"', '42', 'true', 'null']) {
    const { file } = tmpHookFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    const r = groksettings.ensurePrepared(file, BRIDGE);
    assert.equal(r.prepared, false, `${body} at our path must be refused, not overwritten`);
    assert.match(r.because, /not ours/);
    assert.equal(fs.readFileSync(file, 'utf8'), body, `${body} must be left byte-for-byte alone`);
  }
});

test('an UNPARSEABLE file at our path is left alone, not overwritten (never-clobber over self-heal)', () => {
  const { file } = tmpHookFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const garbage = '{ this is not json';
  fs.writeFileSync(file, garbage);
  const r = groksettings.ensurePrepared(file, BRIDGE);
  assert.equal(r.prepared, false, 'we cannot confirm an unparseable file is ours, so it is left alone');
  assert.match(r.because, /not ours/);
  assert.equal(fs.readFileSync(file, 'utf8'), garbage, 'an unparseable file must not be overwritten');
});

test('an absent bridge path is refused', () => {
  const { file } = tmpHookFile();
  const r = groksettings.ensurePrepared(file, null);
  assert.equal(r.prepared, false);
  assert.match(r.because, /not on this machine/);
  assert.ok(!fs.existsSync(file), 'nothing should have been written');
});

test('an ephemeral bridge path is refused for a durable hook file (#1582 class)', () => {
  const durable = path.join(os.homedir(), '.grok-3391-test-should-not-write', 'hooks', 'kosmos-report-bridge.json');
  const ephemeralBridge = path.join(os.tmpdir(), 'cut-sandbox', 'grok-report-bridge.js');
  const r = groksettings.ensurePrepared(durable, ephemeralBridge);
  assert.equal(r.prepared, false);
  assert.match(r.because, /ephemeral/);
  assert.ok(!fs.existsSync(durable), 'nothing should have been written to the durable path');
});

test('a bridge path with a shell-hostile character is refused', () => {
  const { file } = tmpHookFile();
  const r = groksettings.ensurePrepared(file, '/x/"; rm -rf ~/grok-report-bridge.js');
  assert.equal(r.prepared, false);
  assert.match(r.because, /characters we will not embed/);
});

test('the file mode is preserved across a rewrite of our own file', { skip: process.platform === 'win32' && 'Windows has no posix file modes' }, () => {
  const { file } = tmpHookFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // seed an OURS file (has the marker) at a stale path, mode 600, so the rewrite path runs
  fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/old/grok-report-bridge.js"' }] }] } }, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600); // defeat umask so the precondition is exact
  const r = groksettings.ensurePrepared(file, BRIDGE);
  assert.equal(r.changed, true, 'the rewrite must have happened (stale path -> current)');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'the mode was not carried onto the rewritten file');
});

test('a dangling symlink is refused rather than replaced', () => {
  const { dir, file } = tmpHookFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const link = path.join(dir, 'hooks', 'link.json');
  fs.symlinkSync(path.join(dir, 'hooks', 'does-not-exist.json'), link);
  const r = groksettings.ensurePrepared(link, BRIDGE);
  assert.equal(r.prepared, false);
  assert.match(r.because, /link pointing at nothing/);
  assert.ok(!fs.existsSync(path.join(dir, 'hooks', 'does-not-exist.json')),
    'a dangling symlink target must not be created (that would sever someone\'s arrangement)');
});

// ---- #4010: the win32 form (grok runs a Windows hook through a shell it picks per box) ----

const WIN_NODE = 'C:\\Users\\jo\\AppData\\Local\\Kosmos\\runtime\\node.exe';
const WIN_BRIDGE = 'C:\\Users\\jo\\AppData\\Roaming\\Kosmos\\bin\\grok-report-bridge.js';
const WIN32 = { platform: 'win32', node: WIN_NODE };

test('#4010: a real Windows bridge path (backslashes) is written as unquoted forward-slash node + bridge', () => {
  // The pre-#4010 code refused every path with a backslash, so a Windows grok agent
  // got no report hooks at all.
  const { file } = tmpHookFile();
  const r = groksettings.ensurePrepared(file, WIN_BRIDGE, WIN32);
  assert.equal(r.prepared, true, r.because);
  const want = 'C:/Users/jo/AppData/Local/Kosmos/runtime/node.exe C:/Users/jo/AppData/Roaming/Kosmos/bin/grok-report-bridge.js';
  const s = readJSON(file);
  for (const ev of groksettings.HOOK_EVENTS) assert.equal(s.hooks[ev][0].hooks[0].command, want, `${ev} not the win32 form`);
  assert.equal(groksettings.ensurePrepared(file, WIN_BRIDGE, WIN32).changed, false, 'a second run must be a no-op');
  assert.equal(groksettings.commandFor(BRIDGE, POSIX), `node "${BRIDGE}"`, 'the posix form is unchanged');
});

test('#4010: win32 refuses anything outside the allowlist, since the path rides unquoted', () => {
  for (const bad of ['C:\\Users\\Jo Smith\\grok-report-bridge.js', "C:\\x\\it's\\grok-report-bridge.js",
    'C:\\x\\%APPDATA%\\grok-report-bridge.js', 'C:\\x\\$HOME\\grok-report-bridge.js',
    'C:\\x\\a&b\\grok-report-bridge.js', 'C:\\Program Files (x86)\\grok-report-bridge.js',
    'C:\\x\\JOSMIT~1\\grok-report-bridge.js', 'C:\\x\\a\nb\\grok-report-bridge.js']) {
    assert.equal(groksettings.unsafeForCommand(bad, 'win32'), true, `win32 accepted ${JSON.stringify(bad)}`);
    const { file } = tmpHookFile();
    assert.equal(groksettings.ensurePrepared(file, bad, WIN32).prepared, false);
    assert.equal(groksettings.ensurePrepared(file, WIN_BRIDGE, { platform: 'win32', node: bad }).prepared, false,
      'the node path is vetted too');
  }
  // A letter outside ASCII is an ordinary Windows user name, not a shell character.
  assert.equal(groksettings.unsafeForCommand('C:\\Users\\Jos\u00e9\\grok-report-bridge.js', 'win32'), false);
  // A backslash is still refused off Windows, where it rides in a double-quoted sh string.
  assert.equal(groksettings.unsafeForCommand(WIN_BRIDGE, 'darwin'), true);
});

// ---- bin/grok-report-bridge.js: the event -> report mapping ----

test('the bridge maps each grok lifecycle event to the right state', () => {
  assert.equal(bridge.reportFor({ hook_event_name: 'SessionStart', source: 'new' }).state, 'started');
  assert.equal(bridge.reportFor({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }).state, 'working');
  assert.equal(bridge.reportFor({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' }).state, 'idle');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopCancelled', reason: 'user_interrupt' }).state, 'idle');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopFailure', reason: 'api_error' }).state, 'blocked');   // kosmos#9880
  assert.equal(bridge.reportFor({ hook_event_name: 'SessionEnd', reason: 'quit' }).state, 'stopped');
});

test('the bridge ignores an unmapped event rather than guessing', () => {
  assert.equal(bridge.reportFor({ hook_event_name: 'PreToolUse', tool_name: 'run_terminal_command' }), null);
  assert.equal(bridge.reportFor({ hook_event_name: 'PostToolUse' }), null);
  // #4006: Notification is ignored too; under --always-approve it is the turn-end wait, not a permission prompt.
  assert.equal(bridge.reportFor({ hook_event_name: 'Notification', message: 'Waiting for your next prompt' }), null);
  assert.equal(bridge.reportFor({}), null);
  assert.equal(bridge.reportFor(null), null);
});

test('idle carries the last words (lastAssistantMessage)', () => {
  assert.equal(bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: 'the answer' }).text, 'the answer');
  assert.equal(bridge.reportFor({ hook_event_name: 'Stop' }).text, '', 'an interrupted/failed turn carries no last words, which is correct');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopCancelled' }).text, '');
});

test('kosmos#9880: a turn that ends on an API error is an automatic provider block with the reason, never an idle', () => {
  const WORDS = 'Its last turn failed, so it is not answering';
  /* The shape grok 1.0.77 really sends (measured 2026-12-04, a headless turn with a made-up API key): `error` is a
     short code, `errorDetails` the provider's sentence, and there is no `reason`. The card gets the code only. */
  const measured = { hookEventName: 'stop_failure', hook_event_name: 'StopFailure', error: 'invalid_request',
    errorDetails: 'API error (status 400 Bad Request): invalid-argument: Incorrect API key provided. You can obtain an API key from https://console.x.ai.',
    lastAssistantMessage: 'Turn failed: API error (status 400 Bad Request): invalid-argument: Incorrect API key provided.' };
  const r = bridge.reportFor(measured);
  assert.deepEqual(r, { state: 'blocked', text: WORDS + ': invalid_request', on: 'provider api (api_error)', owner: 'provider' });
  /* Review 3: the Stop that follows the failure carries the same failure line as its last words. As an idle it
     printed the provider's sentence and cleared the block; it is the same failed turn, so the same block, no code. */
  for (const stop of [{ hook_event_name: 'Stop', reason: 'shutdown', lastAssistantMessage: measured.lastAssistantMessage },
    { hook_event_name: 'Stop', last_assistant_message: measured.lastAssistantMessage }]) {
    const after = bridge.reportFor(stop);
    assert.deepEqual(after, { state: 'blocked', text: WORDS, on: 'provider api (api_error)', owner: 'provider' }, 'a Stop with the failure line is the block, not an idle, and prints no reason');
  }
  assert.deepEqual(bridge.reportFor({ hook_event_name: 'Stop', reason: 'shutdown', lastAssistantMessage: 'The turn failed: I could not find it.' }),
    { state: 'idle', text: 'The turn failed: I could not find it.' }, 'an answer that only mentions failing is still an idle with its words');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopFailure', error: 'invalid_request', reason: 'rate_limited' }).text, WORDS + ': invalid_request', 'error is read before reason');
  /* Review 4. The line is matched at the START of the words only (an answer that quotes it is an answer), through
     leading white space and with or without the space after the colon; an empty camelCase field does not hide the
     snake_case one. */
  assert.equal(bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: 'Note. Turn failed: x' }).state, 'idle', 'the line quoted inside an answer is not a failed turn');
  for (const words of ['\nTurn failed: API error', '  Turn failed: API error', '\r\nTurn failed:API error']) {
    assert.equal(bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: words }).state, 'blocked', 'the failure line after white space: ' + JSON.stringify(words));
  }
  assert.equal(bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: '', last_assistant_message: 'Turn failed: API error' }).state, 'blocked', 'an empty camelCase field falls back to the snake_case one');
  assert.deepEqual(bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: '' }), { state: 'idle', text: '' }, 'no last words at all is still an empty idle');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopFailure', reason: 'rate_limited' }).text, WORDS + ': rate_limited', 'the field the doc names, when it is a code');
  assert.equal(bridge.reportFor({ hook_event_name: 'StopFailure', error: 'Bad Request: sk-abc123', reason: 'overloaded' }).text, WORDS + ': overloaded', 'an error that is not a plain code is skipped, not printed');
  for (const bad of [undefined, '', '   ', { code: 400 }, 400, 'Has Spaces', 'UPPER', 'x'.repeat(41), 'a\u001b[31mb', 'code\nline', '9lives']) {
    assert.equal(bridge.reportFor({ hook_event_name: 'StopFailure', error: bad, errorDetails: 'leaked_code' }).text, WORDS, 'not a plain code, so no colon and nothing printed: ' + JSON.stringify(bad));
  }
  // The body the board gets: the block's `on` and owner, and auto:true (a deliberate blocked is never this).
  const body = bridge.buildBody(r.state, r.text, { TMUX_PANE: '%9' }, r.on, r.owner);
  assert.equal(body.on, 'provider api (api_error)');
  assert.equal(body.owner, 'provider');
  assert.equal(body.auto, true);
  // Every other state still sends no `on` and no owner.
  const idle = bridge.reportFor({ hook_event_name: 'Stop', lastAssistantMessage: 'done' });
  assert.deepEqual(bridge.buildBody(idle.state, idle.text, {}, idle.on, idle.owner), { state: 'idle', text: 'done', on: '', owner: '', until: '', auto: true, from_pane: '' });
  // That the next completed turn clears this block is held in selfreport.autoclear-2456.test.js, on the board's own record.
});

test('kosmos#9880: what the hook itself POSTS for a failed turn carries the block (main, not only the pure mapping)', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { text: async () => '' }; };
  await bridge.main({ input: JSON.stringify({ hook_event_name: 'StopFailure', reason: 'overloaded' }), env: { KOSMOS_PORT: '1', TMUX_PANE: '%4' }, fetchImpl, readBoardToken: () => null });
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /\/api\/report$/);
  assert.deepEqual(sent[0].body, { state: 'blocked', text: 'Its last turn failed, so it is not answering: overloaded', on: 'provider api (api_error)', owner: 'provider', until: '', auto: true, from_pane: '%4' });
});

test('buildBody carries auto:true for every state and reads from_pane from env (#1456)', () => {
  for (const state of ['started', 'working', 'idle', 'needs_you', 'stopped']) {
    const body = bridge.buildBody(state, 'x', { TMUX_PANE: '%9' });
    assert.equal(body.auto, true, `${state} without auto:true lets a turn ending erase a deliberate blocked (#1456)`);
    assert.equal(body.from_pane, '%9');
  }
});

test('kosmos#8365: Grok uses the shared temp rule, so on win32 a backslash spelling of the temp folder is refused too', () => {
  const back = (p) => p.split(path.sep).join('\\');
  // A backslash path is a RELATIVE name on this host: run in a fresh folder so a broken refusal can only write there.
  const durable = back(path.join(path.sep, 'nonexistent-durable-8365', 'hooks', 'kosmos-report-bridge.json'));
  const ephemeralBridge = back(path.join(os.tmpdir(), 'cut-sandbox-8365', 'grok-report-bridge.js'));
  const cwd = process.cwd();
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'gk8365-'));
  try {
    process.chdir(box);
    const r = groksettings.ensurePrepared(durable, ephemeralBridge, { platform: 'win32', node: back(path.join(path.sep, 'nonexistent-8365', 'node.exe')) });
    assert.equal(r.prepared, false);
    assert.match(r.because, /ephemeral/, 'refused for another reason: ' + r.because);
    assert.deepEqual(fs.readdirSync(box), [], 'something was written');
  } finally { process.chdir(cwd); fs.rmSync(box, { recursive: true, force: true }); }
});

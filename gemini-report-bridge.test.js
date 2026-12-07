'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The gemini report bridge (#3296), the stdin analog of codex-report-bridge.test.js.
 * Gemini drives its hooks with the event as JSON on STDIN (not argv, which is codex's
 * shape), so this drives the bridge the same way: a child process fed the event on
 * stdin, against a stub board capturing the POST. Same contract as the codex bridge:
 * one event in, one honest report out carrying the pane identity, the launch/board
 * tokens and the world header, and NEVER a failure the agent can feel (exit 0 always).
 */

const test = require('node:test');
const store = require('./engine/store');
const assert = require('node:assert/strict');
const http = require('node:http');
const nodePath = require('node:path');
/* #4796: the bridge reads the board token from the data root. A fresh one for every run that does not bring
   its own (a caller's AGENT_WORKFORCE_DATA still wins: it is spread after this), so the live token never
   travels to this test's stub board. */
const DATA4796 = require('node:fs').mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'kosmos-gemini-bridge-4796-'));
process.on('exit', () => { try { require('node:fs').rmSync(DATA4796, { recursive: true, force: true }); } catch { /* best effort */ } });
const { spawn, spawnSync } = require('node:child_process');
const fsB = require('node:fs');
const osB = require('node:os');

const BRIDGE = nodePath.join(__dirname, 'bin', 'gemini-report-bridge.js');
const { answerProof, boardTokens } = require('./test-support/boardproof-stub');

/** Run the bridge once against a stub board, feeding the event on STDIN; return
 * what the board saw. Async spawn (not spawnSync) for the same #2895 reason the
 * codex test documents: the bridge's fetch hits the stub running in THIS process,
 * so a synchronous spawn that blocks the event loop makes delivery flaky. The child
 * exits only after its fetch settles, and the handler pushes to `seen` before
 * responding, so awaiting the child's close is a sufficient barrier. */
function drive(eventJson, env = {}, bridge = BRIDGE) {
  return new Promise((resolve, reject) => {
    const seen = [];
    // #1765: the stub is the board the bridge was launched against, so it holds that board's tokens and proves them.
    // The child's env is process.env with this test's env over it, so its agent token can come from the machine.
    const childEnv = { ...process.env, AGENT_WORKFORCE_DATA: DATA4796, ...env };
    const holds = () => boardTokens(childEnv.AGENT_WORKFORCE_DATA, String(childEnv.KOSMOS_AGENT_TOKEN || '').trim());   // trimmed, as the bridge sends it
    const server = http.createServer((req, res) => {
      if (answerProof(req, res, holds)) return;
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        seen.push({ path: req.url, body, headers: req.headers });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"recorded":true}');
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const child = spawn(process.execPath, [bridge], {
        // #4491 slice 8: the token-only switch is off unless a test sets it, whatever the machine running the tests has.
        env: { ...process.env, AGENT_WORKFORCE_DATA: DATA4796, KOSMOS_AGENT_TOKEN_ONLY: '', KOSMOS_PORT: String(port), TMUX_PANE: '%77', ...env },
        stdio: ['pipe', 'ignore', 'ignore'],
      });
      child.on('error', (err) => server.close(() => reject(err)));
      child.on('close', (code) => {
        // The bridge's cardinal rule is exit 0 no matter what; a non-zero exit is a
        // real regression worth surfacing.
        if (code !== 0) { server.close(() => reject(new Error('bridge exited ' + code))); return; }
        server.close(() => resolve(seen));
      });
      child.stdin.end(eventJson);
    });
  });
}

test('AfterAgent reports idle, with the last words and the pane identity', async () => {
  const seen = await drive(JSON.stringify({
    hook_event_name: 'AfterAgent', prompt: 'do the thing', prompt_response: 'the thing is done',
  }));
  assert.equal(seen.length, 1, 'exactly one report per turn');
  assert.equal(seen[0].path, '/api/report');
  const body = JSON.parse(seen[0].body);
  assert.equal(body.state, 'idle');
  assert.equal(body.text, 'the thing is done');
  assert.equal(body.from_pane, '%77', 'the pane identity is the evidence property; it must travel');
});

test('each lifecycle event maps to its state, over stdin, end to end', async () => {
  const cases = [
    [{ hook_event_name: 'SessionStart', source: 'startup' }, 'started'],
    [{ hook_event_name: 'BeforeAgent', prompt: 'go' }, 'working'],
    [{ hook_event_name: 'SessionEnd', reason: 'quit' }, 'stopped'],
  ];
  for (const [evt, want] of cases) {
    const seen = await drive(JSON.stringify(evt));
    assert.equal(seen.length, 1, `${evt.hook_event_name} reported nothing`);
    assert.equal(JSON.parse(seen[0].body).state, want);
  }
});

test('Notification reports needs_you carrying a reason, so the route does not drop it', async () => {
  const withMsg = await drive(JSON.stringify({ hook_event_name: 'Notification', message: 'Tool X requires execution' }));
  assert.equal(JSON.parse(withMsg[0].body).state, 'needs_you');
  assert.equal(JSON.parse(withMsg[0].body).text, 'Tool X requires execution');
  // A Notification with no message still carries a non-empty reason (selfreport.js
  // refuses a needs_you with no reason/on/owner, so an empty one would be dropped).
  const noMsg = await drive(JSON.stringify({ hook_event_name: 'Notification' }));
  assert.equal(JSON.parse(noMsg[0].body).state, 'needs_you');
  assert.ok(JSON.parse(noMsg[0].body).text.length > 0, 'a needs_you with no reason would be refused by the route');
});

test('an event we have not observed reports nothing, and neither does garbage stdin', async () => {
  const unknown = await drive(JSON.stringify({ hook_event_name: 'BeforeTool', tool_name: 'x' }));
  assert.equal(unknown.length, 0, 'unobserved events are ignored, not guessed at');
  const stop = await drive(JSON.stringify({ hook_event_name: 'Stop' }));
  assert.equal(stop.length, 0, 'gemini rejects "Stop"; the bridge never maps it');
  const garbage = await drive('this is not json {');
  assert.equal(garbage.length, 0);
  const empty = await drive('');
  assert.equal(empty.length, 0, 'no stdin at all reports nothing');
});

test('a board that is down never becomes a failure the agent can feel', () => {
  // No server at this port; the bridge must exit 0 regardless. spawnSync is fine here
  // (no in-process server to service), and a non-zero status IS the failure.
  const r = spawnSync(process.execPath, [BRIDGE], {
    input: JSON.stringify({ hook_event_name: 'AfterAgent', prompt_response: 'x' }),
    env: { ...process.env, AGENT_WORKFORCE_DATA: DATA4796, KOSMOS_PORT: '1', TMUX_PANE: '%1' },
  });
  assert.equal(r.status, 0, 'the bridge must exit 0 even when the board is unreachable');
});

test('#1456: an auto turn-complete report cannot erase a standing block', async () => {
  const seen = await drive(JSON.stringify({ hook_event_name: 'AfterAgent', prompt_response: 'done' }));
  assert.equal(seen.length, 1);
  const body = JSON.parse(seen[0].body);
  assert.equal(body.auto, true, 'without auto:true the route sends auto:false and a blocked filed during the turn is erased by the turn ending (#900/#1456)');
  assert.equal(typeof body.auto, 'boolean', 'the route reads body.auto === true, so a truthy non-boolean is a false');
});

const TURN = JSON.stringify({ hook_event_name: 'AfterAgent', prompt: 'go', prompt_response: 'done' });

test('the launch token rides as the sender header when the pane has one', async () => {
  const tok = 'a'.repeat(64);
  const seen = await drive(TURN, { KOSMOS_AGENT_TOKEN: tok });
  assert.equal(seen[0].headers['x-kosmos-agent-token'], tok, 'the token did not reach the board');
  assert.equal(JSON.parse(seen[0].body).from_pane, '%77', 'the pane identity stopped travelling');
});

test('no token means no header, and a malformed token is not presented (the route does not downgrade)', async () => {
  const none = await drive(TURN, { KOSMOS_AGENT_TOKEN: '' });
  assert.equal(none[0].headers['x-kosmos-agent-token'], undefined, 'an empty token must not be presented as a header');
  for (const bad of ['not-hex', 'ABCDEF', 'deadbeef warning: x', ' ']) {
    const seen = await drive(TURN, { KOSMOS_AGENT_TOKEN: bad });
    assert.equal(seen.length, 1, `nothing reported for ${JSON.stringify(bad)}`);
    assert.equal(seen[0].headers['x-kosmos-agent-token'], undefined,
      `${JSON.stringify(bad)} was presented; the route would refuse rather than fall back to the pane`);
  }
});

test('#1968: the board token is presented when the board wrote one, and omitted when not', async () => {
  const data = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3296-bridge-'));
  try {
    const root = nodePath.join(data, store.APP);
    fsB.mkdirSync(root, { recursive: true });
    fsB.writeFileSync(nodePath.join(root, 'board.token'), 'abc123boardtoken');
    const withTok = await drive(TURN, { AGENT_WORKFORCE_DATA: data });
    assert.equal(withTok[0].headers['x-kosmos-board-token'], 'abc123boardtoken',
      'the board token did not reach the board, so an enforcing board would refuse the self-report');
  } finally {
    fsB.rmSync(data, { recursive: true, force: true });
  }
  const none = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3296-bridge-none-'));
  try {
    const seen = await drive(TURN, { AGENT_WORKFORCE_DATA: none });
    assert.equal(seen[0].headers['x-kosmos-board-token'], undefined, 'no token file, so no board-token header may be sent');
  } finally {
    fsB.rmSync(none, { recursive: true, force: true });
  }
});

test('#1704: the bridge names this agent\'s Kosmos, and says default when KOSMOS_WORLD is absent', async () => {
  const { WORLD_HEADER } = require('./engine/launchidentity');
  const data = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3296-world-'));
  try {
    const named = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_WORLD: 'test' });
    assert.equal(named[0].headers[WORLD_HEADER], 'test');
    const plain = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_WORLD: '' });
    assert.equal(plain[0].headers[WORLD_HEADER], 'default');
  } finally {
    fsB.rmSync(data, { recursive: true, force: true });
  }
});

/* #4012: the bridge an agent RUNS is the copy installSupervisor puts in <supportDir>/bin, and that
   folder has no engine/ beside it, so `require('../engine/...')` failed there and neither the
   board token nor the world header was ever sent (measured on Windows). It now finds the engine
   through the `engine-path` pointer installSupervisor writes beside it. */
test('#4012: the supportDir COPY finds the engine through engine-path and presents the board token and world header', async () => {
  const { WORLD_HEADER } = require('./engine/launchidentity');
  const sup = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-4012-gemini-sup-'));
  try {
    const bin = nodePath.join(sup, 'bin');
    fsB.mkdirSync(bin, { recursive: true });
    const copy = nodePath.join(bin, 'gemini-report-bridge.js');
    fsB.copyFileSync(BRIDGE, copy);
    const root = nodePath.join(sup, 'data', store.APP);
    fsB.mkdirSync(root, { recursive: true });
    fsB.writeFileSync(nodePath.join(root, 'board.token'), 'abc123boardtoken');
    const env = { AGENT_WORKFORCE_DATA: nodePath.join(sup, 'data'), KOSMOS_WORLD: 'test' };

    // No pointer yet: the report still goes, just without the two headers (the old behaviour).
    const bare = await drive(TURN, env, copy);
    assert.equal(bare.length, 1, 'a bridge with no engine still reports');
    assert.equal(bare[0].headers['x-kosmos-board-token'], undefined);

    fsB.writeFileSync(nodePath.join(bin, 'engine-path'), nodePath.join(__dirname, 'engine') + '\n');
    const seen = await drive(TURN, env, copy);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].headers['x-kosmos-board-token'], 'abc123boardtoken', 'the supportDir copy did not present the board token');
    assert.equal(seen[0].headers[WORLD_HEADER], 'test', 'the supportDir copy did not name its Kosmos');
  } finally {
    fsB.rmSync(sup, { recursive: true, force: true });
  }
});

/* #4012: on Windows every gemini turn is its own headless session (win32keyed.js), so its
   SessionStart/SessionEnd are turn edges. Measured: each turn ended on `stopped`, which the
   board reads as "it reported stopping, but it is still running" and drops. With the per-turn
   marker those two report nothing; the turn events still do; without it nothing changes. */
test('#4012: a per-turn agent does not report its session edges as starting and stopping', async () => {
  const { reportFor, PER_TURN_ENV } = require('./bin/gemini-report-bridge');
  const perTurn = { [PER_TURN_ENV]: '1' };
  assert.equal(reportFor({ hook_event_name: 'SessionStart' }, perTurn), null);
  assert.equal(reportFor({ hook_event_name: 'SessionEnd' }, perTurn), null);
  assert.equal(reportFor({ hook_event_name: 'BeforeAgent' }, perTurn).state, 'working');
  assert.equal(reportFor({ hook_event_name: 'SessionEnd' }, {}).state, 'stopped', 'a pane agent still reports stopping');
  assert.equal(reportFor({ hook_event_name: 'SessionStart' }).state, 'started');
  const ended = await drive(JSON.stringify({ hook_event_name: 'SessionEnd' }), perTurn);
  assert.equal(ended.length, 0, 'a per-turn SessionEnd must not reach the board');
  const turn = await drive(TURN, perTurn);
  assert.equal(JSON.parse(turn[0].body).state, 'idle', 'the turn itself still reports');
});

/* #4491 slice 8: with KOSMOS_AGENT_TOKEN_ONLY exactly '1' and the agent's own token, the report carries that token
   alone and the board token is not read. The switch off (and every other value) keeps today's two headers. */
test('#4491: token-only sends the agent\'s token alone; anything else keeps the board token', async () => {
  const data = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-4491-token-only-'));
  const tok = 'ab12'.repeat(16);
  try {
    const root = nodePath.join(data, store.APP);
    fsB.mkdirSync(root, { recursive: true });
    fsB.writeFileSync(nodePath.join(root, 'board.token'), 'abc123boardtoken');
    /* CONTROL: the switch off, the same env otherwise: both headers go, so the absence below is the switch. */
    const off = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_AGENT_TOKEN: tok });
    assert.deepEqual([off[0].headers['x-kosmos-agent-token'], off[0].headers['x-kosmos-board-token']], [tok, 'abc123boardtoken']);
    const on = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_AGENT_TOKEN: tok, KOSMOS_AGENT_TOKEN_ONLY: '1' });
    assert.equal(on.length, 1, 'the bridge did not report at all');
    assert.equal(on[0].headers['x-kosmos-agent-token'], tok);
    assert.equal(on[0].headers['x-kosmos-board-token'], undefined, 'token-only: the board token was still sent');
    for (const [agentTok, only] of [['', '1'], ['NOT-HEX', '1'], [tok, 'true'], [tok, ' 1']]) {
      const got = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_AGENT_TOKEN: agentTok, KOSMOS_AGENT_TOKEN_ONLY: only });
      assert.equal(got[0].headers['x-kosmos-board-token'], 'abc123boardtoken', `the board token was dropped with token ${JSON.stringify(agentTok)} and switch ${JSON.stringify(only)}`);
    }
  } finally {
    fsB.rmSync(data, { recursive: true, force: true });
  }
});

/* #9048: a resumed gemini session (source `resume`) is the same conversation going on, so it must not report `started`
   over the agent's own wait. `startup`, a missing source and an unseen value still report `started`. `clear` does too,
   on purpose: gemini's /clear fires SessionEnd (stopped) first, so skipping `started` there would only leave a live
   agent showing stopped. Driven end to end as well, so a resumed session reaches no board. */
test('#9048: a resumed gemini session does not report started; startup and clear still do', async () => {
  const { reportFor } = require('./bin/gemini-report-bridge');
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'resume' }), null);
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'startup' }).state, 'started');
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'clear' }).state, 'started');
  assert.equal(reportFor({ hook_event_name: 'SessionStart' }).state, 'started', 'an older gemini with no source');
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'something-later' }).state, 'started');
  const resumed = await drive(JSON.stringify({ hook_event_name: 'SessionStart', source: 'resume' }));
  assert.equal(resumed.length, 0, 'a resumed session must not reach the board');
  const fresh = await drive(JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }));
  assert.equal(JSON.parse(fresh[0].body).state, 'started');
});

/* kosmos#9496: BeforeAgent and AfterAgent are a turn's two edges, and the report says so, since the board cannot read
   it from the words (the idle carries the agent's last words). Nothing else carries a mark, and a per-turn agent
   (Windows, whose supervisor marks the end itself) carries none. */
test('#9496: a turn\'s start and end are marked on the report; no other event, and no per-turn agent, carries a mark', async () => {
  const { reportFor, buildBody, PER_TURN_ENV } = require('./bin/gemini-report-bridge');
  assert.deepEqual(reportFor({ hook_event_name: 'BeforeAgent', prompt: 'go' }, {}), { state: 'working', text: '', turn: 'start' });
  assert.deepEqual(reportFor({ hook_event_name: 'AfterAgent', prompt: 'go', prompt_response: 'done' }, {}), { state: 'idle', text: 'done', turn: 'end' });
  assert.equal(reportFor({ hook_event_name: 'AfterAgent', prompt_response: 'done' }).turn, 'end', 'with no environment passed');
  for (const name of ['SessionStart', 'SessionEnd', 'Notification']) assert.equal('turn' in reportFor({ hook_event_name: name, message: 'x' }, {}), false, name);
  const perTurn = { [PER_TURN_ENV]: '1' };
  assert.deepEqual(reportFor({ hook_event_name: 'BeforeAgent' }, perTurn), { state: 'working', text: '' });
  assert.deepEqual(reportFor({ hook_event_name: 'AfterAgent', prompt_response: 'done' }, perTurn), { state: 'idle', text: 'done' });
  // The body: the mark only when it is one of the two, beside auto.
  assert.equal(buildBody('idle', 'done', {}, 'end').turn, 'end');
  assert.equal(buildBody('idle', 'done', {}, 'end').auto, true);
  for (const bad of [undefined, null, '', 'stop', true]) assert.equal('turn' in buildBody('idle', 'done', {}, bad), false, String(bad));
  // And through the real process, as gemini runs it.
  assert.equal(JSON.parse((await drive(JSON.stringify({ hook_event_name: 'BeforeAgent', prompt: 'go' })))[0].body).turn, 'start');
  assert.equal(JSON.parse((await drive(TURN))[0].body).turn, 'end');
  assert.equal('turn' in JSON.parse((await drive(TURN, perTurn))[0].body), false);
  assert.equal('turn' in JSON.parse((await drive(JSON.stringify({ hook_event_name: 'SessionEnd' })))[0].body), false);
});

/* kosmos#9496, measured on gemini-cli 0.61.0 with a made-up key (2026-12-06): AfterAgent fires for a turn the provider
   refused, with prompt_response "[no response text]" and no session file. That is no finished turn. A turn that ends
   with no words counts only when the agent's own session file shows the model came back just now. */
test('#9496: an AfterAgent with no words is a turn\'s end only when the session file shows the model just came back', () => {
  const { reportFor } = require('./bin/gemini-report-bridge');
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'kosmos-gemini-cameback-'));
  const NOW = Date.parse('2026-12-06T12:46:04.638Z');
  const at = (ms) => new Date(NOW + ms).toISOString();
  let n = 0;
  const file = (rows) => { n += 1; const f = nodePath.join(dir, 'session-' + n + '.jsonl'); fs.writeFileSync(f, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n'); return f; };
  const head = { sessionId: 's', projectHash: 'h', startTime: at(-60000), lastUpdated: at(-60000), kind: 'main' };
  const set = (ms) => ({ $set: { lastUpdated: at(ms) } });
  const user = (ms) => ({ id: 'u' + ms, timestamp: at(ms), type: 'user', content: [{ text: 'Answer check c1234abcd' }] });
  const reply = (ms, extra) => ({ id: 'g' + ms, timestamp: at(ms), type: 'gemini', content: '', thoughts: [], tokens: { input: 9, output: 0, total: 9 }, model: 'gemini-2.5-flash', ...extra });
  const end = (ev, now) => reportFor({ hook_event_name: 'AfterAgent', prompt: ' Answer check c1234abcd\n', ...ev }, {}, { now: now === undefined ? NOW : now });
  // The measured refused turn, exactly: the placeholder, and a session file that was never written.
  const refused = end({ prompt_response: '[no response text]', transcript_path: nodePath.join(dir, 'never-written.jsonl') });
  assert.deepEqual(refused, { state: 'idle', text: '[no response text]' }, 'still the idle it was, with no mark');
  assert.equal('turn' in end({ prompt_response: '[no response text]' }), false, 'no session file named');
  assert.equal('turn' in end({ prompt_response: '', transcript_path: '' }), false);
  assert.equal('turn' in end({}), false, 'no words and nothing to read');
  // Words are an answer, whatever the file holds (and it is not read: this one does not exist).
  assert.equal(end({ prompt_response: 'ok', transcript_path: nodePath.join(dir, 'never-written.jsonl') }).turn, 'end');
  assert.equal(end({ prompt_response: ' [no response text] ', transcript_path: nodePath.join(dir, 'never-written.jsonl') }).turn, undefined, 'the placeholder with spaces round it is still the placeholder');
  // A silent turn the model did come back in: its reply row is the last message, written a moment ago.
  const silent = file([head, user(-900), set(-900), reply(-40), set(-38)]);
  for (const words of ['[no response text]', '', undefined]) assert.equal(end({ prompt_response: words, transcript_path: silent }).turn, 'end', String(words));
  // The same file read a minute later is the turn before's reply: a refused turn after a good one carries no mark.
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: silent }, NOW + 60000), false);
  assert.equal(end({ prompt_response: '[no response text]', transcript_path: silent }, NOW + 14000).turn, 'end', 'inside the bound');
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: silent }, NOW + 16000), false, 'outside it');
  // The last message is the person's (the model never answered it), or a tool's result: no mark.
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, reply(-5000), user(-900), set(-900)]) }), false);
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-500, { toolCalls: [] }), { id: 't', timestamp: at(-100), type: 'user', content: [{ functionResponse: {} }] }]) }), false);
  // A reply row with no time, a time well after now, a file with no message row, a cut last line before a good row, and a folder: no mark, no throw.
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-40, { timestamp: 'never' })]) }), false);
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(60000)]) }), false);
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, set(-5)]) }), false);
  // Review 2: a torn last line is something newer being written; the row before it is not believed.
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-40), '{"id":"cut","timestamp":"2026', '']) }), false);
  // Review 2: the reply must answer THIS prompt. The turn before's reply, 2 s old and still the last row (this turn
  // was refused and wrote nothing), earns no mark; nor does a reply with no prompt of the person's in what was read.
  const other = { id: 'u0', timestamp: at(-9000), type: 'user', content: [{ text: 'an earlier message' }] };
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, other, reply(-2000), set(-2000)]) }), false);
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, reply(-40)]) }), false);
  assert.equal('turn' in end({ prompt_response: '[no response text]', prompt: undefined, transcript_path: silent }), false, 'an AfterAgent that names no prompt');
  // The prompt is found past the turn's own tool calls and results, and an earlier turn with the same shape does not confuse it.
  assert.equal(end({ prompt_response: '[no response text]', transcript_path: file([head, other, reply(-8000), user(-900), reply(-500, { toolCalls: [{ id: 'c' }] }), { id: 't', timestamp: at(-300), type: 'user', content: [{ functionResponse: {} }] }, reply(-30)]) }).turn, 'end');
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: dir }), false);
  // Review 1: a named pipe at that path is never opened (opening one for reading waits for a writer, inside the agent's turn).
  if (process.platform !== 'win32') {
    const pipe = nodePath.join(dir, 'a-pipe.jsonl');
    assert.equal(require('node:child_process').spawnSync('mkfifo', [pipe]).status, 0, 'the control: a pipe was made');
    const t0 = Date.now();
    assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: pipe }), false);
    assert.ok(Date.now() - t0 < 1000, 'it did not wait on the pipe');
  }
  // The real shape of a silent reply after a tool's result (0.61.0): content is an array and there is no model field.
  assert.equal(end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-500, { toolCalls: [{ id: 'c' }] }), { id: 't', timestamp: at(-300), type: 'user', content: [{ functionResponse: {} }] }, { id: 'g2', timestamp: at(-30), type: 'gemini', content: [], thoughts: [], tokens: { input: 9, output: 0, total: 9 } }]) }).turn, 'end');
  // A reply row bigger than what is read: its line is cut, nothing before it is believed either way; no mark (the safe side).
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-40, { content: 'x'.repeat(300 * 1024) })]) }), false);
  // Review 3: a reply that calls a tool is not the turn's last word (the call after its result never went out).
  assert.equal('turn' in end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-40, { toolCalls: [{ id: 'c' }] })]) }), false);
  assert.equal(end({ prompt_response: '[no response text]', transcript_path: file([head, user(-900), reply(-40, { toolCalls: [] })]) }).turn, 'end', 'an empty list of calls is a plain reply');
  // Review 3: a person's row whose text is empty is no prompt, so an AfterAgent naming none cannot match it.
  assert.equal('turn' in end({ prompt_response: '[no response text]', prompt: '', transcript_path: file([head, { id: 'e', timestamp: at(-900), type: 'user', content: [{ text: ' ' }] }, reply(-40)]) }), false);
  // Review 3: the ordinary long session. The file is bigger than what is read, so the piece read begins inside a
  // line; the walk finds this turn's prompt and its reply at the end and never reaches that torn line.
  const long = file([head, { id: 'old', timestamp: at(-99000), type: 'gemini', content: 'y'.repeat(400 * 1024) }, user(-900), reply(-40)]);
  assert.ok(fs.statSync(long).size > 256 * 1024, 'the control: bigger than the tail');
  assert.equal(end({ prompt_response: '[no response text]', transcript_path: long }).turn, 'end');
  // A read that fails is "did not come back", and never reaches the caller.
  const boom = { statSync: () => ({ isFile: () => true }), openSync: () => { throw new Error('no'); } };
  assert.deepEqual(reportFor({ hook_event_name: 'AfterAgent', prompt_response: '', transcript_path: silent }, {}, { fs: boom, now: NOW }), { state: 'idle', text: '' });
  fs.rmSync(dir, { recursive: true, force: true });
});

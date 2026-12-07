'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The grok report bridge (#3391), the stdin analog of gemini-report-bridge.test.js /
 * codex-report-bridge.test.js. Grok drives its hooks with the event as JSON on STDIN
 * (the gemini/claude shape, not codex's argv), so this drives the bridge the same way:
 * a child process fed the event on stdin, against a stub board capturing the POST. Same
 * contract as the sibling bridges: one event in, one honest report out carrying the
 * pane identity, the launch/board tokens and the world header, and NEVER a failure the
 * agent can feel (exit 0 always).
 */

const test = require('node:test');
const store = require('./engine/store');
const assert = require('node:assert/strict');
const http = require('node:http');
const nodePath = require('node:path');
/* #4796: the bridge reads the board token from the data root. A fresh one for every run that does not bring
   its own (a caller's AGENT_WORKFORCE_DATA still wins: it is spread after this), so the live token never
   travels to this test's stub board. */
const DATA4796 = require('node:fs').mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'kosmos-grok-bridge-4796-'));
process.on('exit', () => { try { require('node:fs').rmSync(DATA4796, { recursive: true, force: true }); } catch { /* best effort */ } });
const { spawn, spawnSync } = require('node:child_process');
const fsB = require('node:fs');
const osB = require('node:os');

const BRIDGE = nodePath.join(__dirname, 'bin', 'grok-report-bridge.js');
const { answerProof, boardTokens } = require('./test-support/boardproof-stub');

/** Run the bridge once against a stub board, feeding the event on STDIN; return
 * what the board saw. Async spawn (not spawnSync) for the same #2895 reason the
 * gemini/codex tests document: the bridge's fetch hits the stub running in THIS
 * process, so a synchronous spawn that blocks the event loop makes delivery flaky.
 * The child exits only after its fetch settles, and the handler pushes to `seen`
 * before responding, so awaiting the child's close is a sufficient barrier. */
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
        if (code !== 0) { server.close(() => reject(new Error('bridge exited ' + code))); return; }
        server.close(() => resolve(seen));
      });
      child.stdin.end(eventJson);
    });
  });
}

test('Stop reports idle, with the last words (lastAssistantMessage) and the pane identity', async () => {
  const seen = await drive(JSON.stringify({
    hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'the thing is done',
  }));
  assert.equal(seen.length, 1, 'exactly one report per turn');
  assert.equal(seen[0].path, '/api/report');
  const body = JSON.parse(seen[0].body);
  assert.equal(body.state, 'idle');
  assert.equal(body.text, 'the thing is done', 'grok carries the last words as lastAssistantMessage');
  assert.equal(body.from_pane, '%77', 'the pane identity is the evidence property; it must travel');
});

test('each lifecycle event maps to its state, over stdin, end to end', async () => {
  const cases = [
    [{ hook_event_name: 'SessionStart', source: 'new' }, 'started'],
    [{ hook_event_name: 'UserPromptSubmit', prompt: 'go' }, 'working'],
    [{ hook_event_name: 'SessionEnd', reason: 'quit' }, 'stopped'],
  ];
  for (const [evt, want] of cases) {
    const seen = await drive(JSON.stringify(evt));
    assert.equal(seen.length, 1, `${evt.hook_event_name} reported nothing`);
    assert.equal(JSON.parse(seen[0].body).state, want);
  }
});

test('#249: an interrupted turn reports idle and an API-failed turn a provider block, so an agent never sticks on "working"', async () => {
  // StopCancelled fires INSTEAD of Stop on interrupt/declined/max-turns (measured:
  // reason "user_interrupt"); StopFailure on an API error. Both MUST map to a
  // non-working state or an interrupted grok agent shows "working" forever -- the
  // #249 "looks fine but is stuck" failure the whole self-report path exists to kill.
  const cancelled = await drive(JSON.stringify({ hook_event_name: 'StopCancelled', reason: 'user_interrupt' }));
  assert.equal(cancelled.length, 1, 'StopCancelled reported nothing, so an interrupted agent sticks on working');
  assert.equal(JSON.parse(cancelled[0].body).state, 'idle');
  const failed = await drive(JSON.stringify({ hook_event_name: 'StopFailure', reason: 'api_error' }));
  assert.equal(failed.length, 1, 'StopFailure reported nothing');
  // kosmos#9880: a failed turn is not a finished one. It is a provider block (still not "working"), with the reason.
  const fb = JSON.parse(failed[0].body);
  assert.equal(fb.state, 'blocked');
  assert.equal(fb.on, 'provider api (api_error)');
  assert.equal(fb.owner, 'provider');
  assert.equal(fb.auto, true);
  assert.equal(fb.text, 'Its last turn failed, so it is not answering: api_error');
});

test('#4006: a Notification reports NOTHING, so a quiet grok agent is never painted needs_you (and never auto-restarted)', async () => {
  // Measured on a real agent 2026-09-26: under --always-approve grok fires Notification about a minute after a
  // turn ends, message "Waiting for your next prompt". It is not a permission prompt, and reported as needs_you
  // it got a healthy agent restarted by the class-1 handler.
  const waiting = await drive(JSON.stringify({ hook_event_name: 'Notification', message: 'Waiting for your next prompt', notification_type: 'idle' }));
  assert.equal(waiting.length, 0, 'the turn-end Notification was reported: ' + JSON.stringify(waiting));
  const other = await drive(JSON.stringify({ hook_event_name: 'Notification', message: 'Tool X requires execution' }));
  assert.equal(other.length, 0, 'a Notification is never a permission prompt under always-approve, so none is reported');
  // CONTROL: the same harness does report a mapped event, so the empty results above are not a dead harness.
  const stop = await drive(JSON.stringify({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' }));
  assert.equal(stop.length, 1);
  assert.equal(JSON.parse(stop[0].body).state, 'idle');
});

test('an event we do not map reports nothing, and neither does garbage stdin', async () => {
  // Grok DOES fire PreToolUse/PostToolUse (measured), but the bridge maps neither, so
  // they report nothing -- the "observe, don't invent" rule, tested against a real
  // grok event rather than an imaginary one.
  const preTool = await drive(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'run_terminal_command' }));
  assert.equal(preTool.length, 0, 'unmapped events are ignored, not guessed at');
  const unknown = await drive(JSON.stringify({ hook_event_name: 'NoSuchEvent' }));
  assert.equal(unknown.length, 0);
  const garbage = await drive('this is not json {');
  assert.equal(garbage.length, 0);
  const empty = await drive('');
  assert.equal(empty.length, 0, 'no stdin at all reports nothing');
});

test('a board that is down never becomes a failure the agent can feel', () => {
  // No server at this port; the bridge must exit 0 regardless. spawnSync is fine here
  // (no in-process server to service), and a non-zero status IS the failure.
  const r = spawnSync(process.execPath, [BRIDGE], {
    input: JSON.stringify({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'x' }),
    env: { ...process.env, AGENT_WORKFORCE_DATA: DATA4796, KOSMOS_PORT: '1', TMUX_PANE: '%1' },
  });
  assert.equal(r.status, 0, 'the bridge must exit 0 even when the board is unreachable');
});

test('#1456: an auto turn-complete report cannot erase a standing block', async () => {
  const seen = await drive(JSON.stringify({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' }));
  assert.equal(seen.length, 1);
  const body = JSON.parse(seen[0].body);
  assert.equal(body.auto, true, 'without auto:true the route sends auto:false and a blocked filed during the turn is erased by the turn ending (#900/#1456)');
  assert.equal(typeof body.auto, 'boolean', 'the route reads body.auto === true, so a truthy non-boolean is a false');
});

const TURN = JSON.stringify({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' });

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
  const data = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3391-bridge-'));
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
  const none = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3391-bridge-none-'));
  try {
    const seen = await drive(TURN, { AGENT_WORKFORCE_DATA: none });
    assert.equal(seen[0].headers['x-kosmos-board-token'], undefined, 'no token file, so no board-token header may be sent');
  } finally {
    fsB.rmSync(none, { recursive: true, force: true });
  }
});

test('#1704: the bridge names this agent\'s Kosmos, and says default when KOSMOS_WORLD is absent', async () => {
  const { WORLD_HEADER } = require('./engine/launchidentity');
  const data = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-3391-world-'));
  try {
    const named = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_WORLD: 'test' });
    assert.equal(named[0].headers[WORLD_HEADER], 'test');
    const plain = await drive(TURN, { AGENT_WORKFORCE_DATA: data, KOSMOS_WORLD: '' });
    assert.equal(plain[0].headers[WORLD_HEADER], 'default');
  } finally {
    fsB.rmSync(data, { recursive: true, force: true });
  }
});

test('#3391: a snake_case last_assistant_message is accepted as the idle text too', async () => {
  // The measured Stop payload carries lastAssistantMessage (camelCase); the bridge also
  // accepts a snake_case spelling in case a future grok build adds one, so pin both.
  const seen = await drive(JSON.stringify({ hook_event_name: 'Stop', reason: 'end_turn', last_assistant_message: 'snake words' }));
  assert.equal(JSON.parse(seen[0].body).text, 'snake words');
});

/* #4012: the bridge an agent RUNS is the copy installSupervisor puts in <supportDir>/bin, and that
   folder has no engine/ beside it, so `require('../engine/...')` failed there and neither the
   board token nor the world header was ever sent (measured on Windows). It now finds the engine
   through the `engine-path` pointer installSupervisor writes beside it. */
test('#4012: the supportDir COPY finds the engine through engine-path and presents the board token and world header', async () => {
  const { WORLD_HEADER } = require('./engine/launchidentity');
  const sup = fsB.mkdtempSync(nodePath.join(osB.tmpdir(), 'aw-4012-grok-sup-'));
  try {
    const bin = nodePath.join(sup, 'bin');
    fsB.mkdirSync(bin, { recursive: true });
    const copy = nodePath.join(bin, 'grok-report-bridge.js');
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

/* #4012: on Windows every grok turn is its own headless session (win32keyed.js), so its
   SessionStart/SessionEnd are turn edges. Measured: each turn ended on `stopped`, which the
   board reads as "it reported stopping, but it is still running" and drops. With the per-turn
   marker those two report nothing; the turn events still do; without it nothing changes. */
test('#4012: a per-turn agent does not report its session edges as starting and stopping', async () => {
  const { reportFor, PER_TURN_ENV } = require('./bin/grok-report-bridge');
  const perTurn = { [PER_TURN_ENV]: '1' };
  assert.equal(reportFor({ hook_event_name: 'SessionStart' }, perTurn), null);
  assert.equal(reportFor({ hook_event_name: 'SessionEnd' }, perTurn), null);
  assert.equal(reportFor({ hook_event_name: 'UserPromptSubmit' }, perTurn).state, 'working');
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

/* #9048: a reopened grok session (source `load`: --resume, --continue, the /resume picker) is the same conversation
   going on, so it must not report `started` over the agent's own wait. A fresh session (`new`, which grok also sends
   for /new and /clear), a missing source and an unseen value still report `started`, and Claude's `startup` is not a
   value grok sends, so it must not be the key. Driven end to end as well, so a reopened session reaches no board. */
test('#9048: a reopened grok session does not report started; a fresh one still does', async () => {
  const { reportFor } = require('./bin/grok-report-bridge');
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'load' }), null);
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'new' }).state, 'started');
  assert.equal(reportFor({ hook_event_name: 'SessionStart' }).state, 'started', 'an older grok with no source');
  assert.equal(reportFor({ hook_event_name: 'SessionStart', source: 'something-later' }).state, 'started');
  assert.equal(reportFor({ hook_event_name: 'SessionEnd', source: 'load' }).state, 'stopped', 'only SessionStart reads source');
  const reopened = await drive(JSON.stringify({ hook_event_name: 'SessionStart', source: 'load' }));
  assert.equal(reopened.length, 0, 'a reopened session must not reach the board');
  const fresh = await drive(JSON.stringify({ hook_event_name: 'SessionStart', source: 'new' }));
  assert.equal(JSON.parse(fresh[0].body).state, 'started');
});

/* kosmos#9496: UserPromptSubmit and a Stop with reason "end_turn" are a turn's two edges, and the report says so,
   since the board cannot read it from the words. A turn that was interrupted, one that failed, a Stop as the process
   shuts down, and a Stop with a reason nobody has seen are not a finished turn and carry no mark; nor does a per-turn
   agent (Windows, whose supervisor marks the end itself). */
test('#9496: a turn\'s start and its completed end are marked on the report; an interrupted, failed or unknown end is not', async () => {
  const { reportFor, buildBody, PER_TURN_ENV } = require('./bin/grok-report-bridge');
  assert.deepEqual(reportFor({ hook_event_name: 'UserPromptSubmit', prompt: 'go' }, {}), { state: 'working', text: '', turn: 'start' });
  assert.deepEqual(reportFor({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' }, {}), { state: 'idle', text: 'done', turn: 'end' });
  assert.equal(reportFor({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'ok' }).turn, 'end', 'with no environment passed');
  assert.equal(reportFor({ hook_event_name: 'Stop', reason: 'end_turn', last_assistant_message: 'ok' }, {}).turn, 'end', 'the other spelling of the last words');
  // Review 2: an end with nothing said is not taken as an answer (what grok sends when its empty-response retries run out is not measured).
  for (const ev of [{}, { lastAssistantMessage: '' }, { lastAssistantMessage: '  \n' }, { lastAssistantMessage: 7 }]) {
    assert.deepEqual(reportFor({ hook_event_name: 'Stop', reason: 'end_turn', ...ev }, {}), { state: 'idle', text: typeof ev.lastAssistantMessage === 'string' ? ev.lastAssistantMessage : '' }, JSON.stringify(ev));
  }
  const unmarked = [
    { hook_event_name: 'StopCancelled', reason: 'user_interrupt' },
    { hook_event_name: 'StopFailure', error: 'api_error' },
    { hook_event_name: 'Stop', reason: 'shutdown' },
    { hook_event_name: 'Stop', reason: 'something_new', lastAssistantMessage: 'done' },
    { hook_event_name: 'Stop', lastAssistantMessage: 'done' },
    { hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'Turn failed: API error (status 400)' },
    { hook_event_name: 'SessionStart' }, { hook_event_name: 'SessionEnd' },
  ];
  for (const ev of unmarked) { const r = reportFor(ev, {}); assert.ok(r, JSON.stringify(ev)); assert.equal('turn' in r, false, JSON.stringify(ev)); }
  // The failure line is still the block it was, and an interrupted turn still the idle it was.
  assert.equal(reportFor(unmarked[5], {}).state, 'blocked');
  assert.equal(reportFor(unmarked[0], {}).state, 'idle');
  const perTurn = { [PER_TURN_ENV]: '1' };
  assert.deepEqual(reportFor({ hook_event_name: 'UserPromptSubmit' }, perTurn), { state: 'working', text: '' });
  assert.deepEqual(reportFor({ hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'done' }, perTurn), { state: 'idle', text: 'done' });
  // The body: the mark only when it is one of the two, beside auto, and after the failed turn's two fields.
  const body = buildBody('idle', 'done', {}, '', '', 'end');
  assert.equal(body.turn, 'end'); assert.equal(body.auto, true); assert.equal(body.on, '');
  for (const bad of [undefined, null, '', 'stop', true]) assert.equal('turn' in buildBody('idle', 'done', {}, '', '', bad), false, String(bad));
  // And through the real process, as grok runs it.
  assert.equal(JSON.parse((await drive(JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'go' })))[0].body).turn, 'start');
  assert.equal(JSON.parse((await drive(TURN))[0].body).turn, 'end');
  assert.equal('turn' in JSON.parse((await drive(TURN, perTurn))[0].body), false);
  assert.equal('turn' in JSON.parse((await drive(JSON.stringify({ hook_event_name: 'StopCancelled', reason: 'user_interrupt' })))[0].body), false);
});

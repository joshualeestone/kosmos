'use strict';

// Sandbox the store BEFORE requiring anything: store.js resolves its root at module load.
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-turnmarks-9496-'));

/**
 * kosmos#9496, the Gemini and Grok slice, and the Antigravity one after it: their bridges mark a turn's start and end on the report, the record keeps
 * the mark, the history reads it, and so `kosmos msg --status` and `kosmos agent check` can say such an agent took a
 * message in and finished its turn. The whole chain with the real parts: the bridge's own event mapping, the record
 * on disk, the history reader, the status reader and the check. Only the message row is made up.
 *
 *   node --test engine/turnmarks-9496.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const { status, STATUS } = require('./msgstatus');
const ac = require('./answercheck');
const gemini = require('../bin/gemini-report-bridge');
const grok = require('../bin/grok-report-bridge');
const agy = require('../bin/agy-report-bridge');

const pause = () => new Promise((done) => setTimeout(done, 4));   // so each row's time is after the one before
// What the report route does with a bridge's body (server.js POST /api/report): the words, the automatic flag, the mark.
async function hook(who, bridge, event, drop) {
  await pause();
  // The agy bridge takes the event's name apart from its payload (agy's payload does not name its own event).
  const r = bridge === agy ? bridge.reportFor(event.name, event.payload, Date.now()) : bridge.reportFor(event, {});
  assert.ok(r, JSON.stringify(event));
  const body = bridge === grok ? bridge.buildBody(r.state, r.text, {}, r.on, r.owner, r.turn)
    : bridge === agy ? bridge.buildBody(r.state, r.text, {}, r.waiting, r.final, r.until, r.on, r.owner, r.turn)
      : bridge.buildBody(r.state, r.text, {}, r.turn);
  // The bridge as it was before this change (an agy that sends no turn marks). kosmos#11983: the launch mark is the
  // supervisor's, sent whatever agy's version, so it is kept.
  if (drop && body.turn !== 'launch') delete body.turn;
  return selfreport.record(who, { state: body.state, because: body.text, on: body.on, owner: body.owner, auto: body.auto === true, turn: body.turn });
}
const AGY_PRE = Object.freeze({ invocationNum: 0, initialNumSteps: 1, lastUserInput: 'ok', hookEventName: 'PreInvocation' });
const AGY_STOP = Object.freeze({ fullyIdle: true, error: '', terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0, lastUserInput: 'ok', hookEventName: 'Stop' });
const EVENTS = {
  gemini: { bridge: gemini, start: { hook_event_name: 'BeforeAgent', prompt: 'x' }, end: { hook_event_name: 'AfterAgent', prompt: 'x', prompt_response: 'Nothing to add.' }, born: { hook_event_name: 'SessionStart', source: 'startup' } },
  grok: { bridge: grok, start: { hook_event_name: 'UserPromptSubmit', prompt: 'x' }, end: { hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'Nothing to add.' }, born: { hook_event_name: 'SessionStart', source: 'new' } },
  // The measured shapes (agy 1.5.25, card comment 7459923261), cut to the fields the bridge reads and the prompt.
  antigravity: { bridge: agy, start: { name: 'PreInvocation', payload: AGY_PRE }, end: { name: 'Stop', payload: AGY_STOP }, born: { name: agy.LAUNCH_EVENT, payload: {} },
    /* The supervisor's launch report is a start marked 'launch' (kosmos#11983; it was an idle before), which the
       message reader does not count as a mark, so with the bridge as it was there is no mark at all in the record, and
       the reader says it cannot tell rather than "not read yet". */
    bornState: 'started', bornTurn: 'launch', controlStatus: STATUS.UNKNOWN,
    /* And an Antigravity agent whose newest turn end on record was not marked is not read from marks at all (an
       older agy sends none): "cannot tell", exit 4, as before this change, where a Gemini or Grok one is a missing answer. */
    controlCode: 4 },
};
let n = 0;
// The server's read for turnReportsOf (server.js /api/agents/check): was this agent's newest turn end marked.
const marked = (who) => () => ac.marksEndsNow(selfreport.history(who, selfreport.HISTORY_MAX_BYTES));
// One agent, and one check's message typed to it now; `after(h, e)` plays the hooks that follow. Returns what the
// status reader says of that message, and the check's own row and printed lines for the agent.
async function play(runner, after, drop) {
  n += 1;
  const who = runner + '-agent-' + n;
  const e = EVENTS[runner];
  const h = (ev) => hook(who, e.bridge, ev, drop);
  assert.equal((await h(e.born)).recorded, true);
  assert.equal((await h(e.start)).recorded, true);   // an earlier turn, whole
  assert.equal((await h(e.end)).recorded, true);
  await pause();
  const msg = { kind: 'message', id: 'm1', from: 'writer', to: who, text: 'Answer check', at: new Date().toISOString(), state: 'placed' };
  ac.resetForTests();
  const out = ac.start({ asker: 'writer', askerName: 'Writer', send: async () => ({ state: 'placed', id: 'm1' }),
    targets: [{ session: who, name: who, turnReports: ac.turnReportsOf({ runner }, require('./create').isNonClaudeRunner, marked(who)) }] });
  assert.equal(out.ok, true, JSON.stringify(out));
  for (let i = 0; i < 50; i += 1) await null;   // the send settles
  await after(h, e);
  const read = () => status('m1', { rows: [msg], history: (session) => selfreport.history(session), sessionOf: (x) => x });
  const row = ac.view(out.id, 'writer', read, () => true).agents[0];
  return { s: read(), row, said: ac.lines([row], 30) };
}

for (const runner of ['gemini', 'grok', 'antigravity']) {
  test('#9496 a ' + runner + ' agent\'s record keeps the turn marks its bridge sends, and the history reads them', async () => {
    const e = EVENTS[runner];
    const who = runner + '-marks';
    await hook(who, e.bridge, e.born);
    await hook(who, e.bridge, e.start);
    await hook(who, e.bridge, e.end);
    const hist = selfreport.history(who);
    const born = e.bornState || 'started';
    const bornTurn = e.bornTurn || null;
    assert.deepEqual(hist.map((r) => [r.state, r.turn || null]), [[born, bornTurn], ['working', 'start'], ['idle', 'end']]);
    // The control: the same three events from the bridge as it was (no mark) leave no turn in the history.
    const old = runner + '-nomarks';
    await hook(old, e.bridge, e.born, true);
    await hook(old, e.bridge, e.start, true);
    await hook(old, e.bridge, e.end, true);
    assert.deepEqual(selfreport.history(old).map((r) => [r.state, r.turn || null]), [[born, bornTurn], ['working', null], ['idle', null]]);
  });

  test('#9496 a ' + runner + ' agent that takes the message in and finishes its turn reads as read, and the check calls it answered', async () => {
    const { s, row, said } = await play(runner, async (h, e) => { await h(e.start); await h(e.end); });
    assert.equal(s.status, STATUS.READ_NO_ANSWER, JSON.stringify(s));
    assert.equal(row.kind, 'answered', JSON.stringify(row));
    assert.equal(said.code, 0, said.lines.join(' / '));
    assert.match(said.lines.join('\n'), /1 of 1 running agents answered\./);
    // The control: the same hooks from the bridge as it was. Nothing marks a turn, so no turn is seen to start or end.
    const before = await play(runner, async (h, e) => { await h(e.start); await h(e.end); }, true);
    assert.equal(before.s.status, EVENTS[runner].controlStatus || STATUS.NOT_YET, JSON.stringify(before.s));
    assert.notEqual(before.row.kind, 'answered');
    assert.equal(before.said.code, EVENTS[runner].controlCode || 1);
    assert.equal(before.row.unsure, EVENTS[runner].controlCode === 4 ? true : undefined);
  });

  test('#9496 a ' + runner + ' agent that started its turn and has not finished, or never started one, is a missing answer, not a "cannot tell"', async () => {
    const hung = await play(runner, async (h, e) => { await h(e.start); });
    assert.equal(hung.s.status, STATUS.READING, JSON.stringify(hung.s));
    assert.equal(hung.row.unsure, undefined);
    assert.match(hung.row.words, /^started its turn after \d+ s and has not finished it$/);
    assert.equal(hung.said.code, 1);
    const idle = await play(runner, async () => {});
    assert.equal(idle.s.status, STATUS.NOT_YET, JSON.stringify(idle.s));
    assert.equal(idle.row.unsure, undefined);
    assert.match(idle.row.words, /^no answer: it has not started a turn$/);
    assert.equal(idle.said.code, 1);
  });
}

test('#9496 a gemini turn the provider refused (measured: AfterAgent with "[no response text]" and no session file) is not a finished turn', async () => {
  const refused = await play('gemini', async (h, e) => { await h(e.start); await h({ hook_event_name: 'AfterAgent', prompt: 'x', prompt_response: '[no response text]', transcript_path: path.join(process.env.AGENT_WORKFORCE_DATA, 'never-written.jsonl') }); });
  assert.equal(refused.s.status, STATUS.READING, JSON.stringify(refused.s));   // started, and no end was marked
  assert.notEqual(refused.row.kind, 'answered');
  assert.equal(refused.said.code, 1);
});

test('#9496 a grok turn that was interrupted, or that failed, is not a finished turn', async () => {
  const cancelled = await play('grok', async (h, e) => { await h(e.start); await h({ hook_event_name: 'StopCancelled', reason: 'user_interrupt' }); });
  assert.equal(cancelled.s.status, STATUS.READING, JSON.stringify(cancelled.s));   // started, and no end was marked
  assert.equal(cancelled.said.code, 1);
  const failed = await play('grok', async (h, e) => { await h(e.start); await h({ hook_event_name: 'StopFailure', error: 'api_error' }); });
  assert.equal(failed.s.status, STATUS.UNKNOWN, JSON.stringify(failed.s));
  assert.equal(failed.s.waitStanding, true, 'a block Kosmos holds for it: a missing answer, not a "cannot tell"');
  assert.equal(failed.row.unsure, undefined);
  assert.equal(failed.said.code, 1);
});

test('#9496 the mark is kept only on an automatic working (start) or idle (end); a report the agent chose to make never carries one', () => {
  const who = 'marks-guard';
  const kept = (entry) => { assert.equal(selfreport.record(who, entry).recorded, true, JSON.stringify(entry)); const h = selfreport.history(who); return h[h.length - 1].turn || null; };
  const raw = () => { const lines = fs.readFileSync(path.join(require('./store').ROOT, 'selfreports', who + '.jsonl'), 'utf8').trim().split('\n'); return JSON.parse(lines[lines.length - 1]); };
  assert.equal(kept({ state: 'working', auto: true, turn: 'start' }), 'start');
  assert.equal(raw().turn, 'start');
  assert.equal(kept({ state: 'idle', because: 'last words', auto: true, turn: 'end' }), 'end');
  assert.equal(raw().turn, 'end');
  for (const entry of [
    { state: 'working', because: 'reading', turn: 'start' },              // the agent's own
    { state: 'idle', because: 'done', turn: 'end' },                      // the agent's own
    { state: 'working', auto: true, turn: 'end' },                        // the wrong edge for the state
    { state: 'idle', auto: true, turn: 'start' },
    { state: 'idle', auto: true, turn: 'finished' }, { state: 'idle', auto: true, turn: true }, { state: 'idle', auto: true },
    { state: 'stopped', auto: true, turn: 'end' }, { state: 'started', auto: true, turn: 'start' },
  ]) {
    assert.equal(kept(entry), null, JSON.stringify(entry));
    assert.equal('turn' in raw(), false, JSON.stringify(entry));
  }
  // A row on disk that claims a mark without being automatic (written by hand, or by another version) is not read as one.
  fs.appendFileSync(path.join(require('./store').ROOT, 'selfreports', who + '.jsonl'), JSON.stringify({ v: 1, state: 'idle', because: 'x', by: 'agent', turn: 'end', at: new Date().toISOString() }) + '\n');
  const h = selfreport.history(who);
  assert.equal(h[h.length - 1].turn || null, null);
  // The Claude hook's two sentences are still a start and an end, with no mark on the row.
  assert.equal(kept({ state: 'working', because: 'answering a prompt', auto: true }), 'start');
  assert.equal(kept({ state: 'idle', because: 'finished responding', auto: true }), 'end');
});

test('#9496 which cards the check reads turn ends for: Claude, Gemini and Grok anywhere, any Windows agent, and an Antigravity agent while its newest turn end was marked', () => {
  const nonClaude = require('./create').isNonClaudeRunner;
  for (const [card, want] of [[{ runner: 'claude' }, true], [{ runner: 'gemini' }, true], [{ runner: 'grok' }, true], [{ runner: 'codex' }, false],
    [{ runner: 'antigravity' }, false], [{ runner: 'muse' }, false], [{ runner: 'muse', reachedByChannel: true }, true], [{ runner: 'antigravity', reachedByChannel: true }, true], [null, true]]) {
    assert.equal(ac.turnReportsOf(card, nonClaude), want, JSON.stringify(card));
    // Any Windows agent, the gated runner too, whatever the marks read says (review 5).
    if (card && card.reachedByChannel) assert.equal(ac.turnReportsOf(card, nonClaude, () => false), true, JSON.stringify(card));
  }
  const yes = () => true;
  assert.equal(ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, yes), true);
  assert.equal(ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, () => false), false);
  assert.equal(ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, () => 1), false);            // only a plain true
  assert.equal(ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, () => { throw new Error('unreadable'); }), false);
  // A seen mark is Antigravity's question only: it does not make a Codex or Muse agent read as reporting.
  assert.equal(ac.turnReportsOf({ runner: 'codex' }, nonClaude, yes), false);
  assert.equal(ac.turnReportsOf({ runner: 'muse' }, nonClaude, yes), false);
  // The read the server makes (marksEndsNow): the agent's newest automatic idle row is an end mark.
  const rec = (who, rows) => { for (const r of rows) selfreport.record(who, { because: '', auto: true, ...r }); return marked(who); };
  const agyTurns = (who, rows) => ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, rec(who, rows));
  const S = { state: 'working', turn: 'start' }, E = { state: 'idle', turn: 'end' }, s0 = { state: 'working' }, e0 = { state: 'idle' };
  assert.equal(agyTurns('agy-whole', [e0, S, E]), true, 'a launch, then one whole marked turn');
  assert.equal(agyTurns('agy-whole-then-start', [e0, S, E, S]), true, 'and a turn started since: a hang here is a missing answer');
  assert.equal(agyTurns('agy-unseen', [e0, s0, e0]), false, 'an agy that sends no mark');
  assert.equal(agyTurns('agy-no-record', []), false);
  // Review 2: a start alone is not evidence that ends are marked (the two are decided apart in the bridge).
  assert.equal(agyTurns('agy-start-only', [e0, S]), false, 'a first turn started, no end yet');
  assert.equal(agyTurns('agy-starts-no-ends', [e0, S, e0, S, e0]), false, 'starts are marked and ends are not');
  // Review 2: another runner's marks from before a switch of provider do not count. The record is kept by name, and
  // the Antigravity launch report (an unmarked idle) is newer than them.
  const claude = [{ state: 'started' }, { state: 'working', because: 'answering a prompt' }, { state: 'idle', because: 'finished responding' }];
  assert.equal(agyTurns('agy-after-claude', [...claude, e0, s0, e0]), false, 'switched from Claude to an agy that sends none');
  assert.equal(agyTurns('agy-after-claude-marking', [...claude, e0, S, E]), true, 'switched, and its own turn end is marked');
  assert.equal(ac.marksEndsNow(selfreport.history('agy-after-claude', selfreport.HISTORY_MAX_BYTES).slice(0, 3)), true, 'the control: the Claude rows alone do read as marked');
  // A marked turn, then one whose end was not marked (a shape nobody measured): back to "cannot tell".
  assert.equal(agyTurns('agy-then-unmarked', [e0, S, E, s0, e0]), false);
  // The agent's own idle report and a person's clear are not turn ends: they are passed over.
  selfreport.record('agy-own-idle', { state: 'idle', because: '', auto: true });
  selfreport.record('agy-own-idle', { state: 'working', because: '', auto: true, turn: 'start' });
  selfreport.record('agy-own-idle', { state: 'idle', because: '', auto: true, turn: 'end' });
  selfreport.record('agy-own-idle', { state: 'idle', because: 'done for now' });
  selfreport.record('agy-own-idle', { state: 'idle', because: 'cleared', by: 'operator' });
  assert.equal(ac.turnReportsOf({ runner: 'antigravity' }, nonClaude, marked('agy-own-idle')), true);
  for (const bad of [null, undefined, 'x', [null], [{ by: 'auto', state: 'working', turn: 'end' }]]) assert.equal(ac.marksEndsNow(bad), false, JSON.stringify(bad));
});

test('#9496 an Antigravity mark: only the turn\'s first model call starts it, and only a Stop on the model\'s reply ends it', () => {
  const mark = (name, payload) => { const r = agy.reportFor(name, payload, Date.now()); return r ? r.turn : 'unmapped'; };
  assert.equal(mark('PreInvocation', AGY_PRE), 'start');
  assert.equal(mark('Stop', AGY_STOP), 'end');
  // The rest of the same turn's model calls are the heartbeat, not new turns.
  assert.equal(mark('PreInvocation', { ...AGY_PRE, invocationNum: 1 }), undefined);
  assert.equal(mark('PreInvocation', { ...AGY_PRE, invocationNum: '0' }), undefined);
  assert.equal(mark('PreInvocation', { lastUserInput: 'ok' }), undefined);
  // A Stop that is not a reply: an error (also a quota pause), a tool still pending, not fully idle, a reason nobody has seen.
  assert.equal(mark('Stop', { ...AGY_STOP, error: 'API error: INTERNAL' }), undefined);
  assert.equal(mark('Stop', { ...AGY_STOP, error: 'API error: RESOURCE_EXHAUSTED (code 429): Individual quota reached. Resets in 24m54s.' }), undefined);
  assert.equal(mark('Stop', { ...AGY_STOP, continuationActive: true }), undefined);
  // Exactly the measured shape: a field that is missing, or of another type, is no end (a changed agy, not a reply).
  for (const odd of [{ error: undefined }, { error: null }, { error: ' ' }, { error: 0 }, { continuationActive: undefined },
    { continuationActive: 'false' }, { continuationActive: 0 }, { continuationActive: null }, { kosmosFailed: 'boom' },
    { fullyIdle: undefined }, { fullyIdle: 'true' }, { fullyIdle: 1 }, { fullyIdle: null },
    { terminationReason: '' }, { terminationReason: null }, { terminationReason: 'TOOL_CALL' }]) {
    assert.equal(mark('Stop', { ...AGY_STOP, ...odd }), undefined, JSON.stringify(odd));
  }
  // A payload that is no object at all still maps, with no mark and no throw.
  assert.equal(mark('Stop', null), undefined);
  assert.equal(mark('PreInvocation', null), undefined);
  assert.equal(mark('PreInvocation', 'x'), undefined);
  assert.equal(mark('Stop', { ...AGY_STOP, fullyIdle: false }), undefined);
  // And an end is a Stop's only (review 5): the same fields on a PreInvocation mark nothing.
  assert.equal(mark('PreInvocation', { ...AGY_STOP }), undefined);
  // A start is a PreInvocation's only: a Stop that carried the count would still be read as a Stop (review 4).
  assert.equal(mark('Stop', { ...AGY_STOP, invocationNum: 0 }), 'end');
  assert.equal(mark('Stop', { ...AGY_STOP, terminationReason: 'MAX_STEPS' }), undefined);
  assert.equal(mark('Stop', { ...AGY_STOP, terminationReason: undefined }), undefined);
  // The Muse front sends PreInvocation and Stop through this bridge with neither field: no mark, as before.
  assert.equal(mark('PreInvocation', { kosmosWaiting: { n: 1, yours: 1 } }), undefined);
  assert.equal(mark('Stop', { kosmosFinal: { text: 'Done.', startedAt: new Date().toISOString() } }), undefined);
  assert.equal(mark('Stop', {}), undefined);
  // The body carries it, and only the two words.
  assert.equal(agy.buildBody('working', '', {}, undefined, undefined, '', '', '', 'start').turn, 'start');
  assert.equal('turn' in agy.buildBody('working', '', {}, undefined, undefined, '', '', '', 'middle'), false);
  assert.equal('turn' in agy.buildBody('idle', '', {}), false);
});

/* The real bridge, as agy runs it (a child process, its event's name in argv, the payload on stdin), against a board
   in this process: what main() puts on the wire. The tests above build the body by hand, so they cannot see main()
   dropping the mark or using another throttle key (review 1). */
function driveAgy(port, eventName, payload, pane) {
  const { spawn } = require('node:child_process');
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: path.join(require('./store').ROOT, 'bridge-data-9496'), KOSMOS_PORT: String(port), TMUX_PANE: pane };
    delete env.KOSMOS_AGENT_TOKEN;
    const child = spawn(process.execPath, [require.resolve('../bin/agy-report-bridge'), eventName], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('bridge exited ' + code))));
    child.stdin.end(JSON.stringify(payload));
  });
}

test('#9496 what the board receives from the Antigravity bridge itself: the marks, and a throttle no start can switch off', async () => {
  const http = require('node:http');
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.url === '/api/report') seen.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"recorded":true}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const pane = '%9496-wire-' + process.pid;
  const marker = agy.markerFile({ KOSMOS_PORT: String(port), TMUX_PANE: pane });
  fs.rmSync(marker, { force: true });
  try {
    await driveAgy(port, 'PreInvocation', AGY_PRE, pane);                              // the turn's first call
    await driveAgy(port, 'PreInvocation', { ...AGY_PRE, invocationNum: 1 }, pane);     // its second, seconds later: held
    await driveAgy(port, 'PreInvocation', AGY_PRE, pane);                              // an agy whose every call says 0: held too
    await driveAgy(port, 'Stop', AGY_STOP, pane);
    await driveAgy(port, 'PreInvocation', AGY_PRE, pane);                              // the next turn, within the minute: sent
    await driveAgy(port, 'Stop', { ...AGY_STOP, error: 'API error: INTERNAL' }, pane); // a turn that failed: an idle, no end
  } finally {
    server.closeAllConnections(); server.close();
    fs.rmSync(marker, { force: true });
  }
  assert.deepEqual(seen.map((b) => [b.state, b.turn || null]), [['working', 'start'], ['idle', 'end'], ['working', 'start'], ['idle', null]]);
  for (const b of seen) assert.equal(b.auto, true);
});

// One agent's whole story through the chain: a turn that fails, then a good one (the plan's "known and left").
test('#9496 an Antigravity turn that ends with an error reads as not finished, and the next good turn as the end of it', async () => {
  const failed = { name: 'Stop', payload: { ...AGY_STOP, error: 'API error: INTERNAL' } };
  const bad = await play('antigravity', async (h, e) => { await h(e.start); await h(failed); });
  assert.equal(bad.s.status, STATUS.READING, JSON.stringify(bad.s));
  assert.match(bad.row.words, /has not finished it$/);
  assert.equal(bad.said.code, 1);
  const next = await play('antigravity', async (h, e) => { await h(e.start); await h(failed); await h(e.start); await h(e.end); });
  assert.equal(next.row.kind, 'answered', JSON.stringify(next.row));
  assert.equal(next.said.code, 0);
});

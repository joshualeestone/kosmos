'use strict';

// Sandbox the store BEFORE requiring anything: store.js resolves its root at module load.
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-turnmarks-9496-'));

/**
 * kosmos#9496, the Gemini and Grok slice: their bridges mark a turn's start and end on the report, the record keeps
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
  if (drop) delete body.turn;   // the bridge as it was before this change
  return selfreport.record(who, { state: body.state, because: body.text, on: body.on, owner: body.owner, auto: body.auto === true, turn: body.turn });
}
const AGY_PRE = Object.freeze({ invocationNum: 0, initialNumSteps: 1, lastUserInput: 'ok', hookEventName: 'PreInvocation' });
const AGY_STOP = Object.freeze({ fullyIdle: true, error: '', terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0, lastUserInput: 'ok', hookEventName: 'Stop' });
const EVENTS = {
  gemini: { bridge: gemini, start: { hook_event_name: 'BeforeAgent', prompt: 'x' }, end: { hook_event_name: 'AfterAgent', prompt: 'x', prompt_response: 'Nothing to add.' }, born: { hook_event_name: 'SessionStart', source: 'startup' } },
  grok: { bridge: grok, start: { hook_event_name: 'UserPromptSubmit', prompt: 'x' }, end: { hook_event_name: 'Stop', reason: 'end_turn', lastAssistantMessage: 'Nothing to add.' }, born: { hook_event_name: 'SessionStart', source: 'new' } },
  // The measured shapes (agy 1.5.25, card comment 7459923261), cut to the fields the bridge reads and the prompt.
  antigravity: { bridge: agy, start: { name: 'PreInvocation', payload: AGY_PRE }, end: { name: 'Stop', payload: AGY_STOP }, born: { name: agy.LAUNCH_EVENT, payload: {} },
    /* The supervisor's launch report is an idle, not a session's start, so with the bridge as it was there is no mark
       at all in the record, and the reader says it cannot tell rather than "not read yet". */
    bornState: 'idle', controlStatus: STATUS.UNKNOWN },
};
let n = 0;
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
    targets: [{ session: who, name: who, turnReports: ac.turnReportsOf({ runner }, require('./create').isNonClaudeRunner) }] });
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
    assert.deepEqual(hist.map((r) => [r.state, r.turn || null]), [[born, null], ['working', 'start'], ['idle', 'end']]);
    // The control: the same three events from the bridge as it was (no mark) leave no turn in the history.
    const old = runner + '-nomarks';
    await hook(old, e.bridge, e.born, true);
    await hook(old, e.bridge, e.start, true);
    await hook(old, e.bridge, e.end, true);
    assert.deepEqual(selfreport.history(old).map((r) => [r.state, r.turn || null]), [[born, null], ['working', null], ['idle', null]]);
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
    assert.equal(before.said.code, 1);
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

test('#9496 which cards the check reads turn ends for: Claude, Gemini, Grok and Antigravity anywhere, and any Windows agent', () => {
  const nonClaude = require('./create').isNonClaudeRunner;
  for (const [card, want] of [[{ runner: 'claude' }, true], [{ runner: 'gemini' }, true], [{ runner: 'grok' }, true], [{ runner: 'codex' }, false],
    [{ runner: 'antigravity' }, true], [{ runner: 'muse' }, false], [{ runner: 'muse', reachedByChannel: true }, true], [null, true]]) {
    assert.equal(ac.turnReportsOf(card, nonClaude), want, JSON.stringify(card));
  }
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
  assert.equal(mark('Stop', { ...AGY_STOP, fullyIdle: false }), undefined);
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

test('#9496 an Antigravity turn\'s start is never held back as a repeat working, and its heartbeat still is', () => {
  const env = { TMUX_PANE: '%9496-' + process.pid + '-' + Date.now(), KOSMOS_PORT: '1' };
  const t0 = Date.now();
  const start = agy.reportFor('PreInvocation', AGY_PRE, t0);
  const beat = agy.reportFor('PreInvocation', { ...AGY_PRE, invocationNum: 1 }, t0);
  assert.equal(agy.shouldSend('working', t0, env, agy.sendKeyFor(start, t0)), true);
  assert.equal(agy.shouldSend('working', t0 + 1000, env, agy.sendKeyFor(beat, t0 + 1000)), true);   // a new key once
  assert.equal(agy.shouldSend('working', t0 + 2000, env, agy.sendKeyFor(beat, t0 + 2000)), false);  // CONTROL: a repeat is held
  // The next turn's start, within the minute and with no Stop between: still sent.
  assert.equal(agy.shouldSend('working', t0 + 3000, env, agy.sendKeyFor(start, t0 + 3000)), true);
});

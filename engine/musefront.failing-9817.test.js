'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9817: a Muse agent whose turns keep failing stops reading Idle. The front passes a failed turn's reason with
   its idle report, reports "failing" from the second failed turn in a row, and reports idle again only after a turn
   that completed; the bridge turns "failing" into an automatic provider block that such an idle clears.

     node --test engine/musefront.failing-9817.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-musefailing-9817-'));   // before selfreport loads

const test = require('node:test');
const assert = require('node:assert/strict');
const front = require('./musefront');
const bridge = require('../bin/agy-report-bridge.js');
const selfreport = require('./selfreport');

const SEALED = 'Meta would not continue this conversation: its saved reasoning belongs to a different Muse sign-in, so Muse Code stopped. Meta said: API error 400: reasoning encrypted_content was not issued to this caller';
const OK = (text) => ({ ok: true, text, because: null });
const BAD = (because) => ({ ok: false, text: '', because });
const STOPPED = BAD('Stopped before Muse Code finished');

function harness(answers) {
  const reports = [];
  let n = 0;
  const runTurn = () => { const a = answers[n]; n += 1; return Promise.resolve(a); };
  const f = front.createFront({ workspace: '/w', sessionId: '11111111-2222-4333-8444-555555555555', runTurn,
    report: (state, waiting, final, failed) => reports.push(failed === undefined || failed === null ? [state] : [state, failed]), write: () => {}, log: () => {} });
  return { f, reports };
}
async function say(h, ...lines) { for (const l of lines) { h.f.feed(l + '\r'); await h.f.drained(); } }

test('kosmos#9817: one failed turn is idle with its reason; the second in a row reports failing; a completed turn is plain idle again', async () => {
  const h = harness([BAD(SEALED), BAD(SEALED), BAD(SEALED), OK('DONE'), BAD('Kosmos could not run Muse Code just now')]);
  await say(h, 'one', 'two', 'three', 'four', 'five');
  assert.deepEqual(h.reports, [
    ['working'], ['idle', SEALED],
    ['working'], ['failing', SEALED],
    ['working'], ['failing', SEALED],
    ['working'], ['idle'],
    ['working'], ['idle', 'Kosmos could not run Muse Code just now'],   // the count began again at the completed turn
  ]);
});

test('kosmos#9817 CONTROL: turns that complete never report failing or a reason', async () => {
  const h = harness([OK('a'), OK('b'), OK('c')]);
  await say(h, 'one', 'two', 'three');
  assert.deepEqual(h.reports, [['working'], ['idle'], ['working'], ['idle'], ['working'], ['idle']]);
});

test('kosmos#9817: a turn the person stopped is neither a failure nor a recovery', async () => {
  // Stopped between two failures: the two failures are still in a row.
  let h = harness([BAD(SEALED), STOPPED, BAD(SEALED)]);
  await say(h, 'one', 'two', 'three');
  assert.deepEqual(h.reports, [['working'], ['idle', SEALED], ['working'], ['idle'], ['working'], ['failing', SEALED]]);
  // Stopped while its turns are failing: no idle is sent over the block.
  h = harness([BAD(SEALED), BAD(SEALED), STOPPED]);
  await say(h, 'one', 'two', 'three');
  assert.deepEqual(h.reports, [['working'], ['idle', SEALED], ['working'], ['failing', SEALED], ['working']]);
  // CONTROL: stops alone never report failing.
  h = harness([STOPPED, STOPPED, STOPPED]);
  await say(h, 'one', 'two', 'three');
  assert.deepEqual(h.reports, [['working'], ['idle'], ['working'], ['idle'], ['working'], ['idle']]);
});

test('kosmos#9817: the reporter runs the bridge with the failing event and the reason in its payload', () => {
  const spawned = [];
  const spawn = (bin, args) => { const c = { stdin: { on() {}, end(t) { spawned.push([args[1], JSON.parse(t)]); } }, on() {}, unref() {} }; return c; };
  const report = front.makeReporter({ spawn, node: '/n/node', env: { KOSMOS_MUSE_BRIDGE: '/sup/bridge.js' } });
  report('failing', null, null, SEALED);
  report('idle', null, null, SEALED);
  report('idle');
  assert.deepEqual(spawned, [
    [bridge.TURNS_FAILING_EVENT, { kosmosFailed: SEALED }],
    ['Stop', { kosmosFailed: SEALED }],
    ['Stop', {}],
  ]);
});

test('kosmos#9817: the bridge reports failing turns as an automatic provider block with the reason, and a failed turn\'s reason on its idle', () => {
  assert.deepEqual(bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: SEALED }),
    { state: 'blocked', on: 'provider api (turns_failing)', owner: 'provider', text: 'Its last turns failed, so it is not answering: ' + SEALED });
  assert.deepEqual(bridge.reportFor(bridge.TURNS_FAILING_EVENT, {}),
    { state: 'blocked', on: 'provider api (turns_failing)', owner: 'provider', text: 'Its last turns failed, so it is not answering' });
  assert.deepEqual(bridge.reportFor('Stop', { kosmosFailed: SEALED }), { state: 'idle', text: 'Its last turn failed: ' + SEALED });
  // The reason is one bounded line, and only a string.
  assert.equal(bridge.reportFor('Stop', { kosmosFailed: 'a\n  b' }).text, 'Its last turn failed: a b');
  assert.equal(bridge.reportFor('Stop', { kosmosFailed: 'x'.repeat(5000) }).text.length, 'Its last turn failed: '.length + 600);
  assert.deepEqual(bridge.reportFor('Stop', { kosmosFailed: { no: 1 } }), { state: 'idle', text: '' });
  // CONTROL: agy's own Stop is unchanged, and an agy error still wins.
  assert.deepEqual(bridge.reportFor('Stop', {}), { state: 'idle', text: '' });
  assert.equal(bridge.reportFor('Stop', { error: 'boom', kosmosFailed: 'x' }).text, 'The turn ended with an error: boom');
  // The body carries on and owner, and is automatic.
  const m = bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: 'x' });
  const body = bridge.buildBody(m.state, m.text, { TMUX_PANE: '%7' }, m.waiting, m.final, m.until, m.on, m.owner);
  assert.equal(body.on, 'provider api (turns_failing)');
  assert.equal(body.owner, 'provider');
  assert.equal(body.auto, true);
  assert.equal(bridge.buildBody('idle', '', {}).on, '', 'CONTROL: no on for anything else');
});

test('kosmos#9817: the board keeps the block through the next turn\'s working report, and the idle of a completed turn clears it', () => {
  const who = 'muse-failing-9817';
  const m = bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: SEALED });
  assert.equal(selfreport.record(who, { state: 'idle', because: '', auto: true }).recorded, true);
  assert.equal(selfreport.record(who, { state: m.state, because: m.text, on: m.on, owner: m.owner, auto: true }).recorded, true);
  let now = selfreport.read(who);
  assert.equal(now.state, 'blocked');
  assert.match(now.because, /encrypted_content was not issued to this caller/);
  // The next message starts a turn: working does not clear it.
  selfreport.record(who, { state: 'working', because: '', auto: true });
  assert.equal(selfreport.read(who).state, 'blocked', 'a turn starting is no proof the agent answers');
  // That turn completes: the front's idle clears it.
  assert.equal(selfreport.record(who, { state: 'idle', because: '', auto: true }).recorded, true);
  assert.equal(selfreport.read(who).state, 'idle');
  // CONTROL: a provider block of a kind that needs someone to act is not cleared by an idle.
  const other = 'muse-failing-9817-control';
  selfreport.record(other, { state: 'idle', because: '', auto: true });
  selfreport.record(other, { state: 'blocked', because: 'x', on: 'provider api (invalid_request)', owner: 'provider', auto: true });
  selfreport.record(other, { state: 'idle', because: '', auto: true });
  assert.equal(selfreport.read(other).state, 'blocked');
});

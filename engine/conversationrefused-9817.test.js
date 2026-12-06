'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9817: a Muse agent's card that is blocked because Meta will not continue its conversation says so as a field
   (conversationRefused), which its page keys "Start a new conversation" on. The card is the real one: the report through
   selfreport.record, exactly as the Muse front's bridge sends it, and the card through the real snapshot.

     node --test engine/conversationrefused-9817.test.js */
const os = require('node:os');
const path = require('node:path');
const SANDBOX = path.join(os.tmpdir(), 'kosmos-convrefused-9817-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fleet = require('../test-support/fleet');
const selfreport = require('./selfreport');
const bridge = require('../bin/agy-report-bridge.js');

test.beforeEach(() => { try { fs.rmSync(selfreport.DIR, { recursive: true, force: true }); } catch { /* fresh */ } });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const SAID = 'Meta would not continue this conversation: its saved reasoning belongs to a different Muse sign-in, so Muse Code stopped. Meta said: API error 400: reasoning encrypted_content was not issued to this caller';
const agent = () => fleet.agent('mira', { state: null, runner: 'muse', command: 'node', screen: 'Kosmos is running Muse Code for this agent.\n> \n' });
function cardWith(report) {
  const b0 = fleet.install([agent()]);
  const name = b0.agents.find((c) => c.sessionName === 'mira').name;
  b0.restore();
  if (report) assert.equal(selfreport.record(name, report).recorded, true);
  const b = fleet.install([agent()]);
  try { return { ...b.card('mira') }; } finally { b.restore(); }
}
const asRecorded = (m, extra = {}) => ({ state: m.state, because: m.text, on: m.on, owner: m.owner, auto: true, ...extra });

test('kosmos#9817: the card of a refused conversation is blocked, says Meta\'s reason, and carries the field', () => {
  const c = cardWith(asRecorded(bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: SAID, kosmosFailedKind: 'sealed' })));
  assert.equal(c.state, 'blocked');
  assert.equal(c.conversationRefused, true);
  assert.match(c.because, /encrypted_content was not issued to this caller/, 'the card does not say Meta\'s reason');
});

test('kosmos#9817 CONTROLS: turns failing another way, an agent\'s own words, and no report do not carry the field', () => {
  const failing = cardWith(asRecorded(bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: 'Kosmos could not run Muse Code just now' })));
  assert.equal(failing.state, 'blocked', 'CONTROL: failing turns block the card too');
  assert.equal(failing.conversationRefused, false);
  assert.match(failing.because, /could not run Muse Code just now/);
  const own = cardWith({ state: 'blocked', because: 'x', on: 'provider api (conversation_refused)', owner: 'provider' });   // not automatic
  assert.equal(own.state, 'blocked');
  assert.equal(own.conversationRefused, false, 'an agent\'s own report offered the button');
  assert.equal(cardWith(null).conversationRefused, false);
});

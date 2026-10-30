'use strict';

/**
 * kosmos#7633: the stall push skips an agent only when the own-bounds sweep TOLD the person, within a day, that its idle
 * nudge gave up (server.js ownBoundTold). A give-up whose push did not go out, another helper's give-up, or one told
 * more than a day ago leaves the stall push to go.
 *
 *   node --test server.stallob-7633.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-7633ob-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
fs.writeFileSync(path.join(SANDBOX, 'panes.txt'), '');

const server = require('./server');
const store = require('./engine/store');
const ds = require('./engine/deliverystreak');
const fleet = require('./test-support/fleet');

test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('kosmos#7633: only an idle-nudge give-up the person was told about within a day, and still standing, holds the stall push', () => {
  const ownbounds = require('./engine/ownbounds');
  const told = server._ownBoundToldForTest;
  const pushed = server._ownboundsPushedForTest;
  const pushKey = server._ownboundsPushKeyForTest;
  const card = { ...fleet.install([fleet.agent('s-ob', { state: 'idle' })]).card('s-ob'), state: 'idle' };
  const s = card.sessionName;
  const now = Date.now();
  pushed.clear();
  ownbounds.forget(s);
  ownbounds.note(s, 'nudge', 'gave up after 3 nudges', now - 5 * 60000);   // stood past its grace
  assert.equal(ownbounds.peek(s, 'idle', now).raised, true, 'CONTROL: the real record says the nudge gave up');
  assert.equal(told(card, now), null, 'a give-up whose push never went out held the stall push');
  pushed.set(pushKey(s, 'nudge'), { at: now - 60000 });
  assert.deepEqual(told(card, now), { raised: true }, 'CONTROL: a nudge give-up told a minute ago, still standing, holds it');
  assert.equal(pushKey(s.toUpperCase(), 'nudge'), pushKey(s, 'nudge'), 'the write and the read do not share one key for a capitalised name');
  pushed.set(pushKey(s, 'quota'), { at: now - 30000 });
  assert.deepEqual(told(card, now), { raised: true }, 'a later quota push overwrote the nudge record');
  pushed.delete(pushKey(s, 'nudge'));
  assert.equal(told(card, now), null, 'a quota give-up (not the same problem) held the stall push');
  pushed.clear();
  pushed.set(pushKey(s, 'quota'), { at: now - 30000 });   // ONLY a quota push, with the nudge still raised
  assert.equal(told(card, now), null, 'a quota push alone counted as the nudge being told');
  pushed.set(pushKey(s, 'nudge'), { at: now - ds.PUSH_GAP_MS - 1000 });
  assert.equal(told(card, now), null, 'a nudge told more than a day ago held the daily stall reminder');
  pushed.set(pushKey(s, 'nudge'), { at: now + 60 * 60000 });
  assert.equal(told(card, now), null, 'a record from the future held it');
  pushed.set(pushKey(s, 'nudge'), { at: now - 60000 });
  ownbounds.recovered(s, 'nudge');
  assert.equal(ownbounds.peek(s, 'idle', now).raised, false, 'CONTROL: the nudge recovered');
  assert.equal(told(card, now), null, 'a nudge that recovered held a new stall push for the rest of the day');
  pushed.clear();
  ownbounds.forget(s);
});

test('kosmos#7633: the own-bounds push is counted only when it went out, and taken back when it did not arrive', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const pk = ownboundsPushKey\(key, it\.cls\);/, 'the push is not keyed as the stall push reads it');
  assert.match(src, /ownboundsPushed\.set\(pk, \{ at \}\);[\s\S]{0,400}const sent = phonenotify\.happened\(\{ kind: 'needs_you', id: 'ownbounds:'/, 'not set before the send');
  assert.match(src, /onResult: \(ok\) => \{ if \(ok === false\) drop\(\); \} \}\);\n\s+if \(sent !== true\) drop\(\);/, 'a push that did not go out stays counted');
  assert.match(src, /ownBound: \(c\) => ownBoundTold\(c\) \}\);/, 'the stall push does not ask ownBoundTold');
});

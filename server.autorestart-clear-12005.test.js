'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#12005 item 2: a /clear or /compact that reaches the agent ends its Auto-save restart wait (#11999), so the
 * handoff it was asked for before cannot trigger a restart. A clear removes the wait, so the new conversation is told
 * nothing (#11999 review 13); a compact marks it ended, so the restart pass drops it, names the compaction, and tells the
 * agent. Unit arms on the helper (server.js autorestartEndWait), the restart pass that follows each (engine/autorestart.js
 * passOnce), then the real route (POST /api/agent/<name>/(compact|clear)) on a real board card (test-support/fleet), with
 * tmux as the chat runner seam, so nothing is typed anywhere.
 *
 *   node --test server.autorestart-clear-12005.test.js
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-autorestart-clear-12005-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.HOME = mk('home');
process.env.USERPROFILE = process.env.HOME;
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = mk('systemd');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./engine/chat');
const autorestart = require('./engine/autorestart');
const fleet = require('./test-support/fleet');
const app = require('./server');
const { start, server, _autorestartEndWaitForTest: endWait, _autorestartPendingForTest: livePending } = app;

/* Real board cards (test-support/fleet), not hand-built ones (fixture-discipline.test.js). */
const CARDS = (() => {
  const b = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('bea', { state: 'idle' })]);
  try { return { ada: { ...b.card('ada') }, bea: { ...b.card('bea') } }; } finally { b.restore(); }
})();
const ADA = CARDS.ada.sessionName;
const BEA = CARDS.bea.sessionName;
const NO_SESSION = (() => { const c = { ...CARDS.ada }; delete c.sessionName; return c; })();
const ASK = { before: { exists: true, mtimeMs: 1000 }, path: '/nowhere/handoff.md', at: 1, fill: 90 };
const pendingWith = (...sessions) => { const m = new Map(); for (const s of sessions) autorestart.noteAsked(m, s, ASK); return m; };
const PLACED = { state: chat.DELIVERY.PLACED };
const UNCONFIRMED = { state: chat.DELIVERY.UNCONFIRMED };

/* One restart pass over a fresh-handoff, idle, still-full agent, as engine/autorestart.test.js drives it. */
const passDeps = (pending) => {
  const restarts = [];
  const card = { ...CARDS.ada, runner: 'claude', state: 'idle', isNamedOurs: true, context: { percent: 92 } };
  let t = 0;
  return {
    restarts,
    o: {
      now: () => (t += 60 * 1000), pending, roster: [card], threshold: 85, snap: () => ({ exists: true, mtimeMs: 2000 }),
      running: () => [], isIdle: (c) => c.state === 'idle', allowedNow: () => ({ ok: true }), heldByMove: () => false,
      fresh: async () => [card], restart: async (s) => { restarts.push(s); return { outcome: 'restarted' }; }, boxEmpty: () => true,
      startOf: async () => 1, RESTARTED: 'restarted', PARTIAL: 'partial',
    },
  };
};

test('#12005 a delivered clear removes the agent\'s wait, and only that agent\'s', () => {
  const pending = pendingWith(ADA, BEA);
  assert.equal(endWait(CARDS.ada, PLACED, 'clear', pending), true);
  assert.equal(pending.has(ADA), false);
  assert.equal(pending.has(BEA), true, 'another agent\'s wait is untouched');
});

test('#12005 after a clear the restart pass neither restarts nor tells the agent anything (#11999 review 13)', async () => {
  /* CONTROL: without the clear, two steady passes restart it, so the passes below could see a restart. */
  const control = passDeps(pendingWith(ADA));
  await autorestart.passOnce(control.o);
  await autorestart.passOnce(control.o);
  assert.deepEqual(control.restarts, [ADA], 'CONTROL: the same agent with no clear is restarted');
  const pending = pendingWith(ADA);
  const { o, restarts } = passDeps(pending);
  await autorestart.passOnce(o);   // one steady pass before the clear
  endWait(CARDS.ada, PLACED, 'clear', pending);
  const two = await autorestart.passOnce(o);
  const three = await autorestart.passOnce(o);
  assert.deepEqual(restarts, []);
  assert.deepEqual([...two.acts, ...three.acts], [], 'nothing about this agent: no drop, so no tell');
});

test('#12005 a delivered compact marks the wait ended by a compact, and only that agent\'s', () => {
  const pending = pendingWith(ADA, BEA);
  assert.equal(pending.get(ADA).ended, undefined, 'CONTROL: a fresh ask is not ended');
  assert.equal(endWait(CARDS.ada, PLACED, 'compact', pending), true);
  assert.equal(pending.get(ADA).ended, true);
  assert.equal(pending.get(ADA).endedBy, 'compact');
  assert.notEqual(pending.get(BEA).ended, true, 'another agent\'s wait is untouched');
});

test('#12005 after a compact the restart pass drops the wait, names the /compact, and tells the agent', async () => {
  const pending = pendingWith(ADA);
  const { o, restarts } = passDeps(pending);
  await autorestart.passOnce(o);   // the start read, so the session is known to be the one asked
  endWait(CARDS.ada, PLACED, 'compact', pending);
  const out = await autorestart.passOnce(o);
  assert.deepEqual(restarts, []);
  assert.equal(out.acts.length, 1, JSON.stringify(out.acts));
  assert.equal(out.acts[0].act, 'dropped');
  assert.equal(out.acts[0].why, 'it was sent /compact since the ask');
  assert.equal(out.acts[0].endedBy, 'compact', 'the server picks the agent\'s line by it');
  assert.equal(out.acts[0].tellAgent, true, 'its summary may still carry the request, so it is told not to wait');
  assert.equal(pending.has(ADA), false);
});

/* chat.js says UNCONFIRMED for an Enter never pressed (unsubmitted) and for "we cannot tell whether it arrived" (not unsubmitted). */
const UNSUBMITTED = { state: chat.DELIVERY.UNCONFIRMED, unsubmitted: true, confirm: 'not-pressed' };
test('#12005 CONTROL: an UNCONFIRMED clear may never have run, so the wait stays (a clear that did run waits on its null reading)', () => {
  for (const delivery of [UNCONFIRMED, UNSUBMITTED]) {
    const pending = pendingWith(ADA);
    assert.equal(endWait(CARDS.ada, delivery, 'clear', pending), false, JSON.stringify(delivery));
    assert.equal(pending.has(ADA), true);
  }
});

test('#12005 an UNCONFIRMED compact not known unsubmitted ends the wait: it may have run and its old reading would restart it', () => {
  const pending = pendingWith(ADA);
  assert.equal(endWait(CARDS.ada, UNCONFIRMED, 'compact', pending), true);
  assert.equal(pending.get(ADA).ended, true);
});

test('#12005 CONTROL: a compact known unsubmitted (Enter never pressed) leaves the wait as it was', () => {
  const pending = pendingWith(ADA);
  assert.equal(endWait(CARDS.ada, UNSUBMITTED, 'compact', pending), false);
  assert.notEqual(pending.get(ADA).ended, true);
});

test('#12005 a PLACED verdict marked queued ends the wait too', () => {
  const pending = pendingWith(ADA);
  assert.equal(endWait(CARDS.ada, { state: chat.DELIVERY.PLACED, queued: true }, 'compact', pending), true);
  assert.equal(pending.get(ADA).ended, true);
});

test('#12005 a later ask after either command starts a new wait (autorestart.noteAsked replaces an ended one)', () => {
  for (const cmd of ['clear', 'compact']) {
    const pending = pendingWith(ADA);
    endWait(CARDS.ada, PLACED, cmd, pending);
    assert.equal(autorestart.noteAsked(pending, ADA, ASK), true, cmd + ': a new climb starts over');
    assert.notEqual(pending.get(ADA).ended, true, cmd);
  }
});

const NOT = [
  ['COULD_NOT (nothing reached the agent)', CARDS.ada, { state: chat.DELIVERY.COULD_NOT, because: 'busy' }],
  ['no delivery verdict', CARDS.ada, null],
  ['a card with no sessionName (the outage card may lack it)', NO_SESSION, PLACED],
  ['no card', null, PLACED],
  ['another agent', CARDS.bea, PLACED],
];
for (const cmd of ['clear', 'compact']) {
  for (const [why, card, delivery] of NOT) {
    test(`#12005 CONTROL: ${cmd}, ${why}: the wait stays as it was`, () => {
      const pending = pendingWith(ADA);
      if (card === CARDS.bea) autorestart.noteAsked(pending, BEA, ASK);   // bea has a wait too, so ending bea's cannot touch ada's
      endWait(card, delivery, cmd, pending);
      assert.equal(pending.has(ADA), true);
      assert.notEqual(pending.get(ADA).ended, true);
      if (card !== CARDS.bea) assert.equal(endWait(card, delivery, cmd, pending), false);
    });
  }
}

test('#12005 CONTROL: a command other than clear or compact leaves the wait as it was', () => {
  const pending = pendingWith(ADA);
  assert.equal(endWait(CARDS.ada, PLACED, 'handoff', pending), false);
  assert.equal(pending.has(ADA), true);
  assert.notEqual(pending.get(ADA).ended, true);
});

test('#12005 CONTROL: no wait for the agent is a no-op (nothing added)', () => {
  for (const cmd of ['clear', 'compact']) {
    const pending = new Map();
    assert.equal(endWait(CARDS.ada, PLACED, cmd, pending), false);
    assert.equal(pending.size, 0);
  }
});

/* The real route, on a real card. */
let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } chat.setDryRun(true); chat.setRunner(null); });

const post = async (name, cmd) => {
  const res = await fetch(`${base}/api/agent/${encodeURIComponent(name)}/${cmd}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return { status: res.status, json: await res.json().catch(() => null) };
};
/* probe's third field: 0 = typeable, 1 = scrolled back into copy mode (deliver refuses, COULD_NOT). */
const runner = (typeable) => (args) => {
  if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: `2.1.212\t\t${typeable ? 0 : 1}\n`, err: '' };
  return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
};
const ended = { clear: (s) => !livePending.has(s), compact: (s) => livePending.has(s) && livePending.get(s).ended === true };

for (const cmd of ['compact', 'clear']) {
  test(`#12005 the ${cmd} route ends the agent's restart wait once the command is placed, and a refused one does not`, async () => {
    const board = fleet.install([fleet.agent('mara', { state: 'idle' })]);
    try {
      const session = board.card('mara').sessionName;
      assert.ok(session, 'CONTROL: the board card carries the sessionName the wait is keyed on');
      chat.setRunner(runner(true));   // a runner first: chat refuses to leave dry-run without one
      chat.setDryRun(false);

      /* Refused (scrolled-back pane): the wait stays. */
      livePending.clear();
      autorestart.noteAsked(livePending, session, ASK);
      chat.setRunner(runner(false));
      const no = await post('mara', cmd);
      assert.equal(no.status, 409, JSON.stringify(no.json));
      assert.equal(no.json.delivery.state, chat.DELIVERY.COULD_NOT);
      assert.equal(livePending.has(session), true, 'a command that never reached the agent removed its wait');
      assert.notEqual(livePending.get(session).ended, true, 'a command that never reached the agent ended its wait');

      /* Placed: the wait is ended. */
      chat.setRunner(runner(true));
      const ok = await post('mara', cmd);
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      assert.equal(ok.json.delivery.state, chat.DELIVERY.PLACED, JSON.stringify(ok.json));
      assert.equal(ended[cmd](session), true, `a placed /${cmd} left the restart wait open`);
    } finally {
      livePending.clear();
      chat.setDryRun(true);
      chat.setRunner(null);
      board.restore();
    }
  });
}

'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11999: Auto-save restarts an agent once the handoff it asked for is written (server.js autorestartTick, rules in
 * engine/autorestart.js), and the auto-handoff minute records each ask (autohandoffTick). Real board cards from real
 * screens (test-support/fleet), read by the real idle test (assigner.idleCard) and the real running reader
 * (restartrunning.runningLines, kosmos#11913); the restart, the pickup and the notes are seams, so nothing is restarted.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-autorestart-11999-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./engine/chat');
const removal = require('./engine/remove');

const RULE = '\u2500'.repeat(80);
const idleScreen = (footer) => `Worked for 1m 02s\n\n${RULE}\n\u276f\u00a0\n${RULE}\n  ada \u00b7 Opus 5.5 \u00b7 ctx 92%\n${footer}\n`;
const fleet = require('./test-support/fleet');
const BASE = (() => {
  const b = fleet.install([
    fleet.agent('quiet', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on (shift+tab to cycle)') }),
    fleet.agent('shell', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell \u00b7 \u2193 to manage') }),
    fleet.agent('busy', { state: 'working' }),
  ]);
  try { return { quiet: { ...b.card('quiet') }, shell: { ...b.card('shell') }, busy: { ...b.card('busy') } }; } finally { b.restore(); }
})();
const card = (name, percent = 92) => ({ ...BASE[name], context: { percent } });
const S = { quiet: BASE.quiet.sessionName, shell: BASE.shell.sessionName, busy: BASE.busy.sessionName };
const { _autorestartTickForTest: tick, _autohandoffTickForTest: ahTick } = require('./server');
const ON = () => ({ autohandoff: { enabled: true, threshold: 85 } });
const OLD = { exists: true, mtimeMs: 1000 };
const NEW = { exists: true, mtimeMs: 2000 };

function harness(over = {}) {
  const seen = { restarts: [], pickups: [], told: [], remembered: [], lines: [] };
  const pending = new Map();
  const roster = over.roster || [card('quiet')];
  const o = {
    on: () => true,
    pending,
    settings: ON,
    read: async () => roster,
    fresh: async () => roster,
    snap: over.snap || (() => NEW),
    allowedNow: () => ({ ok: true }),
    heldByMove: () => false,
    boxEmpty: () => true,
    startOf: async () => 1,
    say: () => {},
    gaveUp: () => {},
    restart: async (s) => { seen.restarts.push(s); o.pickupDeps.remember(s, { start: 1, at: 2 }); return { outcome: removal.OUTCOME.RESTARTED }; },
    pickupDeps: {
      remember: (s, w) => seen.remembered.push([s, w]),
      pickup: async (s, p, how) => { seen.pickups.push([s, p, how]); return { ok: over.picked !== false }; },
    },
    tell: (s, fill, picked) => { seen.told.push([s, fill, picked]); },
    write: (line) => seen.lines.push(line),
    ...over.o,
  };
  return { o, seen, pending };
}
const ask = (pending, session) => pending.set(session, { before: OLD, path: '/h/' + session + '.md', at: 1, fill: 90, steady: 0, lastMtime: null, tries: 0 });
const settle = () => new Promise((r) => setImmediate(r));

test('a real idle card with nothing running and its handoff written is restarted on the second minute, then picked up and told', async () => {
  assert.deepEqual(require('./engine/restartrunning').runningLines(card('quiet')), [], 'fixture: nothing running');
  const h = harness();
  ask(h.pending, S.quiet);
  await tick(h.o);
  assert.deepEqual(h.seen.restarts, [], 'restarted on the first minute');
  await tick(h.o);
  assert.deepEqual(h.seen.restarts, [S.quiet]);
  await settle(); await settle();
  assert.deepEqual(h.seen.pickups, [[S.quiet, '/h/' + S.quiet + '.md', { automatic: true }]]);
  assert.deepEqual(h.seen.told, [[S.quiet, 92, true]]);
  assert.ok(h.seen.lines.some((l) => /^autorestart: .* restarted with its handoff at 92%\n$/.test(l)), h.seen.lines.join(''));
});

test('a pickup that did not land is told as that', async () => {
  const h = harness({ picked: false });
  ask(h.pending, S.quiet);
  await tick(h.o); await tick(h.o);
  await settle(); await settle();
  assert.deepEqual(h.seen.told, [[S.quiet, 92, false]]);
});

test('CONTROLS on real cards: a background command, a working agent, an unwritten handoff are never restarted', async () => {
  assert.deepEqual(require('./engine/restartrunning').runningLines(card('shell')), ['1 background command'], 'fixture: the footer shell reads');
  for (const [why, over, session] of [
    ['background command', { roster: [card('shell')] }, S.shell],
    ['working', { roster: [card('busy')] }, S.busy],
    ['handoff not written', { snap: () => OLD }, S.quiet],
  ]) {
    const h = harness(over);
    ask(h.pending, session);
    for (let i = 0; i < 4; i++) await tick(h.o);
    assert.deepEqual(h.seen.restarts, [], why + ': restarted');
    assert.equal(h.pending.has(session), true, why + ': stopped waiting');
  }
});

test('off: the pass not on, or Auto-save switched off, restarts nothing (and Auto-save off forgets the asks)', async () => {
  const off = harness({ o: { on: () => false } });
  ask(off.pending, S.quiet);
  await tick(off.o); await tick(off.o);
  assert.deepEqual(off.seen.restarts, []);
  const ahOff = harness({ o: { settings: () => ({ autohandoff: { enabled: false, threshold: 85 } }) } });
  ask(ahOff.pending, S.quiet);
  await tick(ahOff.o); await tick(ahOff.o);
  assert.deepEqual(ahOff.seen.restarts, []);
  assert.equal(ahOff.pending.size, 0);
});

test('the default gate: autorestartOn needs live execution, so it is off under tests; the brake and Windows are in it', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('function autorestartOn() {');
  assert.notEqual(at, -1);
  const body = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(body, /process\.platform !== 'win32'/);
  assert.match(body, /AGENT_WORKFORCE_AUTOSAVE_RESTART_OFF !== '1'/);
  assert.match(body, /liveExecution\.liveExecutionAllowed\(\) === true/);
  assert.match(src, /await autohandoffTick\(autohandoffBands, autohandoffPostAsked\);[^\n]*\n\s*try \{ await autorestartTick\(\); \}/, 'the minute does not run the restart pass after the asks');
});

/* The ask half: autohandoffTick records a prompt that may have landed, with the handoff as it was before the send. */
function ahHarness(verdict) {
  const sent = [];
  return {
    sent,
    read: async () => [card('quiet', 90)],
    fresh: () => [card('quiet', 90)],
    send: (session, text) => { sent.push(text); return { state: verdict }; },
    tell: () => 1,
  };
}

test('the minute records an ask for the restart, says so in the prompt, and only with restarts on', async () => {
  const h = ahHarness(chat.DELIVERY.PLACED);
  const pending = new Map();
  await ahTick(new Map(), new Map(), h.read, h.fresh, ON, h.send, h.tell, new Map(), pending, true);
  assert.equal(pending.has(S.quiet), true, 'a placed prompt was not recorded');
  const e = pending.get(S.quiet);
  assert.match(e.path, /handoffs/);
  assert.equal(e.before.exists, false, 'the baseline is the file before the send (none written yet in the sandbox)');
  assert.match(h.sent[0], /Once you are idle with nothing running, Kosmos restarts you/);
  assert.equal(/Keep working after this/.test(h.sent[0]), false);
  const off = ahHarness(chat.DELIVERY.PLACED);
  const none = new Map();
  await ahTick(new Map(), new Map(), off.read, off.fresh, ON, off.send, off.tell, new Map(), none, false);
  assert.equal(none.size, 0, 'recorded with restarts off');
  assert.match(off.sent[0], /Keep working after this, and refresh the handoff as the work moves\./, 'the old closing line changed with restarts off');
  const lost = ahHarness(chat.DELIVERY.COULD_NOT);
  const nothing = new Map();
  await ahTick(new Map(), new Map(), lost.read, lost.fresh, ON, lost.send, lost.tell, new Map(), nothing, true);
  assert.equal(nothing.size, 0, 'a prompt that reached nothing was recorded');
});

test('the room note says Kosmos restarts it only when it will', async () => {
  const told = [];
  const tell = (s, name, fill, restarts) => { told.push(restarts); return 1; };
  for (const restarts of [true, false]) {
    const h = ahHarness(chat.DELIVERY.PLACED);
    await ahTick(new Map(), new Map(), h.read, h.fresh, ON, h.send, tell, new Map(), new Map(), restarts);
  }
  assert.deepEqual(told, [true, false]);
});

test('given up after MAX_TRIES refusals: the agent is told to carry on, its person how to restart it', async () => {
  const said = [];
  const gave = [];
  const h = harness({ o: {
    restart: async (s) => { h.seen.restarts.push(s); return { outcome: removal.OUTCOME.REFUSED, because: 'no launch job' }; },
    say: (s, text) => said.push([s, text]),
    gaveUp: (s, why) => gave.push([s, why]),
  } });
  ask(h.pending, S.quiet);
  for (let i = 0; i < 2 * require('./engine/autorestart').MAX_TRIES + 2; i++) await tick(h.o);
  assert.equal(h.seen.restarts.length, require('./engine/autorestart').MAX_TRIES);
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').carryOnLine()]]);
  assert.deepEqual(gave, [[S.quiet, 'no launch job']]);
  assert.deepEqual(h.seen.pickups, [], 'a refused restart was picked up');
  assert.deepEqual(h.seen.told, [], 'a refused restart was told as restarted');
});

test('a PARTIAL restart says the maybe line to the agent and is not picked up or told as restarted', async () => {
  const said = [];
  const h = harness({ o: {
    restart: async (s) => { h.seen.restarts.push(s); return { outcome: removal.OUTCOME.PARTIAL, because: 'the start did not confirm' }; },
    say: (s, text) => said.push([s, text]),
  } });
  ask(h.pending, S.quiet);
  for (let i = 0; i < 4; i++) await tick(h.o);
  await settle(); await settle();
  assert.deepEqual(h.seen.restarts, [S.quiet]);
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').maybeRestartedLine('/h/' + S.quiet + '.md')]]);
  assert.deepEqual(h.seen.pickups, []);
  assert.deepEqual(h.seen.told, []);
});

test('a card not ours (or switched off) is asked with the old closing line and no restart is waited on', async () => {
  for (const [why, over] of [['not ours', { isNamedOurs: false }], ['switched off', { swarm: { active: false } }]]) {
    const sent = [];
    const row = () => [{ ...card('quiet', 90), ...over }];
    const pending = new Map();
    await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, (s, text) => { sent.push(text); return { state: chat.DELIVERY.PLACED }; }, () => 1, new Map(), pending, true);
    assert.equal(sent.length, 1, why + ': the prompt was not sent');
    assert.equal(pending.size, 0, why + ': a restart was waited on');
    assert.match(sent[0], /Keep working after this/, why + ': the prompt promised a restart');
  }
  /* CONTROL: the same card as ours is waited on. */
  assert.equal(require('./engine/autohandoff-sweep').restartsAgent(true, card('quiet', 90)), true, 'fixture: the fleet card is not ours');
});

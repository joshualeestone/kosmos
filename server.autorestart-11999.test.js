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
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = mk('systemd');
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
    /* Review 4, footers read off a real Claude Code 2.1 pane 2026-12-30: a Monitor watch, and one beside a shell. */
    fleet.agent('watch', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 1 monitor \u00b7 \u2193 to manage') }),
    fleet.agent('both', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 1 shell, 1 monitor \u00b7 \u2193 to manage') }),
    /* Review 14, the task list read off a real pane 2026-12-30 while a background helper agent ran (and its "●" form). */
    fleet.agent('helper', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 /tasks to see subagents \u00b7 \u2193 to manage') + '\n  \u23fa main\n  \u25ef general-purpose  Footer probe: sleep 60s              9s \u00b7 \u2193 103.8k tokens\n' }),
    fleet.agent('nofoot', { state: 'idle', screen: 'Worked for 1m 02s\n\nsome output, no composer drawn\n' }),
    fleet.agent('helperl', { state: 'idle', screen: idleScreen('  \u23f5\u23f5 bypass permissions on \u00b7 /tasks to see subagents \u00b7 \u2193 to manage') + '\n  \u25cf main\n  \u25ef general-purpose  Footer probe: sleep 60s              9s \u00b7 \u2193 103.8k tokens\n' }),
  ]);
  try { return { quiet: { ...b.card('quiet') }, shell: { ...b.card('shell') }, busy: { ...b.card('busy') }, watch: { ...b.card('watch') }, both: { ...b.card('both') }, helper: { ...b.card('helper') }, nofoot: { ...b.card('nofoot') }, helperl: { ...b.card('helperl') } }; } finally { b.restore(); }
})();
const card = (name, percent = 92) => ({ ...BASE[name], context: { percent } });
const S = { quiet: BASE.quiet.sessionName, shell: BASE.shell.sessionName, busy: BASE.busy.sessionName, watch: BASE.watch.sessionName, both: BASE.both.sessionName, helper: BASE.helper.sessionName, nofoot: BASE.nofoot.sessionName, helperl: BASE.helperl.sessionName };
/* Review 2: Kosmos promises a restart only to an agent it has a launch job for (autohandoff-sweep.restartsAgent reads
   create.hasJob), so each test agent gets its job as this platform keeps it. Ask for the path each time (jobfixture). */
const jobfix = require('./test-support/jobfixture');
const seedJob = (name) => fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, '/bin/claude', '/bin/tmux', 'opus', mk('acct-' + name), 'claude'));
for (const s of Object.values(S)) seedJob(s);
const { _autorestartTickForTest: tick, _autohandoffTickForTest: ahTick } = require('./server');
const ON = () => ({ autohandoff: { enabled: true, threshold: 85 } });
const OLD = { exists: true, mtimeMs: 1000 };
const NEW = { exists: true, mtimeMs: 2000 };

function harness(over = {}) {
  const seen = { restarts: [], pickups: [], told: [], remembered: [], lines: [] };
  const pending = new Map();
  const roster = over.roster || [card('quiet')];
  let t = 0;
  const o = {
    now: () => (t += 60 * 1000),   // one tick a minute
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
    tellGaveUp: () => {},
    tellMaybe: () => {},
    restart: async (s) => { seen.restarts.push(s); o.pickupDeps.remember(s, { start: 1, at: 2 }); return { outcome: removal.OUTCOME.RESTARTED }; },
    pickupDeps: {
      remember: (s, w) => seen.remembered.push([s, w]),
      pickup: async (s, p, how) => { seen.pickups.push([s, p, how]); return { ok: over.picked !== false }; },
    },
    tell: (s, ...rest) => { seen.told.push([s, ...rest]); },
    write: (line) => seen.lines.push(line),
    ...over.o,
  };
  return { o, seen, pending };
}
const ask = (pending, session) => pending.set(session, { before: OLD, path: '/h/' + session + '.md', at: 1, fill: 90, steady: 0, lastMtime: null, tries: 0 });
const settle = () => new Promise((r) => setImmediate(r));

test('a real idle card with nothing running and its handoff written is restarted on the second minute and picked up, with no line to the person (kosmos#12016)', async () => {
  assert.deepEqual(require('./engine/restartrunning').runningLines(card('quiet')), [], 'fixture: nothing running');
  const h = harness();
  ask(h.pending, S.quiet);
  await tick(h.o);
  assert.deepEqual(h.seen.restarts, [], 'restarted on the first minute');
  await tick(h.o);
  assert.deepEqual(h.seen.restarts, [S.quiet]);
  await settle(); await settle();
  assert.deepEqual(h.seen.pickups, [[S.quiet, '/h/' + S.quiet + '.md', { automatic: true }]]);
  assert.deepEqual(h.seen.told, [], 'a restart that went right was announced (Josh 12-30: it happens in the background)');
  assert.ok(h.seen.lines.some((l) => /^autorestart: .* restarted with its handoff at 92%\n$/.test(l)), h.seen.lines.join(''));
});

test('a pickup that did not land is told as that', async () => {
  const h = harness({ picked: false });
  ask(h.pending, S.quiet);
  await tick(h.o); await tick(h.o);
  await settle(); await settle();
  assert.deepEqual(h.seen.told, [[S.quiet]], 'a missed pointer, which the person must hear of, was not told');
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
  assert.match(h.sent[0], /Stop any background command or watch you no longer need, and write in the handoff any you must start again\./, 'review 12: the prompt does not ask it to stop its watches');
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

test('kosmos#12016: the room hears nothing when Kosmos will restart the agent, and why when it cannot', async () => {
  const told = [];
  const tell = (s, name, why) => { told.push(why); return 1; };
  for (const restarts of [true, false]) {
    const h = ahHarness(chat.DELIVERY.PLACED);
    await ahTick(new Map(), new Map(), h.read, h.fresh, ON, h.send, tell, new Map(), new Map(), restarts);
  }
  assert.equal(told.length, 1, 'the room was told on a climb Kosmos restarts by itself (Josh 12-30), or not told when it cannot: ' + JSON.stringify(told));
  assert.match(told[0], /^(automatic restarts are (off|switched off) on this computer|Kosmos does not restart agents on Windows)$/);
  /* The words reach the room as a reason, never as "nearly full". */
  assert.doesNotMatch(require('./engine/autohandoff-sweep').cannotRestartNote('Quiet', told[0]), /nearly full/);
});

test('given up after MAX_TRIES refusals: the agent is told to carry on, its person how to restart it', async () => {
  const said = [];
  const gave = [];
  const h = harness({ o: {
    restart: async (s) => { h.seen.restarts.push(s); return { outcome: removal.OUTCOME.REFUSED, because: 'no launch job' }; },
    say: (s, text) => said.push([s, text]),
    tellGaveUp: (s, why) => gave.push([s, why]),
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

test('a card not ours (or switched off) is asked to keep working, no restart is waited on, and only not-ours is told it cannot be restarted (kosmos#12048)', async () => {
  for (const [why, over] of [['not ours', { isNamedOurs: false }], ['switched off', { swarm: { active: false } }]]) {
    const sent = [];
    const row = () => [{ ...card('quiet', 90), ...over }];
    const pending = new Map();
    const told = new Map();
    const tells = [];
    await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, (s, text) => { sent.push(text); return { state: chat.DELIVERY.PLACED }; }, (...a) => { tells.push(a); return 1; }, told, pending, true);
    assert.equal(sent.length, 1, why + ': the prompt was not sent');
    assert.equal(pending.size, 0, why + ': a restart was waited on');
    assert.match(sent[0], /Keep working after this/, why + ': the prompt promised a restart');
    if (why === 'not ours') assert.match(sent[0], /Kosmos cannot restart you by itself/, why + ': the agent was not told Kosmos cannot restart it');
    else assert.doesNotMatch(sent[0], /Kosmos cannot restart you by itself/, why + ': a paused swarm was told it cannot be restarted');
    if (why === 'not ours') {
      /* kosmos#12048: no Kosmos launch to repeat, so no room is asked, and the climb stays decided so its later prompts do
         not read the reason again. */
      assert.deepEqual(tells, [], why + ': the rooms were asked to tell a reason Kosmos tells nobody');
      assert.equal(told.has(row()[0].sessionName), true, why + ': the silent climb was left undecided');
    } else {
      // CONTROL: a paused swarm is temporary, so it still goes to tell (whose words say nothing) and can be decided again.
      assert.equal(tells.length, 1, why + ': a paused swarm skipped tell, so a resumed swarm would never be told');
    }
  }
  /* CONTROL: the same card as ours is waited on. */
  assert.equal(require('./engine/autohandoff-sweep').restartsAgent(true, card('quiet', 90)), true, 'fixture: the fleet card is not ours');
});

test('an agent Kosmos has no launch job for is never promised a restart (the restart would refuse it)', async () => {
  const sent = [];
  const pending = new Map();
  const row = () => [card('quiet', 90)];
  fs.rmSync(jobfix.jobPath(S.quiet), { force: true });
  try {
    assert.equal(require('./engine/create').hasJob(S.quiet), false, 'fixture: the job is still there');
    await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, (s, text) => { sent.push(text); return { state: chat.DELIVERY.PLACED }; }, () => 1, new Map(), pending, true);
    assert.equal(pending.size, 0, 'a restart was waited on for an agent with no job');
    assert.match(sent[0], /Keep working after this/, 'the prompt promised a restart Kosmos cannot make');
    assert.match(sent[0], /Kosmos cannot restart you by itself\./, 'kosmos#12048: the agent was not told in its own prompt');
  } finally { seedJob(S.quiet); }
  assert.equal(require('./engine/create').hasJob(S.quiet), true, 'the job was not put back');
});

test('a restart that can never start the agent gives up at once and does not send the person to the restart dialog', async () => {
  const gave = [];
  const h = harness({ o: {
    restart: async (s) => { h.seen.restarts.push(s); return { outcome: removal.OUTCOME.REFUSED, because: 'not started by Kosmos', cannotStart: true }; },
    tellGaveUp: (s, why, never) => gave.push([s, why, never]),
  } });
  ask(h.pending, S.quiet);
  for (let i = 0; i < 6; i++) await tick(h.o);
  assert.deepEqual(h.seen.restarts, [S.quiet], 'tried again after the restart said it cannot start it');
  assert.deepEqual(gave, [[S.quiet, 'not started by Kosmos', true]]);
});

test('a PARTIAL restart tells the person too', async () => {
  const maybe = [];
  const h = harness({ o: {
    restart: async () => ({ outcome: removal.OUTCOME.PARTIAL, because: 'x' }),
    tellMaybe: (s) => maybe.push(s),
  } });
  ask(h.pending, S.quiet);
  for (let i = 0; i < 3; i++) await tick(h.o);
  assert.deepEqual(maybe, [S.quiet]);
});

test('the restart remembers the old session\'s start before it restarts, from the pass when it has one', async () => {
  const restartOf = require('./server')._autorestartRestartForTest;
  const order = [];
  const d = {
    remember: (s, w) => order.push(['remember', s, w.start]),
    restart: async (s, cause) => { order.push(['restart', s, cause]); return { outcome: removal.OUTCOME.RESTARTED }; },
    startOf: async () => { order.push(['startOf']); return 77; },
  };
  await restartOf(S.quiet, 42, d);
  assert.deepEqual(order, [['remember', S.quiet, 42], ['restart', S.quiet, 'restart']], 'the start was read again, or remembered after the restart');
  order.length = 0;
  await restartOf(S.quiet, null, d);
  assert.deepEqual(order, [['startOf'], ['remember', S.quiet, 77], ['restart', S.quiet, 'restart']]);
});

test('the pass hands the restart the start it read', async () => {
  const starts = [];
  const h = harness({ o: { startOf: async () => 555, restart: async (s, start) => { starts.push(start); return { outcome: removal.OUTCOME.RESTARTED }; } } });
  ask(h.pending, S.quiet);
  await tick(h.o); await tick(h.o);
  assert.deepEqual(starts, [555]);
});

test('review 3: once a restart is given up, the climb\'s later bands ask for a plain handoff and wait on nothing', async () => {
  const givenUp = new Map();
  const h = harness({ o: {
    restart: async () => ({ outcome: removal.OUTCOME.REFUSED, because: 'x', cannotStart: true }),
    givenUp,
  } });
  ask(h.pending, S.quiet);
  await tick(h.o); await tick(h.o);
  assert.equal(givenUp.has(S.quiet), true, 'a give-up was not marked for the climb');
  const sent = [];
  const told = [];
  const pending = new Map();
  const row = () => [card('quiet', 96)];
  await ahTick(new Map([[S.quiet, 90]]), new Map(), async () => row(), () => row(), ON,
    (s, text) => { sent.push(text); return { state: chat.DELIVERY.PLACED }; }, (s, n, why) => { told.push(why); return 1; }, new Map(), pending, true, givenUp);
  assert.equal(sent.length, 1, 'fixture: the 95% band was not asked');
  assert.match(sent[0], /Keep working after this/, 'the agent was promised a restart right after being told to carry on');
  assert.equal(pending.size, 0, 'a given-up climb was waited on again');
  assert.deepEqual(told, [], 'kosmos#12016: the room was told again after the give-up line already said what failed');
  /* CONTROL: the same band with no give-up promises the restart. */
  const s2 = [];
  const p2 = new Map();
  await ahTick(new Map([[S.quiet, 90]]), new Map(), async () => row(), () => row(), ON,
    (s, text) => { s2.push(text); return { state: chat.DELIVERY.PLACED }; }, () => 1, new Map(), p2, true, new Map());
  assert.match(s2[0], /Kosmos restarts you/);
  assert.equal(p2.size, 1);
});

test('review 4: a Monitor watch, alone or beside a shell, is running: never restarted', async () => {
  const rl = require('./engine/restartrunning').runningLines;
  assert.deepEqual(rl(card('watch')), ['1 background command'], 'a monitor read as nothing running');
  assert.deepEqual(rl(card('both')), ['2 background commands'], 'a shell beside a monitor read as nothing running');
  for (const who of ['watch', 'both']) {
    const h = harness({ roster: [card(who)] });
    ask(h.pending, S[who]);
    for (let i = 0; i < 4; i++) await tick(h.o);
    assert.deepEqual(h.seen.restarts, [], who + ': restarted with a watch running');
  }
});

test('kosmos#12016: a prompt that reached nothing posts nothing and leaves the climb untold, so a later prompt decides', async () => {
  const told = [];
  const toldOn = new Map();
  const row = () => [card('quiet', 90)];
  await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.COULD_NOT }),
    (s, n, why) => { told.push(why); return 1; }, toldOn, new Map(), true, new Map());
  assert.deepEqual(told, [], 'the room was told about an agent Kosmos will restart');
  assert.equal(toldOn.has(S.quiet), false, 'the climb was marked told, so a later prompt that lands would not decide again');
});

test('review 6: the real reads autorestartTick defaults to exist under the names it calls', () => {
  /* Each default swallows a fault (reads as open, or as not empty), so a renamed export would pass every harness test. */
  assert.equal(typeof chat.inputBoxEmpty, 'function');
  assert.equal(typeof require('./engine/orgpolicy').quietAllows, 'function');
  assert.equal(typeof require('./engine/orgpolicy').inForce, 'function');
  assert.equal(typeof require('./engine/usagecap').capAllows, 'function');
  assert.equal(typeof removal.heldByMove, 'function');
  assert.equal(typeof removal.restartAsync, 'function');
  assert.equal(typeof require('./engine/assigner').idleCard, 'function');
  assert.equal(typeof require('./engine/status').paneRosterAsync, 'function');
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const at = src.indexOf('async function autorestartTick(');
  const body = src.slice(at, src.indexOf('\nlet autohandoffBusy', at));
  for (const call of ['chat.inputBoxEmpty(card)', 'op.quietAllows()', ".capAllows()", 'removal.heldByMove(session)', "require('./engine/assigner').idleCard(card)"]) {
    assert.ok(body.includes(call), 'autorestartTick no longer calls ' + call);
  }
});

test('review 7/10: the minute marks the climb ended for an agent under the threshold, and drops a removed agent\'s give-up mark', async () => {
  const pending = new Map();
  ask(pending, S.quiet);
  const gaveUp = new Map([[S.quiet, true], ['gone-agent', true]]);
  const row = () => [card('quiet', 30)];
  await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), pending, true, gaveUp);
  assert.equal(pending.get(S.quiet).ended, true, 'a climb under the threshold was not marked ended');
  assert.equal(gaveUp.has('gone-agent'), false, 'a removed agent kept its give-up mark');
  /* The restart pass then drops it and, the same session, tells it not to wait. */
  const said = [];
  const h = harness({ roster: [card('quiet', 90)], o: { pending, say: (s, t) => said.push([s, t]) } });
  await tick(h.o);
  assert.equal(pending.has(S.quiet), false);
  assert.deepEqual(h.seen.restarts, [], 'restarted on the ended climb\'s handoff');
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').notRestartingLine()]]);
  /* kosmos#12005: a wait a Compact ended is dropped the same way, with its own line (it claims nothing about the level). */
  const pc = new Map();
  ask(pc, S.quiet);
  const hc = harness({ roster: [card('quiet', 90)], o: { pending: pc, say: (s, t) => said.push([s, t]) } });
  await tick(hc.o);   // the start read, so the session is known to be the one asked
  require('./server')._autorestartEndWaitForTest(card('quiet', 90), { state: chat.DELIVERY.PLACED }, 'compact', pc);
  said.length = 0;
  await tick(hc.o);
  assert.equal(pc.has(S.quiet), false);
  assert.deepEqual(hc.seen.restarts, []);
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').compactSentLine()]]);
  /* CONTROL: an agent still over the threshold is not marked. */
  const p2 = new Map();
  ask(p2, S.quiet);
  const hi = () => [card('quiet', 90)];
  await ahTick(new Map([[S.quiet, 90]]), new Map(), async () => hi(), () => hi(), ON, () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), p2, true, new Map());
  assert.equal(p2.get(S.quiet).ended, undefined);
});

test('review 10: a fresh session (started after the ask) is never told the restart is off', async () => {
  const pending = new Map();
  pending.set(S.quiet, { before: OLD, path: '/h/q.md', at: 1000, fill: 90, steady: 0, lastMtime: null, tries: 0, start: null, ended: true });
  const said = [];
  const h = harness({ roster: [card('quiet', 20)], o: { pending, startOf: async () => 999999, say: (s, t) => said.push(t) } });
  await tick(h.o);
  assert.equal(pending.has(S.quiet), false);
  assert.deepEqual(said, [], 'a session that was never asked was typed the not-restarting line');
});

test('review 10: a new climb\'s ask replaces an ended wait with a new baseline', () => {
  const ar = require('./engine/autorestart');
  const pending = new Map([[S.quiet, { before: OLD, path: '/h/q.md', at: 1, fill: 90, steady: 1, ended: true }]]);
  assert.equal(ar.noteAsked(pending, S.quiet, { before: NEW, path: '/h/q.md', at: 2, fill: 88 }), true);
  assert.deepEqual(pending.get(S.quiet).before, NEW);
  assert.equal(pending.get(S.quiet).ended, undefined);
});

test('review 7: Auto-save switched off clears the give-up marks too', async () => {
  const givenUp = new Map([[S.quiet, true]]);
  const h = harness({ o: { settings: () => ({ autohandoff: { enabled: false, threshold: 85 } }), givenUp } });
  ask(h.pending, S.quiet);
  await tick(h.o);
  assert.equal(givenUp.size, 0);
});

test('review 9: Auto-save off clears the give-up marks even with nothing waiting (a give-up empties the wait)', async () => {
  const givenUp = new Map([[S.quiet, true]]);
  const h = harness({ o: { settings: () => ({ autohandoff: { enabled: false, threshold: 85 } }), givenUp } });
  assert.equal(h.pending.size, 0, 'fixture: something is waiting');
  await tick(h.o);
  assert.equal(givenUp.size, 0, 'a give-up survived Auto-save off');
  /* CONTROL: Auto-save on keeps the mark. */
  const kept = new Map([[S.quiet, true]]);
  await tick(harness({ o: { givenUp: kept } }).o);
  assert.equal(kept.size, 1);
});

test('review 9: a reading that could not account for every pane keeps the give-up marks', async () => {
  const gaveUp = new Map([['gone-agent', true]]);
  const row = () => { const r = [card('quiet', 90)]; r.complete = false; return r; };
  await ahTick(new Map([[S.quiet, 90]]), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), new Map(), true, gaveUp, () => {});
  assert.equal(gaveUp.has('gone-agent'), true, 'a partial reading cleared a give-up mark');
});

test('review 9: a wait the restart pass drops on a memory drop tells the agent not to wait', async () => {
  const said = [];
  const h = harness({ roster: [card('quiet', 30)], o: { say: (s, t) => said.push([s, t]) } });
  ask(h.pending, S.quiet);
  await tick(h.o);
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').notRestartingLine()]]);
});

test('review 11: Auto-save off tells each agent still waiting (the asked session) that the restart is off', async () => {
  const said = [];
  const h = harness({ o: { settings: () => ({ autohandoff: { enabled: false, threshold: 85 } }), say: (s, t) => said.push([s, t]) } });
  h.pending.set(S.quiet, { before: OLD, path: '/h/q.md', at: 1, fill: 90, steady: 1, lastMtime: 2000, tries: 0, start: 1 });
  h.pending.set(S.shell, { before: OLD, path: '/h/s.md', at: 1, fill: 90, steady: 0, lastMtime: null, tries: 0, start: null });
  await tick(h.o);
  assert.deepEqual(said, [[S.quiet, require('./engine/autorestart').autoSaveOffLine()]], 'told the wrong agents');
  assert.equal(h.pending.size, 0);
});

test('review 14: a background helper agent on the board card (task list under the footer) is running: never restarted', async () => {
  const rl = require('./engine/restartrunning').runningLines;
  for (const who of ['helper', 'helperl']) {
    assert.equal(card(who).backgroundTasks, 1, who + ': the board card did not read the task list');
    assert.deepEqual(rl(card(who)), ['a helper agent it started in the background'], who + ': a running helper read as nothing running');
    const h = harness({ roster: [card(who)] });
    ask(h.pending, S[who]);
    for (let i = 0; i < 4; i++) await tick(h.o);
    assert.deepEqual(h.seen.restarts, [], who + ': restarted with a helper agent running');
  }
  /* CONTROL: the same footer with the list gone (the helper finished) is restarted. */
  assert.equal(card('quiet').backgroundTasks, 0);
});

test('review 15: an idle agent whose footer could not be read is never restarted (no reading is not nothing running)', async () => {
  assert.equal(card('nofoot').footerRead, false, 'fixture: the footer read');
  assert.equal(card('quiet').footerRead, true, 'CONTROL: a drawn composer reads');
  const h = harness({ roster: [card('nofoot')] });
  ask(h.pending, S.nofoot);
  for (let i = 0; i < 4; i++) await tick(h.o);
  assert.deepEqual(h.seen.restarts, [], 'restarted on an unread footer');
});

test('review 16: the PARTIAL line carries the handoff\'s credential warning', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ar16-'));
  const p = path.join(dir, 'h.md');
  fs.writeFileSync(p, 'notes\nANTHROPIC_API_KEY=sk-ant-api03-' + 'x'.repeat(90) + '\n');
  try {
    const said = [];
    const h = harness({ o: { say: (s, t) => said.push(t), restart: async () => ({ outcome: removal.OUTCOME.PARTIAL, because: 'x' }) } });
    ask(h.pending, S.quiet);
    h.pending.get(S.quiet).path = p;
    for (let i = 0; i < 4; i++) await tick(h.o);
    await settle();
    const line = said.find((t) => /may not have finished/.test(t));
    assert.ok(line, 'no PARTIAL line: ' + JSON.stringify(said));
    assert.match(line, /shaped like a key, password or token/, 'the PARTIAL line left out the credential warning');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review 16: the pickup reads a roster copy refreshed off the board thread, never the synchronous snapshot', async () => {
  const srv = require('./server');
  const reads = [];
  const copy = ['the off-thread copy'];   // a marker, not a card: only its identity is checked
  let seen = null;
  await srv._autorestartWithRosterForTest(async () => { seen = await srv._autorestartPickupForTest().rosterForTest(); }, async (o) => { reads.push(o); return copy; });
  assert.ok(reads.length >= 1 && reads[0].after === true, 'the copy was not read off the thread');
  assert.deepEqual(seen, copy, 'the pickup did not read the off-thread copy');
});

test('kosmos#12016: a climb whose asks are all held is remembered from its first hold, and any ask that lands clears it', async () => {
  const held = new Map();
  const row = () => [card('quiet', 90)];
  const run = (state, heldBy, extra) => ahTick(new Map(), new Map(), async () => row(), () => row(), ON,
    () => ({ state, heldBy, because: 'held', ...extra }), () => 1, new Map(), new Map(), true, new Map(), held);
  /* Holds by design are never remembered (Josh 12-30: designed waits are not failures). */
  for (const [by, extra] of [['limit'], ['menu'], [undefined, { quiet: true }], [undefined, { capped: true }], [undefined, { pausedSwarm: true }]]) {
    await run(chat.DELIVERY.COULD_NOT, by, extra);
    assert.equal(held.has(S.quiet), false, 'a designed hold was remembered as a failure: ' + JSON.stringify([by, extra]));
  }
  /* Any other failed ask is remembered (a scrolled window, a failed send), marked not an input hold. */
  await run(chat.DELIVERY.COULD_NOT, undefined, { scrolled: true });
  assert.equal(held.get(S.quiet) && held.get(S.quiet).input, false, 'a failed ask that is not a box hold was not remembered');
  held.delete(S.quiet);
  /* The board's own refusal (its fresh read failed) never says the agent's window is at fault. */
  await run(chat.DELIVERY.COULD_NOT, undefined, { boardRefused: true });
  assert.equal(held.has(S.quiet), false, 'a board-side refusal was told as a problem in the agent window');
  await run(chat.DELIVERY.COULD_NOT, 'input');
  const first = held.get(S.quiet);
  assert.ok(first && Number.isFinite(first.since), 'an ask held by words in its box was not remembered');
  await run(chat.DELIVERY.COULD_NOT, 'input');
  assert.equal(held.get(S.quiet).since, first.since, 'a later hold moved the start of the wait');
  await run(chat.DELIVERY.PLACED);
  assert.equal(held.has(S.quiet), false, 'an ask that landed left the climb counted as held');
  /* The climb ending clears it too. */
  held.set(S.quiet, { since: 1 });
  const low = () => [card('quiet', 30)];
  await ahTick(new Map(), new Map(), async () => low(), () => low(), ON, () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), new Map(), true, new Map(), held);
  assert.equal(held.has(S.quiet), false, 'a climb under the threshold kept its hold');
  /* Auto-save off clears every hold; an agent no longer on a complete roster loses its own. */
  held.set(S.quiet, { since: 1 });
  await ahTick(new Map(), new Map(), async () => row(), () => row(), () => ({ autohandoff: { enabled: false, threshold: 85 } }), () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), new Map(), true, new Map(), held);
  assert.equal(held.size, 0, 'Auto-save off kept a hold, so turning it on again would count hours it was not trying');
  held.set('gone-agent', { since: 1 });
  await ahTick(new Map(), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.PLACED }), () => 1, new Map(), new Map(), true, new Map(), held);
  assert.equal(held.has('gone-agent'), false, 'an agent gone from the roster kept its hold');
});


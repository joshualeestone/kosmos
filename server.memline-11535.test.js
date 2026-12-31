'use strict';

/**
 * kosmos#11535, through the route the page and the phones read (GET /api/agent/<name>/thread): while an agent's memory
 * is at or over auto-save's threshold, its direct conversation ends with one quiet Kosmos line. kosmos#12016: with
 * auto-save on, only when Kosmos cannot restart the agent itself and the person can act on it, saying why (kosmos#12048). Derived, so never stored and gone once the fill drops. The fill is the card's real one: a registry entry
 * and the transcript it names, read by engine/status.js as on a real board.
 *
 *   node --test server.memline-11535.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-memline-11535-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'config-root');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'no-such-claude');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');
const { start, server } = app;
const create = require('./engine/create');
const chat = require('./engine/chat');
const store = require('./engine/store');
const fleet = require('./test-support/fleet');
const selfreport = require('./engine/selfreport');

const MODEL = 'claude-sonnet-4-5';
let base;

/* The fleet's pane is <name>-discord (test-support/fleet.js), so its registry entry is too; the card's own sessionName is
   <name>. The model's limit is assumed at 1,000,000 tokens here, so 900,000 reads 90%. The card's fill: a registry entry naming a session, and that session's transcript with `tokens` of input. */
function fill(name, tokens) {
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const reg = path.join(root, 'agent-registry');
  fs.mkdirSync(reg, { recursive: true });
  fs.writeFileSync(path.join(reg, name + '-discord_0.0.json'), JSON.stringify({ session_id: 'sess-' + name, model: MODEL }));
  const dir = path.join(root, 'projects', 'seeded');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sess-' + name + '.jsonl'),
    JSON.stringify({ message: { model: MODEL, usage: { input_tokens: tokens, output_tokens: 10 } } }) + '\n');
}
async function json(url) {
  const res = await fetch(base + url);
  assert.equal(res.status, 200, url + ': ' + res.status);
  return res.json();
}
const thread = async (name) => (await json('/api/agent/' + name + '/thread')).messages;
async function percentOf(name) {
  const body = await json('/api/status');
  const card = (body.agents || body).find((c) => c && c.sessionName === name);
  return card && card.context ? card.context.percent : null;
}
const memLines = (rows) => rows.filter((m) => m && String(m.id || '').startsWith('kosmos-memory:'));
const put = (name, text) => assert.equal(chat.appendMessage(chat.DIRECT, name, { at: new Date().toISOString(), text, from: name }).recorded, true);

const NAMES = ['dana', 'low', 'ask', 'gone', 'nova'];
test.before(async () => {
  fleet.install([
    fleet.agent('dana', { state: 'idle' }),
    fleet.agent('low', { state: 'idle' }),
    fleet.agent('ask', { state: 'needs_you' }),
    fleet.agent('gone', { state: 'stopped' }),
    fleet.agent('nova', { state: 'idle' }),
    fleet.agent('linkd', { state: 'idle', ours: 'claim' }),   // kosmos#12048: a window linked by hand is named as its session
  ]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const n of NAMES) { fs.mkdirSync(create.workerDir(n), { recursive: true }); put(n, 'Done with the draft.'); }
  /* kosmos#12048: the line is for an agent Kosmos has a launch job for (one with none says nothing), so each gets its job as
     this platform keeps it (server.autorestart-11999.test.js). Not linkd: a window linked by hand has none. */
  const jobfix = require('./test-support/jobfixture');
  for (const n of NAMES) {
    fs.mkdirSync(path.dirname(jobfix.jobPath(n)), { recursive: true });
    const acct = path.join(SANDBOX, 'acct-' + n);
    fs.mkdirSync(acct, { recursive: true });
    fs.writeFileSync(jobfix.jobPath(n), jobfix.jobFor(n, '/bin/claude', '/bin/tmux', 'opus', acct, 'claude'));
  }
});
test.after(() => {
  fleet.restore();
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

test('#11535 an agent at or over the threshold ends its conversation with one Kosmos line; with auto-save on it says why Kosmos cannot restart it (kosmos#12016)', async () => {
  fill('dana', 900000);
  const pct = await percentOf('dana');
  assert.ok(Number.isFinite(pct) && pct >= 85, 'the staging is wrong: dana should read at or over 85%, read ' + pct);
  const rows = await thread('dana');
  const line = memLines(rows);
  assert.equal(line.length, 1, 'exactly one line: ' + JSON.stringify(rows));
  assert.equal(rows[rows.length - 1].id, 'kosmos-memory:dana', 'it is the last row');
  assert.equal(line[0].kind, 'kosmos');
  assert.equal(line[0].at, null);
  assert.equal(line[0].from, null);
  /* Auto-save is on by default, and under tests the board restarts nobody (no live execution), so the line says that. */
  assert.match(line[0].text, /^Auto-save cannot restart \S+ by itself: (automatic restarts are (off|switched off) on this computer|Kosmos does not restart agents on Windows)\. .*press Restart under Fresh start, then choose “Write a handoff, then restart”\.$/);
  assert.doesNotMatch(line[0].text, /nearly full/, 'Josh 12-30: with auto-save on the person never reads "nearly full"');
  // Read twice: derived, so still one, and never stored.
  assert.equal(memLines(await thread('dana')).length, 1);
  assert.ok(!chat.readThread(chat.DIRECT, 'dana').messages.some((m) => String((m && m.id) || '').startsWith('kosmos-memory:')), 'the line was stored');

  // Auto-save off: #11535's own words (nobody restarts it, so the person is told it is nearly full and how).
  const before = store.readSettings() || {};
  store.writeSettings({ ...before, autohandoff: { enabled: false, threshold: 85 } });
  try {
    const off = memLines(await thread('dana'));
    assert.equal(off.length, 1, 'auto-save off took the line away');
    assert.equal(off[0].text, chat.memoryNearFullText('dana'));
    // The threshold is auto-save's own: raised above dana's fill, the line goes.
    store.writeSettings({ ...before, autohandoff: { enabled: false, threshold: 95 } });
    const raised = await percentOf('dana');
    assert.ok(raised < 95, 'the staging is wrong: dana should read under 95%, read ' + raised);
    assert.equal(memLines(await thread('dana')).length, 0, 'a fill under the configured threshold got the line');
  } finally {
    // writeSettings merges a patch, so the setting is put back by name (absent before: auto-save's defaults).
    store.writeSettings({ autohandoff: before.autohandoff || { enabled: true, threshold: 85 } });
  }

  // The agent summarises or restarts: the fill drops and the line goes by itself.
  fill('dana', 20000);
  assert.equal(memLines(await thread('dana')).length, 0, 'the line stayed after the fill dropped');
});

test('#11535 CONTROLS: under the threshold, at a question, and stopped (an unknown fill is covered in engine/chat.memline-11535.test.js)', async () => {
  fill('low', 500000);
  assert.ok((await percentOf('low')) < 85, 'the staging is wrong: low should read under 85%');
  assert.equal(memLines(await thread('low')).length, 0, 'an agent under the threshold got the line');
  fill('ask', 900000);
  assert.ok((await percentOf('ask')) >= 85, 'the staging is wrong: ask should read at or over 85%');
  // A needs_you card: the route sees a question only on one, so the state gate and the question gate both hold here.
  // Each is checked alone on the function (engine/chat.memline-11535.test.js); the route wiring is checked below on nova.
  assert.equal(memLines(await thread('ask')).length, 0, 'an agent at a question got the line');
  fill('gone', 900000);
  assert.ok((await percentOf('gone')) >= 85, 'the staging is wrong: gone should read at or over 85%, so its zero is about the state');
  assert.equal(memLines(await thread('gone')).length, 0, 'a stopped agent got "start it fresh"');
  // The positive control in this same harness, so the zeros above are about the state, not the staging.
  fill('dana', 900000);
  assert.equal(memLines(await thread('dana')).length, 1, 'the control agent got no line, so the checks above prove nothing');
});

test('#11535 the route passes its own first-message verdict: an idle agent that never took a turn gets no memory line', async () => {
  // nova is idle and at 90%, so only the route's firstLineNeverTaken can hold the line back: its hook reported a start
  // and never a turn (the card's neverTurned). The control is the same agent once it reports a turn.
  assert.equal(selfreport.record('nova', { state: 'started', because: 'session started', auto: true }).recorded, true);
  fill('nova', 900000);
  assert.ok((await percentOf('nova')) >= 85, 'the staging is wrong: nova should read at or over 85%');
  assert.equal(selfreport.turnTakenOf('nova'), false, 'the staging is wrong: nova should read as started with no turn');
  assert.equal(memLines(await thread('nova')).length, 0, 'an agent whose first message may not have been picked up got the memory line');
  assert.equal(selfreport.record('nova', { state: 'working', because: 'answering a prompt', auto: true }).recorded, true);
  assert.equal(selfreport.record('nova', { state: 'idle', because: 'finished responding', auto: true }).recorded, true);
  assert.equal(memLines(await thread('nova')).length, 1, 'the control: once nova has taken a turn the line shows, so the zero above was the first-message gate');
});

test('kosmos#12016: autosaveMemoryText: no line when Kosmos restarts the agent, why when it cannot, #11535 words with auto-save off', () => {
  const t = app._autosaveMemoryTextForTest;
  const sweep = require('./engine/autohandoff-sweep');
  const ar = require('./engine/autorestart');
  const ours = { name: 'Dana', runner: 'claude', isNamedOurs: true };   // hasJob is injected, so no session name (fixture-discipline)
  const can = { restarts: true, hasJob: () => true, givenUp: new Map(), pending: new Map() };
  assert.equal(t(ours, true, can), '', 'a line for an agent Kosmos restarts by itself (Josh 12-30)');
  assert.equal(t(ours, false, can), null, 'auto-save off did not fall back to #11535 words');
  // kosmos#12048: an agent Kosmos has no launch of its own for gets no line in the direct conversation.
  assert.equal(t({ ...ours, isNamedOurs: false }, true, can), '', 'a line for an agent Kosmos did not start');
  assert.equal(t(ours, true, { ...can, hasJob: () => false }), '', 'a line for an agent Kosmos cannot find how it was started');
  assert.match(t(ours, true, { ...can, restarts: false }), /cannot restart Dana by itself: /);
});

test('kosmos#12048: a window linked by hand has no job but can be set up from the dialog, so its line stays, with those steps', async () => {
  const t = app._autosaveMemoryTextForTest;
  const can = { restarts: true, hasJob: () => false, givenUp: new Map(), pending: new Map() };
  const body = await json('/api/status');
  const lin = (body.agents || body).find((c) => c && c.sessionName === 'linkd');
  assert.ok(lin && lin.isNamedOurs === true && lin.session === lin.sessionName, 'fixture: the claimed window is not a linked-window card');
  assert.match(t(lin, true, { ...can, linked: () => true }), /by itself: Kosmos has not set it up to start on its own yet\. .*then Restart .+, then .Set up and restart. when Kosmos offers it\.$/,
    'a window linked by hand (it can be set up from the dialog) was not told');
  assert.equal(t(lin, true, { ...can, linked: () => false }), '', 'CONTROL: the same card with no register entry is told nothing');
  const dana = (body.agents || body).find((c) => c && c.sessionName === 'dana');
  const reads = [];
  assert.equal(t(dana, true, { ...can, linked: (c) => { reads.push(c); return true; } }), '', 'a launchd-shaped card was told');
  assert.deepEqual(reads, [], 'the register was read for a card whose window is not named as its session');

  /* The rooms, through the Auto-save tick: the linked window's climb goes to tell with the set-up reason; the same card with
     no register entry asks no room and stays decided. (Its fill comes from this card; the job check is the real one.) */
  const ON = () => ({ autohandoff: { enabled: true, threshold: 85 } });
  const row = () => [{ ...lin, context: { percent: 92 } }];
  for (const [isLinked, want] of [[true, 'Kosmos has not set it up to start on its own yet'], [false, null]]) {
    const told = new Map();
    const tells = [];
    await app._autohandoffTickForTest(new Map(), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.PLACED }),
      (...a) => { tells.push(a); return 1; }, told, new Map(), true, new Map(), new Map(), () => isLinked);
    if (want) { assert.equal(tells.length, 1, 'the rooms of a linked window were not asked'); assert.equal(tells[0][2], want, 'the rooms of a linked window were not told it can be set up'); }
    else { assert.deepEqual(tells, [], 'a room was asked about an agent Kosmos has no launch for'); assert.equal(told.has('linkd'), true); }
  }
});

/* kosmos#12048 review 7: the REAL linked check (server.js linkedCardWithoutJob, the default when no `linked` is given), through
   autosaveMemoryText and the Auto-save tick, with the register answered as server.restart-linkjob-8724.test.js does. A
   register entry with a proven absent job (job === false) is the one case still told; a job, an unknown job, a removed
   agent, a failed survey, or no entry stays silent. Not on Windows: a link is refused there (engine/linkwindow.js). */
test('kosmos#12048: the default linked check reads the register: only a linked window with a proven absent job is told', async () => {
  const register = require('./engine/register');
  const realSurvey = register.survey;
  const t = app._autosaveMemoryTextForTest;
  const body = await json('/api/status');
  const lin = (body.agents || body).find((c) => c && c.sessionName === 'linkd');
  assert.ok(lin && lin.isNamedOurs === true && lin.session === lin.sessionName, 'fixture: the claimed window is not a linked-window card');
  const can = { restarts: true, hasJob: () => false, givenUp: new Map(), pending: new Map() };
  const entry = (over) => ({ name: 'linkd', shownAs: 'linkd', profile: true, folder: true, removed: false, job: false, ...over });
  const win = process.platform === 'win32';
  const SET_UP = /by itself: Kosmos has not set it up to start on its own yet\./;
  try {
    register.survey = () => ({ ok: true, agents: [entry({})], missing: [], unknown: [], hidden: [] });
    const told = t(lin, true, can);
    if (win) assert.equal(told, '', 'a linked window was told on Windows, where a link is refused');
    else assert.match(told, SET_UP, 'the real linked check did not find the register entry with no job');
    /* The rooms, through the tick with its default linked check (no 13th argument). */
    const ON = () => ({ autohandoff: { enabled: true, threshold: 85 } });
    const row = () => [{ ...lin, context: { percent: 92 } }];
    const tells = [];
    await app._autohandoffTickForTest(new Map(), new Map(), async () => row(), () => row(), ON, () => ({ state: chat.DELIVERY.PLACED }),
      (...a) => { tells.push(a); return 1; }, new Map(), new Map(), true, new Map(), new Map());
    if (win) assert.deepEqual(tells, [], 'a room was told about a linked window on Windows');
    else { assert.equal(tells.length, 1, 'the tick\'s default linked check did not ask the rooms'); assert.equal(tells[0][2], 'Kosmos has not set it up to start on its own yet'); }
    /* CONTROLS: each other answer stays silent. */
    for (const [label, answer] of [
      ['a job', { ok: true, agents: [entry({ job: true })] }],
      ['an unknown job', { ok: true, agents: [entry({ job: null })] }],
      ['a removed agent', { ok: true, agents: [entry({ removed: true })] }],
      ['no folder', { ok: true, agents: [entry({ folder: false })] }],
      ['another name', { ok: true, agents: [entry({ name: 'other' })] }],
      ['a failed survey', { ok: false, agents: [] }],
    ]) {
      register.survey = () => ({ missing: [], unknown: [], hidden: [], ...answer });
      assert.equal(t(lin, true, can), '', label + ': told');
    }
    register.survey = () => { throw new Error('EACCES'); };
    assert.equal(t(lin, true, can), '', 'a survey that throws: told');
  } finally {
    register.survey = realSurvey;
  }
});

test('kosmos#12016: a given-up or stuck automatic restart is told in the direct conversation, with what failed', () => {
  const t = app._autosaveMemoryTextForTest;
  const ar = require('./engine/autorestart');
  const ours = { name: 'Dana', runner: 'claude', isNamedOurs: true };
  // The maps are keyed by the card's session; stubs answer for any key (the card here is not a real one).
  const only = (v) => ({ get: () => v, has: () => v != null });
  const base = { restarts: true, hasJob: () => true, givenUp: only(null), pending: only(null), rooms: () => ['p1'], now: 10_000_000 };
  const gave = { why: 'no launch job', cannotStart: true };
  assert.equal(t(ours, true, { ...base, givenUp: only(gave) }), ar.gaveUpNote('Dana', 'no launch job', true),
    'the give-up was told without what failed, or with the dialog steps that refuse when it cannot start');
  assert.doesNotMatch(t(ours, true, { ...base, givenUp: only(gave) }), /Fresh start/);
  assert.equal(t(ours, true, { ...base, givenUp: only(gave), rooms: () => [] }), '',
    'an agent on no project got the give-up twice (its stored line is already in this conversation)');
  const idle = { ...ours, state: 'idle' };
  const asked = (agoMin, extra) => only({ at: base.now - agoMin * 60000, lastWhy: 'its handoff is not written yet', lastFailingWhy: 'its handoff is not written yet', failingSince: base.now - agoMin * 60000, ...extra });
  assert.equal(t(idle, true, { ...base, pending: asked(31) }), ar.stuckNote('Dana', 31, 'its handoff is not written yet'),
    'an idle agent that never wrote its handoff 30 minutes after the ask was not told');
  assert.equal(t(idle, true, { ...base, pending: asked(29) }), '', 'CONTROL: under 30 minutes is told early');
  assert.equal(t(idle, true, { ...base, pending: asked(45, { ended: true }) }), '', 'an ended climb was told as stuck');
  /* Waits the restart makes by design are never told (Josh 12-30: in the background; "it never interrupts"). */
  for (const why of ['it is working', 'it has 1 background command running', 'not now: quiet hours', 'ready; checking once more next minute']) {
    assert.equal(t(idle, true, { ...base, pending: asked(90, { lastWhy: why, lastFailingWhy: null }) }), '', 'a designed wait was told as a failure: ' + why);
  }
  assert.equal(t({ ...ours, state: 'working' }, true, { ...base, pending: asked(90) }), '', 'a working agent was told as stuck');
  /* A refused restart is told at once with the refusal, whatever the wait reason after it. */
  assert.equal(t(ours, true, { ...base, pending: asked(1, { lastWhy: 'ready; checking once more next minute', lastRefusal: 'the window did not close' }) }),
    ar.stuckNote('Dana', null, 'the window did not close'));
  /* Every ask held: told after 30 minutes, in fixed words; an ask that landed (a pending entry) is the stuck rule's. */
  const held = (agoMin) => only({ since: base.now - agoMin * 60000 });
  assert.equal(t(ours, true, { ...base, held: held(31) }), ar.heldNote('Dana', 31), 'a climb held for 30 minutes was not told');
  assert.equal(t(ours, true, { ...base, held: held(29) }), '', 'CONTROL: a hold under 30 minutes was told early');
  assert.equal(ar.heldNote('Dana', 31), 'Kosmos has not been able to ask Dana for its Auto-save handoff for 31 minutes, because its box holds words that were never sent, so it cannot restart it yet. Send or clear them, and Kosmos asks for the handoff and restarts it by itself.');
  /* The restart dialog's ask is held by the same words, so a box reason never sends the person there alone. */
  assert.doesNotMatch(ar.heldNote('Dana', 31), /AI Settings/, 'heldNote sent the person to a dialog the same words block');
  assert.doesNotMatch(ar.stuckNote('Dana', 31, 'it has words unsent in its box'), /AI Settings/, 'stuckNote sent the person to a blocked dialog');
  assert.match(ar.stuckNote('Dana', 31, 'it has words unsent in its box'), /Send or clear the words in its box, and Kosmos restarts it by itself/);
  /* Any failed ask other than the box: told too, with no dialog step (the dialog sends the same way). */
  const other = ar.heldNote('Dana', 31, false);
  assert.match(other, /^Kosmos has not been able to ask Dana for its Auto-save handoff for 31 minutes, so it cannot restart it yet\. Kosmos keeps trying\./);
  assert.doesNotMatch(other, /AI Settings|box/);
  assert.equal(t(ours, true, { ...base, held: only({ since: base.now - 31 * 60000, input: false }) }), ar.heldNote('Dana', 31, false));
  assert.match(ar.stuckNote('Dana', 31, 'it held text in its box, or could not be read, just before the restart'), /send or clear them.*If it does not restart, open Dana\u2019s AI Settings/);
  assert.match(ar.stuckNote('Dana', 31.9, 'its handoff is not written yet.'), /^Kosmos asked Dana for its Auto-save handoff 31 minutes ago and has not been able to restart it yet \(its handoff is not written yet\)\. If it does not restart, open Dana\u2019s AI Settings/);
  for (const n of [ar.stuckNote('Dana', 31, 'x'), ar.heldNote('Dana', 31)]) assert.doesNotMatch(n, /nearly full|\u2014|~/);
  /* Words in the box with no handoff yet: judge names the handoff, but the person gets the box's step (the dialog is blocked). */
  const boxed = t({ ...idle, unsentInput: true }, true, { ...base, pending: asked(31) });
  assert.match(boxed, /\(its handoff is not written yet\)\. Its box holds words that were never sent: send or clear them first\. If it does not restart, open Dana/, boxed);
  assert.doesNotMatch(boxed, /restarts it by itself/, 'promised a restart while the handoff is still unwritten');
  /* A restart on track is not second-guessed by a fresh blocker read. kosmos#12048 review 8: aimed at a reason that is
     still told (its job is there, restarts are off), so the on-track early return is the only difference between the
     arms; a failed job read is now silent either way, so it could no longer tell the two apart. */
  assert.equal(t(idle, true, { ...base, restarts: false, pending: asked(1, { lastFailingWhy: null }) }), '', 'a restart on track was told as impossible');
  assert.match(t(idle, true, { ...base, restarts: false }), /^Auto-save cannot restart Dana by itself: /, 'CONTROL: with nothing pending, the same blocker is told');
  const flaky = { ...base, hasJob: () => { throw new Error('EACCES'); } };
  // kosmos#12048: with nothing pending the same read finds no launch job, which is now told to nobody.
  assert.equal(t(idle, true, flaky), '', 'an agent whose launch job cannot be read was told');
  // kosmos#12048 review 4: no launch job wins on a board that restarts nobody too.
  assert.equal(t(idle, true, { ...flaky, restarts: false }), '', 'an agent with no launch job was told on a board with restarts off');
  assert.match(t(idle, true, { ...base, restarts: false }), /^Auto-save cannot restart Dana by itself: /, 'CONTROL: with its job, restarts off is still told');
});

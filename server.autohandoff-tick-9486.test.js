'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9486 slice 9: the auto-handoff minute (server.js autohandoffTick) decides on the shared reading and reads the
 * board fresh only when a prompt is due, once per tick. Every seam is injected; nothing is typed.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-ahtick-9486-')));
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

const ON = () => ({ autohandoff: { enabled: true, threshold: 85 } });
/* Real cards from the status engine (fixture-discipline: no hand-built card), with the context fill each test sets. */
const fleet = require('./test-support/fleet');
const BASE = (() => {
  const b = fleet.install([fleet.agent('a', { state: 'idle' }), fleet.agent('b', { state: 'idle' })]);
  try { return { a: { ...b.card('a') }, b: { ...b.card('b') } }; } finally { b.restore(); }
})();
const S = { a: BASE.a.sessionName, b: BASE.b.sessionName };
/* kosmos#12048: Kosmos tells the rooms about an agent only when it has the agent's launch job (with none, the agent's own
   handoff prompt says it, and no room is told), so each test agent gets its job as this platform keeps it, as in server.autorestart-11999.test.js. Under
   tests the board restarts nobody, so the reason these tests read is the board's own. */
const jobfix = require('./test-support/jobfixture');
for (const s of Object.values(S)) fs.writeFileSync(jobfix.jobPath(s), jobfix.jobFor(s, '/bin/claude', '/bin/tmux', 'opus', mk('acct-' + s), 'claude'));
const card = (name, percent) => ({ ...BASE[name], context: { percent } });
/* Required after the fleet's cards are made (review): its restore() resets status seams, and none of them is the server's. */
const { _autohandoffTickForTest: tick } = require('./server');

function harness(decided, fresh) {
  const seen = { reads: 0, fresh: 0, sent: [] };
  return {
    seen,
    read: async () => { seen.reads += 1; return decided; },
    fresh: () => { seen.fresh += 1; if (fresh instanceof Error) throw fresh; return fresh; },
    send: (session, text, roster) => { seen.sent.push({ session, roster }); return { state: chat.DELIVERY.PLACED }; },
  };
}

test('kosmos#9486: no prompt due, no fresh read; two due, one fresh read handed to both sends', async () => {
  const quiet = harness([card('a', 40), card('b', 60)], [card('a', 41)]);
  await tick(new Map(), new Map(), quiet.read, quiet.fresh, ON, quiet.send);
  assert.equal(quiet.seen.reads, 1);
  assert.equal(quiet.seen.fresh, 0, 'a minute with nothing due read the board');
  const liveRoster = [card('a', 91), card('b', 92)];   // still over the threshold at the send
  const due = harness([card('a', 90), card('b', 92)], liveRoster);
  const bands = new Map();
  await tick(bands, new Map(), due.read, due.fresh, ON, due.send);
  assert.equal(due.seen.fresh, 1, 'two prompts read the board twice');
  assert.deepEqual(due.seen.sent.map((s) => s.session), [S.a, S.b]);
  assert.ok(due.seen.sent.every((s) => s.roster === liveRoster), 'a send was not handed the fresh reading');
  assert.equal(bands.get(S.a), 90, 'a placed prompt did not advance its band');
});

test('kosmos#9486: a fresh read that fails reaches nothing and leaves the band, so the next minute retries', async () => {
  const h = harness([card('a', 90)], new Error('tmux'));
  const bands = new Map();
  const out = await tick(bands, new Map(), h.read, h.fresh, ON, h.send);
  assert.equal(h.seen.sent.length, 0, 'it typed with no fresh reading');
  assert.equal(out.prompted[0].verdict, chat.DELIVERY.COULD_NOT);
  assert.equal(bands.has(S.a), false, 'a prompt that reached nothing advanced the band');
  const line = require('./engine/autohandoff-sweep').promptLogLine(out.prompted[0]);
  assert.match(line, /could not be typed \(the agents could not be read just before sending\)/, line);
});

test('kosmos#9486: an agent whose fresh fill is under the threshold (handed off since the reading) is not prompted', async () => {
  const h = harness([card('a', 90), card('b', 92)], [card('a', 12), card('b', 93)]);
  const bands = new Map();
  const out = await tick(bands, new Map(), h.read, h.fresh, ON, h.send);
  assert.deepEqual(h.seen.sent.map((s) => s.session), [S.b], 'the fresh session was asked for a handoff');
  const a = out.prompted.find((p) => p.session === S.a);
  assert.equal(a.verdict, chat.DELIVERY.COULD_NOT);
  assert.match(require('./engine/autohandoff-sweep').promptLogLine(a), /no longer over the threshold/);
  assert.equal(bands.has(S.a), false);
  /* Gone from the fresh reading: not prompted either. */
  const gone = harness([card('a', 90)], []);
  await tick(new Map(), new Map(), gone.read, gone.fresh, ON, gone.send);
  assert.equal(gone.seen.sent.length, 0);
});

test('kosmos#9486: off, or no shared reading, the tick reads nothing and sends nothing', async () => {
  const off = harness([card('a', 90)], [card('a', 90)]);
  assert.equal(await tick(new Map(), new Map(), off.read, off.fresh, () => ({ autohandoff: { enabled: false } }), off.send), null);
  assert.equal(off.seen.reads + off.seen.fresh + off.seen.sent.length, 0);
  const none = harness(null, [card('a', 90)]);
  assert.equal(await tick(new Map(), new Map(), none.read, none.fresh, ON, none.send), null);
  assert.equal(none.seen.fresh + none.seen.sent.length, 0);
});

test('kosmos#9486: a tick still waiting on the reading is not joined by the next', async () => {
  let release;
  const waiting = new Promise((r) => { release = r; });
  let reads = 0;
  const slow = async () => { reads += 1; await waiting; return []; };
  const first = tick(new Map(), new Map(), slow, () => [], ON, () => ({}));
  try {
    const second = await Promise.race([tick(new Map(), new Map(), slow, () => [], ON, () => ({})), new Promise((r) => setTimeout(() => r('timeout'), 50))]);
    assert.equal(second, null, 'the second tick was not refused at once');
    assert.equal(reads, 1, 'the second tick asked for a reading too');
  } finally { release(); await first; }
});

test('kosmos#9486: the minute timer runs autohandoffTick, and its decision reading is the shared one', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const ahSweep = setInterval\(async \(\) => \{\s*try \{ await autohandoffTick\(autohandoffBands, autohandoffPostAsked\); \}/);
  assert.match(src, /async function autohandoffTick\(bands, postAsked, read = sweepRosterWait, fresh = safeRoster,/);
});

/* kosmos#11532: the tick tells the rooms once per climb, on its first prompt whatever its delivery, with the card's
   display name and (kosmos#12016) why Kosmos cannot restart it; not on a retry or a higher band; and not at all for an agent whose fresh fill is under the
   threshold (it handed off since the reading), whose next climb is then told. */
test('kosmos#11532: for an agent Kosmos cannot restart (kosmos#12016), tell runs once per climb on the first prompt, delivered or not, with the name and why', async () => {
  const told = [];
  const tell = (session, name, why) => { told.push({ session, name, why }); return 1; };   // 1: one room took it
  const bands = new Map();
  const climb = new Map();
  const lost = harness([card('a', 85)], [card('a', 86)]);
  const busy = (session, text, roster) => { lost.seen.sent.push({ session, roster }); return { state: chat.DELIVERY.COULD_NOT, because: 'busy' }; };
  await tick(bands, new Map(), lost.read, lost.fresh, ON, busy, tell, climb);
  assert.equal(lost.seen.sent.length, 1, 'control: the prompt was tried and held');
  /* Under tests the board restarts nobody (no live execution), so the note says that, in autorestartOffWhy's words. */
  assert.equal(told.length, 1, 'a held first prompt told nobody');
  assert.equal(told[0].session, S.a);
  assert.equal(told[0].name, BASE.a.name);
  assert.match(told[0].why, /^(automatic restarts are (off|switched off) on this computer|Kosmos does not restart agents on Windows)$/);
  const retry = harness([card('a', 87)], [card('a', 87)]);
  await tick(bands, new Map(), retry.read, retry.fresh, ON, retry.send, tell, climb);
  assert.equal(retry.seen.sent.length, 1, 'the retry was not sent (control: the tick ran)');
  const higher = harness([card('a', 91)], [card('a', 91)]);
  await tick(bands, new Map(), higher.read, higher.fresh, ON, higher.send, tell, climb);
  assert.equal(higher.seen.sent.length, 1, 'the 90 band was not prompted (control: the tick ran)');
  assert.equal(told.length, 1, 'the retry or the 90 band of the same climb told the rooms again');
});

test('kosmos#11532: an agent that handed off since the reading is not told, and its next climb is', async () => {
  const told = [];
  const tell = (session) => { told.push(session); return 1; };
  const climb = new Map();
  const gone = harness([card('a', 90)], [card('a', 12)]);
  await tick(new Map(), new Map(), gone.read, gone.fresh, ON, gone.send, tell, climb);
  assert.equal(gone.seen.sent.length, 0, 'control: the prompt was refused on the fresh fill');
  assert.deepEqual(told, [], 'a note was posted for an agent that had just handed off');
  assert.equal(climb.has(S.a), false, 'the untold climb was kept as told');
  const next = harness([card('a', 88)], [card('a', 88)]);
  await tick(new Map(), new Map(), next.read, next.fresh, ON, next.send, tell, climb);
  assert.deepEqual(told, [S.a], 'the next climb was not told');
});

test('kosmos#11532: a tell that reached no room leaves the climb untold, so the next prompt of the climb tells', async () => {
  const calls = [];
  let rooms = 0;
  const tell = (session) => { calls.push(session); return rooms; };
  const bands = new Map();
  const climb = new Map();
  const first = harness([card('a', 86)], [card('a', 86)]);
  await tick(bands, new Map(), first.read, first.fresh, ON, first.send, tell, climb);
  assert.deepEqual(calls, [S.a]);
  assert.equal(climb.has(S.a), false, 'a climb no room heard of was kept as told');
  rooms = 1;   // it joined a project
  const higher = harness([card('a', 91)], [card('a', 91)]);
  await tick(bands, new Map(), higher.read, higher.fresh, ON, higher.send, tell, climb);
  assert.deepEqual(calls, [S.a, S.a], 'the next prompt of an untold climb did not tell');
  assert.equal(climb.has(S.a), true);
});

test('kosmos#11532: an agent the fresh reading no longer lists is not told, by its session name or any other', async () => {
  const calls = [];
  const climb = new Map();
  const gone = harness([card('a', 90), card('b', 92)], [card('b', 92)]);
  await tick(new Map(), new Map(), gone.read, gone.fresh, ON, gone.send, (session) => { calls.push(session); return 1; }, climb);
  assert.deepEqual(calls, [S.b], 'a note went out for an agent removed since the reading (control: b was told)');
  assert.equal(climb.has(S.a), false);
});

test('kosmos#11532: a failed fresh read or an unreadable fill tells nobody, as it sends nothing', async () => {
  const calls = [];
  const tell = (session) => { calls.push(session); return 1; };
  const climb = new Map();
  const failed = harness([card('a', 90)], new Error('tmux'));
  await tick(new Map(), new Map(), failed.read, failed.fresh, ON, failed.send, tell, climb);
  const unread = Object.assign({}, card('b', 0), { context: { percent: null } });
  const blank = harness([card('b', 92)], [unread]);
  await tick(new Map(), new Map(), blank.read, blank.fresh, ON, blank.send, tell, climb);
  assert.equal(failed.seen.fresh + blank.seen.fresh, 2, 'control: both ticks read fresh');
  assert.equal(failed.seen.sent.length + blank.seen.sent.length, 0, 'control: neither prompt was sent');
  assert.deepEqual(calls, [], 'a note went out on a reading that could not confirm the fill');
  assert.equal(climb.size, 0, 'an untold climb was kept as told');
});

test('kosmos#11532: a card with no name is told namelessly, and a tell that throws costs the other agents nothing', async () => {
  const calls = [];
  const climb = new Map();
  const nameless = Object.assign({}, card('a', 90));
  delete nameless.name;
  const h = harness([card('a', 90), card('b', 92)], [nameless, card('b', 92)]);
  const tell = (session, name) => { calls.push([session, name]); if (session === S.a) throw new Error('rooms'); return 1; };
  await tick(new Map(), new Map(), h.read, h.fresh, ON, h.send, tell, climb);
  assert.equal(h.seen.sent.length, 2, 'control: both prompts were sent');
  assert.deepEqual(calls, [[S.a, ''], [S.b, BASE.b.name]], 'a nameless card was told by its session name, or b was skipped');
  assert.equal(climb.has(S.a), false, 'a climb whose tell threw was kept as told');
  assert.equal(climb.has(S.b), true);
});

test('kosmos#11532: the tick defaults to the real tell and its own told map', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /send = chat\.deliverAutomatic, tell = autohandoffTellRooms, told = autohandoffTold, pending = autorestartPending, restarts = autorestartOn\(\), gaveUp = autorestartGivenUp, held = autorestartHeld, linked = linkedCardWithoutJob\)/);   // kosmos#11999, kosmos#12016
});

/* kosmos#11532: the real tell, end to end through projects and messages: one Kosmos note in each active room the agent
   is on, with cannotRestartNote's words; none in a room it is not on, and none in an archived one. */
test('kosmos#11532: autohandoffTellRooms writes the note as Kosmos into each active room the agent is on', () => {
  const projects = require('./engine/projects');
  const messages = require('./engine/messages');
  const { _autohandoffTellRoomsForTest: tellRooms } = require('./server');
  const folder = (n) => { const d = path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'f-' + n); fs.mkdirSync(d, { recursive: true }); return d; };
  const on = projects.create({ name: 'On', folder: folder('on'), agents: [S.a] });
  const other = projects.create({ name: 'Other', folder: folder('other'), agents: [S.b] });
  const old = projects.create({ name: 'Old', folder: folder('old'), agents: [S.a] });
  projects.edit(old.id, { archived: true });
  const why = 'it is not a Claude agent';
  assert.equal(tellRooms(S.a, 'Dana', why), 1, 'it did not count the one room it wrote');
  const notes = (messages.record().rows || []).filter((r) => r && r.kind === 'note' && /cannot restart Dana by itself: it is not a Claude agent/.test(String(r.text)));
  assert.deepEqual(notes.map((r) => r.project), [on.id], 'the note went to the wrong rooms');
  assert.equal(notes[0].from, 'kosmos');
  assert.equal(notes[0].text, require('./engine/autohandoff-sweep').cannotRestartNote('Dana', why));
  /* kosmos#12016: no reason (Kosmos restarts it itself) writes nothing anywhere. */
  const before = (messages.record().rows || []).length;
  assert.equal(tellRooms(S.a, 'Dana', ''), 0, 'a note was counted for an agent Kosmos restarts itself');
  assert.equal((messages.record().rows || []).length, before, 'a note was written for an agent Kosmos restarts itself');
});

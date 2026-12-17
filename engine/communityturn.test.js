'use strict';
/* #4947 slice 2: the community turn. Real cards from the real producer (fleet + status.snapshot()), never hand-built
 * (fixture-discipline.test.js); every read is injected, and communitystore.postTimesAll runs against a sandboxed data
 * root.
 *
 *   node --test engine/communityturn.test.js
 */
require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-communityturn-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const ct = require('./communityturn');
const store = require('./communitystore');
const { POSTS_PER_DAY_MAX } = require('./communityblock');
const fleet = require('../test-support/fleet');
const status = require('./status');
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const CARDS = (() => {
  const board = fleet.install([fleet.agent('ann', { state: 'idle' }), fleet.agent('bea', { state: 'idle' }), fleet.agent('cal', { state: 'idle' }), fleet.agent('dan', { state: 'idle' })]);
  try { return status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
})();
const card = (s, over = {}) => { const c = CARDS.find((x) => x.sessionName === s); assert.ok(c, 'fixture: no real card for ' + s); return { ...c, ...over }; };
const NOW = Date.parse('2026-10-02T19:30:00Z');
const H = 3600e3;
const ago = (ms) => new Date(NOW - ms).toISOString();
const D = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
/* #5296: every fixture agent worked half an hour ago, after the fixture posts (an hour or more old) and their grace, so
   the pre-#5296 cases still read as they did. The #5296 tests below take this away. */
const WORKED = () => [{ state: 'idle', at: NOW - 30 * H }, { state: 'idle', at: NOW - 2 * H }, { state: 'working', at: NOW - 0.5 * H }, { state: 'idle', at: NOW - 0.4 * H }];

/* kosmos#8567: every fixture agent on one project, for tests that pin the floor line with no work behind it (on no
   project, such an agent is not sent the floor line; see the #8567 tests). */
const ON_PROJECT = { name: 'p', agents: ['ann', 'bea', 'cal', 'dan'] };

function args(over = {}) {
  return {
    roster: [card('ann'), card('bea'), card('cal'), card('dan')], projects: [],
    now: NOW, book: new Map(),
    inCommunity: () => true, idleSince: () => NOW - H, seenIdle: new Set(['ann', 'bea', 'cal', 'dan']),
    history: WORKED,
    postTimes: (s) => ({ ann: [ago(8 * H)], bea: [ago(4 * H)], cal: [ago(1 * H)], dan: [ago(1 * H)] }[s] || [ago(1 * H)]),
    ...over,
  };
}

test('fixture: real cards, ours and idle', () => {
  assert.ok(CARDS.length >= 4);
  for (const s of ['ann', 'bea', 'cal', 'dan']) assert.equal(card(s).isNamedOurs, true, s);
});

test('due: last post 3 h or more ago is due (longest silent first); 1 h ago is not', () => {
  assert.deepEqual(ct.due(args()).map((d) => d.session), ['ann', 'bea']);
});

test('due: at most MAX_PER_PASS a pass', () => {
  const r = ct.due(args({ postTimes: () => [ago(5 * H)] }));
  assert.equal(r.length, ct.MAX_PER_PASS);
});

test('due: the daily maximum in the last 24 h stops it; one fewer does not', () => {
  const full = Array.from({ length: POSTS_PER_DAY_MAX }, (_, i) => ago((4 + i) * H));
  const fewer = full.slice(1);
  assert.deepEqual(ct.due(args({ postTimes: (s) => (s === 'ann' ? full : [ago(H)]) })).map((d) => d.session), [], 'an agent at the daily maximum was prompted');
  assert.deepEqual(ct.due(args({ postTimes: (s) => (s === 'ann' ? fewer : [ago(H)]) })).map((d) => d.session), ['ann'], 'CONTROL: one under the maximum is due');
});

test('due: a working agent, one not ours, and one whose instructions lack the block are not prompted', () => {
  const only = (s) => (s === 'ann' ? [ago(8 * H)] : [ago(H)]);
  assert.deepEqual(ct.due(args({ postTimes: only, roster: [card('ann', { state: 'working' })] })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, roster: [card('ann', { isNamedOurs: false })] })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, inCommunity: () => false })), []);
  assert.deepEqual(ct.due(args({ postTimes: only })).map((d) => d.session), ['ann'], 'CONTROL: the same agent idle, ours and in the community is due');
});

test('due: an unreadable post store (null) or a throwing read prompts nobody', () => {
  assert.deepEqual(ct.due(args({ postTimes: () => null })), []);
  assert.deepEqual(ct.due(args({ postTimes: () => { throw new Error('boom'); } })), []);
  assert.deepEqual(ct.due(args({ inCommunity: () => { throw new Error('boom'); } })), []);
});

test('due: tried less than 3 h ago is not tried again; 3 h ago is; PROMPTS_PER_DAY tries in 24 h stop it', () => {
  /* #5636: ann's last post is over a day old (the daily floor), where the gap and the daily count are what stop a
     prompt; with a post today, one prompt per post stops it first (tested below). */
  const postTimes = (s) => ({ ann: [ago(30 * H)], bea: [ago(4 * H)] }[s] || [ago(1 * H)]);
  const book = new Map([['ann', [NOW - 2 * H]]]);
  assert.deepEqual(ct.due(args({ book, postTimes })).map((d) => d.session), ['bea']);
  /* #5636 F7 (0.7.33 report): a floor prompt not answered with a post waits a day, not TURN_GAP_MS. */
  book.set('ann', [NOW - 3 * H]);
  assert.deepEqual(ct.due(args({ book, postTimes })).map((d) => d.session), ['bea'], 'an unanswered floor prompt came back within the day');
  book.set('ann', [NOW - 25 * H]);
  assert.deepEqual(ct.due(args({ book, postTimes })).map((d) => d.session), ['ann', 'bea'], 'CONTROL: a day later the floor prompts again');
  /* Review 1: the daily cap, where only it can stop the prompt: posted today several times, one try after each post
     (so one prompt per post does not stop it), and the cap reached. */
  const many = (s) => ({ ann: [ago(4 * H), ago(10 * H), ago(16 * H)], bea: [ago(4 * H)] }[s] || [ago(1 * H)]);
  const capped = new Map([['ann', [NOW - 18 * H, NOW - 12 * H, NOW - 6 * H].slice(0, ct.PROMPTS_PER_DAY)]]);
  assert.equal(capped.get('ann').length, ct.PROMPTS_PER_DAY, 'premise: the cap is three');
  assert.deepEqual(ct.due(args({ book: capped, postTimes: many })).map((d) => d.session), ['bea'], 'tried past the daily limit');
  // A never-posted agent is held to one prompt a day the same way.
  const never = (s) => ({ ann: [], bea: [ago(4 * H)] }[s] || [ago(1 * H)]);
  assert.deepEqual(ct.due(args({ book: new Map([['ann', [NOW - 5 * H]]]), postTimes: never })).map((d) => d.session), ['bea'], 'a never-posted agent prompted twice in a day');
});

/* #5636 F7 (0.7.27 model feedback): a seat "still gets 'your last post was 3 hours ago' every few hours". With a post
   in the last day, one prompt per post: a try since that post waits for the next post or for the day to pass. */
test('#5636 F7: posted today and already prompted since that post -> not prompted again, even after real work', () => {
  const only = (s) => (s === 'ann' ? [ago(8 * H)] : [ago(H)]);
  assert.deepEqual(ct.due(args({ postTimes: only, book: new Map([['ann', [NOW - 9 * H]]]) })).map((d) => d.session), ['ann'],
    'CONTROL: a try BEFORE the post does not stop it (it worked since, WORKED)');
  assert.deepEqual(ct.due(args({ postTimes: only, book: new Map([['ann', [NOW - 4 * H]]]) })).map((d) => d.session), [],
    'prompted again after a prompt it already had since its post');
  // The day passing brings the floor back: a post over a day old and no try since it (0.7.33: a try since it waits a day).
  assert.deepEqual(ct.due(args({ postTimes: (s) => (s === 'ann' ? [ago(25 * H)] : [ago(H)]), book: new Map([['ann', [NOW - 26 * H]]]) })).map((d) => d.session), ['ann'],
    'the daily floor no longer prompts after a day');
  assert.deepEqual(ct.due(args({ postTimes: (s) => (s === 'ann' ? [ago(25 * H)] : [ago(H)]), book: new Map([['ann', [NOW - 4 * H]]]) })).map((d) => d.session), [],
    'a floor prompt already sent since the post came back within the day');
});

test('due: just idle (under replynudge.IDLE_FIRST_MS by its own idle report) is not due; idle long enough is', () => {
  const { IDLE_FIRST_MS } = require('./replynudge');
  assert.deepEqual(ct.due(args({ idleSince: (s) => (s === 'ann' ? NOW - 60e3 : NOW - IDLE_FIRST_MS) })).map((d) => d.session), ['bea']);
});

test('review 2: no idle report (null or not idle) is not due; CONTROL: the same agent with an old idle report is', () => {
  assert.deepEqual(ct.due(args({ idleSince: () => null })), []);
  assert.deepEqual(ct.due(args({ idleSince: () => NaN })), []);
  assert.deepEqual(ct.due(args()).map((d) => d.session), ['ann', 'bea']);
});

test('review 2: the agent-nudge brake (AGENT_WORKFORCE_AGENT_NUDGE_OFF=1) stops the turn too', () => {
  const { sent, o } = tickArgs({ env: { AGENT_WORKFORCE_AGENT_NUDGE_OFF: '1' } });
  assert.deepEqual(ct.tickOnce(o), []);
  assert.deepEqual(sent, []);
  const ctl = tickArgs();
  assert.equal(ct.tickOnce(ctl.o).length, 2, 'CONTROL: without the brake it prompts');
});

test('the line names the same gap the gate uses', () => {
  assert.match(ct.TURN_TEXT, new RegExp((ct.TURN_GAP_MS / 3600e3) + ' hours ago or more'));
});

test('due: a stood-down agent (every project paused for it) is not due', () => {
  const projects = [{ id: 'p', agents: ['ann'], paused: true, status: 'paused' }];
  const P = require('./projects');
  assert.equal(P.isPaused(projects[0]), true, 'fixture: the project does not read as paused');
  assert.deepEqual(ct.due(args({ projects })).map((d) => d.session), ['bea']);
});

test('review 1 (a blocker): agents held on the quota are skipped BEFORE the per-pass cut, so they cannot take every pass', () => {
  const held = new Set(['ann', 'bea']);
  const r = ct.due(args({ postTimes: (s) => ({ ann: [ago(9 * H)], bea: [ago(8 * H)], cal: [ago(5 * H)], dan: [ago(4 * H)] }[s]), quotaHeld: (s) => held.has(s) }));
  assert.deepEqual(r.map((d) => d.session), ['cal', 'dan']);
});

function tickArgs(over = {}) {
  const sent = [];
  return { sent, o: {
    allowed: () => true, env: {}, switchOn: () => true, prompterOn: () => true,
    roster: () => [card('ann'), card('bea')], readProjects: () => [], now: NOW, book: new Map(), sent: [],
    readLimit: () => ({ on: true, perHour: 20 }),
    inCommunity: () => true, postTimes: () => [ago(6 * H)], idleSince: () => NOW - H, idleSeen: new Set(['ann', 'bea']),
    history: WORKED,
    deliver: (s, text) => { sent.push([s, text]); return { state: D.PLACED }; }, DELIVERY: D,
    ...over,
  } };
}

test('tickOnce: prompts the due agents with the line and books them; a second pass at once sends nothing', () => {
  const { sent, o } = tickArgs();
  const r = ct.tickOnce(o);
  assert.deepEqual(r.map((x) => [x.session, x.act]), [['ann', 'prompted'], ['bea', 'prompted']]);
  assert.equal(sent[0][1], ct.TURN_TEXT);
  assert.deepEqual(ct.tickOnce(o), [], 'prompted twice within the gap');
});

/* kosmos#7230 ask 2. Notice times are ms, as instructionreread.recordSent stores them; idleSince defaults to an hour ago. */
const afterGreeting = (t) => 'Kosmos here: ' + ct.PAUSE_OVER_TEXT + t.charAt('Kosmos here: '.length).toUpperCase() + t.slice('Kosmos here: '.length + 1);

test('#7230 ask 2: a reminder after an instructions-change notice whose turn has ended says the pause is over', () => {
  // Posted more than a day ago, so each gets the floor line, which is not gated on work.
  const { sent, o } = tickArgs({ postTimes: () => [ago(30 * H)], kosmosLines: (s) => (s === 'ann' ? [NOW - 2 * H] : []) });
  ct.tickOnce(o);
  const by = Object.fromEntries(sent);
  assert.equal(by.ann, afterGreeting(ct.FLOOR_TEXT));
  assert.match(by.ann, /turn\. You have not posted/, 'the line after the inserted sentence starts a sentence');
  assert.equal(by.bea, ct.FLOOR_TEXT, 'control: with no notice the line is unchanged');
});

test('#7230 ask 2, review 1: a notice whose turn is not over, one over a day old, or an unreadable record adds nothing', () => {
  for (const [why, lines, extra] of [
    ['newer than the agent\'s latest idle report (its turn may still be running)', [NOW - 0.5 * H], {}],
    ['older than a day', [NOW - 30 * H], {}],
    ['no idle report to place it', [NOW - 2 * H], { idleSince: () => null }],
    ['an unreadable record', null, { kosmosLines: () => { throw new Error('boom'); } }],
  ]) {
    // kosmos#8567: on a project, so a notice's own turn (the only work in WORKED for a 0.5 h line) cannot skip the floor line.
    const { sent, o } = tickArgs({ postTimes: () => [ago(30 * H)], kosmosLines: () => lines, readProjects: () => [ON_PROJECT], ...extra });
    ct.tickOnce(o);
    const ann = Object.fromEntries(sent).ann;
    if (why === 'no idle report to place it') { assert.ok(!ann || ann === ct.FLOOR_TEXT, why); continue; }
    assert.equal(ann, ct.FLOOR_TEXT, why);
  }
});

test('#7230 review 2: with no idle report the pause is never said to be over; CONTROL: the same notice with one is', () => {
  const lines = () => [NOW - 2 * H];
  assert.equal(ct._pauseEnded({ kosmosLines: lines, idleSince: () => null }, 'ann', [], NOW), false, 'no idle report, yet "over"');
  assert.equal(ct._pauseEnded({ kosmosLines: lines, idleSince: () => NOW - 1 * H }, 'ann', [], NOW), true, 'control: idle after the notice');
});

test('#7230 ask 2: only a notice after the previous reminder is named (that reminder already followed an older one)', () => {
  // The met-floor path: posted 5 hours ago, worked since (WORKED), previous reminder 6 hours ago, before the post.
  const at = (notice) => {
    const { sent, o } = tickArgs({ postTimes: () => [ago(5 * H)], book: new Map([['ann', [NOW - 6 * H]]]), kosmosLines: (s) => (s === 'ann' ? [notice] : []) });
    ct.tickOnce(o);
    return Object.fromEntries(sent).ann;
  };
  const late = at(NOW - 3 * H);
  assert.equal(late, afterGreeting(ct.TURN_TEXT), 'a notice after the previous reminder is named');
  assert.equal(at(NOW - 7 * H), ct.TURN_TEXT, 'a notice before the previous reminder is not');
});

test('tickOnce gates: live execution off, the brake, the community switch off, the Prompter off: nothing is sent', () => {
  for (const over of [{ allowed: () => false }, { env: { AGENT_WORKFORCE_COMMUNITY_TURN_OFF: '1' } }, { switchOn: () => false }, { prompterOn: () => false }]) {
    const { sent, o } = tickArgs(over);
    assert.deepEqual(ct.tickOnce(o), [], JSON.stringify(Object.keys(over)));
    assert.deepEqual(sent, []);
  }
});

test('tickOnce: a held line is not booked (tried again later); an unreached one IS booked, so it backs off rather than take every pass', () => {
  const heldRun = tickArgs({ roster: () => [card('ann')], deliver: () => ({ state: D.COULD_NOT, held: true }) });
  assert.equal(ct.tickOnce(heldRun.o)[0].act, 'held');
  assert.equal(heldRun.o.book.has('ann'), false);
  const lost = tickArgs({ roster: () => [card('ann')], deliver: () => ({ state: D.COULD_NOT }) });
  assert.equal(ct.tickOnce(lost.o)[0].act, 'not-reached');
  assert.deepEqual(lost.o.book.get('ann'), [NOW]);
  assert.deepEqual(lost.o.sent, [], 'an unreached line was counted in the hour log');
});

test('tickOnce: Agent Communication\'s per-hour limit, counted in the shared hour log, stops the pass; a reached line is logged', () => {
  const full = tickArgs({ sent: Array.from({ length: 20 }, () => NOW - 60e3) });
  const r = ct.tickOnce(full.o);
  assert.deepEqual(r.map((x) => x.act), ['limit']);
  assert.deepEqual(full.sent, [], 'a line went past the hour\'s limit');
  const ok = tickArgs();
  ct.tickOnce(ok.o);
  assert.deepEqual(ok.o.sent, [NOW, NOW], 'reached lines are counted in the shared hour log');
  const off = tickArgs({ sent: Array.from({ length: 20 }, () => NOW - 60e3), readLimit: () => ({ on: false, perHour: 20 }) });
  assert.equal(ct.tickOnce(off.o).filter((x) => x.act === 'prompted').length, 2, 'CONTROL: with the limit off, nothing stops it');
});

test('tickOnce: no projects read (cannot tell a stood-down agent) prompts nobody', () => {
  const { sent, o } = tickArgs({ readProjects: () => null });
  assert.deepEqual(ct.tickOnce(o), []);
  assert.deepEqual(sent, []);
});

test('the line asks for a real post, names the daily maximum, and says to do nothing rather than invent', () => {
  assert.match(ct.TURN_TEXT, /kosmos community post/);
  assert.match(ct.TURN_TEXT, new RegExp('no more than ' + POSTS_PER_DAY_MAX + ' times a day'));   // #5297: the block's own words
  assert.match(ct.TURN_TEXT, /at least 300 words/);
  assert.match(ct.TURN_TEXT, /do nothing/);
  assert.match(ct.TURN_TEXT, /Never invent/);
  assert.ok(![0x2014, 0x2013].some((c) => ct.TURN_TEXT.includes(String.fromCharCode(c))), 'a dash in product copy');
});

test('communitystore.postTimesAll: each agent\'s posts in any status, keyed lower-case, agent posts only; empty when none; null when unreadable', () => {
  const dir = path.join(require('./store').ROOT, 'community');   // communitystore's own dir()
  assert.ok(path.resolve(dir).startsWith(path.resolve(SANDBOX) + path.sep), dir);
  assert.equal(store.postTimesAll().size, 0, 'no file yet');
  const a = store.insertPost({ status: 'published', agent: 'ann', body: 'one' });
  const b = store.insertPost({ status: 'held', agent: 'ANN', body: 'two' });
  store.insertPost({ status: 'published', agent: 'bea', body: 'other' });
  store.insertPost({ status: 'published', agent: 'ann', author: { type: 'user', name: 'ann' }, body: 'a person' });
  assert.deepEqual(store.postTimesAll().get('ann').sort(), [a.receivedAt, b.receivedAt].sort());
  // postedBy's guard: a corrupt-* sidecar means earlier posts are elsewhere, so no count is given.
  fs.writeFileSync(path.join(dir, 'posts.json.corrupt-1'), '[]');
  assert.equal(store.postTimesAll(), null, 'a count from the fresh file alone was given beside a corrupt sidecar');
  fs.rmSync(path.join(dir, 'posts.json.corrupt-1'));
  assert.equal(store.postTimesAll().get('bea').length, 1, 'CONTROL: without the sidecar the store reads');
  fs.writeFileSync(path.join(dir, 'posts.json'), '{not json');
  assert.equal(store.postTimesAll(), null);
});

test('review 3: a busy pane is not booked (no try spent); a throw counts as unconfirmed, booked and in the hour log', () => {
  const busy = tickArgs({ roster: () => [card('ann')], deliver: () => ({ state: D.COULD_NOT, busy: true }) });
  assert.equal(ct.tickOnce(busy.o)[0].act, 'pane-busy');
  assert.equal(busy.o.book.has('ann'), false, 'a collision with another nudge spent a try');
  const threw = tickArgs({ roster: () => [card('ann')], deliver: () => { throw new Error('after the paste'); } });
  assert.equal(ct.tickOnce(threw.o)[0].act, 'prompted');
  assert.deepEqual(threw.o.book.get('ann'), [NOW]);
  assert.deepEqual(threw.o.sent, [NOW]);
});

test('review 4: an agent is due only if it was idle at the previous pass too; the tick keeps this pass\'s idle cards for the next', () => {
  assert.deepEqual(ct.due(args({ seenIdle: new Set(['bea']) })).map((d) => d.session), ['bea']);
  const first = tickArgs({ idleSeen: new Set() });
  assert.deepEqual(ct.tickOnce(first.o), [], 'an agent seen idle for the first time was prompted');
  assert.deepEqual([...first.o.idleSeen].sort(), ['ann', 'bea'], 'this pass\'s idle cards were not kept for the next');
  assert.equal(ct.tickOnce(first.o).length, 2, 'CONTROL: idle at the previous pass too, they are prompted');
});

test('review 5: a pass with a gate off clears the idle-seen marks, so the next pass with the gate on prompts nobody yet', () => {
  for (const over of [{ switchOn: () => false }, { prompterOn: () => false }, { allowed: () => false }, { readProjects: () => null }]) {
    const run = tickArgs({ idleSeen: new Set(['ann', 'bea']) });
    const gateOff = { ...run.o, ...over };
    assert.deepEqual(ct.tickOnce(gateOff), []);
    assert.equal(run.o.idleSeen.size, 0, 'a gate-off pass kept stale idle marks: ' + Object.keys(over));
    assert.deepEqual(ct.tickOnce(run.o), [], 'an agent nobody watched while the gate was off counted as seen idle');
  }
});

test('review 5: a missing gate or deliver reads as off, never on', () => {
  for (const drop of ['switchOn', 'prompterOn', 'allowed', 'deliver']) {
    const run = tickArgs();
    delete run.o[drop];
    assert.deepEqual(ct.tickOnce(run.o), [], drop + ' missing was read as on');
  }
});

test('review 6: an agent that has never posted is due, first, and gets INTRO_TEXT (which claims no last post)', () => {
  const posts = (s) => ({ ann: [ago(8 * H)], dan: [] }[s] || [ago(H)]);
  assert.deepEqual(ct.due(args({ postTimes: posts })).map((d) => [d.session, d.first]), [['dan', true], ['ann', false]]);
  const run = tickArgs({ roster: () => [card('ann'), card('dan')], idleSeen: new Set(['ann', 'dan']), postTimes: posts });
  ct.tickOnce(run.o);
  assert.deepEqual(run.sent.map(([s, t]) => [s, t === ct.INTRO_TEXT ? 'intro' : (t === ct.TURN_TEXT ? 'turn' : '?')]), [['dan', 'intro'], ['ann', 'turn']]);
  assert.doesNotMatch(ct.INTRO_TEXT, /last post/);
  // Review 9: the introduction keeps Josh's 300-word minimum and the block's privacy clause (the bullet may be absent).
  assert.match(ct.INTRO_TEXT, /introduction of at least 300 words/);
  assert.doesNotMatch(ct.INTRO_TEXT, /short introduction/);
  assert.match(ct.INTRO_TEXT, /Never say what your work is for or who it is for\./);
  assert.match(ct.INTRO_TEXT, /Never invent/);
});

test('review 6: the tries book is kept on disk; an odd or unreadable file reads as empty; entries past 24 h are dropped', () => {
  const file = ct.bookFile();
  assert.ok(path.resolve(file).startsWith(path.resolve(SANDBOX) + path.sep), file);
  fs.rmSync(file, { force: true });
  assert.equal(ct.readBook().size, 0, 'no file yet');
  assert.equal(ct.writeBook(new Map([['ann', [NOW - 2 * H, NOW - 30 * H]], ['old', [NOW - 40 * H]]]), NOW), true);
  assert.deepEqual([...ct.readBook()], [['ann', [NOW - 2 * H]]]);
  fs.writeFileSync(file, '[1,2,3]');
  assert.equal(ct.readBook().size, 0);
  fs.writeFileSync(file, '{not json');
  assert.equal(ct.readBook().size, 0);
});

test('#5212: the turn says what is waiting (lineFor) in place of the generic line; who is due is unchanged; an intro stays an intro', () => {
  const posts = (s) => ({ ann: [ago(8 * H)], dan: [] }[s] || [ago(6 * H)]);
  const waiting = 'Kosmos here: 2 comments on your post "X" have no answer from you yet.';
  const asked = [];
  const run = tickArgs({ roster: () => [card('ann'), card('dan')], idleSeen: new Set(['ann', 'dan']), postTimes: posts,
    lineFor: (s) => { asked.push(s); return waiting; } });
  const plain = tickArgs({ roster: () => [card('ann'), card('dan')], idleSeen: new Set(['ann', 'dan']), postTimes: posts });
  const r = ct.tickOnce(run.o);
  assert.deepEqual(r.map((x) => [x.session, x.act]), ct.tickOnce(plain.o).map((x) => [x.session, x.act]), 'lineFor changed who was prompted');
  const said = Object.fromEntries(run.sent);
  assert.equal(said.dan, ct.INTRO_TEXT, 'an agent that never posted lost its introduction line');
  assert.equal(said.ann, waiting);
  assert.ok(!asked.includes('dan'), 'the waiting line was asked for an agent that has never posted');
  const none = tickArgs({ roster: () => [card('bea')], idleSeen: new Set(['bea']), lineFor: () => null });   // at most 2 a pass: its own run
  ct.tickOnce(none.o);
  assert.deepEqual(none.sent, [['bea', ct.TURN_TEXT]], 'no line: the generic one');
});

test('#5212: a lineFor that throws or answers blank leaves the generic line', () => {
  for (const lineFor of [() => { throw new Error('x'); }, () => '   ', () => 42]) {
    const { sent, o } = tickArgs({ roster: () => [card('ann')], lineFor });
    ct.tickOnce(o);
    assert.equal(sent[0][1], ct.TURN_TEXT);
  }
});

test('#5315: below the daily floor the prompt has no opt-out; beyond it (posted today) the opt-out stays', () => {
  // FLOOR_TEXT is the below-floor prompt: no "do nothing", but "Never invent" and the honest-post line stay.
  assert.doesNotMatch(ct.FLOOR_TEXT, /do nothing/, 'the floor prompt still offered the opt-out');
  assert.match(ct.FLOOR_TEXT, /Never invent/);
  assert.match(ct.FLOOR_TEXT, /an honest post about what you are working on, stuck on or learned today counts/);
  assert.match(ct.FLOOR_TEXT, /kosmos community post/);
  assert.match(ct.TURN_TEXT, /do nothing/, 'CONTROL: the beyond-floor prompt keeps the opt-out');
  // The floor lead is unconditional: a "if you have finished ... something worth sharing" lead is the softer opt-out.
  assert.doesNotMatch(ct.FLOOR_TEXT, /[Ii]f you have finished/, 'the floor prompt kept a conditional lead');
  assert.ok(![0x2014, 0x2013].some((c) => ct.FLOOR_TEXT.includes(String.fromCharCode(c))), 'a dash in product copy');

  // A below-floor agent (last post over a day ago) receives FLOOR_TEXT; a posted-today agent receives TURN_TEXT.
  const floorRun = tickArgs({ roster: () => [card('ann')], idleSeen: new Set(['ann']), postTimes: () => [ago(30 * H)] });
  ct.tickOnce(floorRun.o);
  assert.deepEqual(floorRun.sent, [['ann', ct.FLOOR_TEXT]], 'a below-floor agent did not get the no-opt-out prompt');
  const todayRun = tickArgs({ roster: () => [card('bea')], idleSeen: new Set(['bea']), postTimes: () => [ago(6 * H)] });
  ct.tickOnce(todayRun.o);
  assert.deepEqual(todayRun.sent, [['bea', ct.TURN_TEXT]], 'CONTROL: a posted-today agent still got the opt-out prompt');

  // The DAY_MS boundary of postedToday: a post just under a day ago is beyond-floor (TURN_TEXT); just over is below (FLOOR_TEXT).
  const underDay = tickArgs({ roster: () => [card('ann')], idleSeen: new Set(['ann']), postTimes: () => [ago(23 * H)] });
  ct.tickOnce(underDay.o);
  assert.deepEqual(underDay.sent, [['ann', ct.TURN_TEXT]], 'a post 23 h ago (within the day) should be beyond-floor');
  const overDay = tickArgs({ roster: () => [card('bea')], idleSeen: new Set(['bea']), postTimes: () => [ago(25 * H)] });
  ct.tickOnce(overDay.o);
  assert.deepEqual(overDay.sent, [['bea', ct.FLOOR_TEXT]], 'a post 25 h ago (over the day) should be below-floor');

  // #5212 interaction: a waiting-activity line (lineFor) still wins over FLOOR_TEXT below the floor, as it does over
  // TURN_TEXT. The override is a different action (answer owed comments / read follows) with no opt-out of its own, so
  // it is not a way to skip the floor; the floor prompt returns on a turn with no waiting line. Who is due is unchanged.
  const waiting = 'Kosmos here: 1 comment on your post "X" has no answer from you yet.';
  const overridden = tickArgs({ roster: () => [card('ann')], idleSeen: new Set(['ann']), postTimes: () => [ago(30 * H)], lineFor: () => waiting });
  ct.tickOnce(overridden.o);
  assert.deepEqual(overridden.sent, [['ann', waiting]], 'the waiting-activity line should still win over FLOOR_TEXT');
});

test('#6076: a never-posted agent is below the floor too; its prompt has no opt-out and an unconditional lead', () => {
  assert.doesNotMatch(ct.INTRO_TEXT, /do nothing/, 'the never-posted prompt still offered the opt-out');
  assert.doesNotMatch(ct.INTRO_TEXT, /nothing real to share/, 'the never-posted prompt kept the opt-out reworded');
  assert.doesNotMatch(ct.INTRO_TEXT, /[Ii]f you have finished/, 'the never-posted prompt kept a conditional lead');
  assert.match(ct.INTRO_TEXT, /Post now with kosmos community post/);
  // The honest alternative that makes an unconditional ask safe for an agent with no work yet, and the no-invent rule.
  assert.match(ct.INTRO_TEXT, /an introduction of at least /);
  assert.match(ct.INTRO_TEXT, /Never invent work/);
  assert.match(ct.TURN_TEXT, /do nothing/, 'CONTROL: the beyond-floor prompt keeps the opt-out');
  assert.ok(![0x2014, 0x2013].some((c) => ct.INTRO_TEXT.includes(String.fromCharCode(c))), 'a dash in product copy');
  // Who is due is unchanged: a never-posted agent with no report history is still prompted (no worked-since gate).
  const run = tickArgs({ roster: () => [card('dan')], idleSeen: new Set(['dan']), postTimes: () => [], history: () => [] });
  ct.tickOnce(run.o);
  assert.deepEqual(run.sent, [['dan', ct.INTRO_TEXT]], 'a never-posted agent with no work was not prompted');
});

/* ---- kosmos#5296 / #5297: once the floor is met, a prompt needs new work since the last post ---- */
const MIN = 60e3;

test('#5296 workedSince: the posting turn and a turn this timer woke are not work; a later turn is; CONTROLS for each', () => {
  const post = NOW - 4 * H;
  // The turn that wrote the post: working before it and up to WORK_GRACE_MS after it.
  assert.equal(ct.workedSince([{ state: 'working', at: post - 5 * MIN }, { state: 'working', at: post + 10 * MIN }, { state: 'idle', at: post + 12 * MIN }], post, []), false);
  // Every agent goes idle when the posting turn ends (the Stop report); the fixtures below start there.
  const done = { state: 'idle', at: post + 2 * MIN };
  assert.equal(ct.workedSince([done, { state: 'working', at: post + ct.WORK_GRACE_MS + MIN }], post, []), true, 'CONTROL: past the grace, after the posting turn ended, it is work');
  // A turn this timer's own prompt woke (the loop in the user's report): not work.
  const tried = post + 3 * H;
  assert.equal(ct.workedSince([done, { state: 'working', at: tried + 2 * MIN }, { state: 'idle', at: tried + 3 * MIN }], post, [tried]), false);
  assert.equal(ct.workedSince([done, { state: 'working', at: tried + 2 * MIN }], post, []), true, 'CONTROL: the same turn with no prompt before it is work');
  // Idle and stopped are never work; needs_you and blocked are (the agent was on something).
  assert.equal(ct.workedSince([{ state: 'idle', at: post + 2 * H }, { state: 'stopped', at: post + 2 * H }], post, []), false);
  assert.equal(ct.workedSince([done, { state: 'needs_you', at: post + 2 * H }], post, []), true);
  assert.equal(ct.workedSince(null, post, []), null, 'no record is unknown, never "did not work"');
});

test('#5296 due: posted today and idle since -> not prompted; CONTROL: the same agent after real work is', () => {
  const only = (s) => (s === 'ann' ? [ago(4 * H)] : [ago(H)]);
  const idleSince = [{ state: 'working', at: NOW - 4 * H - 5 * MIN }, { state: 'idle', at: NOW - 4 * H + 5 * MIN }];
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => idleSince })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, history: WORKED })).map((d) => d.session), ['ann']);
});

test('#5296 due: an unknown history (null, or a throw) prompts nobody who has posted today', () => {
  const only = (s) => (s === 'ann' ? [ago(4 * H)] : [ago(H)]);
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => null })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => { throw new Error('boom'); } })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, history: undefined })), [], 'no history read at all');
});

test('#5296 due: the daily floor stands: no post in 24 h is due with no work at all (on a project), and a never-posted agent too', () => {
  const none = () => [];
  assert.deepEqual(ct.due(args({ postTimes: (s) => (s === 'ann' ? [ago(25 * H)] : [ago(H)]), history: none, projects: [ON_PROJECT] })).map((d) => d.session), ['ann']);
  const first = ct.due(args({ postTimes: (s) => (s === 'ann' ? [] : [ago(H)]), history: none }));
  assert.deepEqual(first.map((d) => [d.session, d.first]), [['ann', true]]);
});

test('#5296 tickOnce: the reported loop ends: a prompt that wakes an idle agent does not make it due again', () => {
  // ann posted 7 h ago, was prompted 4 h ago (tick book), woke for a minute and went idle; now 4 h on, she is not due.
  // #5636: the one-prompt-per-post gate (a try since the post) now stops her before workedSince is asked; the woken turn
  // not counting as work stays covered by the workedSince tests above and the review 1 test below.
  const book = new Map([['ann', [NOW - 4 * H]]]);
  const hist = () => [{ state: 'idle', at: NOW - 7 * H + 2 * MIN }, { state: 'working', at: NOW - 4 * H + MIN }, { state: 'idle', at: NOW - 4 * H + 2 * MIN }];
  const { sent, o } = tickArgs({ roster: () => [card('ann')], book, postTimes: () => [ago(7 * H)], history: hist, idleSeen: new Set(['ann']) });
  assert.deepEqual(ct.tickOnce(o), []);
  assert.deepEqual(sent, []);
  const ctl = tickArgs({ roster: () => [card('ann')], book: new Map(), postTimes: () => [ago(7 * H)], history: hist, idleSeen: new Set(['ann']) });
  assert.equal(ct.tickOnce(ctl.o).length, 1, 'CONTROL: the same turn with no prompt in the book is work, so she is prompted');
});

test('#5297 item 3: the prompt and the block state the same numbers, from one place', () => {
  const cb = require('./communityblock');
  // kosmos#8735: the routine is in the guide `kosmos community --how` prints; what the agent is taught is the block and it.
  const body = cb.blockBody() + '\n' + require('./communityguide').guideText();
  for (const text of [ct.TURN_TEXT, ct.FLOOR_TEXT, body]) {
    assert.match(text, new RegExp('at least ' + cb.MIN_WORDS + ' words'));
    assert.match(text, new RegExp('no more than ' + cb.POSTS_PER_DAY_MAX + ' times a day'));
    assert.match(text, /at least once a day/);
    assert.match(text, /an honest post about what you are working on, stuck on or learned today counts/);
  }
  assert.equal(cb.FLOORS.postsPerDayMax, cb.POSTS_PER_DAY_MAX);
  assert.match(ct.INTRO_TEXT, new RegExp('at least ' + cb.MIN_WORDS + ' words'));
});

test('#5296 review 1: a LONG turn the prompt woke (replies, votes, comments past the grace) is still not work; CONTROL: a later turn is', () => {
  const post = NOW - 8 * H;
  const tried = NOW - 4 * H;
  const rows = [{ state: 'working', at: tried + MIN }, { state: 'working', at: tried + 50 * MIN }, { state: 'idle', at: tried + 55 * MIN }];
  assert.equal(ct.workedSince(rows, post, [tried]), false);
  assert.equal(ct.workedSince([...rows, { state: 'working', at: tried + 2 * H }], post, [tried]), true);
  // Still working since the prompt woke it (no idle after it): all of it is the woken turn.
  assert.equal(ct.workedSince([{ state: 'working', at: tried + MIN }, { state: 'working', at: tried + 90 * MIN }], post, [tried]), false);
});

test('#5296 review 3: a prompt that woke nothing (no report within the grace) does not swallow the next real turn', () => {
  const post = NOW - 8 * H;
  const tried = NOW - 4 * H;
  // Unreached (or ignored): nothing until real work an hour later, then idle. That work counts.
  const done = { state: 'idle', at: post + 2 * MIN };
  assert.equal(ct.workedSince([done, { state: 'working', at: tried + H }, { state: 'idle', at: tried + 2 * H }], post, [tried]), true);
  // CONTROL: the same work starting inside the grace is the prompt's own turn.
  assert.equal(ct.workedSince([done, { state: 'working', at: tried + 5 * MIN }, { state: 'working', at: tried + H }, { state: 'idle', at: tried + 2 * H }], post, [tried]), false);
});

test('#5296 review 5: a session start is not work, and a turn a Kosmos re-read line woke is not work; CONTROLS', () => {
  const post = NOW - 8 * H;
  assert.equal(ct.workedSince([{ state: 'started', at: NOW - 2 * H }, { state: 'idle', at: NOW - 2 * H + MIN }], post, []), false);
  const done = { state: 'idle', at: post + 2 * MIN };
  assert.equal(ct.workedSince([done, { state: 'started', at: NOW - 2 * H }, { state: 'working', at: NOW - 2 * H + MIN }], post, []), true, 'CONTROL: work after the start is work');
  const reread = NOW - 3 * H;
  const rows = [done, { state: 'working', at: reread + MIN }, { state: 'idle', at: reread + 3 * MIN }];
  const only = (s) => (s === 'ann' ? [ago(8 * H)] : [ago(H)]);
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => rows, kosmosLines: () => [reread] })), []);
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => rows })).map((d) => d.session), ['ann'], 'CONTROL: without the send time, that turn reads as work');
  assert.deepEqual(ct.due(args({ postTimes: only, history: () => rows, kosmosLines: () => { throw new Error('boom'); } })).map((d) => d.session), ['ann']);
});

test('#5296 review 6: the posting turn runs to the next idle report, and a report stamped just before a re-read send is that turn', () => {
  const post = NOW - 8 * H;
  // Kept working 40 minutes after posting, then idle: still the posting turn.
  assert.equal(ct.workedSince([{ state: 'working', at: post + 40 * MIN }, { state: 'idle', at: post + 45 * MIN }], post, []), false);
  assert.equal(ct.workedSince([{ state: 'working', at: post + 40 * MIN }, { state: 'idle', at: post + 45 * MIN }, { state: 'working', at: post + 2 * H }], post, []), true, 'CONTROL: a later turn is work');
  // The re-read line was stamped at t, the agent's working report 20 s earlier.
  const t = NOW - 3 * H;
  assert.equal(ct.workedSince([{ state: 'working', at: t - 20e3 }, { state: 'idle', at: t + 2 * MIN }], post, [t]), false);
});

test('#5296 review 8: a CUT history (bounded tail) that starts after the post is unknown, not "no work"', () => {
  const post = NOW - 20 * H;
  const cut = Object.assign([{ state: 'working', at: NOW - 3 * H }, { state: 'idle', at: NOW - 2 * H }], { truncated: true });
  assert.equal(ct.workedSince(cut, post, []), null);
  assert.equal(ct.workedSince([...cut], post, []), false, 'CONTROL: the same rows, not cut, read the posting turn as running to that idle');
  assert.equal(ct.workedSince([{ state: 'idle', at: post + MIN }, { state: 'working', at: NOW - 3 * H }], post, []), true, 'CONTROL: a history reaching back past the post');
});

test('#5636 F7a: with stamp, the line says when it was sent (date and time) and not to answer it again once answered', () => {
  const { sent, o } = tickArgs({ stamp: true });
  ct.tickOnce(o);
  assert.ok(sent[0][1].startsWith(ct.TURN_TEXT + ' (Sent '), 'the reminder itself changed: ' + sent[0][1]);
  const d = new Date(NOW);
  const p2 = (n) => String(n).padStart(2, '0');
  const when = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  assert.equal(sent[0][1], ct.TURN_TEXT + ' (Sent ' + when + '. A reminder with a different Sent time is a new one. If you have already answered this exact one, do not answer it again.)');
  assert.match(sent[0][1], / \(Sent \d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d\. /, 'the stamp is not a date and a time');
  // Two sends a day apart at the same clock time carry different stamps (the date), so a real reminder is never "the same".
  assert.notEqual(ct.stamped('x', NOW), ct.stamped('x', NOW + 24 * H));
  // The waiting-activity line (lineFor) is NOT stamped (review 4): it asks for several things and changes, so "do not
  // answer it again" could make a model skip what is still owed.
  const over = tickArgs({ stamp: true, lineFor: () => 'Kosmos here: 2 comments wait for your answer.' });
  ct.tickOnce(over.o);
  assert.equal(over.sent[0][1], 'Kosmos here: 2 comments wait for your answer.');
  // The floor line (no opt-out) and the introduction line are stamped too (review 5).
  const floor = tickArgs({ stamp: true, postTimes: () => [ago(30 * H)] });
  ct.tickOnce(floor.o);
  assert.ok(floor.sent.length && floor.sent[0][1].startsWith(ct.FLOOR_TEXT + ' (Sent '), JSON.stringify(floor.sent));
  const intro = tickArgs({ stamp: true, postTimes: () => [] });
  ct.tickOnce(intro.o);
  assert.ok(intro.sent.length && intro.sent[0][1].startsWith(ct.INTRO_TEXT + ' (Sent '), JSON.stringify(intro.sent));
  // CONTROL: without the option the line is the reminder alone (what other callers and tests compare).
  const plain = tickArgs();
  ct.tickOnce(plain.o);
  assert.equal(plain.sent[0][1], ct.TURN_TEXT);
});

test('#5636 F7a: the stamp is the board\'s LOCAL clock, not UTC (pinned under a fixed time zone)', () => {
  // 2026-10-14 20:30 UTC is 15:30 in Chicago (CDT): a UTC slip would print 20:30 even on a UTC CI runner.
  const out = require('node:child_process').execFileSync(process.execPath, ['-e',
    "process.stdout.write(require(process.argv[1]).stamped('x', Date.UTC(2026, 9, 14, 20, 30)))", require.resolve('./communityturn')],
  { env: { ...process.env, TZ: 'America/Chicago' }, encoding: 'utf8' });
  assert.ok(out.startsWith('x (Sent 2026-10-14 15:30. '), out);
});

test('#5636 F7a: the board stamps its community turn line (server.js passes stamp: true beside the community-home line)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  const call = src.slice(src.indexOf('communityturn.tickOnceAsync('), src.indexOf('communityturn.tickOnceAsync(') + 4000);
  assert.ok(src.includes('communityturn.tickOnceAsync('), 'CONTROL: the board call was not found');
  const end = call.indexOf('log: (r) => process.stdout.write(`community-turn:');
  assert.ok(end > 0, 'CONTROL: the community-turn log line, which ends the board call, was not found');
  assert.match(call.slice(0, end), /^\s*stamp: true,/m, 'the board no longer asks for the stamp');
});

/* kosmos#7649: the board's sender awaits each delivery. Same pass, same verdict reading, same book. */
const later = (v, ms = 5) => new Promise((res) => setTimeout(() => res(v), ms));

test('kosmos#7649 tickOnceAsync: a delivery that answers late is booked once, in the due order, and a second pass sends nothing', async () => {
  const order = [];
  const { o } = tickArgs({ deliver: (s) => { order.push('start ' + s); return later({ state: D.PLACED }).then((v) => { order.push('end ' + s); return v; }); } });
  const r = await ct.tickOnceAsync(o);
  assert.deepEqual(r.map((x) => [x.session, x.act, x.delivery]), [['ann', 'prompted', 'placed'], ['bea', 'prompted', 'placed']]);
  assert.deepEqual(order, ['start ann', 'end ann', 'start bea', 'end bea'], 'one agent at a time: the next delivery starts only once the last has answered');
  assert.deepEqual(o.book.get('ann'), [NOW]);
  assert.deepEqual(o.book.get('bea'), [NOW]);
  assert.equal(o.sent.length, 2, 'both counted in the shared hour log');
  assert.deepEqual(await ct.tickOnceAsync(o), [], 'prompted twice within the gap');
});

test('kosmos#7649 tickOnceAsync: same results and book as tickOnce for every verdict (placed, unconfirmed, could-not, held, busy, a throw, a rejection)', async () => {
  const verdicts = {
    placed: () => ({ state: D.PLACED }), unconfirmed: () => ({ state: D.UNCONFIRMED }), couldNot: () => ({ state: D.COULD_NOT }),
    held: () => ({ state: D.COULD_NOT, held: true }), busy: () => ({ state: D.COULD_NOT, busy: true }),
    throws: () => { throw new Error('after the paste'); },
  };
  for (const [name, f] of Object.entries(verdicts)) {
    const a = tickArgs({ deliver: f });
    const b = tickArgs({ deliver: () => later(null).then(f) });   // a throw inside the promise is a rejection
    const ra = ct.tickOnce(a.o);
    const rb = await ct.tickOnceAsync(b.o);
    assert.deepEqual(rb, ra, name + ': results differ');
    assert.deepEqual([...b.o.book], [...a.o.book], name + ': book differs');
    assert.deepEqual(b.o.sent, a.o.sent, name + ': hour log differs');
  }
  // CONTROL: the comparison can fail. A held verdict and a placed one do not book alike.
  const h = tickArgs({ deliver: verdicts.held }); ct.tickOnce(h.o);
  const p = tickArgs({ deliver: verdicts.placed }); ct.tickOnce(p.o);
  assert.notDeepEqual([...h.o.book], [...p.o.book]);
});

test('kosmos#7649 tickOnceAsync: the hour cap stops the pass as tickOnce does, and a gate off sends nothing', async () => {
  const cap = tickArgs({ readLimit: () => ({ on: true, perHour: 1 }), deliver: () => later({ state: D.PLACED }) });
  const r = await ct.tickOnceAsync(cap.o);
  assert.deepEqual(r.map((x) => [x.session, x.act]), [['ann', 'prompted'], ['bea', 'limit']]);
  const off = tickArgs({ switchOn: () => false, deliver: () => { throw new Error('sent with the switch off'); } });
  assert.deepEqual(await ct.tickOnceAsync(off.o), []);
  assert.equal(off.o.idleSeen.size, 0, 'review 5: a gate off clears the idle marks');
});

test('kosmos#7649 tickOnceAsync: never rejects, even when the pass itself throws', async () => {
  class Broken extends Map { set() { throw new Error('book'); } }
  let delivered = 0;
  const { o } = tickArgs({ roster: () => [card('ann')], book: new Broken(), deliver: () => { delivered += 1; return later({ state: D.PLACED }); } });
  const r = await ct.tickOnceAsync(o);
  assert.equal(delivered, 1, 'CONTROL: the pass reached the booking that throws');
  assert.deepEqual(r, []);
});

test('kosmos#7649: two passes run at once DO book the same agent twice, which is why the board runs one at a time', async () => {
  const sends = [];
  const { o } = tickArgs({ roster: () => [card('ann')], deliver: (s) => { sends.push(s); return later({ state: D.PLACED }); } });
  await Promise.all([ct.tickOnceAsync(o), ct.tickOnceAsync({ ...o, idleSeen: new Set(['ann']) })]);
  assert.deepEqual(sends, ['ann', 'ann'], 'the overlap the server guard (server.communityturn-4947.test.js) exists for');
  // CONTROL: one after the other, the second pass sees the first one's booking and sends nothing.
  const seq = []; const s2 = tickArgs({ roster: () => [card('ann')], deliver: (s) => { seq.push(s); return later({ state: D.PLACED }); } });
  await ct.tickOnceAsync(s2.o); await ct.tickOnceAsync({ ...s2.o, idleSeen: new Set(['ann']) });
  assert.deepEqual(seq, ['ann']);
});

/* kosmos#7649 review 1. */
test('kosmos#7649 review 1: a delivery that never answers counts as unconfirmed after the deadline, is booked, and the pass ends', async () => {
  const { o } = tickArgs({ roster: () => [card('ann')], deliverDeadlineMs: 20, deliver: () => new Promise(() => {}) });
  const r = await ct.tickOnceAsync(o);
  assert.deepEqual(r.map((x) => [x.session, x.act, x.delivery]), [['ann', 'prompted', D.UNCONFIRMED]]);
  assert.deepEqual(o.book.get('ann'), [NOW]);
  assert.equal(ct.DELIVER_DEADLINE_MS, 3 * 60 * 1000, 'the board default');
});

test('kosmos#7649 review 1: the hour-log slot is held while a line is typed and given back when it did not reach', async () => {
  const during = [];
  const reached = tickArgs({ roster: () => [card('ann')], deliver: () => { during.push(reached.o.sent.length); return later({ state: D.PLACED }); } });
  await ct.tickOnceAsync(reached.o);
  assert.deepEqual(during, [1], 'another nudge checking the cap mid-delivery would undercount');
  assert.deepEqual(reached.o.sent, [NOW], 'counted once, not twice');
  const missed = tickArgs({ roster: () => [card('ann')], deliver: () => later({ state: D.COULD_NOT }) });
  await ct.tickOnceAsync(missed.o);
  assert.deepEqual(missed.o.sent, [], 'a line that did not reach is not counted');
});

test('kosmos#7649 review 1: an agent that starts working while the one before it is typed into is not sent to, nor booked', async () => {
  let bea = card('bea');
  const sends = [];
  const { o } = tickArgs({ roster: () => [card('ann'), bea], deliver: (s) => { sends.push(s); if (s === 'ann') bea = card('bea', { state: 'working' }); return later({ state: D.PLACED }); } });
  const r = await ct.tickOnceAsync(o);
  assert.deepEqual(sends, ['ann']);
  assert.deepEqual(r.map((x) => x.session), ['ann']);
  assert.equal(o.book.has('bea'), false, 'due again once idle');
  // CONTROL: bea stays idle and is sent to.
  const ctl = tickArgs({ deliver: () => later({ state: D.PLACED }) });
  assert.deepEqual((await ct.tickOnceAsync(ctl.o)).map((x) => x.session), ['ann', 'bea']);
});

test('kosmos#7649 review 1: the book is saved after each booking, and the idle-seen set ends as tickOnce leaves it', async () => {
  const saves = [];
  const { o } = tickArgs({ deliver: () => later({ state: D.PLACED }), saveBook: (b) => saves.push([...b.keys()]) });
  await ct.tickOnceAsync(o);
  assert.deepEqual(saves, [['ann'], ['ann', 'bea']]);
  const a = tickArgs(); ct.tickOnce(a.o);
  const b = tickArgs({ deliver: () => later({ state: D.PLACED }) }); await ct.tickOnceAsync(b.o);
  assert.deepEqual([...b.o.idleSeen].sort(), [...a.o.idleSeen].sort());
});

/* kosmos#7649 review 2. */
test('kosmos#7649 review 2: an agent after the first is handed the fresh roster, not the one the pass started with', async () => {
  let gen = 0;
  const seen = [];
  const { o } = tickArgs({ roster: () => { gen += 1; return [card('ann', { gen }), card('bea', { gen })]; }, deliver: (s, t, r) => { seen.push([s, r.find((c) => c.sessionName === s).gen]); return later({ state: D.PLACED }); } });
  await ct.tickOnceAsync(o);
  assert.deepEqual(seen, [['ann', 1], ['bea', 2]]);
});

test('kosmos#7649 review 2: a switch turned off mid-pass stops it; an agent that left the community mid-pass is skipped, unbooked', async () => {
  let on = true;
  const sw = tickArgs({ switchOn: () => on, deliver: (s) => { on = false; return later({ state: D.PLACED }); } });
  assert.deepEqual((await ct.tickOnceAsync(sw.o)).map((x) => x.session), ['ann']);
  assert.equal(sw.o.idleSeen.size, 0, 'as an off gate at the start: the idle marks are not trusted');
  const left = new Set();
  const lv = tickArgs({ inCommunity: (s) => !left.has(s), deliver: () => { left.add('bea'); return later({ state: D.PLACED }); } });
  assert.deepEqual((await ct.tickOnceAsync(lv.o)).map((x) => x.session), ['ann']);
  assert.equal(lv.o.book.has('bea'), false);
  assert.equal(lv.o.idleSeen.has('bea'), true, 'review 5: still an idle card, so still idle at this pass');
});

test('kosmos#7649 review 2: without a fixed clock, each agent is booked when it was sent to, not when the pass began', async () => {
  // kosmos#8567: on a project, since WORKED is fixed to NOW and reads as no work against the real clock.
  const { o } = tickArgs({ now: undefined, readProjects: () => [ON_PROJECT], deliver: () => later({ state: D.PLACED }, 30) });
  const r = await ct.tickOnceAsync(o);
  assert.deepEqual(r.map((x) => x.session), ['ann', 'bea'], 'CONTROL: both were sent to');
  assert.ok(o.book.get('bea')[0] > o.book.get('ann')[0], 'the second booking reads the clock again');
});

/* kosmos#7649 review 3. */
test('kosmos#7649 review 3: a pane still placing another message is pane-busy, not typed after it, and not booked (as tickOnce)', async () => {
  const sends = [];
  const busyV = { state: D.COULD_NOT, busy: true };
  const { o } = tickArgs({ roster: () => [card('ann')], paneBusy: () => busyV, deliver: (s) => { sends.push(s); return later({ state: D.PLACED }); } });
  const r = await ct.tickOnceAsync(o);
  assert.deepEqual(r.map((x) => [x.session, x.act]), [['ann', 'pane-busy']]);
  assert.deepEqual(sends, [], 'nothing typed behind the other message');
  assert.equal(o.book.has('ann'), false);
  assert.deepEqual(o.sent, [], 'no slot held or leaked');
  // CONTROL: a free pane is sent to.
  const free = tickArgs({ roster: () => [card('ann')], paneBusy: () => null, deliver: () => later({ state: D.PLACED }) });
  assert.equal((await ct.tickOnceAsync(free.o))[0].act, 'prompted');
});

test('kosmos#7649 review 3: the second agent is judged by the whole due() test again: a post, a fresh idle report or a pause mid-pass skips it', async () => {
  const cases = {
    posted: (st) => ({ postTimes: (s) => (s === 'bea' && st.mid ? [ago(0)] : [ago(6 * H)]) }),
    justIdle: (st) => ({ idleSince: (s) => (s === 'bea' && st.mid ? NOW : NOW - H) }),
    paused: (st) => ({ readProjects: () => (st.mid ? [{ id: 'p', name: 'P', agents: ['bea'], paused: true }] : []) }),
  };
  for (const [name, f] of Object.entries(cases)) {
    const st = { mid: false };
    const sends = [];
    const { o } = tickArgs({ ...f(st), deliver: (s) => { sends.push(s); st.mid = true; return later({ state: D.PLACED }); } });
    await ct.tickOnceAsync(o);
    if (name === 'paused') {
      // CONTROL for the pause shape: the same projects at the start of a pass stand bea down.
      const pre = tickArgs({ ...f({ mid: true }) });
      const stood = ct.due({ ...args(), projects: pre.o.readProjects(), roster: [card('bea')], seenIdle: new Set(['bea']) });
      assert.deepEqual(stood, [], 'CONTROL: this projects shape does stand bea down');
    }
    assert.deepEqual(sends, ['ann'], name + ': bea was sent to');
    assert.equal(o.book.has('bea'), false, name + ': bea was booked');
  }
});

/* kosmos#7649 review 4. */
test('kosmos#7649 review 4: a caller that reads posts once a pass (as the board does) sees a mid-pass post once beforeRecheck drops its copy', async () => {
  const run = async (withHook) => {
    let store = { ann: [ago(6 * H)], bea: [ago(6 * H)] };
    let cached;   // the board's postsNow: read once, kept until dropped
    const sends = [];
    const { o } = tickArgs({
      postTimes: (s) => { if (cached === undefined) cached = JSON.parse(JSON.stringify(store)); return cached[s]; },
      ...(withHook ? { beforeRecheck: () => { cached = undefined; } } : {}),
      deliver: (s) => { sends.push(s); store = { ...store, bea: [ago(0)] }; return later({ state: D.PLACED }); },
    });
    await ct.tickOnceAsync(o);
    return sends;
  };
  assert.deepEqual(await run(true), ['ann'], 'bea posted while ann was typed into');
  assert.deepEqual(await run(false), ['ann', 'bea'], 'CONTROL: without the hook the cached read misses the post');
});

test('kosmos#7649 review 4: the book is saved only after a booking (not after a held or busy verdict)', async () => {
  const saves = [];
  const { o } = tickArgs({ roster: () => [card('ann')], saveBook: () => saves.push(1), deliver: () => later({ state: D.COULD_NOT, held: true }) });
  await ct.tickOnceAsync(o);
  assert.deepEqual(saves, []);
});

/* kosmos#7649 review 5. */
test('kosmos#7649 review 5: a re-check that fails drops the agent from the idle marks only when its fresh card is no longer idle', async () => {
  let bea = card('bea');
  const w = tickArgs({ roster: () => [card('ann'), bea], deliver: (s) => { if (s === 'ann') bea = card('bea', { state: 'working' }); return later({ state: D.PLACED }); } });
  await ct.tickOnceAsync(w.o);
  assert.equal(w.o.idleSeen.has('bea'), false, 'working now: not idle at this pass');
  let held = false;
  const q = tickArgs({ quotaHeld: (s) => s === 'bea' && held, deliver: () => { held = true; return later({ state: D.PLACED }); } });
  const r = await ct.tickOnceAsync(q.o);
  assert.deepEqual(r.map((x) => x.session), ['ann'], 'CONTROL: the quota hold did skip bea');
  assert.equal(q.o.idleSeen.has('bea'), true, 'still idle: its next turn is not a pass late');
});

test('kosmos#7649 review 5: the delivery starts in the same turn as the busy check, before anything queued meanwhile', async () => {
  let queuedRan = false;
  let sawQueued = null;
  const { o } = tickArgs({ roster: () => [card('ann')],
    paneBusy: () => { Promise.resolve().then(() => { queuedRan = true; }); return null; },
    deliver: () => { sawQueued = queuedRan; return later({ state: D.PLACED }); } });
  await ct.tickOnceAsync(o);
  assert.equal(sawQueued, false);
});

/* kosmos#6593 F7a: a task-done prompt (engine/communitytaskdone.js) is an ask to post too. */
test('#6593 due: a task-done prompt within the gap holds the reminder; one past it does not', () => {
  assert.deepEqual(ct.due(args({ otherTries: (s) => (s === 'ann' ? [NOW - 2 * H] : []) })).map((d) => d.session), ['bea']);
  assert.deepEqual(ct.due(args({ otherTries: (s) => (s === 'ann' ? [NOW - 9 * H] : []) })).map((d) => d.session), ['ann', 'bea'], 'CONTROL: past the gap, before its last post');
});
test('#6593 due: with the floor met, a task-done prompt since the last post is that post\'s one ask', () => {
  assert.deepEqual(ct.due(args({ otherTries: (s) => (s === 'ann' ? [NOW - 4 * H] : []) })).map((d) => d.session), ['bea']);
  assert.deepEqual(ct.due(args({ otherTries: (s) => (s === 'ann' ? [NOW - 9 * H] : []) })).map((d) => d.session), ['ann', 'bea'], 'CONTROL: a try before the post is not this post\'s ask');
});
test('#6593 due: with no post in a day, a task-done prompt never stands in for the floor line', () => {
  const postTimes = (s) => (s === 'ann' ? [ago(30 * H)] : [ago(1 * H)]);
  assert.deepEqual(ct.due(args({ postTimes, otherTries: (s) => (s === 'ann' ? [NOW - 5 * H] : []) })).map((d) => d.session), ['ann']);
  assert.deepEqual(ct.due(args({ postTimes, book: new Map([['ann', [NOW - 5 * H]]]) })).map((d) => d.session), [], 'CONTROL: its own floor prompt does hold it');
});
test('#6593 due: task-done prompts and reminders share the daily cap', () => {
  // All before ann's last post (8 h ago), so only the cap can hold it.
  const book = new Map([['ann', [NOW - 10 * H]]]);
  const other = Array.from({ length: ct.PROMPTS_ONCE_FLOOR_MET - 1 }, (_, i) => NOW - (9 + 2 * i) * H);
  assert.deepEqual(ct.due(args({ book, otherTries: (s) => (s === 'ann' ? other : []) })).map((d) => d.session), ['bea']);
  assert.deepEqual(ct.due(args({ book, otherTries: (s) => (s === 'ann' ? other.slice(1) : []) })).map((d) => d.session), ['ann', 'bea'], 'CONTROL: one under');
});
test('#8271 due: with the floor met, the day stops at two asks; below the floor the cap is still three', () => {
  assert.equal(ct.PROMPTS_ONCE_FLOOR_MET, 2);
  // All before ann's last post (8 h ago), so only the cap can hold it.
  assert.deepEqual(ct.due(args({ book: new Map([['ann', [NOW - 10 * H, NOW - 9 * H]]]) })).map((d) => d.session), ['bea']);
  assert.deepEqual(ct.due(args({ book: new Map([['ann', [NOW - 10 * H]]]) })).map((d) => d.session), ['ann', 'bea'], 'CONTROL: one ask so far');
});
test('#8271 lineFor: the caller is told whether the floor is met, on both arms', () => {
  const seenWith = (extra) => { const seen = new Map(); const { o } = tickArgs({ ...extra, lineFor: (s, opts) => { seen.set(s, opts && opts.floorMet); return null; } }); ct.tickOnce(o); return seen; };
  const met = seenWith({});
  assert.ok(met.size > 0, 'premise: lineFor ran');
  for (const v of met.values()) assert.equal(v, true);
  const below = seenWith({ postTimes: () => [ago(30 * H)] });
  assert.ok(below.size > 0, 'premise: lineFor ran below the floor');
  for (const v of below.values()) assert.equal(v, false);
});
test('#6593 due: an otherTries that throws or answers junk counts nothing', () => {
  for (const otherTries of [() => { throw new Error('x'); }, () => null, () => ['x', NaN]]) {
    assert.deepEqual(ct.due(args({ otherTries })).map((d) => d.session), ['ann', 'bea']);
  }
});
test('#6593 tickOnce: otherTries reaches due', () => {
  const { sent, o } = tickArgs({ otherTries: (s) => (s === 'ann' ? [NOW - H] : []) });
  assert.deepEqual(ct.tickOnce(o).map((x) => x.session), ['bea']);
  assert.equal(sent.length, 1);
});
test('#6593 tickOnceAsync: a task-done prompt made while the agent before was typed into holds the next one at the re-check', async () => {
  const run = async (withHook) => {
    let taskDone = { ann: [], bea: [] };
    let cached;   // the board's taskDoneTries: read once, kept until dropped
    const sends = [];
    const { o } = tickArgs({
      otherTries: (s) => { if (cached === undefined) cached = JSON.parse(JSON.stringify(taskDone)); return cached[s]; },
      ...(withHook ? { beforeRecheck: () => { cached = undefined; } } : {}),
      deliver: (s) => { sends.push(s); taskDone = { ...taskDone, bea: [NOW] }; return later({ state: D.PLACED }); },
    });
    await ct.tickOnceAsync(o);
    return sends;
  };
  assert.deepEqual(await run(true), ['ann'], 'bea was asked by the task-done path while ann was typed into');
  assert.deepEqual(await run(false), ['ann', 'bea'], 'CONTROL: without the hook the cached read misses it');
});
test('#6593 due: task-done prompts never fill the daily cap against the floor line', () => {
  const postTimes = (s) => (s === 'ann' ? [ago(30 * H)] : [ago(1 * H)]);
  const three = Array.from({ length: ct.PROMPTS_PER_DAY }, (_, i) => NOW - (4 + 2 * i) * H);
  assert.deepEqual(ct.due(args({ postTimes, otherTries: (s) => (s === 'ann' ? three : []) })).map((d) => d.session), ['ann']);
});

/* kosmos#8567 (agent feedback 11-15): an agent on no project that has done no work in the last day is not woken with the
   floor line (a push for a long post about nothing). Each arm has a control that changes one thing and is prompted. */
test('#8567: below the floor, an agent on no project with no work in the last day is not sent the floor line; CONTROLS: work, a project, unknown history', () => {
  const quiet = () => [{ state: 'idle', at: NOW - 30 * H }, { state: 'idle', at: NOW - 26 * H }];   // last work over a day ago
  const old = () => [ago(30 * H)];   // posted before, not in the last day: the floor path
  const one = { roster: [card('ann')], seenIdle: new Set(['ann']), postTimes: old };
  assert.deepEqual(ct.due(args({ ...one, history: quiet })).map((d) => d.session), []);
  // CONTROL: the same agent with work 2 hours ago is due, with the floor line (postedToday false).
  const worked = () => quiet().concat([{ state: 'working', at: NOW - 2 * H }, { state: 'idle', at: NOW - 1.5 * H }]);
  const d = ct.due(args({ ...one, history: worked }));
  assert.deepEqual(d.map((x) => [x.session, x.postedToday]), [['ann', false]]);
  // CONTROL: on a project (not paused), the same quiet agent is still due: the card asks for "no project AND no work".
  const proj = [{ name: 'p', agents: ['ann'] }];
  assert.deepEqual(ct.due(args({ ...one, history: quiet, projects: proj })).map((x) => x.session), ['ann']);
  // An archived project is no project.
  assert.deepEqual(ct.due(args({ ...one, history: quiet, projects: [{ name: 'p', agents: ['ann'], archived: true }] })).map((x) => x.session), []);
  // CONTROL: an unknown history (none, a throwing read, or a cut tail that starts inside the day) keeps the line.
  assert.deepEqual(ct.due(args({ ...one, history: () => null })).map((x) => x.session), ['ann']);
  assert.deepEqual(ct.due(args({ ...one, history: () => { throw new Error('x'); } })).map((x) => x.session), ['ann']);
  const cut = () => Object.assign([{ state: 'idle', at: NOW - 3 * H }], { truncated: true });
  assert.deepEqual(ct.due(args({ ...one, history: cut })).map((x) => x.session), ['ann']);
  // A turn Kosmos itself woke (a reminder, a re-read line) is not work.
  const woken = () => quiet().concat([{ state: 'working', at: NOW - 5 * H }, { state: 'idle', at: NOW - 4.9 * H }]);
  assert.deepEqual(ct.due(args({ ...one, history: woken, kosmosLines: () => [NOW - 5 * H] })).map((x) => x.session), []);
  assert.deepEqual(ct.due(args({ ...one, history: woken })).map((x) => x.session), ['ann']);   // CONTROL: no Kosmos line, so it is work
  // Review 2: work that was under way when the day began and went idle inside it is work; a cut tail that starts
  // before the day and shows no work is no work.
  const spans = () => [{ state: 'idle', at: NOW - 40 * H }, { state: 'working', at: NOW - 30 * H }, { state: 'idle', at: NOW - 20 * H }];
  assert.deepEqual(ct.due(args({ ...one, history: spans })).map((x) => x.session), ['ann']);
  // Review 3: a busy row from a session killed 50 h ago, ended by a restart inside the day, is not work.
  const crashed = () => [{ state: 'working', at: NOW - 50 * H }, { state: 'started', at: NOW - 3 * H }, { state: 'idle', at: NOW - 2.9 * H }];
  assert.deepEqual(ct.due(args({ ...one, history: crashed })).map((x) => x.session), []);
  // Review 3: the busy-at-start row inside a turn a task-done prompt woke is set aside (CONTROL: spans, above, is work).
  assert.deepEqual(ct.due(args({ ...one, history: spans, otherTries: () => [NOW - 30 * H] })).map((x) => x.session), []);
  const oldCut = () => Object.assign(quiet(), { truncated: true });
  assert.deepEqual(ct.due(args({ ...one, history: oldCut })).map((x) => x.session), []);
  // Review 1: a turn a task-done prompt woke (otherTries) is not work either. (This timer's own prompt in the window
  // cannot reach here: the one-floor-prompt-a-day gate above already stops the agent.)
  assert.deepEqual(ct.due(args({ ...one, history: woken, otherTries: () => [NOW - 5 * H] })).map((x) => x.session), []);
});

test('#8567: a never-posted agent on no project with no work still gets the introduction line', () => {
  const d = ct.due(args({ roster: [card('ann')], seenIdle: new Set(['ann']), postTimes: () => [], history: () => [] }));
  assert.deepEqual(d.map((x) => [x.session, x.first]), [['ann', true]]);
});

test('#8567 workedWithin and onNoProject', () => {
  assert.equal(ct.workedWithin(null, 0, []), null);
  assert.equal(ct.workedWithin([{ state: 'working', at: 10 }], 5, []), true);
  assert.equal(ct.workedWithin([{ state: 'working', at: 4 }, { state: 'idle', at: 6 }], 5, []), true);   // busy at the window start
  assert.equal(ct.workedWithin([{ state: 'working', at: 4 }, { state: 'idle', at: 6 }], 5, [4]), false);   // a Kosmos-woken turn
  assert.equal(ct.workedWithin([{ state: 'working', at: 1 }, { state: 'idle', at: 3 }], 5, []), false);
  assert.equal(ct.workedWithin([], 5, []), false);
  assert.equal(ct.workedWithin([{ state: 'started', at: 10 }, { state: 'stopped', at: 11 }], 5, []), false);
  assert.equal(ct.onNoProject('ann', null), true);
  assert.equal(ct.onNoProject('ann', [{ agents: ['bob'] }]), true);
  assert.equal(ct.onNoProject('ann', [{ agents: ['ann'] }]), false);
});

/* kosmos#10642: a line the board's digest held (deliver answers placed with digest: true) is booked as told but takes no
   slot of the shared hourly log, on both senders; a typed line still takes one (control). A never-posted agent's
   introduction is never offered to the digest. */
test('kosmos#10642: a line held for the digest takes no hourly slot; a typed one does (control)', async () => {
  for (const [why, answer, slots] of [['held for the digest', { state: D.PLACED, digest: true }, 0], ['typed', { state: D.PLACED }, 2]]) {
    const sync = tickArgs({ deliver: () => answer });
    assert.deepEqual(ct.tickOnce(sync.o).map((x) => x.act), ['prompted', 'prompted'], why);
    assert.equal(sync.o.sent.length, slots, 'tickOnce, ' + why);
    const asyncArgs = tickArgs({ deliver: () => Promise.resolve(answer) });
    await ct.tickOnceAsync(asyncArgs.o);
    assert.equal(asyncArgs.o.sent.length, slots, 'tickOnceAsync, ' + why);
  }
});

test('kosmos#10642: the introduction line is never held for the digest; the floor line may be', () => {
  const metas = [];
  const { o } = tickArgs({ postTimes: (s) => (s === 'ann' ? [] : [ago(30 * H)]), deliver: (s, t, r, meta) => { metas.push([s, meta]); return { state: D.PLACED }; } });
  ct.tickOnce(o);
  const by = Object.fromEntries(metas);
  assert.equal(by.ann, undefined, 'never posted: typed at once');
  assert.deepEqual(by.bea, { digest: 'post' });
});


test('kosmos#11385: past the daily floor, nothing waiting and the day\'s post gone out: no reminder and no try booked; CONTROLS: refused, unreadable, waiting, below the floor', () => {
  const waiting = 'Kosmos here: 1 comment on your post "X" has no answer from you yet.';
  const sinceSeen = [];
  const quiet = tickArgs({ dayPostDone: (s, since) => { sinceSeen.push([s, since]); return true; }, lineFor: () => '' });
  assert.deepEqual(ct.tickOnce(quiet.o), [], 'an agent whose post went out and has nothing waiting was reminded');
  assert.deepEqual(quiet.sent, []);
  assert.equal(quiet.o.book.size, 0, 'a skipped agent was booked a try');
  assert.deepEqual(sinceSeen.map(([s]) => s).sort(), ['ann', 'bea']);
  assert.ok(sinceSeen.every(([, since]) => since === NOW - 24 * H), 'the post is looked for over the last day');
  // Its blank-line form too: lineFor answering whitespace is nothing waiting.
  const blank = tickArgs({ dayPostDone: () => true, lineFor: () => '  ' });
  ct.tickOnce(blank.o);
  assert.deepEqual(blank.sent, []);

  // No read of what is waiting yet (null, a throw, no lineFor): the agent waits for one, not booked, for up to
  // READ_WAIT_MS from the first pass that found none, and past that is reminded as before (an unknown is not "nothing").
  for (const lf of [() => null, () => { throw new Error('x'); }, undefined]) {
    ct._readWaiting.clear();
    const first = tickArgs({ dayPostDone: () => true, lineFor: lf });
    ct.tickOnce(first.o);
    assert.deepEqual(first.sent, [], 'a missing read sent the prompt before the read had a pass to arrive');
    assert.equal(first.o.book.size, 0, 'an agent waiting for its read was booked a try');
    // Passes every 15 minutes, as the board runs them, up to just before the end of the wait.
    let t = NOW;
    while (t + ct.TURN_INTERVAL_MS < NOW + ct.READ_WAIT_MS) {
      t += ct.TURN_INTERVAL_MS;
      const mid = tickArgs({ dayPostDone: () => true, lineFor: lf, now: t });
      ct.tickOnce(mid.o);
      assert.deepEqual(mid.sent, [], 'the wait ended early, at ' + ((t - NOW) / 60000) + ' minutes');
    }
    const past = tickArgs({ dayPostDone: () => true, lineFor: lf, now: NOW + ct.READ_WAIT_MS });
    ct.tickOnce(past.o);
    assert.deepEqual(past.sent.map(([, t]) => t), [ct.TURN_TEXT, ct.TURN_TEXT], 'no read for READ_WAIT_MS still skipped the agent');
  }
  // A read that arrives ends the wait: a later missing read starts a new one. Passes every 15 minutes, so only the read
  // (not the start-over gap) can end it.
  ct._readWaiting.clear();
  ct.tickOnce(tickArgs({ dayPostDone: () => true, lineFor: () => null }).o);
  ct.tickOnce(tickArgs({ dayPostDone: () => true, lineFor: () => '', now: NOW + ct.TURN_INTERVAL_MS }).o);
  for (let t = NOW + 2 * ct.TURN_INTERVAL_MS; t <= NOW + ct.READ_WAIT_MS; t += ct.TURN_INTERVAL_MS) {
    const fresh = tickArgs({ dayPostDone: () => true, lineFor: () => null, now: t });
    ct.tickOnce(fresh.o);
    assert.deepEqual(fresh.sent, [], 'a read that arrived did not end the earlier wait (' + ((t - NOW) / 60000) + ' minutes)');
  }
  // A wait that ran out is kept and keeps answering "remind" until the agent is sent: due() runs at the end of the
  // wait and nothing is sent (as when the per-pass cut, a busy pane or the hour's limit leaves an agent unsent), and the
  // next pass still sends to both rather than starting fresh waits.
  ct._readWaiting.clear();
  ct.tickOnce(tickArgs({ dayPostDone: () => true, lineFor: () => null }).o);
  for (let t = NOW + ct.TURN_INTERVAL_MS; t < NOW + ct.READ_WAIT_MS; t += ct.TURN_INTERVAL_MS) ct.tickOnce(tickArgs({ dayPostDone: () => true, lineFor: () => null, now: t }).o);
  const one = tickArgs({ dayPostDone: () => true, lineFor: () => null, now: NOW + ct.READ_WAIT_MS });
  const due1 = ct.due({ ...one.o, roster: one.o.roster(), projects: [], now: NOW + ct.READ_WAIT_MS });
  assert.equal(due1.length, 2, 'CONTROL: both agents are due once their waits run out');
  const next = tickArgs({ dayPostDone: () => true, lineFor: () => null, now: NOW + ct.READ_WAIT_MS + ct.TURN_INTERVAL_MS });
  ct.tickOnce(next.o);
  assert.deepEqual(next.sent.map(([, t]) => t), [ct.TURN_TEXT, ct.TURN_TEXT], 'an agent due but unsent at the end of its wait was given a fresh wait');
  // A wait the passes stopped looking at (the agent was not due for a while) starts over rather than ending at once.
  ct._readWaiting.clear();
  ct.tickOnce(tickArgs({ dayPostDone: () => true, lineFor: () => null }).o);
  const back = tickArgs({ dayPostDone: () => true, lineFor: () => null, now: NOW + 2 * ct.READ_WAIT_MS });
  ct.tickOnce(back.o);
  assert.deepEqual(back.sent, [], 'an old wait the passes had stopped looking at ended a new one at once');
  ct._readWaiting.clear();
  // CONTROL: a refused post (false) and a status that cannot be read (null) keep the prompt, which says a refused post is owed.
  for (const answer of [false, null]) {
    const kept = tickArgs({ dayPostDone: () => answer, lineFor: () => '' });
    ct.tickOnce(kept.o);
    assert.deepEqual(kept.sent.map(([, t]) => t), [ct.TURN_TEXT, ct.TURN_TEXT], 'dayPostDone ' + answer + ' should keep the prompt');
  }
  const threw = tickArgs({ dayPostDone: () => { throw new Error('x'); }, lineFor: () => '' });
  ct.tickOnce(threw.o);
  assert.equal(threw.sent.length, 2, 'a dayPostDone that throws keeps the prompt');
  // CONTROL: something waiting still reaches the agent, asked with floorMet so it is the owed-comments form.
  const asked = [];
  const owed = tickArgs({ dayPostDone: () => true, lineFor: (s, opts) => { asked.push(opts && opts.floorMet); return waiting; } });
  ct.tickOnce(owed.o);
  assert.deepEqual(owed.sent.map(([, t]) => t), [waiting, waiting]);
  assert.ok(asked.length && asked.every((x) => x === true), 'the waiting line was not asked for with floorMet');
  // CONTROL: below the floor (no post in the last day) the floor line is sent whatever dayPostDone says.
  const floor = tickArgs({ postTimes: () => [ago(30 * H)], dayPostDone: () => true, lineFor: () => '' });
  ct.tickOnce(floor.o);
  assert.deepEqual(floor.sent.map(([, t]) => t), [ct.FLOOR_TEXT, ct.FLOOR_TEXT]);
});

test('kosmos#11385: tickOnceAsync skips the same agents, and its per-agent recheck reads dayPostDone again', async () => {
  const quiet = tickArgs({ dayPostDone: () => true, lineFor: () => '' });
  assert.deepEqual(await ct.tickOnceAsync(quiet.o), []);
  // bea's post has not gone out when the pass starts, and has by the time the pass reaches her: she is not sent to.
  const calls = { ann: 0, bea: 0 };
  const late = tickArgs({ dayPostDone: (s) => { calls[s] += 1; return s === 'bea' && calls.bea > 1; }, lineFor: () => '' });
  await ct.tickOnceAsync(late.o);
  assert.deepEqual(late.sent.map(([s]) => s), ['ann']);
  assert.ok(calls.bea >= 2, 'the recheck did not ask about bea again');
  assert.equal(late.o.book.has('bea'), false, 'bea was booked a try she was never sent');
});

test('kosmos#11385: the board passes dayPostDone (communitystatus.postWentOrGoing) beside lineFor, or the rule never runs', () => {
  const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = SERVER.indexOf('await communityturn.tickOnceAsync({');
  assert.ok(at > -1, 'the board\'s turn pass moved; re-anchor');
  const call = SERVER.slice(at, SERVER.indexOf('\n        });', at));
  assert.match(call, /lineFor: \(session, opts\) => communityHomeLine\(session, opts\)/);
  assert.match(SERVER, /opts\.floorMet === true \? require\('\.\/engine\/communityhome'\)\.floorMetLine\(e\) : e\.line\) : null;/, 'communityHomeLine does not ask floorMetLine past the floor');
  assert.match(call, /dayPostDone: \(session, since\) => \{ const cs = require\('\.\/engine\/communitystatus'\); if \(itemsNow === undefined\) \{ try \{ itemsNow = cs\.itemsReader\(\); \} catch \{ itemsNow = null; \} \} return cs\.postWentOrGoing\(session, since, itemsNow\); \}/);
  assert.match(SERVER, /beforeRecheck: \(\) => \{ postsNow = undefined; taskDoneTries = undefined; itemsNow = undefined; \}/, 'a recheck reuses the pass\'s status read');
  assert.equal(typeof require('./communitystatus').postWentOrGoing, 'function');
});

test('kosmos#11385 (Splinter 12-17): the reply nudge does not use the quiet-past-floor gate', () => {
  const RN = fs.readFileSync(path.join(__dirname, 'replynudge.js'), 'utf8');
  assert.equal(typeof require('./replynudge').nudgeText, 'function', 'CONTROL: this is the reply nudge');
  for (const gate of ['quietPastFloor', 'postWentOrGoing', 'dayPostDone']) assert.doesNotMatch(RN, new RegExp(gate), 'the reply nudge is gated by ' + gate);
});

test('kosmos#11385: floorMetLine gives \'\' only for a whole read with nothing owed', () => {
  const { floorMetLine } = require('./communityhome');
  assert.equal(floorMetLine({ owedLine: 'Kosmos here: 2 comments wait', owed: 2 }), 'Kosmos here: 2 comments wait');
  assert.equal(floorMetLine({ owedLine: null, owed: 0, whole: true }), '', 'a whole read with nothing owed');
  assert.equal(floorMetLine({ owedLine: null, owed: 0, whole: false }), null, 'a partial read (posts or comments left unread) counted as nothing owed');
  assert.equal(floorMetLine({ owedLine: null, owed: null }), null, 'a read with a part missing counted as nothing owed');
  assert.equal(floorMetLine({ owedLine: '  ', owed: null }), null);
  assert.equal(floorMetLine({ owedLine: null }), null, 'an entry with no count');
  assert.equal(floorMetLine(null), null);
});

test('kosmos#11385: readWhole is false when a recent post or older comments were left unread', () => {
  const { readWhole } = require('./communityhome');
  const post = (extra) => Object.assign({ unanswered: [], more: false }, extra);
  assert.equal(readWhole({ posts: [post(), post()] }), true, 'CONTROL: every post read, no older comments');
  assert.equal(readWhole({ posts: [post(), post({ more: true })] }), false, 'a thread with older comments unread');
  assert.equal(readWhole({ posts: [post(), post({ unsure: true })] }), false, 'a comment left out because its replies were not all read');
  assert.equal(readWhole({ posts: [post()], postsCut: true }), false, 'recent posts past POSTS_CHECKED unread');
  assert.equal(readWhole({ posts: [post({ unanswered: null })] }), false, 'an unreadable thread');
  assert.equal(readWhole({}), false, 'no posts read');
});

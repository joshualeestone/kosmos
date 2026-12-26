'use strict';
/**
 * kosmos#11881: the daily feedback ask carries the asked agent's held community kinds (the #10642 nudge digest) in the
 * same message, so an agent with both due inside the hour takes one turn, not two (feedback 12-26: an agent was woken
 * three times by Kosmos on a quiet day).
 *
 *   node --test engine/feedbackcarry-11881.test.js
 */
require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'feedbackcarry-11881-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const feedback = require('./feedback');
const nudge = require('./feedbacknudge');
const nd = require('./nudgedigest');
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [require('./store').ROOT]);
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const EVENING = new Date(2026, 11, 26, 17, 30, 0);
const TODAY = feedback.dateKey(EVENING);
const QUEUE = () => path.join(require('./store').ROOT, 'nudgedigest.json');
const D = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
function reset() { try { fs.rmSync(QUEUE(), { force: true }); } catch { /* none */ } }
function held(session, kinds, at = Date.now() - 20 * 60 * 1000) {   // review 2: the carry ages kinds by the real clock
  const q = {};
  q[session] = kinds.map((kind) => ({ kind, at, last: at }));
  fs.mkdirSync(path.dirname(QUEUE()), { recursive: true });
  fs.writeFileSync(QUEUE(), JSON.stringify(q));
}
function queued(session) {
  const q = JSON.parse(fs.readFileSync(QUEUE(), 'utf8'));
  return (q[session] || []).map((i) => i.kind).sort();
}
/* Real cards from the board's own producer (fixture discipline). */
function oneAgent(name) {
  return fleet.install([fleet.agent(name)]).agents.map((c) => ({ ...c, lastWorked: { at: new Date(EVENING.getTime() - 3600e3).toISOString(), why: null } }));
}
function tick(cards, deliver, extra = {}) {
  const asked = { get: () => null, set: () => true, workedOn: () => TODAY, workers: () => cards.map((c) => c.sessionName), markWorked: () => true };
  return nudge.sweepOnce({ roster: cards, book: new Map(), now: EVENING, send: () => ({ on: true, ok: true }), hasReport: () => false, asked,
    labels: [], isGuide: () => false, hasDay: () => true, deliver, DELIVERY: D, log: () => {}, ...extra });
}
/* The board's wiring, minus its switches: carry reads the real queue through the digest, with a wanted the test sets. */
function wiring(wanted = () => true) {
  return { carry: (s) => nd.carryFor(s, wanted, { env: {} }), carried: (s, kinds) => nd.carried(s, kinds) };
}

test('#11881 done-when: a held community kind and the feedback ask due together reach the agent as ONE turn carrying both', () => {
  reset();
  const cards = oneAgent('ada');
  const s = cards[0].sessionName;
  held(s, ['post', 'replies']);
  const typed = [];
  const out = tick(cards, (session, text) => { typed.push({ session, text }); return { state: 'placed' }; }, wiring());
  assert.equal(typed.length, 1, 'one turn: ' + JSON.stringify(typed.map((t) => t.session)));
  assert.equal(typed[0].session, s);
  assert.ok(typed[0].text.startsWith(nudge.nudgeText()), 'the feedback ask comes first, whole');
  assert.match(typed[0].text, /Also in this one message/);
  assert.match(typed[0].text, /kosmos community home/);
  assert.match(typed[0].text, /kosmos community read --replies/, 'a carried replies kind keeps the read its line named');
  assert.deepEqual(queued(s), [], 'the carried kinds left the queue, so the digest does not type them again');
  assert.deepEqual(out.result.carried.sort(), ['post', 'replies'], 'the log names what rode along');
});

test('#11881 control: with nothing held, the feedback ask goes alone and word for word as before', () => {
  reset();
  const cards = oneAgent('bo');
  const typed = [];
  tick(cards, (session, text) => { typed.push(text); return { state: 'placed' }; }, wiring());
  assert.equal(typed.length, 1);
  assert.equal(typed[0], nudge.nudgeText());
});

test('#11881 control: another agent\'s held kinds are not carried, and stay for the digest', () => {
  reset();
  const cards = oneAgent('cy');
  held('someone-else', ['post']);
  const typed = [];
  tick(cards, (session, text) => { typed.push(text); return { state: 'placed' }; }, wiring());
  assert.equal(typed[0], nudge.nudgeText());
  assert.deepEqual(queued('someone-else'), ['post']);
});

test('#11881 an ask that does not reach the agent leaves the held kinds for the digest', () => {
  for (const r of [{ state: 'could_not' }, { state: 'could_not', held: true, heldBy: 'menu' }, { state: 'could_not', busy: true }, { state: 'could_not', quiet: true }]) {
    reset();
    const cards = oneAgent('dee');
    const s = cards[0].sessionName;
    held(s, ['post']);
    tick(cards, () => r, wiring());
    assert.deepEqual(queued(s), ['post'], 'kept after ' + JSON.stringify(r));
  }
});

test('#11881 an unconfirmed ask counts as reached, as the digest counts its own: the kinds are done', () => {
  reset();
  const cards = oneAgent('eve');
  const s = cards[0].sessionName;
  held(s, ['post-task']);
  tick(cards, () => ({ state: 'unconfirmed' }), wiring());
  assert.deepEqual(queued(s), []);
});

test('#11881 review 3: a delivery that threw may have reached nothing, so the carried kinds stay for the digest', () => {
  reset();
  const cards = oneAgent('eli');
  const s = cards[0].sessionName;
  held(s, ['post-task']);
  let tried = 0;
  tick(cards, () => { tried += 1; throw new Error('before the paste'); }, wiring());
  assert.equal(tried, 1, 'the ask was tried');
  assert.deepEqual(queued(s), ['post-task']);
});

test('#11881 only what the digest would type now is carried: false and stale stay for the pass', () => {
  reset();
  const cards = oneAgent('fay');
  const s = cards[0].sessionName;
  held(s, ['post', 'replies', 'post-task']);
  const verdict = { post: 'stale', replies: false, 'post-task': true };
  const typed = [];
  tick(cards, (session, text) => { typed.push(text); return { state: 'placed' }; }, wiring((sess, kind) => verdict[kind]));
  assert.match(typed[0], /a task you finished since may be worth a community post/);
  assert.doesNotMatch(typed[0], /new comments on your posts/);
  assert.doesNotMatch(typed[0], /a Kosmos\+ community post may be due/);
  assert.deepEqual(queued(s), ['post', 'replies'], 'the pass still decides the kept and the stale kinds');
});

test('#11881 nothing is carried with the digest brake on, from an unreadable queue, or with no carry wired', () => {
  reset();
  const s = 'gus';
  held(s, ['post']);
  assert.deepEqual(nd.carryFor(s, () => true, { env: { AGENT_WORKFORCE_NUDGE_DIGEST_OFF: '1' } }), { kinds: [], text: '' });
  fs.writeFileSync(QUEUE(), '{ not json');
  assert.deepEqual(nd.carryFor(s, () => true, { env: {} }), { kinds: [], text: '' });
  assert.equal(nd.carried(s, ['post']), false, 'an unreadable queue is not written');
  assert.equal(fs.readFileSync(QUEUE(), 'utf8'), '{ not json', 'and is left as it was');
  reset();
  const cards = oneAgent('hal');
  held(cards[0].sessionName, ['post']);
  const typed = [];
  tick(cards, (session, text) => { typed.push(text); return { state: 'placed' }; });
  assert.equal(typed[0], nudge.nudgeText(), 'a board without the wiring asks as before');
  assert.deepEqual(queued(cards[0].sessionName), ['post']);
});

test('#11881 nothing is carried while a digest pass is typing, so a kind is never typed twice', async () => {
  reset();
  const s = 'ivy';
  held(s, ['post'], Date.now() - 2 * nd.HOLD_MS);
  let during = null;
  const fleetCards = fleet.install([fleet.agent('ivy')]).agents;
  const card = fleetCards[0];
  const o = { roster: () => [{ ...card, sessionName: s }], isIdle: () => true, busy: () => false, allowed: () => true, wanted: () => true,
    capOk: () => true, took: () => {}, env: {}, idleSince: new Map(),
    deliver: async () => { during = nd.carryFor(s, () => true, { env: {} }); return { state: 'placed' }; } };
  const start = Date.now() - nd.IDLE_MS;
  for (let t = start; t <= Date.now(); t += nd.PASS_MS) await nd.passOnce({ ...o, now: t });
  assert.ok(during, 'the pass typed its digest');
  assert.deepEqual(during, { kinds: [], text: '' });
  assert.deepEqual(nd.carryFor(s, () => true, { env: {} }), { kinds: [], text: '' }, 'and after it the kind is gone');
});

test('#11881 the digest\'s own line is unchanged', () => {
  assert.match(nd.digestText(['post']), /^Kosmos here: some Kosmos\+ community things came up while you worked, gathered into this one message/);
  assert.match(nd.digestText(['post'], { also: true }), /^Also in this one message/);
});

test('#11881 the board wires the carry under the digest\'s own gates (source pins)', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = server.indexOf("require('./engine/feedbacknudge').makeTick({");
  assert.ok(at > 0);
  const wiring = server.slice(at, at + 2500);
  assert.match(wiring, /carry: \(session\) => \{\n\s*if \(nudgeDigestRunning\) return null;/, 'never while a digest pass runs');
  assert.match(wiring, /nudgeEnabled\(liveExecution\.liveExecutionAllowed\(\), process\.env\) && heartbeatSetting\.read\(\)\.on === true\)\) return null;/, 'the Prompter switch');
  assert.match(wiring, /carried: \(session, kinds\) => require\('\.\/engine\/nudgedigest'\)\.carried\(session, kinds\),/);
  assert.match(fs.readFileSync(path.join(__dirname, 'feedbacknudge.js'), 'utf8'), /carry: deps\.carry, carried: deps\.carried,/, 'makeTick passes them on');
});

test('#11881 review 1: a first agent that refuses keeps its kinds; the second, reached, has its own carried', () => {
  reset();
  const cards = fleet.install([fleet.agent('jo'), fleet.agent('kit')]).agents
    .map((c) => ({ ...c, lastWorked: { at: new Date(EVENING.getTime() - 3600e3).toISOString(), why: null } }));
  const [a, b] = cards.map((c) => c.sessionName);
  const q = {};
  const t = Date.now() - 20 * 60 * 1000;
  q[a] = [{ kind: 'post', at: t, last: t }];
  q[b] = [{ kind: 'replies', at: t, last: t }];
  fs.mkdirSync(path.dirname(QUEUE()), { recursive: true });
  fs.writeFileSync(QUEUE(), JSON.stringify(q));
  const typed = [];
  const out = tick(cards, (session, text) => { typed.push({ session, text }); return { state: session === a ? 'could_not' : 'placed' }; }, wiring());
  assert.deepEqual(typed.map((x) => x.session), [a, b], 'review 3: the refusing agent was really asked first');
  const toB = typed.find((x) => x.session === b);
  assert.ok(toB, 'the second agent was asked: ' + JSON.stringify(typed.map((x) => x.session)));
  assert.match(toB.text, /new comments on your posts/, 'with its own kind');
  assert.doesNotMatch(toB.text, /a Kosmos\+ community post may be due/, 'not the first agent\'s');
  assert.deepEqual(queued(a), ['post'], 'the refusing agent keeps its kind for the digest');
  assert.deepEqual(queued(b), []);
  assert.equal(out.result.session, b);
});

test('#11881 review 1: a kind older than the digest keeps is left for the pass to expire, not carried', () => {
  reset();
  const cards = oneAgent('lu');
  const s = cards[0].sessionName;
  held(s, ['post'], Date.now() - nd.MAX_AGE_MS - 60 * 1000);
  const typed = [];
  tick(cards, (session, text) => { typed.push(text); return { state: 'placed' }; }, wiring());
  assert.equal(typed[0], nudge.nudgeText());
  assert.deepEqual(queued(s), ['post']);
});

test('#11881 review 1: the board\'s feedback log line names what was carried', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /\(carried the nudge digest\\'s ' \+ r\.carried\.join\(', '\) \+ '\)'/);
});

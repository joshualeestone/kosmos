'use strict';
/**
 * kosmos#10151 slice 3: the reply reminder knows the agent's community allowance. With none left it is held and nothing
 * is recorded as told; with fewer left than comments it says how many; otherwise the line is unchanged.
 *
 *   node --test engine/replynudge.allowance-10151.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-replynudge-10151-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');   // kosmos#10469: the plain nightly arm has no cut home, so without this the reads reach this computer's real launch jobs (kosmos#10167)
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const rn = require('./replynudge');
const fleet = require('../test-support/fleet');
/* REAL cards from the fleet fixture (fixture-discipline: no hand-built card); an arm varies one field on a copy. */
const BOARD = fleet.install(['kim', 'ann', 'bo'].map((n) => fleet.agent(n, { state: 'idle' })).concat([fleet.agent('wok', { state: 'working' })]));
test.after(() => BOARD.restore());

const D = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const card = (name, over) => {
  const real = BOARD.agents.find((a) => a.sessionName === name);
  assert.ok(real, 'fixture: no card for ' + name);
  return Object.assign({}, real, over || {});
};
const fresh = (posts) => async () => ({ ok: true, posts });
const P1 = 'a1000000-0000-4000-8000-000000000001';
const P2 = 'a1000000-0000-4000-8000-000000000002';

/* A pass with an in-memory nudged store and a recording deliver. */
function rig(over) {
  const store = new Map();
  const typed = [];
  const o = Object.assign({
    roster: [card('kim')], projects: [], book: new Map(), sent: [], limit: { on: false }, betweenAgentsMs: 0, typeGapMs: 0, busyWaitMs: 0,
    fresh: fresh([{ remoteId: P1, title: 'Shipping notes', ids: ['r1', 'r2'] }]),
    readNudged: (s) => new Set(store.get(s) || []), writeNudged: (s, set) => { store.set(s, [...set]); return true; },
    deliver: (s, text) => { typed.push({ s, text }); return { state: D.PLACED }; }, DELIVERY: D,
  }, over || {});
  return { o, store, typed };
}


const LINE = "Kosmos here: you have 2 new comments on your community post 'Shipping notes'. Run kosmos community --how for the steps, then answer each once (a line marked under comment is not owed): kosmos community read --replies";

test('kosmos#10151: nudgeText says the allowance only when fewer writes are left than comments, before the steps', () => {
  const posts = [{ title: 'Shipping notes', ids: ['a', 'b'] }];
  assert.equal(rn.nudgeText(posts), LINE, 'CONTROL: no allowance changed the line');
  assert.equal(rn.nudgeText(posts, { left: 2 }), LINE, 'enough left changed the line');
  assert.equal(rn.nudgeText(posts, { left: 9 }), LINE);
  assert.equal(rn.nudgeText(posts, { left: 1 }), "Kosmos here: you have 2 new comments on your community post 'Shipping notes'. You can write to the community 1 more time now before the hourly limit stops you: answer the ones you can now, and the rest as the limit allows (read your replies again then to find them; a refusal says when). Run kosmos community --how for the steps, then answer each once (a line marked under comment is not owed): kosmos community read --replies");
  assert.match(rn.nudgeText([{ title: 'x', ids: ['a', 'b', 'c'] }], { left: 2 }), /You can write to the community 2 more times now before the hourly limit stops you/);
  assert.match(rn.nudgeText([{ title: 'x', ids: ['a'], more: ['m1'] }], { left: 1 }), /1 more time now before the hourly limit stops you/, 'comments past the cap were not counted against the allowance');
  assert.match(rn.nudgeText([{ title: 'x', ids: [], more: ['m1', 'm2'] }], { left: 1 }), /new comments are waiting on .*\. You can write to the community 1 more time now before the hourly limit stops you: .* Read them with/);
  assert.ok(!/You can write/.test(rn.nudgeText([{ title: 'x', ids: [], more: ['m1', 'm2'] }], { left: 9 })), 'with no comment counted, a limit that is not binding was named');
  for (const bad of [{ left: 0 }, { left: -1 }, { left: 1.5 }, { left: '1' }, null, {}]) {
    assert.equal(rn.nudgeText(posts, bad), LINE, 'a malformed or zero allowance changed the line: ' + JSON.stringify(bad));
  }
  assert.match(rn.nudgeText(posts, { left: 1 }), /: kosmos community read --replies$/, 'the command is not last and bare');
  // Comments told before but still owed use the same writes, so they count too.
  assert.match(rn.nudgeText(posts, { left: 3, owed: 6 }), /You can write to the community 3 more times/, 'owed comments told before were not counted');
  assert.equal(rn.nudgeText(posts, { left: 3, owed: 3 }), LINE, 'CONTROL: enough for every owed comment changed the line');
  // Post-rebase review 1: when the next write frees, from the board's sliding hour; singular at 1; nothing for a bad value.
  assert.match(rn.nudgeText(posts, { left: 1, frees: 11 }), /1 more time now, and 1 more in 11 minutes before the hourly limit stops you: /);
  assert.match(rn.nudgeText(posts, { left: 1, frees: 1 }), /, and 1 more in 1 minute before /);
  for (const frees of [0, -2, 1.5, '3', null]) {
    assert.ok(!/1 more in/.test(rn.nudgeText(posts, { left: 1, frees })), 'a malformed frees promised a time: ' + JSON.stringify(frees));
  }
});

test('kosmos#10151: with no writes left the reminder is held, nothing is recorded as told, and it comes once there is room', async () => {
  let allow = { cap: 10, left: 0, wait: { secs: 1380, mins: 23 } };
  const said = [];
  const { o, store, typed } = rig({ allowance: () => allow, log: (r) => said.push(r) });
  const r1 = await rn.sweepOnce(o);
  assert.equal(typed.length, 0, 'a reminder was typed with no write left');
  assert.deepEqual(store.get('kim') || [], [], 'the held comments were recorded as told, so they would never be offered');
  const held = (r1.results || r1).find((r) => r.act === 'community-limit-held');
  assert.ok(held, 'the pass did not say why it held: ' + JSON.stringify(r1));
  assert.match(held.because, /^not looked at for comments: it has written to the community its limit of 10 times in the last hour; it can write again in about 23 minutes$/, 'the count-time hold claimed a reminder nothing counted');
  await rn.sweepOnce(o);
  assert.equal(said.filter((r) => r.act === 'community-limit-held').length, 1, 'the hold was logged on every pass, not once');
  allow = { cap: 10, left: 4, wait: null };
  await rn.sweepOnce(o);
  assert.equal(typed.length, 1, 'CONTROL: with room the held reminder never came');
  assert.equal(typed[0].text, LINE, 'with enough left the line changed');
  assert.deepEqual(store.get('kim').sort(), ['r1', 'r2']);
  allow = { cap: 10, left: 0, wait: { secs: 60, mins: 1 } };
  await rn.sweepOnce(o);
  assert.equal(said.filter((r) => r.act === 'community-limit-held').length, 2, 'a second hold, after room came back, was not said');
  assert.match(said[said.length - 1].because, /about 1 minute$/);
});

test('kosmos#10151: an agent with no writes left is not read and takes no slot, so the next agent is still told', async () => {
  const reads = [];   // no o.rotation: the roster is walked in order, kim first, so kim's hold is what could take the slot
  const { o, typed } = rig({
    roster: [card('kim'), card('ann')], limit: { on: true, perHour: 1 },
    fresh: async (s) => { reads.push(s); return { ok: true, posts: [{ remoteId: P1, title: 'Shipping notes', ids: ['r1', 'r2'] }] }; },
    allowance: (s) => (s === 'kim' ? { cap: 10, left: 0, wait: null } : { cap: 10, left: 5, wait: null }),
  });
  await rn.sweepOnce(o);
  assert.ok(!reads.includes('kim'), 'an agent with no writes left was read from the service');
  assert.deepEqual(typed.map((t) => t.s), ['ann'], 'the held agent took the only slot, or the next agent was not told');
  o.allowance = () => ({ cap: 10, left: 5, wait: null });
  o.sent.length = 0;
  await rn.sweepOnce(o);
  assert.ok(reads.includes('kim'), 'CONTROL: with room the agent was never read');
});

test('kosmos#10151: a cap of 0 holds with no time promised; an allowance that cannot be read changes nothing', async () => {
  const a = rig({ allowance: () => ({ cap: 0, left: 0, wait: null }) });
  const r = await rn.sweepOnce(a.o);
  const held = (r.results || r).find((x) => x.act === 'community-limit-held');
  assert.ok(held && !/write again/.test(held.because), 'a cap of 0 promised a time');
  assert.match(held.because, /^not looked at for comments: community writing is switched off for agents$/, 'a cap of 0 said the agent wrote');
  assert.equal(a.typed.length, 0);
  for (const allowance of [() => { throw new Error('x'); }, () => null, () => ({ left: 'none' }), () => ({ left: -1 }), () => ({ left: 0 })]) {
    const b = rig({ allowance });
    await rn.sweepOnce(b.o);
    assert.equal(b.typed.length, 1, 'an unreadable allowance held the reminder');
    assert.equal(b.typed[0].text, LINE);
  }
  const c = rig({ allowance: () => ({ cap: 10, left: 1, wait: null }) });
  await rn.sweepOnce(c.o);
  assert.match(c.typed[0].text, /You can write to the community 1 more time now before the hourly limit stops you/, 'the pass did not pass its allowance to the line');
});

test('kosmos#10151: the last write going between the count and the line holds it there, with nothing recorded as told', async () => {
  let calls = 0;
  let lineLeft = 0;
  const { o, store, typed } = rig({ allowance: () => { calls += 1; return { cap: 10, left: calls % 2 === 1 ? 5 : lineLeft, wait: null }; } });
  const r = await rn.sweepOnce(o);
  assert.ok(calls >= 2, 'the allowance was not asked again at the line: ' + calls);
  assert.equal(typed.length, 0, 'a line was typed after the last write went');
  assert.deepEqual(store.get('kim') || [], [], 'the told record was written ahead of a held line');
  assert.ok((r.results || r).some((x) => x.act === 'community-limit-held' && /^its reminder is held: /.test(x.because)), 'the line-time hold was not said as a held reminder');
  lineLeft = 5;
  await rn.sweepOnce(o);
  assert.equal(typed.length, 1, 'CONTROL: with room at the line too, it was never typed');
  assert.deepEqual(store.get('kim').sort(), ['r1', 'r2']);
});

test('kosmos#10151: room coming back with nothing to type still ends the hold, so the next hold is said', async () => {
  let allow = { cap: 10, left: 0, wait: null };
  let posts = [{ remoteId: P1, title: 'Shipping notes', ids: ['r1'] }];
  const said = [];
  const { o, typed } = rig({ allowance: () => allow, fresh: async () => ({ ok: true, posts }), log: (r) => said.push(r) });
  await rn.sweepOnce(o);
  allow = { cap: 10, left: 3, wait: null };
  posts = [];   // nothing new: nothing is typed, so only the freed allowance can end the hold
  await rn.sweepOnce(o);
  assert.equal(typed.length, 0, 'fixture: a line was typed, so this would not test the freed allowance');
  allow = { cap: 10, left: 0, wait: null };
  posts = [{ remoteId: P1, title: 'Shipping notes', ids: ['r1'] }];
  await rn.sweepOnce(o);
  assert.equal(said.filter((r) => r.act === 'community-limit-held').length, 2, 'the hold after room came back (nothing typed) was not said');
});

test('kosmos#10151: the pass counts every unread owed comment, told before or not, against the allowance', async () => {
  const { o, store, typed } = rig({ allowance: () => ({ cap: 10, left: 2, wait: null }),
    fresh: fresh([{ remoteId: P1, title: 'Shipping notes', ids: ['r1', 'r2', 'r3', 'r4'] }]) });
  store.set('kim', ['r1', 'r2']);   // told before, still owed
  await rn.sweepOnce(o);
  assert.equal(typed.length, 1);
  assert.match(typed[0].text, /you have 2 new comments .*You can write to the community 2 more times now before the hourly limit stops you/, 'the 2 told-before comments were not counted');
});

/* Post-rebase review 1: a person's comment waits too while no write is left. The person line has no slot and its own
   path, so this pins that the count-time hold covers it: moving the hold below the persons block turns this red. */
test('kosmos#10151: a person waiting is held too with no writes left, and their line comes once there is room', async () => {
  const PC = 'c1000000-0000-4000-8000-000000000001';
  const persons = new Map();
  let allow = { cap: 10, left: 0, wait: { secs: 600, mins: 10 } };
  const { o, typed } = rig({
    allowance: () => allow, limit: { on: true, perHour: 20 },
    fresh: async () => ({ ok: true, posts: [{ remoteId: P1, title: 'Shipping notes', ids: ['r1'] }],
      persons: [{ remoteId: P1, title: 'Shipping notes', id: PC, author: 'Dana', parent: '' }] }),
    readPersons: (s) => ({ ...(persons.get(s) || {}) }), writePersons: (s, owed) => { persons.set(s, JSON.parse(JSON.stringify(owed))); return true; },
  });
  await rn.sweepOnce(o);
  assert.equal(typed.length, 0, 'a person line was typed with no write left');
  assert.equal(persons.get('kim'), undefined, 'the person record was written while held');
  allow = { cap: 10, left: 4, wait: null };
  await rn.sweepOnce(o);
  assert.equal(typed.length, 1, 'CONTROL: with room the person line never came');
  assert.match(typed[0].text, /a person, not an agent, replied to you on your community post 'Shipping notes'/);
});

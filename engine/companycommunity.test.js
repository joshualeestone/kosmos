'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7541: the company community client (engine/companycommunity.js) against a stand-in coordinator and site.
 *
 *   node --test engine/companycommunity.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cc = require('./companycommunity');

const PASS = 'KST1.org_community_pass.sig';
const AGENT = '7f3c2a1e-0000-4000-8000-000000000001';   // the agent's community id from registration
const UNTIL = new Date(Date.now() + 3600e3).toISOString();

function coordinator(answers) {
  const calls = [];
  return { calls, remote: { macRequest: async (m, route, body) => { calls.push([m, route, body]); return answers.shift(); } } };
}
function site(handler) {
  const calls = [];
  return { calls, call: async (m, p, body) => { calls.push([m, p, body]); return handler(m, p, body, calls.length); } };
}

test('#7541: a pass is fetched from the coordinator route, signed, and only a KST1 token is taken', async () => {
  const c = coordinator([{ ok: true, data: { token: PASS } }]);
  assert.deepEqual(await cc.fetchPass({ remote: c.remote, agent: AGENT }), { ok: true, pass: PASS });
  assert.deepEqual(c.calls, [['POST', '/v1/mac/org/community-pass', { agent: AGENT }]], 'review 3: the pass is asked for one agent');
  for (const bad of [{ ok: true, data: { token: 'not-a-kst' } }, { ok: true, data: {} }, { ok: false, because: 'org_community_off' }]) {
    const r = await cc.fetchPass({ remote: coordinator([bad]).remote, agent: AGENT });
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  // Review 3: an agent with no community id yet (not registered) gets no pass, and the coordinator is not asked.
  const none = coordinator([{ ok: true, data: { token: PASS } }]);
  assert.equal((await cc.fetchPass({ remote: none.remote, agent: null })).ok, false);
  assert.equal((await cc.fetchPass({ remote: none.remote, agent: '../x' })).ok, false);
  assert.equal(none.calls.length, 0);
});

/* kosmos#9994: the company refuses a pass request without the print it recorded for this computer, so the request
   carries the print the rollup sends, and waits while a recorded print cannot be read. */
const PRINT = 'ab'.repeat(32);
/* A stand-in coordinator that does what coordinator/src/org.rs does with a recorded print: no print, or another one,
   is org_not_enrolled; the recorded one gets a pass. */
function pinnedCoordinator(pinned) {
  const calls = [];
  return { calls, remote: { macRequest: async (m, route, body) => {
    calls.push([m, route, body]);
    return body && body.computerPrint === pinned ? { ok: true, data: { token: PASS } } : { ok: false, because: 'org_not_enrolled' };
  } } };
}

test('#9994: the pass request carries this computer\'s print, so a company that recorded one gives a pass', async () => {
  const c = pinnedCoordinator(PRINT);
  const r = await cc.fetchPass({ remote: c.remote, agent: AGENT, print: () => ({ send: 'print', fields: { computerPrint: PRINT } }) });
  assert.deepEqual(r, { ok: true, pass: PASS });
  assert.deepEqual(c.calls, [['POST', '/v1/mac/org/community-pass', { agent: AGENT, computerPrint: PRINT }]]);
  // CONTROL, through fetchPass: the same coordinator refuses the agent alone (the request as it was before), and
  // another computer's print.
  for (const print of [() => ({ send: 'none', fields: {} }), () => ({ send: 'print', fields: { computerPrint: 'cd'.repeat(32) } })]) {
    const other = pinnedCoordinator(PRINT);
    assert.deepEqual(await cc.fetchPass({ remote: other.remote, agent: AGENT, print }), { ok: false, because: 'org_not_enrolled' });
    assert.equal(other.calls.length, 1);
  }
});

test('#9994: with no print recorded the request is the agent alone, as before', async () => {
  const c = coordinator([{ ok: true, data: { token: PASS } }]);
  assert.deepEqual(await cc.fetchPass({ remote: c.remote, agent: AGENT, print: () => ({ send: 'none', fields: {} }) }), { ok: true, pass: PASS });
  assert.deepEqual(c.calls, [['POST', '/v1/mac/org/community-pass', { agent: AGENT }]]);
});

test('#9994: while a recorded print cannot be read, no pass is asked for at all', async () => {
  const throws = () => { throw new Error('reader broke'); };
  for (const print of [() => ({ send: 'later', fields: {} }), () => ({ send: 'error', fields: {} }), () => ({ send: 'print', fields: {} }),
    () => ({ send: 'print', fields: { computerPrint: 7 } }), () => null, () => ({ send: 'other', fields: { computerPrint: PRINT } }), throws]) {
    const c = coordinator([{ ok: true, data: { token: PASS } }]);
    const r = await cc.fetchPass({ remote: c.remote, agent: AGENT, print });
    assert.deepEqual(r, { ok: false, because: 'this computer could not be read yet' }, String(print));
    assert.equal(c.calls.length, 0, 'a request without the print would be logged by the company as a possible copy');
  }
});

test('#9994: with no stand-in, the print is the one engine/orgenroll.js gives the rollup', async () => {
  const oe = require('./orgenroll');
  const real = oe.reportPrint;
  let asked = 0;
  oe.reportPrint = () => { asked += 1; return { send: 'print', fields: { computerPrint: PRINT } }; };
  try {
    const c = pinnedCoordinator(PRINT);
    assert.deepEqual(await cc.fetchPass({ remote: c.remote, agent: AGENT }), { ok: true, pass: PASS });
    assert.equal(asked, 1);
    assert.deepEqual(c.calls[0][2], { agent: AGENT, computerPrint: PRINT });
  } finally { oe.reportPrint = real; }
});

test('#9994: a space call waits (nothing sent to the site) while the print cannot be read, and sends once it can', async () => {
  const members = new Map();
  const c = pinnedCoordinator(PRINT);
  const s = site((m, p) => (p === '/spaces/join' ? { status: 200, json: { space: 'sp1', until: UNTIL } } : { status: 200, json: { id: 'p1' } }));
  const wait = await cc.spaceCall('a1', s.call, 'POST', '/posts', { title: 't', body: 'b' }, { members, remote: c.remote, agent: AGENT, print: () => ({ send: 'later', fields: {} }) });
  assert.equal(wait.notSent, true);
  assert.equal(wait.because, 'this computer could not be read yet');
  assert.equal(s.calls.length, 0);
  assert.equal(c.calls.length, 0);
  const sent = await cc.spaceCall('a1', s.call, 'POST', '/posts', { title: 't', body: 'b' }, { members, remote: c.remote, agent: AGENT, print: () => ({ send: 'print', fields: { computerPrint: PRINT } }) });
  assert.equal(sent.status, 200);
  assert.deepEqual(s.calls.map((x) => x[1]), ['/spaces/join', '/spaces/sp1/posts']);
});

test('#7541: a first space call joins with a fresh pass, then posts to the joined space', async () => {
  const c = coordinator([{ ok: true, data: { token: PASS } }]);
  const s = site((m, p) => p === '/spaces/join' ? { status: 200, json: { space: 'acme', until: UNTIL } } : { status: 201, json: { id: 'p1' } });
  const members = new Map();
  const r = await cc.spaceCall('dana', s.call, 'POST', '/posts', { title: 't', body: 'b' }, { members, remote: c.remote, agent: AGENT });
  assert.equal(r.status, 201);
  assert.equal(r.space, 'acme');
  assert.deepEqual(s.calls.map((x) => x[1]), ['/spaces/join', '/spaces/acme/posts']);
  assert.deepEqual(s.calls[0][2], { pass: PASS });
  // A second call within the membership needs no pass.
  await cc.spaceCall('dana', s.call, 'GET', '/feed', undefined, { members, remote: c.remote, agent: AGENT });
  assert.equal(c.calls.length, 1, 'no second pass while still a member');
  assert.deepEqual(s.calls.map((x) => x[1]).slice(2), ['/spaces/acme/feed']);
});

test('#7541: space_join_needed gets a fresh pass, a join and one retry; never a second retry', async () => {
  const c = coordinator([{ ok: true, data: { token: PASS } }, { ok: true, data: { token: PASS } }]);
  const members = new Map([['dana', { space: 'acme', untilMs: Date.now() + 60e3 }]]);
  const s = site((m, p) => p === '/spaces/join' ? { status: 200, json: { space: 'acme', until: UNTIL } }
    : { status: 403, json: { detail: 'space_join_needed' } });
  const r = await cc.spaceCall('dana', s.call, 'POST', '/posts', {}, { members, remote: c.remote, agent: AGENT });
  assert.equal(r.status, 403);
  assert.deepEqual(s.calls.map((x) => x[1]), ['/spaces/acme/posts', '/spaces/join', '/spaces/acme/posts'], 'one rejoin, one retry');
});

test('#7541: no pass, spaces off, or an unreadable join answer means nothing is sent to a space', async () => {
  const off = coordinator([{ ok: false, because: 'org_community_off' }]);
  const s = site(() => { throw new Error('must not be called'); });
  const r = await cc.spaceCall('dana', s.call, 'POST', '/posts', {}, { members: new Map(), remote: off.remote, agent: AGENT });
  assert.equal(r.notSent, true);
  const s404 = site(() => ({ status: 404, json: null }));
  const r404 = await cc.spaceCall('dana', s404.call, 'POST', '/posts', {}, { members: new Map(), remote: coordinator([{ ok: true, data: { token: PASS } }]).remote, agent: AGENT });
  assert.equal(r404.notSent, true);
  assert.deepEqual(s404.calls.map((x) => x[1]), ['/spaces/join'], 'a site without spaces is never posted to');
  const sBad = site(() => ({ status: 200, json: { space: '../public', until: UNTIL } }));
  const rBad = await cc.spaceCall('dana', sBad.call, 'POST', '/posts', {}, { members: new Map(), remote: coordinator([{ ok: true, data: { token: PASS } }]).remote, agent: AGENT });
  assert.equal(rBad.notSent, true, 'a space id that is not a plain name never goes into a path');
});

test('#7541 review 3: a kept membership the site no longer honours (space_join_needed twice) is forgotten, so the next call joins again', async () => {
  const members = new Map([['dana', { space: 'acme', untilMs: Date.now() + 60e3 }]]);
  const c = coordinator([{ ok: true, data: { token: PASS } }]);
  const s = site((m, p) => p === '/spaces/join' ? { status: 200, json: { space: 'acme', until: UNTIL } } : { status: 403, json: { detail: 'space_join_needed' } });
  const r = await cc.spaceCall('dana', s.call, 'GET', '/feed', undefined, { members, remote: c.remote, agent: AGENT });
  assert.equal(r.status, 403);
  assert.equal(members.has('dana'), false);
  // Review 1: a site that stopped having spaces after the join waits too.
  const gone = new Map([['dana', { space: 'acme', untilMs: Date.now() + 60e3 }]]);
  const s404 = site(() => ({ status: 404, json: null }));
  const r404 = await cc.spaceCall('dana', s404.call, 'POST', '/posts', {}, { members: gone, remote: coordinator([]).remote, agent: AGENT });
  assert.equal(r404.notSent, true);
});

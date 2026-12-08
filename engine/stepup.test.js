'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8728: the second step typed on the board, and what it raises. No network: macRequest is a stand-in. */
const test = require('node:test');
const assert = require('node:assert/strict');
const stepup = require('./stepup');

const SID = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
const H = (sid, cookie) => ({ [stepup.SESSION_HEADER]: sid, ...(cookie ? { cookie } : {}) });
const kosmosPlus = (answers) => {
  const sent = [];
  const macRequest = async (method, route, body) => { sent.push([method, route, body]); const a = answers[route.split('/').pop()]; return typeof a === 'function' ? a(body) : a; };
  return { macRequest, sent };
};
const STARTED = { ok: true, data: { second: 'totp', challenge: 'ch-1', expires_in: 600, sent_to: null } };
const pairOf = (setCookie) => setCookie.split(';')[0];
test.beforeEach(() => stepup.resetForTests());

async function raise(sid, now) {
  const k = kosmosPlus({ start: STARTED, verify: { ok: true, data: { ok: true } } });
  assert.equal((await stepup.start(H(sid), { macRequest: k.macRequest, now })).ok, true);
  const got = await stepup.verify(H(sid), '123 456', { macRequest: k.macRequest, now });
  assert.equal(got.ok, true);
  assert.deepEqual(k.sent[1], ['POST', '/v1/mac/step-up/verify', { challenge: 'ch-1', code: '123456' }], 'the code or its challenge was sent wrong');
  return got.cookie;
}

test('kosmos#9852: a right code raises this session, with its own cookie, for the session: its hold a day at most, never ten minutes', async () => {
  let t = 1000000;
  const cookie = await raise(SID, () => t);
  assert.equal(stepup.HELD_MS, 24 * 60 * 60 * 1000, 'the ceiling is the longest a window from another computer lives');
  for (const part of ['__Host-kosmos_stepup=', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(cookie.includes(part), part);
  // kosmos#10505: the cookie outlives the browser's trust (30 days), so the record on disk decides, never the cookie.
  const age = Number((/Max-Age=(\d+)/.exec(cookie) || [])[1]);
  assert.ok(age * 1000 > stepup.TRUSTED_MS, 'the cookie (Max-Age ' + age + ') ends before the trust it carries');
  assert.doesNotMatch(cookie, /Domain/i, '__Host- allows no Domain');
  const mine = pairOf(cookie);
  assert.equal(stepup.passes(H(SID, 'x=1; ' + mine), t), true);
  assert.equal(stepup.passes(H(SID, mine), t + 10 * 60 * 1000), true, 'it was asked again after ten minutes');
  assert.equal(stepup.passes(H(SID, mine), t + stepup.HELD_MS - 1), true);
  // The session's hold ends at the ceiling: seen by a caller that will not take the browser's trust (within < a day).
  assert.equal(stepup.passes(H(SID, mine), t + stepup.HELD_MS, stepup.HELD_MS - 1), false, 'the hold outlived the ceiling');
  // kosmos#10505: past the hold, the same browser is still trusted for a caller content with a day's hold.
  assert.equal(stepup.passes(H(SID, mine), t + stepup.HELD_MS), true, 'the trusted browser was not let through after the hold');
  assert.equal(stepup.passes(H(SID, mine), t), false, 'a spent raise came back when the clock went back');
});

test('kosmos#10505: a clock set back before the raise ends the session hold itself, not only the trust', async () => {
  // The session-hold branch alone (a caller asking for less than a day never reads the trust): an entry claiming more
  // than its whole life is dropped, and stays dropped when the clock comes back.
  const t = 5000000;
  const mine = pairOf(await raise(SID, () => t));
  assert.equal(stepup.passes(H(SID, mine), t + 1, stepup.HELD_MS - 1), true, 'CONTROL: the hold, read without the trust');
  assert.equal(stepup.passes(H(SID, mine), t - 1, stepup.HELD_MS - 1), false, 'a clock set back stretched the hold past its whole life');
  assert.equal(stepup.passes(H(SID, mine), t + 1, stepup.HELD_MS - 1), false, 'the stretched hold came back with the clock');
});

test('kosmos#9852: the hold ends with the session, because the next window is another id that was never raised', async () => {
  const t = 2000000;
  const mine = pairOf(await raise(SID, () => t));
  const NEXT = SID.slice(0, -1) + (SID.endsWith('a') ? 'b' : 'a');
  assert.equal(stepup.passes(H(SID, mine), t + 1), true, 'CONTROL: the session that typed it');
  // The hold is per session: a new one is not raised (seen by a caller that will not take the browser's trust).
  assert.equal(stepup.passes(H(NEXT, mine), t + 1, stepup.HELD_MS - 1), false, 'a new session (signed in again, a new window, a new pairing) carried the old one\'s hold in');
  // kosmos#10505, on purpose: the same browser in a new session of its own is trusted, which is the change.
  assert.equal(stepup.passes(H(NEXT, mine), t + 1), true, 'the browser that typed the code was asked again in a new window');
  assert.equal(stepup.passes({ cookie: mine }, t + 1), false, 'a request the gate named no session for');
  assert.equal(stepup.passes(H(SID, mine), t + 2), true, 'CONTROL: asking for another session did not spend this one');
});

test('kosmos#9852: a caller may ask for a recent code, and an old one is refused for it alone', async () => {
  const t = 3000000;
  const mine = pairOf(await raise(SID, () => t));
  assert.equal(stepup.FRESH_MS, 10 * 60 * 1000);
  assert.equal(stepup.passes(H(SID, mine), t + stepup.FRESH_MS - 1, stepup.FRESH_MS), true, 'CONTROL: inside ten minutes');
  assert.equal(stepup.passes(H(SID, mine), t + stepup.FRESH_MS, stepup.FRESH_MS), false, 'a code ten minutes old counted as recent');
  assert.equal(stepup.passes(H(SID, mine), t + stepup.FRESH_MS), true, 'the too-old answer spent the hold for everything else');
  assert.equal(stepup.passes(H(SID, mine), t - 1, stepup.FRESH_MS), false, 'a clock set back kept the hold (last: it ends the entry)');
});

test('the cookie is read by its own exact name', async () => {
  const t = Date.now();
  const mine = pairOf(await raise(SID, () => t));
  assert.equal(stepup.passes(H(SID, 'a=b;' + mine + ';c=d'), t), true, 'CONTROL: between others, with no space');
  assert.equal(stepup.passes(H(SID, 'x' + mine), t), false, 'another cookie whose name ends with it');
  assert.equal(stepup.passes(H(SID, mine + ' junk'), t), false, 'a value with more after it');
  assert.equal(stepup.COOKIE, '__Host-kosmos_stepup', 'the name read and the name set differ');
});

test('both halves must match: the session the gate names and the cookie only this browser holds', async () => {
  const t = Date.now();
  const mine = pairOf(await raise(SID, () => t));
  const theirs = pairOf(await raise(OTHER, () => t));
  assert.equal(stepup.passes(H(SID, mine), t), true, 'CONTROL');
  assert.equal(stepup.passes(H(OTHER, mine), t), false, 'another session passed on this one\'s cookie');
  assert.equal(stepup.passes(H(SID, theirs), t), false, 'this session passed on another\'s cookie');
  assert.equal(stepup.passes(H(SID), t), false, 'no cookie');
  assert.equal(stepup.passes({ cookie: mine }, t), false, 'no session id');
  assert.equal(stepup.passes(H(SID + ', ' + OTHER, mine), t), false, 'a repeated id header');
  assert.equal(stepup.passes(H(SID, mine + '; ' + mine), t), false, 'the cookie twice');
  assert.equal(stepup.passes(H(SID, '__Host-kosmos_stepup=' + 'A'.repeat(43)), t), false, 'a guessed cookie');
});

test('a wrong code raises nothing and says what Kosmos+ said; a finished challenge is dropped', async () => {
  const k = kosmosPlus({ start: STARTED, verify: { ok: true, data: { ok: false, because: 'that code is not right; 4 tries left', over: false } } });
  await stepup.start(H(SID), { macRequest: k.macRequest });
  assert.deepEqual(await stepup.verify(H(SID), '000000', { macRequest: k.macRequest }), { ok: false, because: 'That code is not right; 4 tries left.', over: false });
  const over = kosmosPlus({ verify: { ok: true, data: { ok: false, because: 'too many', over: true } } });
  assert.equal((await stepup.verify(H(SID), '000000', { macRequest: over.macRequest })).over, true);
  const after = kosmosPlus({});
  assert.equal((await stepup.verify(H(SID), '000000', { macRequest: after.macRequest })).over, true);
  assert.equal(after.sent.length, 0, 'a finished challenge was asked about again');
});

test('a truthy answer that is not exactly ok:true raises nothing', async () => {
  for (const data of [{}, { ok: 'true' }, { ok: 1 }, null]) {
    stepup.resetForTests();
    const k = kosmosPlus({ start: STARTED, verify: { ok: true, data } });
    await stepup.start(H(SID), { macRequest: k.macRequest });
    const got = await stepup.verify(H(SID), '123456', { macRequest: k.macRequest });
    assert.equal(got.ok, false, JSON.stringify(data));
    assert.equal(got.cookie, undefined);
  }
});

test('asking again reuses a live challenge unless a new one is asked for; another session has its own', async () => {
  const k = kosmosPlus({ start: STARTED });
  for (const opts of [{}, {}, { again: true }]) await stepup.start(H(SID), { macRequest: k.macRequest, ...opts });
  assert.equal(k.sent.length, 2, 'a live challenge was not reused, or a new one was not asked for');
  await stepup.start(H(OTHER), { macRequest: k.macRequest });
  assert.equal(k.sent.length, 3);
});

test('what cannot be asked is said: an old connector, no second step, too many, unreachable; nothing without a session id', async () => {
  const said = async (answer) => (await stepup.start(H(SID), { macRequest: async () => answer })).because;
  assert.match(await said({ ok: false, because: 'mac-request does not sign POST "/v1/mac/step-up/start"; it signs only: ...' }), /Update Kosmos/);
  assert.match(await said({ ok: true, data: { second: null } }), /no second step/);
  // The line the connector really prints (kosmos-relay refusal_error, then main's Error:), down to its sentence.
  assert.equal(await said({ ok: false, because: 'Error: Kosmos+ refused this computer: too many codes were asked for; try again later (HTTP 429 on /v1/mac/step-up/start)', refusal: { status: 429 } }), 'Too many codes were asked for; try again later.');
  assert.equal(await said({ ok: false, because: 'Error: Kosmos+ refused this computer: we could not text it. (HTTP 400 on /v1/mac/step-up/start)', refusal: { status: 400 } }), 'We could not text it.');
  assert.match(await said({ ok: false, because: 'Error: x (HTTP 500 on /v1/mac/step-up/start)', refusal: { status: 500 } }), /could not be reached/);
  assert.match(await said({ ok: false, because: 'connection refused' }), /could not be reached/);
  assert.match((await stepup.start(H(SID), { macRequest: async () => { throw new Error('x'); } })).because, /could not be reached/);
  let asked = 0;
  const count = { macRequest: async () => { asked += 1; return STARTED; } };
  assert.match((await stepup.start({}, count)).because, /Update Kosmos/);
  assert.equal((await stepup.verify({}, '123456', count)).ok, false);
  assert.equal(asked, 0);
});

test('only digits are sent on, and one check at a time', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  let asked = 0;
  const macRequest = async (m, route) => { if (route.endsWith('start')) return STARTED; asked += 1; await slow; return { ok: true, data: { ok: true } }; };
  await stepup.start(H(SID), { macRequest });
  for (const bad of ['', 'abc', '12', undefined, null, {}, '1'.repeat(11)]) assert.equal((await stepup.verify(H(SID), bad, { macRequest })).ok, false);
  assert.equal(asked, 0, 'something that is not a code was sent');
  const first = stepup.verify(H(SID), '123456', { macRequest });
  assert.equal((await stepup.verify(H(SID), '123456', { macRequest })).ok, false, 'two checks of one code at once');
  release();
  assert.equal((await first).ok, true);
  assert.equal(asked, 1);
});

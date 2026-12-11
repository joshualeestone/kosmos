'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9773: the iPhone icon's number rides each push, and a change with no event to carry it goes alone.
 * The number is #9745's (phonenotice.badgeOf(counts.waiting)); server.js hands phonenotify a badge source and calls
 * badgeNow after each status build. Here the source and the clock are injected, so each arm controls the count.
 *   - count up: an event's push carries the number counted after it (CONTROL: no source, no number, sent at once);
 *   - a source that does not answer in BADGE_WAIT_MS: the push still goes, without a number;
 *   - count down (read on another device): a status build at a lower number sends one badge-only push; a second change
 *     inside BADGE_EVERY_MS waits and the newest wins; the same number again sends nothing;
 *   - an event's number counts as sent, so the same number from the next status build sends nothing.
 *
 *   node --test engine.phonenotify-badge-9773.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9773pn-'));
const state = path.join(dir, 'remote');
fs.mkdirSync(state, { recursive: true });
for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(state, f), 'x');
fs.writeFileSync(path.join(state, 'phone-notify.json'),
  JSON.stringify({ on: true, notifyId: '11111111-2222-4333-8444-555555555555', token: 'knt1_badgetest0123456789' }));
process.env.AGENT_WORKFORCE_DATA = path.join(dir, 'data');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = state;
process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'http://127.0.0.1:9';   // never dialled: a sender is injected
delete process.env.KOSMOS_NO_PHONE_NOTICES;

const remote = require('./engine/remote');
fs.mkdirSync(path.dirname(remote.FILE), { recursive: true });
fs.writeFileSync(remote.FILE, JSON.stringify({ on: true }));   // Kosmos+ switched on here (#6488)
remote.macRequest = async () => ({ ok: false, notSent: true, because: 'no coordinator in this test' });
const pn = require('./engine/phonenotify');
pn.setAvailableForTests(true);
let sent = [];
pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); });
let now = 1_800_000_000_000;
pn.setClock(() => now);

const event = (n) => ({ kind: 'replied', session: 'leo' + n, agent: 'Leo' });   // replied: no cooldown
const settle = () => new Promise((r) => setImmediate(r));

test.beforeEach(() => { sent = []; pn.resetBadgeForTests(); pn.resetCooldownForTests(); });
const counting = () => pn.setBadgeSource(() => Promise.resolve(null));   // a board that counts; the arm drives badgeNow itself
test.after(() => { pn.resetBadgeForTests(); fs.rmSync(dir, { recursive: true, force: true }); });

test('CONTROL: with no badge source an event is sent at once, with no number, and no number goes alone', () => {
  assert.equal(pn.happened(event(1)), true);
  assert.equal(sent.length, 1, 'not sent at once');
  assert.equal(sent[0].route, '/v1/mac/notify');
  assert.equal('badge' in sent[0].body, false);
  pn.badgeNow(3);
  assert.equal(sent.length, 1, 'a board that does not count sent a number alone');
});

test('count up: the push carries the number counted AFTER the event', async () => {
  let askedAt = null;
  pn.setBadgeSource((at) => { askedAt = at; return Promise.resolve(4); });
  assert.equal(pn.happened(event(2)), true, 'happened stopped returning at once');
  await settle();
  assert.equal(askedAt, now, 'the count was not asked for after the event');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.badge, 4);
  assert.equal(sent[0].body.kind, 'replied');
  // The number counts as sent: the same number from the next status build sends nothing.
  pn.badgeNow(4);
  assert.equal(sent.length, 1, 'a number the phones already have was sent again');
});

test('a count of 0 (the person switched the count off, or nothing waits) rides as 0, which clears the icon', async () => {
  pn.setBadgeSource(() => Promise.resolve(0));
  pn.happened(event(3));
  await settle();
  assert.equal(sent[0].body.badge, 0);
});

test('a count that is not a whole number in range, or a source that throws, sends the push without one', async () => {
  for (const bad of [null, -1, 1.5, 100000, 'x']) {
    sent = []; pn.resetCooldownForTests();
    pn.setBadgeSource(() => Promise.resolve(bad));
    pn.happened(event(4));
    await settle();
    assert.equal(sent.length, 1, 'lost the push for ' + bad);
    assert.equal('badge' in sent[0].body, false, 'sent ' + bad);
  }
  sent = [];
  pn.setBadgeSource(() => { throw new Error('boom'); });
  pn.happened(event(5));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal('badge' in sent[0].body, false);
});

test('a source that does not answer within BADGE_WAIT_MS: the push still goes, without a number', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.setBadgeSource(() => new Promise(() => {}));   // never answers
  pn.happened(event(6));
  await settle();
  assert.equal(sent.length, 0, 'sent before the wait was over');
  t.mock.timers.tick(pn.BADGE_WAIT_MS);
  await settle(); await settle();
  assert.equal(sent.length, 1, 'a count that never came held the push for good');
  assert.equal('badge' in sent[0].body, false);
});

test('count down from another device: a lower number goes alone, once; a second change inside the window waits and the newest wins', async (t) => {
  counting();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.badgeNow(5);
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/badge', 5]], 'the first number did not go');
  assert.equal('kind' in sent[0].body, false, 'a badge-only push carried an event');
  assert.equal(sent[0].body.installId, '11111111-2222-4333-8444-555555555555');
  pn.badgeNow(5);
  assert.equal(sent.length, 1, 'the same number went twice');
  now += 2000;
  pn.badgeNow(3);
  pn.badgeNow(2);
  assert.equal(sent.length, 1, 'a second badge-only push went inside the window');
  now += pn.BADGE_EVERY_MS;
  t.mock.timers.tick(pn.BADGE_EVERY_MS - 2000);
  assert.deepEqual(sent.map((s) => s.body.badge), [5, 2], 'the newest number did not win');
});

test('a change back to the number the phones have, inside the window, sends nothing', async (t) => {
  counting();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.badgeNow(5);
  now += 1000;
  pn.badgeNow(4);
  pn.badgeNow(5);
  now += pn.BADGE_EVERY_MS;
  t.mock.timers.tick(pn.BADGE_EVERY_MS);
  assert.deepEqual(sent.map((s) => s.body.badge), [5]);
});

test('badge-only pushes obey the same gates: phone notices off sends nothing (CONTROL: on sends)', () => {
  counting();
  const file = path.join(state, 'phone-notify.json');
  const on = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(on), on: false }));
  try {
    pn.badgeNow(7);
    assert.equal(sent.length, 0, 'a board with phone notices off sent a number');
  } finally { fs.writeFileSync(file, on); }
  // Not reset: a number the gate stopped must not count as sent, so switching back on sends it (once the
  // remembered refusal, BADGE_BLOCKED_MS, is over; inside it the board does not read its state on every build).
  pn.badgeNow(7);
  assert.equal(sent.length, 0, 'the refusal was not remembered');
  now += pn.BADGE_BLOCKED_MS;
  pn.badgeNow(7);
  assert.equal(sent.length, 1, 'the control did not send (or the stopped number counted as sent)');
});

test('an event owns its number: its own count (which runs a status build) sends nothing alone first', async () => {
  // The real wiring: server.js's source runs buildStatusBody, which calls badgeNow with the count, before it resolves.
  // Its build may begin late (the one-at-a-time counter waits for a running count first), past the settle time.
  pn.setBadgeSource((at) => { pn.badgeNow(6, at + pn.BADGE_SETTLE_MS); return Promise.resolve(6); });
  pn.happened(event(7));
  await settle();
  assert.deepEqual(sent.map((s) => s.route), ['/v1/mac/notify'], 'the event sent a badge-only push as well as its own');
  assert.equal(sent[0].body.badge, 6);
});

test('a build that began before the event, or just after it, does not send its older number alone', async () => {
  pn.setBadgeSource(() => Promise.resolve(4));
  pn.happened(event(8));
  await settle();
  const t0 = now;
  pn.badgeNow(3, t0 - 100);   // began before the event
  pn.badgeNow(3, t0 + pn.BADGE_SETTLE_MS - 1);   // may have joined a capture from before it
  assert.deepEqual(sent.map((s) => s.route), ['/v1/mac/notify'], 'an older number went after the event\'s');
  // CONTROL: a build begun after the settle time does send.
  now += pn.BADGE_SETTLE_MS;
  pn.badgeNow(3, now);
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/notify', 4], ['/v1/mac/badge', 3]]);
});

test('a number the coordinator did not take is sent again; one it took is not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.setBadgeSource(() => Promise.resolve(null));
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); if (done) done(false); });
  try {
    pn.badgeNow(5);
    now += pn.BADGE_EVERY_MS;
    pn.badgeNow(5);
    assert.equal(sent.length, 2, 'a number that never landed counted as had');
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  now += pn.BADGE_EVERY_MS;
  pn.badgeNow(5);
  now += pn.BADGE_EVERY_MS;
  pn.badgeNow(5);
  assert.equal(sent.length, 3, 'CONTROL: a number that landed was sent again');
});

test('the gates are asked again when the count is in; switched off meanwhile, nothing goes', async () => {
  const file = path.join(state, 'phone-notify.json');
  const on = fs.readFileSync(file, 'utf8');
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  let heard = null;
  pn.happened({ ...event(9), onResult: (ok) => { heard = ok; } });
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(on), on: false }));
  try {
    answer(2);
    await settle(); await settle();
    assert.equal(sent.length, 0, 'a push went after the person switched notices off');
    assert.equal(heard, true, 'the caller was never told the push is settled');
  } finally { fs.writeFileSync(file, on); }
});

test('an ack for an event still counting goes after the event, never before it', async () => {
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  pn.happened({ ...event(10), kind: 'needs_you', id: 'ny-9773' });
  assert.equal(pn.acked('ny-9773'), true);
  await settle();
  assert.equal(sent.length, 0, 'the ack overtook its event');
  answer(1);
  await settle(); await settle(); await settle();
  assert.deepEqual(sent.map((s) => s.route), ['/v1/mac/notify', '/v1/mac/notify-ack']);
});

test('a number waiting to go alone is dropped when an event carries a newer one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.setBadgeSource(() => Promise.resolve(4));
  now += 60 * 1000;   // clear of any earlier event's settle time
  pn.badgeNow(5);
  now += 1000;
  pn.badgeNow(3);   // waits for the window
  pn.happened(event(11));
  await settle();
  now += pn.BADGE_EVERY_MS;
  t.mock.timers.tick(pn.BADGE_EVERY_MS);
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/badge', 5], ['/v1/mac/notify', 4]],
    'the older waiting number went after the event\'s newer one');
});

test('a number waiting for the window does not go while an event counts, nor after it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  now += 60 * 1000;
  pn.badgeNow(5);
  now += 1000;
  pn.badgeNow(3);   // waits for the window
  pn.happened(event(12));   // its count is in flight
  now += pn.BADGE_EVERY_MS;
  t.mock.timers.tick(pn.BADGE_EVERY_MS);
  assert.deepEqual(sent.map((s) => s.route), ['/v1/mac/badge'], 'a number from before the event went while it counted');
  answer(null);   // the event's count did not come in time: its push carries no number
  await settle(); await settle();
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/badge', 5], ['/v1/mac/notify', undefined]],
    'the older number went after the event');
});

test('a number a guard dropped is counted again once the event has settled', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asks = [];
  // The event's count gives 4 (not null, which retries by itself and would pass this arm with no settle recount).
  pn.setBadgeSource((at) => { asks.push(at); return Promise.resolve(asks.length === 1 ? 4 : 3); });
  now += 60 * 1000;
  pn.happened(event(13));
  await settle();
  const t0 = now;
  pn.badgeNow(3, t0 + 100);   // inside the settle time: dropped, and a fresh count is due
  assert.equal(sent.filter((s) => s.route === '/v1/mac/badge').length, 0);
  now = t0 + pn.BADGE_SETTLE_MS + 1;
  t.mock.timers.tick(pn.BADGE_SETTLE_MS + 1);
  await settle(); await settle();
  assert.equal(asks.length, 2, 'nothing counted again after the event settled');
  assert.ok(asks[1] >= t0 + pn.BADGE_SETTLE_MS, 'the second count was not begun after the settle time');
  assert.deepEqual(sent.filter((s) => s.route === '/v1/mac/badge').map((s) => s.body.badge), [3], 'the dropped number was lost');
});

test('a clock stepped back does not silence the number for the size of the step', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let number = 4;
  pn.setBadgeSource(() => Promise.resolve(number));
  now += 60 * 1000;
  pn.happened(event(14));
  await settle();
  now -= 60 * 60 * 1000;   // an hour back: the event now reads as an hour ahead
  number = 2;
  pn.badgeNow(2, now);   // treated as just after the event: counted again once settled, not held for the hour
  now += pn.BADGE_SETTLE_MS + 1;
  t.mock.timers.tick(pn.BADGE_SETTLE_MS + 2);
  await settle(); await settle();
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]).slice(-1), [['/v1/mac/badge', 2]], 'the step silenced it');
});

test('an event costs one count, not a second one when it has settled', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  // The real wiring: the event's own build calls badgeNow while the event is counting.
  pn.setBadgeSource((at) => { asks += 1; pn.badgeNow(4, at); return Promise.resolve(4); });
  now += 60 * 1000;
  pn.happened(event(15));
  await settle();
  now += pn.BADGE_SETTLE_MS + 10;
  t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
  await settle();
  assert.equal(asks, 1, 'the event\'s own build set off a second count');
  assert.deepEqual(sent.map((s) => s.route), ['/v1/mac/notify']);
});

test('a number the coordinator did not take is counted again with no status build (CONTROL: a taken one is not)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  pn.setBadgeSource(() => { asks += 1; return Promise.resolve(5); });
  let answer = false;
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); if (done) done(answer); });
  try {
    now += 60 * 1000;
    pn.badgeNow(5);   // not taken: lastBadge rolls back and a count is due
    t.mock.timers.tick(5);
    await settle(); await settle();
    assert.equal(asks, 1, 'nothing counted again after an untaken send');
    now += pn.BADGE_EVERY_MS;
    t.mock.timers.tick(pn.BADGE_EVERY_MS);   // the recount's number waited for the window, then went
    await settle();
    assert.equal(sent.filter((s) => s.route === '/v1/mac/badge').length, 2, 'the counted-again number was never sent');
    // CONTROL: a taken send sets off no count.
    answer = true;
    pn.resetBadgeForTests(); pn.resetCooldownForTests();
    pn.setBadgeSource(() => { asks += 1; return Promise.resolve(6); });
    asks = 0;
    now += pn.BADGE_EVERY_MS;
    pn.badgeNow(6);
    t.mock.timers.tick(5);
    await settle();
    assert.equal(asks, 0, 'a taken number was counted again');
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
});

test('a coordinator that keeps failing is asked again at most BADGE_RETRIES times in a row', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  pn.setBadgeSource(() => { asks += 1; return Promise.resolve(7); });
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname }); if (done) done(false); });
  try {
    now += 60 * 1000;
    pn.badgeNow(7);
    for (let i = 0; i < 20; i += 1) {
      now += pn.BADGE_EVERY_MS;
      t.mock.timers.tick(pn.BADGE_EVERY_MS);
      await settle(); await settle();
    }
    assert.equal(asks, 3, 'not bounded, or never retried: ' + asks);
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
});

test('an event whose kind was switched off while it counted is not sent', async () => {
  const file = path.join(state, 'phone-notify.json');
  const on = fs.readFileSync(file, 'utf8');
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  pn.happened(event(16));
  const parsed = JSON.parse(on);
  fs.writeFileSync(file, JSON.stringify({ ...parsed, kinds: { ...(parsed.kinds || {}), replied: false } }));
  try {
    answer(2);
    await settle(); await settle();
    assert.equal(sent.length, 0, 'a push went for a kind switched off meanwhile');
  } finally { fs.writeFileSync(file, on); }
});

test('a taken send resets the retries, so a later failure is retried again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  let number = 7;
  pn.setBadgeSource(() => { asks += 1; return Promise.resolve(number); });
  const answers = [false, false, false, true];   // three failures, then the coordinator takes one
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname }); if (done) done(answers.length ? answers.shift() : false); });
  const run = async (n) => { for (let i = 0; i < n; i += 1) { now += pn.BADGE_EVERY_MS; t.mock.timers.tick(pn.BADGE_EVERY_MS); await settle(); await settle(); } };
  try {
    now += 60 * 1000;
    pn.badgeNow(7);
    await run(6);
    assert.equal(answers.length, 0, 'the fourth send never happened');
    number = 8;
    asks = 0;
    pn.badgeNow(8);   // fails again: a fresh run of retries
    await run(6);
    assert.ok(asks >= 1, 'a failure after a taken send was never retried');
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
});

test('an event whose count came back empty is counted again once it has settled', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  pn.setBadgeSource(() => { asks += 1; return Promise.resolve(asks === 1 ? null : 3); });
  now += 60 * 1000;
  pn.happened(event(17));
  await settle(); await settle();
  now += pn.BADGE_SETTLE_MS + 10;
  t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
  await settle(); await settle();
  assert.equal(asks, 2, 'an event with no number was not counted again');
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/notify', undefined], ['/v1/mac/badge', 3]]);
});

test('two sends failing in turn leave the number unknown, so the phones\' real number is sent again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  pn.setBadgeSource(() => Promise.resolve(null));   // the retries count nothing; the arm drives the numbers
  const dones = [];
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); dones.push(done); });
  try {
    now += 60 * 1000;
    pn.badgeNow(3);   // phones had something else; 3 goes
    now += pn.BADGE_EVERY_MS;
    pn.badgeNow(4);   // 4 goes
    dones[0](false); dones[1](false);   // both failed, answered in send order
    now += pn.BADGE_EVERY_MS;
    pn.badgeNow(3);   // the count is back at 3: the phones never got it, so it must go
    assert.deepEqual(sent.map((s) => s.body.badge), [3, 4, 3], 'a number the phones never got counted as had');
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
});

test('a build that saw a newer number while an event counted is counted again (CONTROL: the same number is not)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // [the number a poll saw, how long after the event it began, how many counts]: newer and after (counted again);
  // the same number (CONTROL); newer but begun BEFORE the event (an older poll: no second count).
  for (const [later, after, want] of [[5, 1, 2], [4, 1, 1], [5, -100, 1]]) {
    pn.resetBadgeForTests(); pn.resetCooldownForTests(); sent = [];
    let asks = 0;
    let answer;
    pn.setBadgeSource(() => { asks += 1; return asks === 1 ? new Promise((r) => { answer = r; }) : Promise.resolve(later); });
    now += 60 * 1000;
    pn.happened(event(18));
    pn.badgeNow(later, now + after);   // a poll that finished before the event's own count
    answer(4);   // the event's own count, begun earlier
    await settle(); await settle();
    now += pn.BADGE_SETTLE_MS + 10;
    t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
    await settle(); await settle();
    assert.equal(asks, want, `poll ${later} at ${after}: ${asks} counts`);
  }
});

test('an event whose project was muted while it counted is not sent', async () => {
  let level = 'all';
  pn.setProjectLevel(() => level);
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  try {
    let heard = null;
    pn.happened({ ...event(19), projectId: 'p9773', onResult: (ok) => { heard = ok; } });
    level = 'muted';
    answer(2);
    await settle(); await settle();
    assert.equal(sent.length, 0, 'a push went for a project muted meanwhile');
    assert.equal(heard, true);
  } finally { pn.setProjectLevel(null); }
});

test('a delayed push keeps the time of its event, not of its send', async () => {
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  pn.happened(event(20));
  const before = Date.now();
  await new Promise((r) => setTimeout(r, 30));
  answer(1);
  await settle(); await settle();
  assert.ok(Date.parse(sent[0].body.at) <= before, 'the push carries its send time: ' + sent[0].body.at);
});

test('a caller that changes its event while it counts changes nothing sent', async () => {
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  const ev = event(21);
  pn.happened(ev);
  ev.agent = 'Someone Else';
  answer(1);
  await settle(); await settle();
  assert.equal(sent[0].body.agent, 'Leo');
});

test('an event push the coordinator did not take: onResult hears false once, and its number is sent again', async () => {
  pn.setBadgeSource(() => Promise.resolve(4));
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); if (done) done(false); });
  const heard = [];
  try {
    now += 60 * 1000;
    pn.happened({ ...event(22), onResult: (ok) => heard.push(ok) });
    await settle(); await settle();
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  assert.deepEqual(heard, [false]);
  now += pn.BADGE_SETTLE_MS + 1;
  pn.badgeNow(4, now);
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/notify', 4], ['/v1/mac/badge', 4]],
    'a number the phones never got counted as had');
});

test('an event push: a sender that answers twice and an onResult that throws tell it once', async () => {
  pn.setBadgeSource(() => Promise.resolve(2));
  pn.setSender((url, headers, body, done) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); done(true); done(true); });
  let calls = 0;
  try {
    pn.happened({ ...event(23), onResult: () => { calls += 1; throw new Error('the caller\'s'); } });
    await settle(); await settle();
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  assert.equal(calls, 1);
});

test('an event push whose sender throws: onResult hears false and its number is not counted as had', async () => {
  pn.setBadgeSource(() => Promise.resolve(6));
  pn.setSender(() => { throw new Error('no sender'); });
  const heard = [];
  try {
    now += 60 * 1000;
    pn.happened({ ...event(24), onResult: (ok) => heard.push(ok) });
    await settle(); await settle();
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  assert.deepEqual(heard, [false]);
  now += pn.BADGE_SETTLE_MS + 1;
  pn.badgeNow(6, now);
  assert.deepEqual(sent.map((s) => s.body.badge), [6], 'a number a thrown send never carried counted as had');
});

test('an event dropped by its kind switch while it counted still gives the phones its number, alone, once settled', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const file = path.join(state, 'phone-notify.json');
  const on = fs.readFileSync(file, 'utf8');
  let asks = 0;
  let answer;
  pn.setBadgeSource(() => { asks += 1; return asks === 1 ? new Promise((r) => { answer = r; }) : Promise.resolve(2); });
  now += 60 * 1000;
  pn.happened(event(25));
  const parsed = JSON.parse(on);
  fs.writeFileSync(file, JSON.stringify({ ...parsed, kinds: { ...(parsed.kinds || {}), replied: false } }));
  try {
    answer(2);
    await settle(); await settle();
    now += pn.BADGE_SETTLE_MS + 10;
    t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
    await settle(); await settle();
  } finally { fs.writeFileSync(file, on); }
  assert.deepEqual(sent.map((s) => [s.route, s.body.badge]), [['/v1/mac/badge', 2]], 'the counted number went nowhere');
});

test('an event with no number of its own counts again what a later poll saw', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  let answer;
  pn.setBadgeSource(() => { asks += 1; return asks === 1 ? new Promise((r) => { answer = r; }) : Promise.resolve(5); });
  now += 60 * 1000;
  pn.spendRetriesForTests();   // the retry run is spent: only the seen number can bring a count
  pn.happened(event(26));
  pn.badgeNow(5, now + 1);
  answer(null);
  await settle(); await settle();
  now += pn.BADGE_SETTLE_MS + 10;
  t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
  await settle(); await settle();
  assert.equal(asks, 2, 'the poll\'s number was dropped with nothing to count it again');
});

test('a badge-only send that throws is counted again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asks = 0;
  pn.setBadgeSource(() => { asks += 1; return Promise.resolve(null); });
  pn.setSender(() => { throw new Error('no sender'); });
  try {
    now += 60 * 1000;
    pn.badgeNow(7);
    t.mock.timers.tick(5);
    await settle();
  } finally { pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  assert.equal(asks, 1, 'a thrown send set off no count');
});

test('an ack that waited for its event goes with the token as it is then', async () => {
  const file = path.join(state, 'phone-notify.json');
  const on = fs.readFileSync(file, 'utf8');
  const heads = [];
  pn.setSender((url, headers, body) => { heads.push([new URL(url).pathname, headers['x-kosmos-notify-token']]); });
  let answer;
  pn.setBadgeSource(() => new Promise((r) => { answer = r; }));
  try {
    pn.happened({ ...event(27), kind: 'needs_you', id: 'ny-tok' });
    pn.acked('ny-tok');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(on), token: 'knt1_newtoken9773abcdef' }));
    answer(1);
    await settle(); await settle(); await settle();
  } finally { fs.writeFileSync(file, on); pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); }); }
  assert.deepEqual(heads.map((h) => h[1]), ['knt1_newtoken9773abcdef', 'knt1_newtoken9773abcdef'], JSON.stringify(heads));
});

test('kosmos#10847: a reply gathered behind another still moves the icon number, also while that one was counting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const during of [false, true]) {
    pn.resetBadgeForTests(); pn.resetCooldownForTests(); sent = [];
    now += 60 * 1000;
    let asks = 0;
    let answer;
    pn.setBadgeSource(() => { asks += 1; return asks === 1 ? new Promise((r) => { answer = r; }) : Promise.resolve(2); });
    pn.happened(event(30));
    if (!during) { answer(1); await settle(); await settle(); }
    pn.happened(event(30));   // gathered: the same agent, inside the window
    if (during) {   // the first count takes longer than the settle time, so a recount timed from the reply alone is lost
      now += pn.BADGE_SETTLE_MS + 10;
      t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
      answer(1); await settle(); await settle();
    }
    await settle();
    now += pn.BADGE_SETTLE_MS + 10;
    t.mock.timers.tick(pn.BADGE_SETTLE_MS + 10);
    await settle(); await settle();
    assert.deepEqual(sent.map((m) => [m.body.kind || 'number', m.body.badge]), [['replied', 1], ['number', 2]], 'gathered ' + (during ? 'while counting' : 'after'));
  }
});

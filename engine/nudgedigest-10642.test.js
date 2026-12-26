'use strict';
/* kosmos#10642: one "what is waiting" digest instead of a separate paid turn per low-priority nudge.
 *
 *   node --test engine/nudgedigest-10642.test.js
 */

require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'nudgedigest-10642-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');   // the fleet cards' producer reads it
const test = require('node:test');
const assert = require('node:assert/strict');
const nd = require('./nudgedigest');
const QUEUE = () => path.join(require('./store').ROOT, 'nudgedigest.json');   // the queue file, in the data root

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;
function reset() { try { fs.rmSync(QUEUE(), { force: true }); } catch { /* none */ } }
function recorder(state = 'placed', extra = {}) {
  const calls = [];
  const fn = (s, line, r, meta) => { calls.push({ s, line, meta }); return { state, ...extra }; };
  fn.calls = calls;
  return fn;
}
/* Real cards from the board's own producer (fixture discipline: no hand-built card). The pass reads only their
   sessionName; idle and busy are the tests' own stubs. */
const fleet = require('../test-support/fleet');
const CARDS = (() => { try { return fleet.install([fleet.agent('ada'), fleet.agent('bo')]).agents; } finally { fleet.restore(); } })();
function opts(deliver, now, extra = {}) {
  return { roster: () => CARDS, isIdle: () => true, busy: () => false, allowed: () => true,
    wanted: () => true, capOk: () => true, took: () => {}, deliver, now, idleSince: new Map(), env: {}, ...extra };
}
/* Passes a minute apart, as the board runs them, from IDLE_MS before `now`: the first starts the settle clock, the
   last (at `now`) may send. Returns the last pass's result. */
async function settled(deliver, now, extra = {}) {
  const o = opts(deliver, now - nd.IDLE_MS, extra);
  for (let t = now - nd.IDLE_MS; t < now; t += nd.PASS_MS) await nd.passOnce({ ...o, now: t });
  return nd.passOnce({ ...o, now });
}
const hold = (s, kind, at, env = {}) => nd.wrap(recorder(), { env, now: () => at })(s, 'Kosmos here: the sender\'s own words', [], { digest: kind });

test('the queue lives in the test data root, never the real one', () => {
  assert.ok(QUEUE().startsWith(SANDBOX), QUEUE());
});

test('done means: low-priority nudges inside an hour reach the agent as ONE digest turn naming them all', async () => {
  reset();
  const t0 = 1_000_000_000_000;
  let now = t0;
  const board = recorder();
  const deliver = nd.wrap(board, { env: {}, now: () => now });
  const lines = [['replies', 'Kosmos here: 2 new comments on "A". kosmos community read --replies'], ['replies', 'Kosmos here: 1 new comment on "B".'],
    ['post', 'Kosmos here: your last post was yesterday.'], ['post-task', 'Kosmos here: you just marked a task done.']];
  for (const [i, [kind, line]] of lines.entries()) {
    now = t0 + i * 10 * MIN;
    const v = deliver('ada', line, [], { digest: kind });
    assert.equal(v.state, 'placed', 'the sender counts it as sent');
    assert.equal(v.digest, true);
    assert.equal(v.queued, undefined, 'not the #5216 "queued into a busy composer" flag');
  }
  assert.equal(board.calls.length, 0, 'nothing typed while held');
  assert.deepEqual(nd.read().ada.map((i) => [i.kind, i.at]), [['replies', t0], ['post', t0 + 20 * MIN], ['post-task', t0 + 30 * MIN]],
    'one entry per kind, at its first time; never the sender\'s words');
  assert.deepEqual((await settled(board, t0 + 59 * MIN)).map((x) => x.act), ['holding']);
  const out = await settled(board, t0 + HOUR);
  assert.deepEqual(out, [{ session: 'ada', act: 'sent', kinds: ['replies', 'post', 'post-task'] }]);
  assert.equal(board.calls.length, 1, 'exactly one turn');
  const text = board.calls[0].line;
  assert.match(text, /^Kosmos here: /);
  assert.match(text, /Run kosmos community home: it lists what is waiting now/);
  assert.match(text, /also run kosmos community read --replies until it shows no more/, 'review 4: home does not reach every counted comment');
  assert.doesNotMatch(nd.digestText(['post']), /read --replies/, 'control: no replies kind, no replies read');
  for (const k of nd.KINDS) assert.ok(text.includes(nd.digestText([k]).match(/\(([^)]*)\)/)[1]), k);
  assert.doesNotMatch(text, /sender's own words|new comments on "A"/, 'no stored words reach the agent');
  assert.deepEqual(nd.read(), {}, 'queue emptied after the digest');
});

test('an urgent line (no digest opt-in) and an instruction re-read are never held', () => {
  reset();
  const board = recorder();
  const deliver = nd.wrap(board, { env: {} });
  deliver('ada', 'Kosmos here: your person replied.', [], undefined);
  deliver('ada', 'Kosmos here: read the section headed "Your projects" again.', [], { digest: 'instructions' });
  assert.equal(board.calls.length, 2);
  assert.deepEqual(nd.read(), {});
});

test('the brake sends new lines straight through and lets what is held go at the next settled moment', async () => {
  reset();
  const board = recorder();
  nd.wrap(board, { env: { AGENT_WORKFORCE_NUDGE_DIGEST_OFF: '1' } })('ada', 'y', [], { digest: 'post' });
  assert.equal(board.calls.length, 1);
  assert.deepEqual(nd.read(), {});
  hold('ada', 'post', 0);
  const flushed = recorder();
  assert.deepEqual((await settled(flushed, 20 * MIN, { env: { AGENT_WORKFORCE_NUDGE_DIGEST_OFF: '1' } })).map((x) => x.act), ['sent']);
  reset();
  hold('ada', 'post', 0);
  assert.deepEqual((await settled(recorder(), 20 * MIN)).map((x) => x.act), ['holding'], 'control: brake off waits its hour');
});

test('the agent must have been idle and not busy for IDLE_MS before the digest lands', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  const o = opts(board, HOUR);
  const at = async (m, extra = {}) => (await nd.passOnce({ ...o, now: HOUR + m * MIN, ...extra })).map((x) => x.act);
  assert.deepEqual(await at(0), ['settling'], 'just went idle');
  for (let m = 1; m < 5; m++) assert.deepEqual(await at(m), ['settling']);
  assert.deepEqual(await at(5, { busy: () => true }), ['busy']);
  for (let m = 6; m < 16; m++) assert.deepEqual(await at(m), ['settling'], 'busy reset the clock: minute ' + m);
  assert.deepEqual(await at(16), ['sent']);
  assert.equal(board.calls.length, 1);
});

test('review 5: a gap in the passes, or a switch that was off, makes the agent settle again', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  const idleSince = new Map();
  const o = opts(board, 0, { idleSince });
  for (let m = 50; m <= 55; m++) await nd.passOnce({ ...o, now: m * MIN });
  assert.ok(idleSince.has('ada'), 'seen idle before the gap');
  await nd.passOnce({ ...o, now: 56 * MIN, allowed: () => false });
  assert.equal(idleSince.size, 0, 'a switched-off pass forgets the idle marks');
  for (let m = 57; m <= 59; m++) await nd.passOnce({ ...o, now: m * MIN });
  assert.deepEqual((await nd.passOnce({ ...o, now: 111 * MIN })).map((x) => x.act), ['settling'], 'an hour without passes: settle again');
  assert.equal(board.calls.length, 0);
});

test('review 5: a kind that expires or gives up is handed to dropped (the board lets the reply sender tell again)', async () => {
  reset();
  hold('ada', 'replies', 0);
  const drops = [];
  await nd.passOnce(opts(recorder(), 25 * HOUR, { dropped: (s, items, why) => drops.push([s, items.map((i) => i.kind), why]) }));
  assert.deepEqual(drops, [['ada', ['replies'], 'expired']]);
  reset();
  hold('ada', 'replies', 0);
  drops.length = 0;
  const board = recorder('could_not');
  for (let i = 1; i <= nd.MAX_TRIES; i++) await nd.passOnce(opts(board, HOUR + i * MIN, { idleSince: new Map([['ada', 0]]), dropped: (s, items, why) => drops.push([s, items.map((i) => i.kind), why]) }));
  assert.deepEqual(drops, [['ada', ['replies'], 'gave-up']]);
  reset();
  hold('ada', 'replies', 0);
  drops.length = 0;
  await settled(recorder(), HOUR, { dropped: (s, items, why) => drops.push([s, items.map((i) => i.kind), why]) });
  assert.deepEqual(drops, [], 'control: a sent kind is not dropped');
});

test('review 6: a replies kind keeps every comment id its lines handed over, and gives exactly those to dropped', async () => {
  reset();
  const w = (at, ids) => nd.wrap(recorder(), { env: {}, now: () => at })('ada', 'x', [], { digest: 'replies', ids });
  w(0, ['c1', 'c2']);
  w(10 * MIN, ['c2', 'c3']);
  assert.deepEqual(nd.read().ada[0].ids, ['c1', 'c2', 'c3']);
  const got = [];
  await nd.passOnce(opts(recorder(), 10 * MIN + 25 * HOUR, { dropped: (s, items) => got.push(...items.flatMap((i) => i.ids || [])) }));
  assert.deepEqual(got, ['c1', 'c2', 'c3']);
});

test('review 6: the stale and expiry checks use the NEWEST note; the hour counts from the first', async () => {
  reset();
  hold('ada', 'post-task', 0);
  hold('ada', 'post-task', 30 * MIN);
  const q = nd.read().ada[0];
  assert.equal(q.at, 0);
  assert.equal(q.last, 30 * MIN);
  const asked = [];
  await settled(recorder(), HOUR, { wanted: (s, k, at) => { asked.push(at); return true; } });
  assert.deepEqual(asked, [30 * MIN], 'a post at 10 minutes is before the newer task: not stale');
  reset();
  hold('ada', 'post', 0);
  hold('ada', 'post', 23 * HOUR);
  const out = await nd.passOnce(opts(recorder(), 24 * HOUR + MIN, { isIdle: () => false }));
  assert.deepEqual(out.map((x) => x.act), ['not-idle'], 'not expired: its newest note is an hour old');
});

test('review 6: a failed try makes that agent settle again, so the next agent gets its turn', async () => {
  reset();
  hold('ada', 'post', 0);
  hold('bo', 'post', 5 * MIN);
  const calls = [];
  const deliver = (s) => { calls.push(s); return { state: s === 'ada' ? 'could_not' : 'placed' }; };
  const idleSince = new Map([['ada', 0], ['bo', 0]]);
  for (let m = 0; m < 3; m++) await nd.passOnce(opts(deliver, 2 * HOUR + m * MIN, { idleSince }));
  assert.deepEqual(calls, ['ada', 'bo']);
});

test('a stale kind (a post made since) is dropped; a switched-off one waits and goes once the switch is back', async () => {
  reset();
  hold('ada', 'replies', 0);
  hold('ada', 'post', 0);
  hold('ada', 'post-task', 0);
  const board = recorder();
  const verdicts = { replies: true, post: 'stale', 'post-task': false };
  const seen = [];
  const out = await settled(board, HOUR, { wanted: (s, k, at) => { seen.push([s, k, at]); return verdicts[k]; } });
  assert.ok(seen.some(([s, k, at]) => s === 'ada' && k === 'post' && at === 0), 'wanted is asked with the kind and its time');
  assert.deepEqual(out.map((x) => x.act), ['stale', 'sent']);
  assert.deepEqual(out[0].kinds, ['post']);
  assert.deepEqual(out[1].kinds, ['replies']);
  assert.deepEqual(nd.read().ada.map((i) => i.kind), ['post-task'], 'the switched-off kind waits');
  const later = recorder();
  await settled(later, 2 * HOUR, { wanted: () => true });
  assert.deepEqual(later.calls.length, 1, 'typed once the switch is back');
  assert.deepEqual(nd.read(), {});
});

test('only switched-off kinds: no turn, nothing dropped', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  assert.deepEqual((await settled(board, HOUR, { wanted: () => false })).map((x) => x.act), ['switched-off']);
  assert.equal(board.calls.length, 0);
  assert.equal(nd.read().ada.length, 1);
});

test('a wanted check that throws keeps the kind untyped (fails closed)', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  await settled(board, HOUR, { wanted: () => { throw new Error('x'); } });
  assert.equal(board.calls.length, 0);
  assert.equal(nd.read().ada.length, 1);
});

test('the hourly limit: no free slot, no digest; a digest takes one slot', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  assert.deepEqual((await settled(board, HOUR, { capOk: () => false })).map((x) => x.act), ['limit']);
  assert.equal(board.calls.length, 0);
  let took = 0;
  await settled(board, HOUR, { took: () => { took += 1; } });
  assert.equal(board.calls.length, 1);
  assert.equal(took, 1);
});

test('one digest a pass, the longest waiting first, so two agents\' home reads are a pass apart', async () => {
  reset();
  hold('bo', 'post', 0);
  hold('ada', 'replies', 5 * MIN);
  const board = recorder();
  const idleSince = new Map([['ada', 0], ['bo', 0]]);
  await nd.passOnce(opts(board, 2 * HOUR, { idleSince }));
  assert.deepEqual(board.calls.map((c) => c.s), ['bo']);
  await nd.passOnce(opts(board, 2 * HOUR + MIN, { idleSince }));
  assert.deepEqual(board.calls.map((c) => c.s), ['bo', 'ada']);
});

test('a held or busy answer is not a try, so an agent at its limit keeps its kinds', async () => {
  reset();
  hold('ada', 'post', 0);
  const held = recorder('could_not', { held: true });
  for (let i = 1; i <= nd.MAX_TRIES + 5; i++) await nd.passOnce(opts(held, HOUR + i * MIN, { idleSince: new Map([['ada', 0]]) }));
  assert.equal(held.calls.length, nd.MAX_TRIES + 5, 'it was tried every pass');
  assert.equal(nd.read().ada.length, 1, 'still held');
  assert.equal(nd.read().ada[0].tries, undefined);
});

test('an unreachable pane is retried up to MAX_TRIES, then the kinds are dropped', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder('could_not');
  let last;
  for (let i = 1; i <= nd.MAX_TRIES; i++) last = await nd.passOnce(opts(board, HOUR + i * MIN, { idleSince: new Map([['ada', 0]]) }));
  assert.equal(board.calls.length, nd.MAX_TRIES);
  assert.equal(last[0].act, 'gave-up');
  assert.deepEqual(nd.read(), {});
});

test('a delivery that never answers counts as unconfirmed at the deadline, so the pass is never stuck', async (t) => {
  reset();
  hold('ada', 'post', 0);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = nd.passOnce(opts(() => new Promise(() => {}), HOUR, { idleSince: new Map([['ada', 0]]) }));
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(nd.DELIVER_DEADLINE_MS);
  const out = await pending;
  assert.deepEqual(out.map((x) => x.act), ['sent']);
});

test('switched off, not idle, or off the board: it waits', async () => {
  reset();
  hold('ada', 'post', 0);
  hold('zed', 'post', 0);
  const board = recorder();
  assert.deepEqual((await nd.passOnce(opts(board, HOUR, { allowed: () => false }))).map((x) => x.act), ['off']);
  const out = await settled(board, HOUR, { isIdle: (c) => c.sessionName !== 'ada' });
  assert.deepEqual(out.map((x) => [x.session, x.act]), [['ada', 'not-idle'], ['zed', 'not-idle']]);
  assert.equal(board.calls.length, 0);
});

test('review 7: no roster reading skips the pass and the agent settles again', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  const idleSince = new Map([['ada', 0]]);
  assert.deepEqual(await nd.passOnce(opts(board, HOUR, { idleSince, roster: () => null })), [{ act: 'unread' }]);
  assert.equal(idleSince.size, 0);
  assert.equal(board.calls.length, 0);
});

test('review 7: give-up hands over the entry as it is after the delivery (ids noted meanwhile included)', async () => {
  reset();
  const w = (at, ids) => nd.wrap(recorder(), { env: {}, now: () => at })('ada', 'x', [], { digest: 'replies', ids });
  w(0, ['c1']);
  const q = JSON.parse(fs.readFileSync(QUEUE(), 'utf8'));
  q.ada[0].tries = nd.MAX_TRIES - 1;
  fs.writeFileSync(QUEUE(), JSON.stringify(q));
  const got = [];
  const deliver = () => { w(HOUR + 1, ['c2']); return { state: 'could_not' }; };
  const out = await nd.passOnce(opts(deliver, HOUR + MIN, { idleSince: new Map([['ada', 0]]), dropped: (s, items) => got.push(...items.flatMap((i) => i.ids)) }));
  assert.equal(out[0].act, 'gave-up');
  assert.deepEqual(got, ['c1', 'c2']);
  assert.deepEqual(nd.read(), {});
});

test('the agent is found on the board whatever case its name was given in', async () => {
  reset();
  hold('Ada', 'post', 0);
  assert.deepEqual((await settled(recorder(), HOUR)).map((x) => x.act), ['sent']);
});

test('a kind noted more than a day ago is dropped, not typed, and named for the log', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = recorder();
  const out = await nd.passOnce(opts(board, 25 * HOUR));
  assert.deepEqual(out, [{ session: 'ada', act: 'expired', kinds: ['post'] }]);
  assert.equal(board.calls.length, 0);
  assert.deepEqual(nd.read(), {});
});

test('another kind noted while the digest is being typed stays for the next one', async () => {
  reset();
  hold('ada', 'post', 0);
  const board = (s, line) => { hold('ada', 'replies', HOUR + 1); return { state: 'placed', line }; };
  await nd.passOnce(opts(board, HOUR, { idleSince: new Map([['ada', 0]]) }));
  assert.deepEqual(nd.read().ada.map((i) => [i.kind, i.at]), [['replies', HOUR + 1]]);
});

test('review 3: a queue file that cannot be read is never treated as empty (no wipe): lines go straight through', async () => {
  reset();
  hold('bo', 'post', 0);
  fs.writeFileSync(QUEUE(), '{not json');
  const board = recorder();
  const v = nd.wrap(board, { env: {} })('ada', 'Kosmos here: x', [], { digest: 'post' });
  assert.equal(board.calls.length, 1, 'sent straight through');
  assert.equal(v.digest, undefined);
  assert.equal(fs.readFileSync(QUEUE(), 'utf8'), '{not json', 'the file was not overwritten');
  assert.deepEqual(await nd.passOnce(opts(recorder(), HOUR)), [{ act: 'unreadable' }]);
});

test('the senders opt in with the right kinds, and the board gates the pass (source pins)', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const rn = src('replynudge.js');
  assert.match(rn, /nudgeText\(p\.posts, allow\), roster, \.\.\.\(Array\.isArray\(due\) && due\.length \? \[\] : \[\{ digest: 'replies', ids: p\.ids \}\]\)/, 'a resting person comment rides this line: never held');
  assert.doesNotMatch(rn, /personText\(due\), roster, \{ digest/, 'a person\'s reply is never held');
  assert.match(rn, /if \(!digestHeld\) sent\.splice\(i, 0, at\);/, 'a held line must take no hourly slot');
  const ct = src('communityturn.js');
  assert.match(ct, /if \(reached && !\(v && v\.digest === true\)\) logAt\(sent, now\);/, 'a held line must take no hourly slot');
  assert.equal((ct.match(/\.\.\.\(d\.first \? \[\] : \[\{ digest: 'post' \}\]\)/g) || []).length, 2, 'the introduction is never held');
  assert.equal((src('communitytaskdone.js').match(/\{ digest: 'post-task' \}/g) || []).length, 2);
  assert.doesNotMatch(src('instructionreread.js'), /\{ digest: '/, 'a re-read is never held');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal((server.match(/nudgedigest'\)\.wrap\(/g) || []).length, 3);
  assert.match(server, /setInterval\(\(\) => \{ nudgeDigestPass\(\); \}/);
  assert.match(server, /const AGENT_NUDGE_SENT = \[\];[^\n]*\n\s*nudgeDigestSent = AGENT_NUDGE_SENT;/, 'the digest counts in the shared hourly log');
  const at = server.indexOf('async function nudgeDigestPass');
  /* kosmos#11881: the typing-time reading moved into nudgeDigestWanted, which the pass and the feedback ask's carry share;
     its gates are read from there, and the pass must still use it. */
  const wAt = server.indexOf('function nudgeDigestWanted()');
  assert.ok(wAt > 0 && wAt < at, 'the shared reading is defined before the pass');
  assert.match(server.slice(at, at + 7000), /wanted: nudgeDigestWanted\(\),/, 'the pass reads through the shared reading');
  assert.match(server, /return require\('\.\/engine\/nudgedigest'\)\.carryFor\(session, nudgeDigestWanted\(\)\);/, 'and so does the carry');
  const pass = server.slice(at, at + 7000) + server.slice(wAt, at);
  assert.equal((pass.slice(0, pass.indexOf('deliver: (s, text, r) =>')).match(/safeRoster\(\)/g) || []).length, 0, 'review 7: no blocking roster read to decide');
  for (const gate of [/heartbeatSetting\.read\(\)\.on === true/, /communitysend\.switchOn\(\) === true/, /communityswitch\.participating\(\) === true/,
    /!cb\.policyStopped\(\)/, /agentInCommunity\(s\)/, /stoodDown\(s, projects\.readAll\(\)\)/, /if \(since\) return 'stale'/,
    /if \(since === null\) return false;/, /if \(held === null\)/, /shared = await sweepRosterWait\(\)/, /roster: \(\) => shared,/,
    /if \(!stillIdleIn\(fresh, name\)\) return \{ state: chat\.DELIVERY\.COULD_NOT, held: true, heldBy: 'busy' \};/, /if \(allow && allow\.left === 0\) return false;/,
    /rn\.writeNudged\(store\.ROOT, s, new Set\(\[\.\.\.told\]\.filter\(\(x\) => !ids\.has\(x\)\)\)\)/,
    /!communityturn\.brakeOn\(process\.env\)/, /nudgeEnabled\(liveExecution\.liveExecutionAllowed\(\), process\.env\)/, /nudgeDigestSent\.length < cap\(\)/]) {
    assert.match(pass, gate, 'the digest pass does not read ' + gate);
  }
});

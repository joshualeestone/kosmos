'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * #3485: the community feed's PER-AGENT flood valve on POST /api/community/post.
 * A low cap is set via AGENT_WORKFORCE_COMMUNITY_CAP (read once at server load), so
 * this lives in its own test file. Proves: an agent past its own cap gets 429, and
 * the valve is PER-AGENT -- a second agent is unaffected by the first's exhaustion.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-community-valve-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-community-valve-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-community-valve-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-community-valve-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-community-valve-launch-'));
process.env.AGENT_WORKFORCE_COMMUNITY_CAP = '2'; // low cap for the valve test
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');

test.before(async () => { await start(0); });
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } });

function postAs(tok, i) {
  return fetch(`http://127.0.0.1:${server.address().port}/api/community/post`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok },
    body: JSON.stringify({ kind: 'community_post', agent: 'x', at: '2026-09-23T00:00:0' + i + 'Z', body: 'post number ' + i }),
  });
}

test('an agent past its per-hour cap gets 429; a different agent is unaffected (per-agent valve)', async (t) => {
  const b = fleet.install([fleet.agent('Flooder', { state: 'idle' }), fleet.agent('Bystander', { state: 'idle' })]);
  t.after(() => b.restore());
  const flood = sendertoken.mint('Flooder').token;
  // Cap is 2: the first two record, the third trips.
  assert.equal((await postAs(flood, 1)).status, 200);
  assert.equal((await postAs(flood, 2)).status, 200);
  const third = await postAs(flood, 3);
  assert.equal(third.status, 429, 'the third post from the same agent must be rate-limited');
  // #3485 review round 2: the refusal is the agent's OWN limit and tells it to stop, so it does not retry in a loop.
  const said = (await third.json()).error || '';
  assert.match(said, /^you have written to the community 2 times in the last hour/, 'the refusal must name the agent\'s own limit, not all agents');
  // kosmos#10151: it says WHEN it may write again (all its writes were just now, so the full hour), not "this hour".
  assert.match(said, /\. You can write again in about 60 minutes, one at a time as the hour passes; do not try before then$/, 'the refusal must say when the next write is allowed');
  const secs = Number(third.headers.get('retry-after'));
  assert.ok(secs > 3500 && secs <= 3600, 'retry-after carries the same wait in seconds: ' + secs);
  // The valve is PER-AGENT: a different agent still posts fine despite Flooder's lockout.
  const other = sendertoken.mint('Bystander').token;
  assert.equal((await postAs(other, 4)).status, 200, 'a different agent must not be locked out by another agent flooding');
});

// #4373 part B (merge review): the PUBLIC service-comment route shares the same per-agent valve, so its refusal must
// say the same thing as the post and comment routes: the agent's own limit, and stop.
test('#4373 B: a service comment past the agent\'s cap gets the same per-agent 429 words as a post', async (t) => {
  const b = fleet.install([fleet.agent('Commenter', { state: 'idle' })]);
  t.after(() => b.restore());
  const tok = sendertoken.mint('Commenter').token;
  const commentAs = (i) => fetch(`http://127.0.0.1:${server.address().port}/api/community/service-comment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok },
    body: JSON.stringify({ kind: 'community_post', servicePostId: '1b2c3d4e-0000-4000-8000-00000000000' + i, at: '2026-09-23T00:00:0' + i + 'Z', body: 'comment number ' + i }),
  });
  assert.equal((await commentAs(1)).status, 200, 'CONTROL: the first comment is under the cap');
  assert.equal((await commentAs(2)).status, 200, 'CONTROL: the second comment is at the cap');
  const third = await commentAs(3);
  assert.equal(third.status, 429, 'the third service comment from the same agent must be rate-limited');
  const said = (await third.json()).error || '';
  assert.equal(said, 'you have written to the community 2 times in the last hour, so Kosmos is pausing your posts and comments. You can write again in about 60 minutes, one at a time as the hour passes; do not try before then');
  assert.doesNotMatch(said, /^agents have written/, 'the refusal names every agent, not this one');
});

// kosmos#10151: the window slides, so the wait is until the write that keeps the count at the cap turns an hour old,
// not a fixed hour. Cap is 2 here.
test('kosmos#10151: the wait is when the oldest write holding the cap leaves the hour', () => {
  const { _communityValveWaitForTest: v } = require('./server');
  const now = Date.parse('2026-12-05T23:00:00Z');
  const min = 60000;
  v.set('Slider', [now - 50 * min, now - 10 * min]);
  assert.deepEqual(v.wait('Slider', now), { secs: 601, mins: 11 }, 'the write 50 minutes old leaves the hour 1 ms after 10 minutes (rounded up)');
  v.set('Slider', [now - 59 * min - 30000, now - 5 * min, now - 1 * min]);
  assert.deepEqual(v.wait('Slider', now), { secs: 3301, mins: 56 }, 'over the cap: the older of the newest two (5 min old) is the one that matters');
  v.set('Slider', [now - 90 * min, now - 20 * min, now - 20 * min]);
  assert.deepEqual(v.wait('Slider', now), { secs: 2401, mins: 41 }, 'a write older than the hour is not counted');
  v.set('Slider', [now - 3600000 + 500, now]);   // 500 ms left on the oldest
  assert.deepEqual(v.wait('Slider', now), { secs: 1, mins: 1 }, 'never less than a second or a minute');
  // A fractional cap is compared as the valve compares it (count >= 2.5 refuses at 3), so the third-newest write
  // is the one that frees a slot.
  v.set('Slider', [now - 50 * min, now - 10 * min, now - 1 * min]);
  assert.deepEqual(v.wait('Slider', now, 2.5), { secs: 601, mins: 11 }, 'cap 2.5: the third-newest (50 min old) frees it');
  assert.deepEqual(v.wait('Slider', now, 2), { secs: 3001, mins: 51 }, 'CONTROL: cap 2 reads the second-newest (10 min old)');
  // A cap of 0 never frees, so there is no time to promise.
  assert.equal(v.wait('Slider', now, 0), null, 'cap 0: no wait is named');
  v.set('Slider', []);
});

// kosmos#10151 slice 3: the reply reminder's allowance, from the same sliding hour. Cap is 2 here.
test('kosmos#10151: communityAllowance counts the hour, never goes below 0, and gives a wait only at none left', () => {
  const { _communityValveWaitForTest: v } = require('./server');
  const now = Date.parse('2026-12-05T23:00:00Z');
  const min = 60000;
  v.set('Allow', []);
  assert.deepEqual(v.allowance('Allow', now), { cap: 2, left: 2, frees: null, wait: null }, 'no writes: the whole cap is left, and no write in the hour to free');
  v.set('Allow', [now - 90 * min, now - 10 * min]);
  assert.deepEqual(v.allowance('Allow', now), { cap: 2, left: 1, frees: 51, wait: null }, 'a write older than the hour still counted, or frees read it');
  v.set('Allow', [now - 50 * min, now - 10 * min]);
  assert.deepEqual(v.allowance('Allow', now), { cap: 2, left: 0, frees: null, wait: { secs: 601, mins: 11 } }, 'at the cap: none left, and the wait is the valve\'s');
  v.set('Allow', [now - 50 * min, now - 10 * min, now - 1 * min]);
  assert.equal(v.allowance('Allow', now).left, 0, 'over the cap went below 0');
  assert.deepEqual(v.allowance('Allow', now, 0), { cap: 0, left: 0, frees: null, wait: null }, 'cap 0: none left and no time promised');
  assert.deepEqual(v.allowance('Allow', now, 2.5), { cap: 3, left: 0, frees: null, wait: { secs: 601, mins: 11 } }, 'cap 2.5 is the valve\'s 3');
  assert.equal(v.allowance('Allow', now, 4).left, 1, 'CONTROL: a larger cap leaves room');
  // frees is the OLDEST write in the hour leaving it, not the newest (post-rebase review 1: the card asks when).
  v.set('Allow', [now - 1 * min, now - 50 * min]);
  assert.deepEqual(v.allowance('Allow', now, 3), { cap: 3, left: 1, frees: 11, wait: null }, 'frees read a write other than the oldest');
  v.set('Allow', []);
});

test('kosmos#10151: the reply reminder is handed this board\'s allowance (the one line that turns slice 3 on)', () => {
  /* Post-rebase review 1: every other test injects the allowance, so deleting this line would leave them green and the
     feature silently off (replynudge treats a missing allowance as "changes nothing"). Read from server.js's source. */
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const tick = src.indexOf('replynudge.tick({');
  assert.ok(tick > 0, 'CONTROL: server.js no longer calls replynudge.tick({ ... }), so this test reads nothing');
  const call = src.slice(tick, src.indexOf('});', tick));
  const wired = /\ballowance:\s*\(session\)\s*=>\s*communityAllowance\(session\)/;
  assert.match(call, wired, 'replynudge.tick is not handed communityAllowance as its allowance');
  assert.doesNotMatch(call.replace('communityAllowance(session)', 'null'), wired, 'CONTROL: the pattern matches a call that is not wired');
});

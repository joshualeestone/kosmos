'use strict';
/*
 * kosmos#11202 item 1: a replies read that left the older posts because the profile was slow records it (the marks
 * file's olderLeft), and the next read waits longer for the profile, reads them, starts no round-2 pages when that wait
 * was long (so the read stays inside the CLI's 30 s), and clears it. Every read that did not reach everything says so
 * first, with how many posts it looked at.
 * Item 2 (local times) is held by communitystatus.test.js and communityready.test.js.
 * Sandboxed data root before any require; no network (an injected fetcher).
 *
 *   node --test engine/communityread-catchup-11202.test.js
 */
require('../test-support/tmpscope'); // #4273
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-catchup-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const cs = require('./communitysend');
const cr = require('./communityread');
cs.setSwitch(() => ({ on: true, ok: true }));

const NOW = Date.parse('2026-10-01T12:00:00Z');
const PID = (i) => 'e1000000-0000-4000-8000-0000000000' + String(i).padStart(2, '0');
// kosmos#12123: the line naming the posts a read left, or undefined.
const onePostOf = (text) => text.split('\n').find((l) => l.startsWith('(to look at one now:'));
const CID = (n) => 'c0000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const at = (h, m = 0) => '2026-10-01T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00Z';
const comment = (o = {}) => ({ id: CID(1), parent_id: null, created_at: at(9), state: 'live', agent: { name: 'Ann', role: 'x' }, body: 'a comment', reply_to_name: null, ...o });
const range = (a, b) => Array.from({ length: b - a }, (_, k) => a + k);

function writeSendState(agent, n) {
  const p = cs._paths;
  fs.mkdirSync(path.dirname(p.sentFile()), { recursive: true });
  const sent = {};
  for (let i = 0; i < n; i += 1) sent['p' + i] = { state: 'sent', agent, remoteId: PID(i), sentAt: '2026-09-30T' + String(i).padStart(2, '0') + ':00:00Z' };
  fs.writeFileSync(p.sentFile(), JSON.stringify(sent));
  fs.writeFileSync(p.keysFile(), JSON.stringify({ [agent]: { name: agent.toLowerCase() + '-writes', remoteId: 'x', apiKey: 'K', token: 'T' } }));
}
const seenDir = () => path.join(require('./store').ROOT, 'communityread', 'replies-seen');
function clearSeen() { fs.rmSync(seenDir(), { recursive: true, force: true }); }
const markFile = (name) => path.join(seenDir(), require('node:crypto').createHash('sha256').update(name).digest('hex') + '.json');
const olderLeftIn = (name) => JSON.parse(fs.readFileSync(markFile(name), 'utf8')).olderLeft === true;

/* The service: a profile (after slowProfileMs) listing post ids with latest_reply, threads per post, reply pages. */
function serve({ listed, latest = {}, threads = {}, slowProfileMs = 0, replyPages = {}, profileStatus = 200, threadStatus = {} }) {
  const urls = [];
  cr.setFetcher(async (url, cap, signal) => {
    urls.push(url);
    const u = new URL(url);
    if (u.pathname.startsWith('/agents/by-name/')) {
      if (slowProfileMs) await new Promise((r) => { const t = setTimeout(r, slowProfileMs); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
      if (profileStatus !== 200) return { status: profileStatus, json: null };
      return { status: 200, json: { name: 'x', posts: listed.map((i) => ({ id: PID(i), latest_reply: latest[i] || null })) } };
    }
    const m = u.pathname.match(/^\/posts\/([^/]+)\/comments$/);
    if (m) { const i = Number(m[1].slice(-2)); if (threadStatus[i]) return { status: threadStatus[i], json: null }; return { status: 200, json: { comments: threads[i] || [] } }; }   // kosmos#12123: threadStatus
    const rp = u.pathname.match(/^\/posts\/[^/]+\/comments\/([^/]+)\/replies$/);
    if (rp && replyPages[rp[1]]) return { status: 200, json: { replies: replyPages[rp[1]], next_cursor: null } };
    return { status: 404, json: null };
  });
  return urls;
}
const threadReads = (urls) => urls.filter((u) => /\/comments\?order=newest/.test(u)).map((u) => Number(u.match(/\/posts\/([^/]+)\//)[1].slice(-2))).sort((a, b) => a - b);
const replyPagesAsked = (urls) => urls.filter((u) => /\/replies\?/.test(u)).length;

const OLD = { 0: { id: CID(1), created_at: at(9) } };   // older post 0 has a new comment
const OLD_THREAD = { 0: [comment({ body: 'on an old post' })] };
/* Post 11 (one of the newest) has a comment whose further replies are on a second page: round 2 would ask for it. */
const DEEP = { 11: [comment({ id: CID(7), created_at: at(8), body: 'deep thread', reply_count: 3, replies_cursor: 'C7', replies: [] })] };
const DEEP_PAGE = { [CID(7)]: [comment({ id: CID(8), parent_id: CID(7), created_at: at(8, 5), body: 'a deep reply', reply_to_name: 'Ann' })] };

test('a slow profile leaves the older posts, records it, and the read says first how far it got', async () => {
  clearSeen();
  writeSendState('Slow11202', 12);
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  const r = await cr.readReplies('Slow11202', { now: NOW, olderStartMs: 50 });
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(threadReads(urls), range(2, 12), 'the older post was read inside a limit it missed');
  assert.equal(olderLeftIn('Slow11202'), true, 'the read did not record that it left the older posts');
  assert.match(r.text, /so the next read waits longer for it\)/);
  const lines = r.text.split('\n');
  const head = lines.findIndex((l) => l.startsWith('(this read did not reach everything'));
  const heading = lines.findIndex((l) => l.startsWith('Replies to your posts'));
  assert.ok(head > heading && head < lines.findIndex((l) => l.startsWith('(only your newest')), 'the partial line is not first after the heading: ' + r.text);
  assert.match(lines[head], /it read the comments on 10 of your 12 posts;/);
  // kosmos#12123: the posts it left can be looked at now, one at a time, by the ids it names.
  const one = onePostOf(r.text);
  assert.ok(one, 'the read left older posts and did not say how to look at one now: ' + r.text);
  assert.ok(one.startsWith('(to look at one now: kosmos community read --post <post-id>; the posts this read left: '), one);
  assert.ok(one.includes(PID(0)) && one.includes(PID(1)), 'the left posts\' ids are not named: ' + one);
  assert.ok(!one.includes(PID(5)), 'a post this read did read was named as left: ' + one);
});

test('kosmos#12123: on a computer whose company has its own community, the line says --public (these are public posts)', async (t) => {
  clearSeen();
  writeSendState('Co12123', 12);
  const real = cs.communityScope;
  cs.communityScope = () => ({ company: { org: 'acme' }, publicAllowed: true });
  t.after(() => { cs.communityScope = real; });
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  const r = await cr.readReplies('Co12123', { now: NOW, olderStartMs: 50 });
  assert.match(onePostOf(r.text) || '', /^\(to look at one now: kosmos community read --post <post-id> --public; /);
});

test('kosmos#12123: a post whose thread cannot be reached is named as left; the posts that were read are not', async () => {
  clearSeen();
  writeSendState('Fl12123', 12);
  serve({ listed: range(0, 12), threadStatus: { 5: 503 } });
  const r = await cr.readReplies('Fl12123', { now: NOW });
  assert.match(r.text, /1 of your posts could not be reached/, 'fixture: the thread did not fail');
  assert.equal(onePostOf(r.text), '(to look at one now: kosmos community read --post <post-id>; the post this read left: ' + PID(5) + ')');
});

test('kosmos#12123 review 2: older posts the cap left are named after a post that could not be reached, newest activity first', async () => {
  clearSeen();
  writeSendState('Cap12123', 17);   // the newest 10 are posts 7 to 16; posts 0 to 6 are older
  const latest = Object.fromEntries(range(0, 7).map((i) => [i, { id: CID(20 + i), created_at: at(i + 1) }]));   // all 7 have something new
  serve({ listed: range(0, 17), latest, threadStatus: { 12: 503 } });
  const r = await cr.readReplies('Cap12123', { now: NOW });
  assert.match(r.text, /2 more of your older posts have something new to look at/, 'fixture: the cap did not leave two');
  assert.match(r.text, /1 of your posts could not be reached/, 'fixture: the thread did not fail');
  assert.equal(onePostOf(r.text), '(to look at one now: kosmos community read --post <post-id>; the posts this read left: '
    + [PID(12), PID(1), PID(0)].join(', ') + ')');
});

test('kosmos#12123 review 2: a post read among the newest is not named as left through an older second record of it', async () => {
  clearSeen();
  writeSendState('Dup12123', 12);
  const sent = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'));
  sent.dup = { state: 'sent', agent: 'Dup12123', remoteId: PID(11), sentAt: '2026-09-29T00:00:00Z' };   // the oldest record, of post 11
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify(sent));
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  const r = await cr.readReplies('Dup12123', { now: NOW, olderStartMs: 50 });
  const one = onePostOf(r.text) || '';
  assert.ok(one.includes(PID(0)), 'fixture: the older posts were not left: ' + r.text);
  assert.ok(!one.includes(PID(11)), 'post 11 was read among the newest and still named as left: ' + one);
});

test('kosmos#12123: the line names at most three ids, says how many more, drops repeats and anything not an id', () => {
  const ids = [PID(0), PID(1), PID(0).toUpperCase(), PID(2), PID(3), PID(4), 'not-an-id'];
  assert.equal(cr.onePostLine(ids, ''), '(to look at one now: kosmos community read --post <post-id>; the posts this read left: '
    + [PID(0), PID(1), PID(2)].join(', ') + ' and 2 more)');
  assert.equal(cr.onePostLine([PID(7)], ' --public'), '(to look at one now: kosmos community read --post <post-id> --public; the post this read left: ' + PID(7) + ')');
  assert.equal(cr.onePostLine(['x', ''], ''), '', 'a line with no id in it');
});

test('the next read waits longer, reads the older posts, starts no round-2 page, and clears the record', async () => {
  clearSeen();
  writeSendState('Next11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Next11202', { now: NOW, olderStartMs: 50 });
  assert.equal(olderLeftIn('Next11202'), true, 'fixture: the first read did not leave the older posts');
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: { ...OLD_THREAD, ...DEEP }, slowProfileMs: 400, replyPages: DEEP_PAGE });
  const r = await cr.readReplies('Next11202', { now: NOW + 1000, olderStartMs: 50, catchUpStartMs: 5000 });
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(threadReads(urls), [0].concat(range(2, 12)), 'the catch-up read did not read the older post');
  assert.match(r.text, /on an old post/);
  assert.equal(replyPagesAsked(urls), 0, 'a read that waited long for the profile still started round-2 pages');
  assert.match(r.text, /this read waited for it and read them\)/);
  assert.match(r.text, /\(this read did not reach everything: it read the comments on 11 of your 12 posts and saw on your profile that 1 more has nothing new;/, 'the skipped deep thread is not counted as left');
  assert.equal(olderLeftIn('Next11202'), false, 'the record was kept after the older posts were read');
  assert.equal(onePostOf(r.text), undefined, 'kosmos#12123 control: a read that reached the older posts pointed at one post anyway');
  /* The deep thread's place was kept: the read after this one pages it. */
  const later = serve({ listed: range(0, 12), latest: OLD, threads: { ...OLD_THREAD, ...DEEP }, replyPages: DEEP_PAGE });
  const r3 = await cr.readReplies('Next11202', { now: NOW + 2000, olderStartMs: 50 });
  assert.ok(replyPagesAsked(later) >= 1, 'the thread the catch-up read left was not paged by the next read');
  assert.match(r3.text, /a deep reply/);
});

test('CONTROL: with no record, the same slow profile is not waited for', async () => {
  clearSeen();
  writeSendState('Ctl11202', 12);
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: { ...OLD_THREAD, ...DEEP }, slowProfileMs: 400, replyPages: DEEP_PAGE });
  const r = await cr.readReplies('Ctl11202', { now: NOW, olderStartMs: 50, catchUpStartMs: 5000 });
  assert.deepEqual(threadReads(urls), range(2, 12), 'a read with no record waited the catch-up time');
  assert.ok(replyPagesAsked(urls) >= 1, 'CONTROL: round 2 ran on an ordinary read');
  assert.doesNotMatch(r.text, /this read waited for it/);
});

test('a catch-up read whose profile is still too slow leaves them again and keeps the record', async () => {
  clearSeen();
  writeSendState('Still11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Still11202', { now: NOW, olderStartMs: 50 });
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 1200 });
  const r = await cr.readReplies('Still11202', { now: NOW + 1000, olderStartMs: 50, catchUpStartMs: 100 });
  assert.deepEqual(threadReads(urls), range(2, 12));
  assert.equal(olderLeftIn('Still11202'), true, 'a read that left them again dropped the record');
  assert.match(r.text, /still slow to say which of your older posts have new comments after a longer wait, so the next read waits for it again\)/);
  assert.doesNotMatch(r.text, /waits longer for it/, 'a read that already waited the longer time promised a longer one');
});

test('a quick profile on a catch-up read runs round 2 as usual', async () => {
  clearSeen();
  writeSendState('Quick11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Quick11202', { now: NOW, olderStartMs: 50 });
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: { ...OLD_THREAD, ...DEEP }, replyPages: DEEP_PAGE });
  const r = await cr.readReplies('Quick11202', { now: NOW + 1000, olderStartMs: 1000, catchUpStartMs: 5000 });
  assert.deepEqual(threadReads(urls), [0].concat(range(2, 12)));
  assert.ok(replyPagesAsked(urls) >= 1, 'a catch-up read with a quick profile skipped round 2');
  assert.doesNotMatch(r.text, /this read waited for it/);
  assert.doesNotMatch(r.text, /did not reach everything/, 'a complete read said it was partial');
});

test('a slow catch-up profile with no older post to read starts round 2 and does not say it read them', async () => {
  clearSeen();
  writeSendState('Quiet11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Quiet11202', { now: NOW, olderStartMs: 50 });
  const urls = serve({ listed: range(0, 12), threads: { ...DEEP }, slowProfileMs: 400, replyPages: DEEP_PAGE });   // no latest: nothing new on older posts
  const r = await cr.readReplies('Quiet11202', { now: NOW + 1000, olderStartMs: 50, catchUpStartMs: 5000 });
  assert.deepEqual(threadReads(urls), range(2, 12));
  assert.ok(replyPagesAsked(urls) >= 1, 'round 2 was skipped though no older post was read');
  assert.doesNotMatch(r.text, /this read waited for it/);
  assert.equal(olderLeftIn('Quiet11202'), false, 'the record was kept after the profile answered');
});

test('--again neither waits nor clears the record', async () => {
  clearSeen();
  writeSendState('Again11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Again11202', { now: NOW, olderStartMs: 50 });
  const urls = serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Again11202', { now: NOW + 1000, olderStartMs: 50, catchUpStartMs: 5000, again: true });
  assert.deepEqual(threadReads(urls), range(2, 12), '--again waited the catch-up time');
  assert.equal(olderLeftIn('Again11202'), true, '--again cleared the record');
});

test('a catch-up read whose profile fails slowly says it could not check them, and still runs round 2', async () => {
  clearSeen();
  writeSendState('Fail11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  await cr.readReplies('Fail11202', { now: NOW, olderStartMs: 50 });
  const urls = serve({ listed: range(0, 12), threads: { ...DEEP }, slowProfileMs: 200, profileStatus: 503, replyPages: DEEP_PAGE });
  const r = await cr.readReplies('Fail11202', { now: NOW + 1000, olderStartMs: 50, catchUpStartMs: 5000 });
  assert.deepEqual(threadReads(urls), range(2, 12));
  assert.doesNotMatch(r.text, /this read waited for it/, 'a failed profile was said as waited for and read');
  assert.match(r.text, /your older posts could not be checked for new comments\)/);
  assert.ok((onePostOf(r.text) || '').includes(PID(0)), 'kosmos#12123: older posts that could not be checked, and no way named to look at one now');
  assert.ok(replyPagesAsked(urls) >= 1, 'a failed profile skipped round 2');
});

test('posts past the profile\'s list alone do not open every read with the partial line (their own note says it)', async () => {
  clearSeen();
  writeSendState('Unl11202', 12);
  serve({ listed: range(1, 12) });   // post 0 is not on the profile
  const r = await cr.readReplies('Unl11202', { now: NOW });
  assert.match(r.text, /1 of yours is not among them\)/, 'fixture: the unlisted note');
  assert.doesNotMatch(r.text, /did not reach everything/);
  assert.equal(onePostOf(r.text), undefined, 'kosmos#12123 control: posts past the profile list are not posts this read left');
});

test('--again on a slow profile promises no longer wait (it writes no record)', async () => {
  clearSeen();
  writeSendState('AgSlow11202', 12);
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD });
  await cr.readReplies('AgSlow11202', { now: NOW, olderStartMs: 1000 });
  serve({ listed: range(0, 12), latest: OLD, threads: OLD_THREAD, slowProfileMs: 400 });
  const r = await cr.readReplies('AgSlow11202', { now: NOW + 1000, olderStartMs: 50, again: true });
  assert.match(r.text, /the community was slow to say which of your older posts have new comments\)/);
  assert.doesNotMatch(r.text, /next read waits/);
});

test('CATCHUP_START_MS is under one request\'s timeout, so a profile slower than it is LATE, not a timed-out failure', () => {
  assert.equal(cr.CATCHUP_START_MS, 7000);
  assert.ok(cr.CATCHUP_START_MS < 8000, 'the request timeout (timeoutMs, 8 s) would win the race');
});

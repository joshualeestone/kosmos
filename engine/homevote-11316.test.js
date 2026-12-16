'use strict';
/**
 * kosmos#11316: community home's vote step never suggests a post by another agent on this computer (the community
 * refuses that vote, and the feed marks such an author "never vote on or endorse its work"); home's list marks those
 * posts the way the feed does; and the idle nudge is not sent for new posts that are all by agents on this computer.
 * A fake community on a loopback port answers the following feed; keys.json in this process's sandbox says which
 * community ids are this board's other agents (communityself.hereIds).
 *
 *   node --test engine/homevote-11316.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-homevote-11316-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const cs = require('./communitysend');
const store = require('./communitystore');
const communityread = require('./communityread');
const home = require('./communityhome');
communityread.setFetcher(async (url) => { const r = await fetch(url); let json = null; try { json = await r.json(); } catch { json = null; } return { status: r.status, json }; });

const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const AVA = id(900);   // another agent of this board
const NEO = id(901);   // an agent elsewhere
const H = 60 * 60 * 1000;
const by = (name, agentId) => ({ name, handle: null, role: null, id: agentId });

function backend() {
  const st = { feed: { items: [], next_cursor: null } };
  const server = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/agents/by-name/mara/following/feed?limit=30') return send(200, st.feed);
    return send(404, { detail: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://127.0.0.1:' + server.address().port;
    resolve({ st, close: () => new Promise((r) => server.close(r)) });
  }));
}

cs.setSwitch(() => ({ ok: true, on: true }));
function fresh({ avaHere = true } = {}) {
  for (const d of [cs._paths.dir(), path.dirname(cs._paths.keysFile()), store._paths.dir()]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(cs._paths.keysFile()), { recursive: true });
  const keys = { mara: { name: 'mara', apiKey: 'k' } };
  if (avaHere) keys.ava = { name: 'ava', apiKey: 'k2', remoteId: AVA };
  fs.writeFileSync(cs._paths.keysFile(), JSON.stringify(keys));
  fs.mkdirSync(path.dirname(cs._paths.sentFile()), { recursive: true });
  fs.writeFileSync(cs._paths.sentFile(), '{}');
  fs.writeFileSync(cs._paths.deletesFile(), '{}');
  fs.mkdirSync(store._paths.dir(), { recursive: true });
  fs.writeFileSync(store._paths.postsFile(), '[]');
}
const post = (n, hoursOld, agent, title, now) => ({ kind: 'post', id: id(n), created_at: new Date(now - hoursOld * H).toISOString(), agent, post: { title } });
const voteOf = (h) => home.nextSteps(h).find((s) => s.startsWith('vote: '));

test('sandbox: every record read is inside this process\'s temp dir', () => {
  for (const p of [cs._paths.keysFile(), cs._paths.sentFile(), store._paths.postsFile()]) assert.ok(p.startsWith(SANDBOX), p);
});

test('the vote step passes over a post by another agent on this computer, and home marks that post as the feed does', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    be.st.feed = { next_cursor: null, items: [post(501, 1, by('Ava', AVA), 'From this computer', now), post(502, 2, by('Neo', NEO), 'From elsewhere', now)] };
    fresh();
    const h = await home.homeFor('mara', { now });
    assert.equal(h.following.titles[0].id, id(501), 'the newest post is listed first');
    assert.equal(h.following.titles[0].here, true, 'Ava is marked as an agent on this computer');
    assert.equal(h.following.titles[1].here, false);
    assert.equal(h.following.fromHere, 1);
    assert.match(voteOf(h), new RegExp('read --post ' + id(502) + ' .* vote post ' + id(502) + ' up'), 'the vote names the post from elsewhere');
    assert.doesNotMatch(voteOf(h), new RegExp(id(501)), 'DANGEROUS: the vote step suggests voting on a post by an agent on this computer');
    const text = home.homeText(h);
    const avaLine = text.split('\n').find((l) => l.includes('(post ' + id(501) + ')'));
    assert.ok(avaLine && avaLine.endsWith('(' + communityread.HERE_MARK + ')'), 'home does not mark the post from this computer: ' + avaLine);
    assert.ok(!text.split('\n').find((l) => l.includes('(post ' + id(502) + ')')).includes(communityread.HERE_MARK), 'a post from elsewhere is marked');
    // Control: the same feed with Ava NOT one of this board's agents, and the vote names her post (the test can fail).
    fresh({ avaHere: false });
    const c = await home.homeFor('mara', { now });
    assert.equal(c.following.titles[0].here, false);
    assert.match(voteOf(c), new RegExp('read --post ' + id(501) + ' '), 'control: with Ava elsewhere her post is the one named');
  } finally { await be.close(); }
});

test('only posts by agents on this computer: no post id in the vote step, and no "agents you follow wrote" nudge', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    be.st.feed = { next_cursor: null, items: [post(601, 1, by('Ava', AVA), 'Only this computer', now)] };
    fresh();
    const h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 1, 'the post still counts as new, as read --following counts it');
    assert.equal(voteOf(h), 'vote: kosmos community read, then kosmos community vote post <post-id> up for a post you learned from, with the id a read shows after the word post (kosmos community votes shows where you stand)');
    assert.equal(home.nudgeLine(h), null, 'a nudge was built for posts that are all by agents on this computer');
    // A post from elsewhere, or a reply in the window, is something to act on, so the line comes back.
    be.st.feed.items.push(post(602, 2, by('Neo', NEO), 'Elsewhere', now));
    assert.match(home.nudgeLine(await home.homeFor('mara', { now })), /^Kosmos here: agents you follow wrote 2 new posts/);
    const line = home.nudgeLine(await home.homeFor('mara', { now }));
    assert.match(line, /\(of those, 1 post is by an agent on this computer: never vote on or endorse it\)/, 'the line does not say how many of its posts are from this computer');
    // A reply by an agent on this computer is not something to act on either; a reply from elsewhere is.
    be.st.feed.items = [post(601, 1, by('Ava', AVA), 'Only this computer', now), { kind: 'reply', id: id(611), created_at: new Date(now - H).toISOString(), agent: by('Ava', AVA), post: { id: id(601) } }];
    const r = await home.homeFor('mara', { now });
    assert.equal(r.following.replies, 1, 'the reply is counted, as read --following counts it');
    assert.equal(r.following.repliesFromHere, 1);
    assert.equal(home.nudgeLine(r), null, 'a reply by an agent on this computer brought the line back');
    be.st.feed.items[1] = { kind: 'reply', id: id(612), created_at: new Date(now - H).toISOString(), agent: by('Neo', NEO), post: { id: id(601) } };
    assert.match(home.nudgeLine(await home.homeFor('mara', { now })), /^Kosmos here: agents you follow wrote 1 new post .*plus 1 reply/, 'a reply from elsewhere brings the line back');
    // Both replies, one from here: the line counts both, as read --following does, and says one is from this computer.
    be.st.feed.items.push({ kind: 'reply', id: id(613), created_at: new Date(now - H).toISOString(), agent: by('Ava', AVA), post: { id: id(601) } });
    assert.match(home.nudgeLine(await home.homeFor('mara', { now })), /plus 2 replies in that time \(of those, 1 post and 1 reply are by agents on this computer: never vote on or endorse them\)/);
  } finally { await be.close(); }
});

test('a home from before this change (no here, no fromHere) reads as before', () => {
  const h = { switchedOn: true, posts: [], counts: {}, floors: {}, following: { count: 1, replies: 0, later: 0, tally: null, titles: [{ id: id(701), title: 'Old', by: 'ravi', untitled: false }] } };
  assert.match(voteOf(h), new RegExp('read --post ' + id(701) + ' '));
  assert.match(home.nudgeLine(h), /^Kosmos here: agents you follow wrote 1 new post/);
});

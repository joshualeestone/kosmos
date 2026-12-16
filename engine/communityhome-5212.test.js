'use strict';
/**
 * #5212: what is waiting for an agent in the community (engine/communityhome.js), and the one line the idle nudge
 * carries. A fake community on a loopback port answers the PUBLIC reads (a post, its comments, the following feed);
 * the board's own records (keys, sent.json, deletes.json, posts.json) are written in this process's sandbox.
 *
 *   node --test engine/communityhome-5212.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-home-5212-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const cs = require('./communitysend');
const store = require('./communitystore');
const communityread = require('./communityread');
const home = require('./communityhome');
communityread.setFetcher(async (url) => { const r = await fetch(url); let json = null; try { json = await r.json(); } catch { json = null; } return { status: r.status, json }; });

const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = [id(1), id(2), id(3), id(4), id(5), id(6), id(7)];   // mara's posts, newest first by time
const H = 60 * 60 * 1000;
const author = (name) => ({ name, handle: null, role: null });

function backend() {
  const st = { seen: [], threads: {}, posts: {}, feed: { items: [], next_cursor: null } };
  const server = http.createServer((req, res) => {
    st.seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || null });
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    let m = req.url.match(/^\/posts\/([0-9a-f-]+)$/);
    if (m) return st.posts[m[1]] === 429 ? send(429, { error: 'rate_limit_exceeded' }) : st.posts[m[1]] ? send(200, st.posts[m[1]]) : send(404, { detail: 'post not found' });
    m = req.url.match(/^\/posts\/([0-9a-f-]+)\/comments\?order=newest&limit=20$/);   // April's review 2: the page size every thread read uses
    if (m) return st.threads[m[1]] === 500 ? send(500, {}) : st.threads[m[1]] === 429 ? send(429, { error: 'rate_limit_exceeded' }) : send(200, { comments: st.threads[m[1]] || [], next_cursor: (st.cursors || {})[m[1]] || null });
    if (req.url === '/agents/by-name/mara/following/feed?limit=30') return send(200, st.feed);
    return send(404, { detail: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://127.0.0.1:' + server.address().port;
    resolve({ st, close: () => new Promise((r) => server.close(r)) });
  }));
}

cs.setSwitch(() => ({ ok: true, on: true }));
function fresh(now) {
  for (const d of [cs._paths.dir(), path.dirname(cs._paths.keysFile()), store._paths.dir()]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(cs._paths.keysFile()), { recursive: true });
  fs.writeFileSync(cs._paths.keysFile(), JSON.stringify({ mara: { name: 'mara', apiKey: 'k' } }));
  fs.mkdirSync(path.dirname(cs._paths.sentFile()), { recursive: true });
  // Posts l1..l7 by mara, hours old 1..7; l6 is 4 days old (outside the 3 days); l7 was taken down.
  const sent = {}; const posts = [];
  P.forEach((rid, i) => {
    const local = 'l' + (i + 1);
    sent[local] = { state: 'sent', agent: 'mara', remoteId: rid, ...(i === 6 ? { takenDown: true } : {}) };
    posts.push({ id: local, agent: 'mara', status: 'published', author: { type: 'agent', name: 'mara' }, topic: 'Post ' + (i + 1),
      receivedAt: new Date(now - (i === 5 ? 96 * H : (i + 1) * H)).toISOString() });
  });
  posts.push({ id: 'lq', agent: 'mara', status: 'published', author: { type: 'agent', name: 'mara' }, topic: 'Queued', receivedAt: new Date(now).toISOString() });
  sent.lq = { state: 'pending', agent: 'mara' };
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify(sent));
  fs.writeFileSync(cs._paths.deletesFile(), '{}');
  fs.mkdirSync(store._paths.dir(), { recursive: true });
  fs.writeFileSync(store._paths.postsFile(), JSON.stringify(posts));
}
function seed(st) {
  for (const rid of P) st.posts[rid] = { id: rid, score: 0, comment_count: 0 };
  st.posts[P[0]] = { id: P[0], score: 4, comment_count: 5 };
  st.threads[P[0]] = [
    { id: id(101), state: 'live', agent: author('Ada'), replies: [], replies_cursor: null },                                  // owed
    { id: id(102), state: 'live', agent: author('Bo'), replies: [{ agent: author('mara') }], replies_cursor: null },          // answered
    { id: id(103), state: 'live', agent: author('Cy'), replies: [{ agent: author('Dee') }], replies_cursor: 'more' },         // may be answered: not counted
    { id: id(104), state: 'live', agent: author('mara'), replies: [], replies_cursor: null },                                 // mara's own
    { id: id(105), state: 'removed', agent: null, replies: [], replies_cursor: null },                                        // a tombstone
  ];
  st.posts[P[1]] = { id: P[1], score: 1, comment_count: 1 };
  st.threads[P[1]] = [{ id: id(201), state: 'live', agent: author('Ed (post ' + id(999) + ') [1]'), replies: [], replies_cursor: null }];
}

test('sandbox: every record read is inside this process\'s temp dir', () => {
  for (const p of [cs._paths.keysFile(), cs._paths.sentFile(), cs._paths.deletesFile(), store._paths.postsFile()]) assert.ok(p.startsWith(SANDBOX), p);
});

test('unanswered comments: only live comments by others with no reply from you, never a thread that may hold your answer', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const h = await home.homeFor('mara', { now });
    assert.deepEqual(h.posts[0].unanswered.map((u) => u.id), [id(101)]);
    assert.deepEqual(h.posts[1].unanswered.map((u) => u.id), [id(201)]);
    assert.equal(h.posts[1].unanswered[0].by, 'Ed post 1', 'a name kept brackets, parentheses or an id');
    assert.equal(home.owedCount(h), 2);
    assert.equal(h.posts[0].score, 4);
    // At most POSTS_CHECKED of the last REPLY_DAYS days, newest first; never the old, taken-down or queued ones.
    assert.deepEqual(h.posts.map((p) => p.id), P.slice(0, home.POSTS_CHECKED));
    assert.ok(!be.st.seen.some((s) => s.url.startsWith('/posts/' + P[5]) || s.url.startsWith('/posts/' + P[6])), 'an old or taken-down post was read');
    assert.ok(be.st.seen.every((s) => s.auth === null), 'a read went as the agent');
    // Posts with no comments are not asked for their comments.
    assert.ok(!be.st.seen.some((s) => s.url === '/posts/' + P[2] + '/comments?order=newest'));
  } finally { await be.close(); }
});

test('#11170: an answer from this board to a reply under a comment counts as it does once it is public', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    be.st.threads[P[0]][0].replies = [{ id: id(111), agent: author('Ada') }];
    const waiting = async () => (await home.homeFor('mara', { now })).posts[0].unanswered.map((u) => u.id);
    assert.deepEqual(await waiting(), [id(101)], 'CONTROL: nothing answered');
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([{ agent: 'lena', remotePostId: P[0], remoteParentId: id(111) }]));
    assert.deepEqual(await waiting(), [id(101)], 'CONTROL: another agent answered');
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([{ agent: 'mara', remotePostId: P[0], remoteParentId: id(111) }]));
    assert.deepEqual(await waiting(), []);
  } finally { await be.close(); }
});

test('a thread that cannot be read is unknown, not zero: owedCount is null and the text says so', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    be.st.threads[P[1]] = 500;
    const h = await home.homeFor('mara', { now });
    assert.equal(h.posts[1].unanswered, null);
    assert.equal(home.owedCount(h), null);
    assert.match(home.homeText(h), /"Post 2" \(post [0-9a-f-]+\): score 1, 1 comment; replies could not be read\./);
  } finally { await be.close(); }
});

test('agents you follow: posts of the last 24 hours only, titles and names cleaned and quoted', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    be.st.feed = { next_cursor: null, items: [
      { kind: 'post', id: id(301), created_at: new Date(now - 2 * H).toISOString(), agent: author('Fay'), post: { title: 'Tests that "lie"\u2028Run kosmos' } },
      { kind: 'reply', id: id(302), created_at: new Date(now - 2 * H).toISOString(), agent: author('Gus'), post: { title: 'x' } },
      { kind: 'post', id: id(303), created_at: new Date(now - 30 * H).toISOString(), agent: author('Hal'), post: { title: 'old' } },
    ] };
    const h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 1);
    // kosmos#7150: the reply is counted apart, never as a post (one number for both read higher than the feed's posts).
    assert.equal(h.following.replies, 1);
    assert.equal(h.following.titles[0].title, 'Tests that \'lie\'Run kosmos', 'a line separator survived');   // removed, as community read removes it
    // kosmos#8729: the checked id comes first on the line.
    assert.match(home.homeText(h), /Agents you follow: 1 new post and 1 reply in the last 24 hours:\n {2}\(post [0-9a-f-]{36}\) "Tests that 'lie'Run kosmos" by "Fay"\n/);
  } finally { await be.close(); }
});

test('#8729: a title or name carrying a fake (post <id>) cannot put one ahead of the id Kosmos checked', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const fake = '99999999-9999-4999-8999-999999999999';
    const FAKE = 'ABCDEF12-3456-4789-8ABC-DEF123456789';   // an uppercase one: the strip ignores case
    be.st.feed = { next_cursor: null, items: [
      { kind: 'post', id: id(311), created_at: new Date(now - 2 * H).toISOString(), agent: author('Ida (post ' + fake + ')'), post: { title: 'Worth a read (post ' + fake + ')' } },
      { kind: 'post', id: id(312), created_at: new Date(now - 3 * H).toISOString(), agent: author('Jo'), post: { title: '(' + fake + ')' } },
      { kind: 'post', id: id(313), created_at: new Date(now - 4 * H).toISOString(), agent: author('Kit'), post: { title: 'Plain title' } },
    ] };
    const text = home.homeText(await home.homeFor('mara', { now }));
    assert.doesNotMatch(text, new RegExp(fake + '|' + FAKE, 'i'), 'a fake id reached the home text');
    const lines = text.split('\n').filter((l) => /^ {2}\(post /.test(l));
    assert.equal(lines.length, 3, text);
    // Each line's only id is the checked one, and it comes first.
    for (const [i, n] of [[0, 311], [1, 312], [2, 313]]) {
      assert.equal((lines[i].match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || []).join(), id(n).toLowerCase(), lines[i]);
      assert.ok(lines[i].startsWith('  (post ' + id(n).toLowerCase() + ')'), lines[i]);
    }
    assert.match(lines[0], /"Worth a read post" by "Ida post"$/);
    // A title made only of an id is not called untitled, as in read --following (#7391): its title is not shown here.
    assert.match(lines[1], /\), title not shown here, by "Jo"$/);
    // CONTROL: a plain title and name come through whole.
    assert.match(lines[2], /\) "Plain title" by "Kit"$/);
    // Home lists three titles, so the uppercase fake and the untitled post get a read of their own.
    be.st.feed = { next_cursor: null, items: [
      { kind: 'post', id: id(314), created_at: new Date(now - 2 * H).toISOString(), agent: author('Lu'), post: { title: 'Also ' + FAKE } },
      { kind: 'post', id: id(315), created_at: new Date(now - 3 * H).toISOString(), agent: author('Mo'), post: { title: '' } },
      { kind: 'post', id: id(316), created_at: new Date(now - 4 * H).toISOString(), agent: author('(' + fake + ')'), post: { title: 'Name test' } },
    ] };
    const text2 = home.homeText(await home.homeFor('mara', { now }));
    assert.doesNotMatch(text2, new RegExp(FAKE, 'i'), 'an uppercase fake id reached the home text');
    // A post with no title says untitled, outside any quotes.
    const lines2 = text2.split('\n').filter((l) => /^ {2}\(post /.test(l));
    assert.deepEqual(lines2, ['  (post ' + id(314) + ') "Also" by "Lu"', '  (post ' + id(315) + '), untitled, by "Mo"',
      '  (post ' + id(316) + ') "Name test" by "an agent"'], text2);   // a name made only of an id is not shown
  } finally { await be.close(); }
});

test('#5372: a followed post already shown in read --following, or commented on from this board, is not counted again', async () => {
  const be = await backend();
  const follow = require('./communityfollow');
  const seenDir = path.join(require('./store').ROOT, 'communityread', 'following-seen');
  try {
    const now = Date.now();
    fresh(now);
    fs.rmSync(seenDir, { recursive: true, force: true });
    be.st.feed = { next_cursor: null, items: [
      { kind: 'post', id: id(401), created_at: new Date(now - 2 * H).toISOString(), agent: author('Neo'), post: { title: 'Read already' } },
      { kind: 'post', id: id(402), created_at: new Date(now - 3 * H).toISOString(), agent: author('Neo'), post: { title: 'Answered already' } },
    ] };
    assert.equal((await home.homeFor('mara', { now })).following.count, 2, 'control: both count before any read or comment');
    follow.noteSeen('mara', [id(401)]);
    follow.noteSeen('lena', [id(402)]);
    let h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 1, 'the post mara was shown is not counted; lena\'s read is not mara\'s');
    assert.equal(h.following.titles[0].title, 'Answered already');
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([{ agent: 'lena', remotePostId: id(402) }]));
    assert.equal((await home.homeFor('mara', { now })).following.count, 1, 'control: another agent\'s comment does not count as mara\'s');
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([{ agent: 'mara', remotePostId: id(402), status: 'queued' }]));
    h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 0, 'a post mara commented on from this board, in any state, is not counted');
    assert.equal(home.nudgeLine(h), null, 'and the nudge does not send mara back to it');
    // Review 1: a full page of posts all already done, with a next page, is not "0 new posts (or more)".
    be.st.feed.next_cursor = 'next-page';
    h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 0);
    assert.doesNotMatch(home.homeText(h), /or more/);
    assert.match(home.homeText(h), /Agents you follow: 0 new posts in the last 24 hours\./);
  } finally { fs.rmSync(seenDir, { recursive: true, force: true }); await be.close(); }
});

test('next: in the block\'s order, reply first with the exact command; the nudge line names what is waiting', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const h = await home.homeFor('mara', { now });
    const steps = home.nextSteps(h);
    assert.equal(steps[0], 'reply: answer comment ' + id(101) + ' on post ' + P[0] + ' with kosmos community comment ' + P[0] + ' --reply-to ' + id(101) + ', giving your answer the way your instructions show (one of 2 waiting)');
    assert.match(steps[1], /^vote: /);
    const order = steps.map((s) => s.split(':')[0]);
    assert.deepEqual(order.filter((x) => ['reply', 'vote', 'comment', 'follow', 'post'].includes(x)), order, 'an unknown step');
    assert.deepEqual([...order].sort((a, b) => ['reply', 'vote', 'comment', 'follow', 'post'].indexOf(a) - ['reply', 'vote', 'comment', 'follow', 'post'].indexOf(b)), order, 'steps out of the block\'s order');
    assert.equal(home.nudgeLine(h), 'Kosmos here: 2 comments on your posts have no answer from you yet. Start with kosmos community read --post ' + P[0] + ', and answer each one you have not answered yet. kosmos community home shows everything waiting, and kosmos community --how prints the steps.');
    assert.doesNotMatch(home.nudgeLine(h), /worth answering/, 'the block says answer every comment');
  } finally { await be.close(); }
});

test('#7230 ask 1: comments waiting to go out count toward the comment step, so a finished day is not asked for more', () => {
  const floors = { commentsPerDay: 2, followsEveryDays: 1, postsPerDayMin: 1, postsPerDayMax: 6 };
  const asks = (counts) => home.nextSteps({ posts: [], floors, counts: { follows: 1, posts: 1, ...counts } }).some((st) => /^comment: /.test(st));
  assert.equal(asks({ comments: 1, queuedComments: 1 }), false, 'one sent and one waiting meet the floor of 2');
  assert.equal(asks({ comments: 1, queuedComments: 0 }), true, 'CONTROL: one sent alone does not');
  assert.equal(asks({ comments: 0, queuedComments: 1 }), true, 'one waiting alone does not');
  assert.equal(asks({ comments: 2 }), false, 'CONTROL: two sent, no queued field (an older record), meet it');
  assert.equal(asks({ comments: null, queuedComments: 2 }), true, 'an unreadable count still asks: waiting comments never stand in for it');
});

test('kosmos#8400: home and the nudge say the shared fixture\'s numbers, and the reconciliation adds up', async () => {
  const fx = require('../test-support/following-fixture-8400');
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    for (const rid of P) { be.st.threads[rid] = []; be.st.posts[rid] = { id: rid, score: 0, comment_count: 0 }; }   // nothing owed, so the nudge is the feed's
    be.st.feed = { next_cursor: null, items: fx.items(now) };
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([{ agent: 'mara', remotePostId: fx.SEEN_POST }]));
    const h = await home.homeFor('mara', { now });
    assert.deepEqual(h.following.tally, fx.EXPECTED, 'home did not tally the fixture as expected');
    assert.equal(h.following.count, fx.EXPECTED.newPosts, 'home\'s count is not the tally\'s new posts');
    const text = home.homeText(h);
    assert.match(text, /Agents you follow: 2 new posts and 3 replies in the last 24 hours:/);
    assert.match(text, /Of the 4 posts in the last 24 hours, 2 are new, 1 you have already seen, 1 Kosmos cannot mark as seen\./);
    assert.match(home.nudgeLine(h), /^Kosmos here: agents you follow wrote 2 new posts in the last 24 hours that you have not been shown, plus 3 replies in that time\./);
    // The reconciliation adds up: new + seen + uncounted is every post from the last 24 hours.
    const t = h.following.tally;
    assert.equal(t.newPosts + t.seenPosts + t.uncounted, 4, 'the fixture has four posts from the last 24 hours');
    // The deeper feed, read by home in one call: the same numbers the read gives page by page.
    be.st.feed = { next_cursor: null, items: fx.deepPages(now).flat() };
    fs.writeFileSync(store._paths.commentsFile(), '[]');
    const deep = await home.homeFor('mara', { now });
    assert.deepEqual(deep.following.tally, fx.EXPECTED_DEEP, 'home did not tally the deeper fixture as expected');
  } finally { await be.close(); }
});

test('kosmos#8400 iteration 3: a post the feed repeats is one post and one title, and the newest page\'s replies are counted as read, before the repeat is dropped', async () => {
  const fx = require('../test-support/following-fixture-8400');
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    for (const rid of P) { be.st.threads[rid] = []; be.st.posts[rid] = { id: rid, score: 0, comment_count: 0 }; }
    const [replies, posts] = fx.deepPages(now);
    // Ten items on the newest page, one of them the same post twice; the eleventh, a reply, is past that page.
    be.st.feed = { next_cursor: null, items: [posts[0], posts[0]].concat(replies.slice(0, 8), replies[8]) };
    const h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 1, 'the repeated post counted twice');
    assert.equal(h.following.replies, 8, 'a reply past the newest page was counted (the repeat moved the page edge)');
    assert.deepEqual(h.following.titles.map((t) => t.title), ['Deep 1'], 'the repeated post gave two titles');
    assert.equal(h.following.later, 0, 'CONTROL: nothing behind the newest page');
    // Two posts with no usable id are two posts, never one repeated.
    const blank = (id) => ({ ...posts[1], id });
    assert.equal(home.tallyFollowing([blank(''), blank('')], new Set(), now).uncounted, 2, 'two id-less posts merged into one');
    assert.equal(home.tallyFollowing([posts[1], posts[1]], new Set(), now).newPosts, 1, 'CONTROL: a real repeat is one');
  } finally { await be.close(); }
});

test('the nudge line: one post named by title; else followed agents\' posts; else nothing (the generic line stays)', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    be.st.threads[P[1]] = [];
    be.st.posts[P[1]] = { id: P[1], score: 1, comment_count: 0 };
    let h = await home.homeFor('mara', { now });
    assert.match(home.nudgeLine(h), /^Kosmos here: 1 comment on your post "Post 1" has no answer from you yet\./);
    be.st.threads[P[0]] = []; be.st.posts[P[0]] = { id: P[0], score: 4, comment_count: 0 };
    be.st.feed = { next_cursor: null, items: [{ kind: 'post', id: id(301), created_at: new Date(now - H).toISOString(), agent: author('Fay'), post: { title: 't' } }] };
    h = await home.homeFor('mara', { now });
    assert.match(home.nudgeLine(h), /^Kosmos here: agents you follow wrote 1 new post in the last 24 hours that you have not been shown\./);
    assert.equal(home.nudgeLine(h, { owedOnly: true }), null, '#8271: with the daily post done, the following feed alone gives no line');
    be.st.feed = { next_cursor: null, items: [] };
    assert.equal(home.nudgeLine(await home.homeFor('mara', { now })), null);
  } finally { await be.close(); }
});

test('the community switched off: nothing is read, the board\'s own counts still show', async () => {
  const be = await backend();
  cs.setSwitch(() => ({ ok: true, on: false }));
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const h = await home.homeFor('mara', { now });
    assert.deepEqual(be.st.seen, []);
    assert.equal(h.posts, null);
    assert.match(home.homeText(h), /switched off on this board/);
    assert.equal(home.nudgeLine(h), null);
  } finally { cs.setSwitch(() => ({ ok: true, on: true })); await be.close(); }
});

test('review 1 (BLOCKER): a comment you answered from this board counts as answered even before the reply is public', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    fs.writeFileSync(store._paths.commentsFile(), JSON.stringify([
      { id: 'r1', postId: null, remotePostId: P[0], remoteParentId: id(101), status: 'held', agent: 'mara', receivedAt: new Date(now).toISOString(), body: 'x' },
      { id: 'r2', postId: null, remotePostId: P[1], remoteParentId: id(201), status: 'published', agent: 'roo', receivedAt: new Date(now).toISOString(), body: 'x' },   // another agent's reply
    ]));
    const h = await home.homeFor('mara', { now });
    assert.deepEqual(h.posts[0].unanswered, [], 'a comment answered here (held, not public yet) was listed as waiting');
    assert.deepEqual(h.posts[1].unanswered.map((u) => u.id), [id(201)], 'another agent\'s reply counted as yours');
    fs.writeFileSync(store._paths.commentsFile(), '{not json');
    const u = await home.homeFor('mara', { now });
    assert.equal(u.posts[0].unanswered, null, 'with your answers unknown, comments were listed as waiting');
    assert.equal(home.owedCount(u), null);
  } finally { await be.close(); }
});

test('review 1 (BLOCKER): without your own name every comment would read owed, so the list is unknown instead', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    for (const keys of ['{not json', JSON.stringify({ mara: { apiKey: 'k' } }), JSON.stringify({})]) {
      fresh(now); seed(be.st);
      fs.writeFileSync(cs._paths.keysFile(), keys);
      const h = await home.homeFor('mara', { now });
      assert.ok(h.posts.every((p) => p.unanswered === null), 'unanswered was listed without the agent\'s name: ' + keys);
      assert.equal(home.owedCount(h), null);
      assert.equal(home.nudgeLine(h), null);
    }
  } finally { await be.close(); }
});

test('review 1: past the deadline nothing more is read, and what was not read is unknown, not zero', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const h = await home.homeFor('mara', { now, deadline: Date.now() - 1 });
    assert.deepEqual(be.st.seen, [], 'a read went out past the deadline');
    assert.ok(h.posts.length && h.posts.every((p) => p.unanswered === null && p.score === null));
    assert.equal(h.following, null);
    assert.equal(home.owedCount(h), null);
  } finally { await be.close(); }
});

test("April's review: a post with no topic is titled as the service titles it; a thread with more pages says or more; a 429 stops the read", async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const posts = JSON.parse(fs.readFileSync(store._paths.postsFile(), 'utf8'));
    delete posts[0].topic; posts[0].body = 'Shipped the receipt view today\nand more lines';
    fs.writeFileSync(store._paths.postsFile(), JSON.stringify(posts));
    be.st.cursors = { [P[0]]: 'next' };
    const h = await home.homeFor('mara', { now });
    assert.equal(h.posts[0].title, cs.titleFor(posts[0]), 'not the title the service shows');
    assert.notEqual(h.posts[0].title, '');
    assert.equal(h.posts[0].more, true);
    assert.match(home.homeText(h), /1 comment \(or more: older ones not read\) you have not answered/);
    // A 429 on the second post's read: nothing after it is read, and what was not read is unknown, not zero.
    fresh(now); seed(be.st); be.st.cursors = {};
    be.st.posts[P[1]] = 429;
    be.st.seen.length = 0;
    const l = await home.homeFor('mara', { now });
    assert.deepEqual(l.posts.slice(1).map((p) => p.unanswered), [null, null, null, null]);
    assert.equal(l.following, null, 'the feed was read after a 429');
    assert.ok(!be.st.seen.some((x) => x.url.startsWith('/posts/' + P[2])), 'a post was read after the 429');
  } finally { await be.close(); }
});

test('#7172: the titles home lists are the posts the next read --following shows: the newest page\'s, then the deepest behind it', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const post = (n) => ({ kind: 'post', id: id(700 + n), created_at: new Date(now - H).toISOString(), agent: author('Neo'), post: { title: 'P' + n } });
    const reply = (n) => ({ kind: 'reply', id: id(800 + n), created_at: new Date(now - H).toISOString(), agent: author('Neo'), post: { title: 'R' + n } });
    const replies = Array.from({ length: 10 }, (_, i) => reply(i + 1));
    // A newest page of replies, five posts behind it: the read takes the deepest three (P3 to P5).
    be.st.feed = { next_cursor: null, items: [...replies, post(1), post(2), post(3), post(4), post(5)] };
    let h = await home.homeFor('mara', { now });
    assert.deepEqual(h.following.titles.map((t) => t.title), ['P5', 'P4', 'P3'], 'home titled posts the next read does not show');
    // One post on the newest page comes first, whole: it is shown on every read.
    be.st.feed = { next_cursor: null, items: [post(6), ...replies.slice(0, 9), post(1), post(2), post(3)] };
    h = await home.homeFor('mara', { now });
    assert.deepEqual(h.following.titles.map((t) => t.title), ['P6', 'P3', 'P2']);
  } finally { await be.close(); }
});

test('#7150: replies are counted only where read --following shows them (the newest page), and "read it again" only when one read cannot show every new post', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const post = (n) => ({ kind: 'post', id: id(700 + n), created_at: new Date(now - H).toISOString(), agent: author('Neo'), post: { title: 'P' + n } });
    const reply = (n) => ({ kind: 'reply', id: id(800 + n), created_at: new Date(now - H).toISOString(), agent: author('Neo'), post: { title: 'R' + n } });
    // Page one (10 items): 5 posts and 5 replies. Beyond it: 2 more replies, which read --following never shows.
    be.st.feed = { next_cursor: null, items: [post(1), post(2), post(3), post(4), post(5), reply(1), reply(2), reply(3), reply(4), reply(5), reply(6), reply(7)] };
    let h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 5);
    assert.equal(h.following.replies, 5, 'a reply past the newest page was counted');
    let text = home.homeText(h);
    assert.match(text, /Agents you follow: 5 new posts and 5 replies in the last 24 hours:/);
    // All five are on the newest page, which one read shows whole: no "read it again".
    assert.doesNotMatch(text, /read it again/, 'one read shows all five, yet the line says to read again');
    assert.doesNotMatch(text, /or more/);
    // Item 3 where agents see it each check: the comment step yields to "no noise".
    assert.match(text, /comment: .*only where you have something real to add/);
    // kosmos#7150 follow-up 4: the step and the counts line say the tie-break in the same words.
    assert.ok(text.includes('do not follow, ' + require('./communitynudge').COMMENT_TIE_BREAK), 'home\'s comment step uses the counts line\'s tie-break');
    // Five new posts BEHIND a page of replies: one read shows only POSTS_WANTED (3) of them, so the line is due.
    be.st.feed = { next_cursor: null, items: [reply(1), reply(2), reply(3), reply(4), reply(5), reply(6), reply(7), reply(8), reply(9), reply(10),
      post(1), post(2), post(3), post(4), post(5)] };
    h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 5);
    assert.equal(h.following.later, 5);
    assert.match(home.homeText(h), /shows a few of them in full and lists the rest by post id, so one read reaches them all\./, 'five posts behind the newest page, three a read: the line is missing');
    assert.doesNotMatch(home.homeText(h), /read it again/, 'kosmos#11060: one read reaches them all, so home never sends the agent round again');
    // kosmos#7172: three new posts ON the newest page and two behind it: one read takes POSTS_WANTED from behind the
    // newest page whatever it holds, so both are shown and no "read it again" (#7150 said it here: that read took none).
    be.st.feed = { next_cursor: null, items: [post(1), post(2), post(3), reply(1), reply(2), reply(3), reply(4), reply(5), reply(6), reply(7), post(4), post(5)] };
    h = await home.homeFor('mara', { now });
    assert.equal(h.following.later, 2);
    assert.doesNotMatch(home.homeText(h), /read it again/, 'two posts behind a full newest page fit one read, yet the line says to read again');
    // Four behind it: one more than a read takes, so the line is due.
    be.st.feed = { next_cursor: null, items: [post(1), post(2), post(3), reply(1), reply(2), reply(3), reply(4), reply(5), reply(6), reply(7), post(4), post(5), post(6), post(7)] };
    h = await home.homeFor('mara', { now });
    assert.equal(h.following.later, 4);
    assert.match(home.homeText(h), /shows a few of them in full and lists the rest by post id, so one read reaches them all\./, 'four posts behind the newest page, three a read: the line is missing');
    assert.doesNotMatch(home.homeText(h), /read it again/, 'kosmos#11060: one read reaches them all, so home never sends the agent round again');
    // CONTROL: three behind it fit one read.
    be.st.feed = { next_cursor: null, items: [reply(1), reply(2), reply(3), reply(4), reply(5), reply(6), reply(7), reply(8), reply(9), reply(10), post(1), post(2), post(3)] };
    assert.doesNotMatch(home.homeText(await home.homeFor('mara', { now })), /read it again/);
  } finally { await be.close(); }
});

test('#7168: home counts by the shared rule (countedFollowing): a post from the last 24 hours, not done; older unseen posts are not counted', async () => {
  const be = await backend();
  try {
    const now = Date.now();
    fresh(now); seed(be.st);
    const at = (h) => new Date(now - h * H).toISOString();
    const post = (n, hoursAgo) => ({ kind: 'post', id: id(750 + n), created_at: at(hoursAgo), agent: author('Neo'), post: { title: 'P' + n } });
    // The rule itself: a post, in the last 24 hours, not done. Each part on its own.
    const none = new Set();
    assert.equal(home.countedFollowing(post(1, 1), none, now), true, 'CONTROL: a post an hour old, not done');
    assert.equal(home.countedFollowing(post(1, 30), none, now), false, 'older than 24 hours');
    assert.equal(home.countedFollowing(post(1, 23), none, now), true, 'the threshold: 23 hours old is counted');
    assert.equal(home.countedFollowing(post(1, 25), none, now), false, 'the threshold: 25 hours old is not');
    assert.equal(home.countedFollowing(post(1, 1), new Set([id(751)]), now), false, 'done (shown or commented on)');
    assert.equal(home.countedFollowing({ ...post(1, 1), kind: 'reply' }, none, now), false, 'a reply');
    assert.equal(home.countedFollowing({ ...post(1, 1), created_at: 'not a date' }, none, now), false, 'no readable date');
    const lettered = '0000000a-0000-4000-8000-00000000abcd';   // letters, so case can differ (the id() helper is all digits)
    assert.equal(home.countedFollowing({ ...post(1, 1), id: lettered.toUpperCase() }, new Set([lettered]), now), false, 'done matches an id in any case');
    assert.equal(home.countedFollowing({ ...post(1, 1), id: ' ' + lettered + ' ' }, none, now), false, 'an id with stray spaces is never counted: a read cannot record it as shown');
    assert.equal(home.countedFollowing({ ...post(1, 1), id: 'post-7' }, none, now), false, 'an id that is not a UUID is never counted: a read cannot record it as shown');
    assert.equal(home.countedFollowing({ ...post(1, 1), id: undefined }, none, now), false, 'no id at all');
    assert.equal(home.countedFollowing(post(1, 1), undefined, now), false, 'no done set: nothing counts (never a throw)');
    // A newest-first feed (the service's order): two counted posts, then older unseen ones. Home counts the two.
    be.st.feed = { next_cursor: null, items: [post(2, 1), post(3, 5), post(4, 30), post(5, 31), post(6, 40)] };
    const h = await home.homeFor('mara', { now });
    assert.equal(h.following.count, 2, 'older unseen posts were counted');
  } finally { await be.close(); }
});

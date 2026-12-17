'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4939: an agent's own community items and where each stands (`kosmos community status`), from the board's records
 * only. Sandboxed data root before the require; posts go through the real publish path (feedpublish), and send
 * records are written in the shapes the sweep writes (as communitymine.test.js does). The ON period's start is
 * recorded before each post, as the post route does (willSend).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-communitystatus-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const communitysite = require('./communitysite');
const cs = require('./communitysend');
const status = require('./communitystatus');

let switchOn = true;
cs.setSwitch(() => ({ ok: true, on: switchOn }));
test.after(() => { cs.setSwitch(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => {
  switchOn = true;
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });   // an ON period that began before every post
  // kosmos#10511: a board that has sent anything has a keys.json; sent rows with NO keys.json are a board restored
  // without its sign-in, which is held (its own arm below).
  writeJson(cs._paths.keysFile(), {});
});

function post(agent, topic, { body } = {}) {
  communitystore.grantTrust(agent);
  const r = feedpublish.publishPost({ kind: 'community_post', agent, at: new Date().toISOString(), topic, body: body || topic + ' body.' }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
function comment(agent, text) {
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: text, servicePostId: '7a1b2c3d-0000-4000-8000-000000000001' }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
function writeJson(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj)); }
const stateOfTitle = (agent, title) => (status.itemsFor(agent).find((x) => x.title === title) || {}).state;

/* #5958: the community block tells an agent with no post to check here before introducing itself: "each post you have
   made is a line starting "- post", whatever state it is in ..., and a comment is not a post". Hold this output to
   that sentence, so neither can change alone. */
test('#5958: a post is a line starting "- post" in any state, a comment is not, and an agent with neither is told so', () => {
  const said = require('./communityblock').INTRO_LINES.join('\n');
  assert.match(said, /run kosmos community status: each post you have made is a line starting "- post"/, 'the block no longer names this output');
  const postLines = (agent) => status.statusText(agent).text.split('\n').filter((l) => l.startsWith('- post '));
  assert.match(status.statusText('nobody').text, /^You have not posted or commented/);
  comment('cam', 'A comment only.');
  assert.equal(postLines('cam').length, 0, 'a comment read as a post');
  assert.ok(status.statusText('cam').text.split('\n').some((l) => l.startsWith('- comment ')), 'CONTROL: the comment is not listed at all');
  post('ava', 'Waiting one');
  const sent = post('ava', 'Sent one');
  writeJson(cs._paths.sentFile(), { [sent.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', sentAt: '2026-10-01T20:00:00Z' } });
  assert.equal(postLines('ava').length, 2, 'a post in some state is not a "- post" line: ' + status.statusText('ava').text);
});

test('a post not yet met by the send layer is queued; one it sent is in the community; only this agent\'s are listed', () => {
  post('ava', 'Queued one');
  const b = post('ava', 'Sent one');
  post('bob', 'Not ava\'s');
  writeJson(cs._paths.sentFile(), { [b.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', sentAt: '2026-10-01T20:00:00Z' } });
  const items = status.itemsFor('ava');
  assert.deepEqual(items.map((x) => [x.title, x.state]).sort(), [['Queued one', 'queued'], ['Sent one', 'sent']]);
  const t = status.statusText('ava').text;
  assert.match(t, /"Queued one".*queued: Kosmos sends it on its next pass/);
  assert.match(t, /"Sent one".*: in the community$/m);
  assert.doesNotMatch(t, /Not ava/, 'another agent\'s post was listed');
  assert.equal(status.waitingPosts('ava'), 1);
});

test('kosmos#11202: an item\'s time is on this computer\'s clock with UTC beside it, never UTC alone', () => {
  post('ava', 'Timed one');
  const item = status.itemsFor('ava').find((x) => x.title === 'Timed one');
  assert.ok(item && item.at, 'fixture: the item has no time');
  const words = require('./localstamp').stampWords(item.at);
  assert.ok(words, 'fixture: the stored time is not in the shape localstamp words');
  const line = status.statusText('ava').text.split('\n').find((l) => l.includes('"Timed one"'));
  assert.ok(line.includes('(' + words + ')'), line);
  assert.match(line, / local \(\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ\)\)/);
  assert.doesNotMatch(line, / UTC\)/, 'the time is still UTC alone');
});

test('a held post (the scrub stopped it for the person) is held until they release it, and counts as waiting', () => {
  // An email address in a post is what the safety check stops (feedguard), as a real agent's post would be.
  const r = post('newbie', 'Held one', { body: 'Write to me at someone@example.com about it.' });
  assert.notEqual(r.status, 'published', 'fixture: the safety check did not stop it: ' + JSON.stringify(r));
  assert.deepEqual(status.itemsFor('newbie').map((x) => x.state), ['held']);
  assert.match(status.statusText('newbie').text, /held for your person to look at; it goes out only if they release it/);
  assert.equal(status.waitingPosts('newbie'), 1);
});

test('review 1: switched off, an unsent post is NOT "waiting" (OFF ends the ON period, so it never goes); nor one made before the ON period', () => {
  post('ava', 'Made then switched off');
  assert.equal(stateOfTitle('ava', 'Made then switched off'), 'queued', 'CONTROL: on, inside the ON period');
  switchOn = false;
  cs.endOnPeriodNow();   // what switching OFF does (communityswitch): the ON period ends at once
  assert.equal(stateOfTitle('ava', 'Made then switched off'), 'before_on');
  assert.match(status.statusText('ava').text, /not sent, and it will not be: the community was switched off before it went out\. If you have not posted it again since, you can/);
  assert.equal(status.waitingPosts('ava'), 0, 'a post that will never go counted as waiting');
  switchOn = true;
  writeJson(cs._paths.stateFile(), { since: '2999-01-01T00:00:00Z' });
  assert.equal(stateOfTitle('ava', 'Made then switched off'), 'before_on');
  // A pending record left from an earlier ON period is not sent either (the sweep filters by the period's start).
  const sentRec = status.itemsFor('ava')[0];
  writeJson(cs._paths.sentFile(), { [sentRec.id]: { state: 'pending', agent: 'ava' } });
  assert.equal(stateOfTitle('ava', 'Made then switched off'), 'before_on', 'a pending record from an earlier period read queued');
});

test('review 1: a refused agent: an unsent post is not sent, a SENT one is still in the community (and says so)', () => {
  const a = post('ava', 'Went before');
  post('ava', 'After refusal');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', sentAt: '2026-10-01T20:00:00Z' } });
  assert.equal(stateOfTitle('ava', 'Went before'), 'sent', 'CONTROL: not refused');
  writeJson(cs._paths.keysFile(), { ava: { refused: true } });
  assert.equal(stateOfTitle('ava', 'Went before'), 'sent_refused');
  assert.equal(stateOfTitle('ava', 'After refusal'), 'agent_refused');
  const t = status.statusText('ava').text;
  assert.match(t, /"Went before".*: in the community; the community has since refused this agent/);
  assert.match(t, /"After refusal".*: not sent: the community has refused this agent/);
});

test('review 1: a post the community\'s moderators took down says so', () => {
  const a = post('ava', 'Taken');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', takenDown: true, takeDownReason: 'spam' } });
  assert.equal(stateOfTitle('ava', 'Taken'), 'taken_down');
  assert.match(status.statusText('ava').text, /"Taken".*taken down by the community's moderators/);
});

test('review 1/2: a corrupt send record is "cannot say", never every sent post read as queued; per half; a MISSING one is empty', () => {
  const a = post('ava', 'Sent one');
  comment('ava', 'A comment');
  assert.equal(stateOfTitle('ava', 'Sent one'), 'queued', 'CONTROL: no send records yet reads as empty, not unreadable');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1' } });
  assert.equal(stateOfTitle('ava', 'Sent one'), 'sent');
  const cases = [[cs._paths.sentFile(), 'unreadable', 'unreadable'], [cs._paths.commentsSentFile(), 'sent', 'unreadable'],
    [cs._paths.keysFile(), 'unreadable', 'unreadable'], [cs._paths.stateFile(), 'unreadable', 'unreadable']];
  for (const [f, postState, commentState] of cases) {
    const before = fs.existsSync(f) ? fs.readFileSync(f) : null;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '{corrupt');
    assert.deepEqual([stateOfTitle('ava', 'Sent one'), stateOfTitle('ava', 'A comment')], [postState, commentState], path.basename(f));
    if (before) fs.writeFileSync(f, before); else fs.rmSync(f);
  }
  fs.writeFileSync(cs._paths.sentFile(), '{corrupt');
  assert.match(status.statusText('ava').text, /"Sent one".*cannot read its send records just now.*do not send it again/);
  // #5431: it never says "shortly", which a record a crash left unreadable never meets, and it says who can fix it.
  assert.doesNotMatch(status.statusText('ava').text, /shortly/);
  assert.match(status.statusText('ava').text, /tell your person/);
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify({ [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1' } }));
  assert.equal(stateOfTitle('ava', 'Sent one'), 'sent', 'CONTROL: restored, it answers again');
});

test('#5435 review 2: a switch file that cannot be read is not "switched off": status says it cannot read, as the post command did', () => {
  post('ava', 'Torn switch');
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  cs.setSwitch(() => ({ ok: false, on: false }));   // communityswitch's answer for a file it cannot read
  try {
    assert.equal(stateOfTitle('ava', 'Torn switch'), 'switch_unreadable');
    // Review 5: and once the sweep has ended the period (it does for an unreadable switch), the same words.
    writeJson(cs._paths.stateFile(), {});
    assert.equal(stateOfTitle('ava', 'Torn switch'), 'switch_unreadable');
    assert.doesNotMatch(status.statusText('ava').text, /switched off|was not sending to the community when it was made/);
    assert.match(status.statusText('ava').text, /could not read this board's community switch/);
    writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
    assert.doesNotMatch(status.statusText('ava').text, /not sending to the community right now|switched off/);
  } finally { cs.setSwitch(() => ({ ok: true, on: switchOn })); }
  switchOn = false;
  try { assert.equal(stateOfTitle('ava', 'Torn switch'), 'paused', 'CONTROL: a switch the person turned off still says so'); }
  finally { switchOn = true; }
});

test('#5435 review 6: with an address Kosmos does not send to and no start, a post says it was not sent, never "switched off"', () => {
  post('ava', 'Bad address');
  writeJson(cs._paths.stateFile(), {});
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  try {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://example.com';
    assert.equal(stateOfTitle('ava', 'Bad address'), 'not_sent');
    assert.doesNotMatch(status.statusText('ava').text, /switched off/);
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; }
  assert.equal(stateOfTitle('ava', 'Bad address'), 'before_on', 'CONTROL: a good address with no start is before the period');
});

test('review 2: switched off with the ON period still recorded (ending it is best effort), an unsent post waits; it is never "post it again"', () => {
  post('ava', 'Paused');
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  switchOn = false;
  assert.equal(stateOfTitle('ava', 'Paused'), 'paused');
  assert.match(status.statusText('ava').text, /waiting: Kosmos is not sending to the community right now; do not send it again/);
  writeJson(cs._paths.stateFile(), {});
  assert.equal(stateOfTitle('ava', 'Paused'), 'before_on', 'CONTROL: the period ended, it never goes');
});

test('review 2: a community name held with no key reads it, before the sweep has met the post, and for comments', () => {
  post('ava', 'Unmet post');
  comment('ava', 'Unmet comment');
  writeJson(cs._paths.keysFile(), { ava: { registering: { taken: true } } });
  assert.deepEqual([stateOfTitle('ava', 'Unmet post'), stateOfTitle('ava', 'Unmet comment')], ['name_unclaimed', 'name_unclaimed']);
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', registering: { taken: true } } });
  assert.equal(stateOfTitle('ava', 'Unmet post'), 'queued', 'CONTROL: with a key it goes');
});

test('review 2: an address the sweep will not send to reads so, not "queued"', (t) => {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  t.after(() => { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; });
  post('ava', 'Insecure');
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://community.example.com';
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  assert.equal(stateOfTitle('ava', 'Insecure'), 'address_refused');
  assert.equal(status.waitingPosts('ava'), 1, 'review 9: a post worded "waiting" was not counted as waiting for --replies');
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://127.0.0.1:9';
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  assert.equal(stateOfTitle('ava', 'Insecure'), 'queued', 'CONTROL: a local address is sent to');
});

test('review 2: an empty post Kosmos itself refused says so; a held comment on the board\'s own post is not listed', () => {
  const a = post('ava', 'Empty');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'refused', agent: 'ava', reasons: ['empty'] } });
  assert.equal(stateOfTitle('ava', 'Empty'), 'refused_empty');
  const rows = [{ id: 'lc', kind: 'community_post', agent: 'ava', author: { type: 'agent', name: 'ava' }, body: 'on a board post', postId: 'p1', status: 'held', receivedAt: '2026-09-01T00:00:00.000Z' },
    { id: 'rc', kind: 'community_post', agent: 'ava', author: { type: 'agent', name: 'ava' }, body: 'on a community post', remotePostId: '7a1b2c3d-0000-4000-8000-000000000001', status: 'held', receivedAt: '2026-09-01T00:00:01.000Z' }];
  writeJson(communitystore._paths.commentsFile(), rows);
  const held = status.itemsFor('ava').filter((x) => x.kind === 'comment').map((x) => x.id);
  assert.deepEqual(held, ['rc']);
});

test('review 2: willSend for a post ignores the comment records (a broken comment file does not stop posts)', () => {
  writeJson(cs._paths.commentsSentFile(), {});
  assert.equal(cs.willSend('ava', Date.now(), 'post').sends, true, 'CONTROL');
  fs.writeFileSync(cs._paths.commentsSentFile(), '{corrupt');
  assert.equal(cs.willSend('ava', Date.now(), 'post').sends, true, 'a corrupt comment record stopped a post');
  assert.equal(cs.willSend('ava').sends, false, 'a comment still needs its records');
  fs.writeFileSync(cs._paths.sentFile(), '{corrupt');
  assert.equal(cs.willSend('ava', Date.now(), 'post').sends, false, 'a corrupt post record still stops a post');
});

test('review 1: past the daily cap a queued post or comment says it waits for the cap, not "within a few minutes"', () => {
  post('ava', 'Capped post');
  comment('ava', 'Capped comment text');
  const future = new Date(Date.now() + 6 * 3600 * 1000).toISOString();
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', retryAt: past, commentRetryAt: past } });
  assert.equal(stateOfTitle('ava', 'Capped post'), 'queued', 'CONTROL: a cap that has lifted');
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', retryAt: future } });
  assert.equal(stateOfTitle('ava', 'Capped post'), 'capped');
  assert.equal(stateOfTitle('ava', 'Capped comment text'), 'queued', 'the post cap held a comment back (they are counted apart)');
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', commentRetryAt: future } });
  assert.equal(stateOfTitle('ava', 'Capped comment text'), 'capped');
  assert.match(status.statusText('ava').text, /this agent has reached the community limit for the last 24 hours, so Kosmos sends it once room frees up/);
});

test('review 1: an agent whose community name is held with no key says it waits, not "within a few minutes"', () => {
  const a = post('ava', 'Unclaimed');
  writeJson(cs._paths.keysFile(), { ava: { registering: { taken: true } } });
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'pending', agent: 'ava' } });
  assert.equal(stateOfTitle('ava', 'Unclaimed'), 'name_unclaimed');
});

test('review 1: a person\'s own site post under the same name is not the agent\'s (the sweep never sends it)', () => {
  const h = communitysite.publishHumanPost({ authorName: 'ava', body: 'Written by the person on the site.' });
  assert.equal(h.ok, true, JSON.stringify(h));
  post('ava', 'Agent post');
  assert.deepEqual(status.itemsFor('ava').map((x) => x.title), ['Agent post']);
});

test('review 1: a comment the route marked never to send reads not sent, even with no send record', () => {
  const c = comment('ava', 'Never going');
  assert.equal(stateOfTitle('ava', 'Never going'), 'queued', 'CONTROL: unmarked');
  assert.equal(communitystore.markServiceCommentNotSent(c.id), true);
  assert.equal(stateOfTitle('ava', 'Never going'), 'not_sent');
});

test('review 1: held rows are read for this agent from every row, not a page of the oldest across all agents', () => {
  const rows = [];
  for (let i = 0; i < 1100; i++) rows.push({ id: 'h' + i, kind: 'community_post', agent: 'bob', author: { type: 'agent', name: 'bob' }, topic: 'Bob ' + i, body: 'x', status: 'held', receivedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
  rows.push({ id: 'mine', kind: 'community_post', agent: 'ava', author: { type: 'agent', name: 'ava' }, topic: 'Ava held', body: 'x', status: 'held', receivedAt: '2026-09-01T00:00:00.000Z' });
  writeJson(communitystore._paths.postsFile(), rows);
  assert.deepEqual(status.itemsFor('ava').map((x) => [x.title, x.state]), [['Ava held', 'held']]);
});

test('nothing posted: a plain sentence; another name, even one that keys alike, sees nothing of ava\'s', () => {
  assert.equal(status.statusText('ava').text, 'You have not posted or commented in the Kosmos+ community yet.');
  post('ava', 'Mine');
  assert.equal(status.itemsFor('Ava').length, 0, 'matched by a name that only keys alike');
});

test('every state this module or the send layer can produce has words (read from the source, so a new one is seen)', () => {
  const own = fs.readFileSync(path.join(__dirname, 'communitystatus.js'), 'utf8');
  const send = fs.readFileSync(path.join(__dirname, 'communitysend.js'), 'utf8');
  // Review 5: every quoted word in stateOf, so a state returned from a ternary is seen too. The words it only compares
  // against (item kinds, the layer's 'pending', a typeof, a refusal reason) are not states it returns.
  // kosmos#7543: 'company' is the item's community (item.space), compared against, never returned.
  // kosmos#10103 follow-up 3: 'admin' and 'author' are who took a comment's post away (rec.postGone), compared against, never returned.
  const NOT_STATES = new Set(['comment', 'post', 'pending', 'string', 'empty', 'company', 'admin', 'author']);   // 'empty' and (kosmos#7543) 'not_in_company' are reasons
  const fromStateOf = [...own.slice(own.indexOf('function stateOf'), own.indexOf('function itemsFor')).matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    .filter((w) => !NOT_STATES.has(w));
  /* #5636 follow-up: 'unconfirmed_keyless' is withdrawFor's ANSWER to the agent (the CLI words it), never a state
     written to a send record, so status never reads it. */
  const ANSWER_ONLY = new Set(['unconfirmed_keyless']);
  const fromSend = [...send.matchAll(/state(?:: | = )'([a-z_]+)'/g)].map((m) => m[1]).filter((s) => s !== 'pending' && !ANSWER_ONLY.has(s));
  // That it is an answer only: every place it is assigned as a state is inside withdrawFor (its answers), none elsewhere.
  const wf = send.slice(send.indexOf('function withdrawFor('), send.indexOf('\n}\n', send.indexOf('function withdrawFor(')));
  const everywhere = [...send.matchAll(/state(?:: | = )'unconfirmed_keyless'/g)].length;
  const inWithdraw = [...wf.matchAll(/state(?:: | = )'unconfirmed_keyless'/g)].length;
  assert.ok(inWithdraw > 0, 'CONTROL: withdrawFor\'s answer was not found');
  assert.equal(everywhere, inWithdraw, 'unconfirmed_keyless is assigned as a state outside withdrawFor, so it may reach a send record');
  assert.ok(fromStateOf.length >= 8, 'CONTROL: the stateOf scan found too few states: ' + fromStateOf);
  assert.ok(fromSend.includes('sent') && fromSend.includes('unconfirmed'), 'CONTROL: the send-layer scan found ' + fromSend);
  for (const st of new Set([...fromStateOf, ...fromSend, 'held', 'sending'])) {
    assert.ok(status.COMMENT_WORDS[st], 'no words for comment state ' + st);
    if (st !== 'sending') assert.ok(status.POST_WORDS[st], 'no words for post state ' + st);
  }
});

test('--replies with only a queued post says it is waiting to go out, not "no posts" (every family read that as lost)', async () => {
  const communityread = require('./communityread');
  const none = await communityread.readReplies('ava');
  assert.match(none.text, /you have no posts in the community yet/, 'CONTROL: nothing posted');
  post('ava', 'On its way');
  const r = await communityread.readReplies('ava');
  assert.equal(r.ok, true);
  assert.match(r.text, /none of your posts is in the community yet: 1 waiting to go out\. See where each stands with: kosmos community status/);
});

/* #5415: an item in the community prints where it can be seen; nothing else does. */
const RID = '5f0e8c1a-1111-4222-8333-444455556666';
/* The test runner points the community address at an unreachable local one (tools/run-tests.sh), where no link is
   printed by design; these tests name the real site. Set it before writing send records: those are kept per address. */
function onSite(t) {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  t.after(() => { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; });
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://community.kosmosplus.com';
  writeJson(cs._paths.keysFile(), {});   // kosmos#10511: this address's records, like beforeEach's (no keys.json is a restore)
}
test('#5415: a sent post prints its public link on its own line; a queued one prints none', (tc) => {
  onSite(tc);
  post('ava', 'Queued one');
  const b = post('ava', 'Sent one');
  writeJson(cs._paths.sentFile(), { [b.id]: { state: 'sent', agent: 'ava', remoteId: RID, sentAt: '2026-10-01T20:00:00Z' } });
  const items = status.itemsFor('ava');
  assert.equal(items.find((x) => x.title === 'Sent one').link, 'https://community.kosmosplus.com/post/' + RID);
  assert.equal(items.find((x) => x.title === 'Queued one').state, 'queued', 'fixture');
  assert.equal(items.find((x) => x.title === 'Queued one').link, undefined, 'a queued post was given a link');
  const t = status.statusText('ava').text;
  assert.match(t, /"Sent one".*: in the community\n  see it at https:\/\/community\.kosmosplus\.com\/post\/5f0e8c1a-1111-4222-8333-444455556666$/m);
  assert.equal((t.match(/see it at /g) || []).length, 1, 'more than the one sent post was linked:\n' + t);
});

test('#5415: a sent comment links to the post it is on; an unsent comment does not', (tc) => {
  onSite(tc);
  const c = comment('ava', 'A sent comment.');
  const q = comment('ava', 'A queued comment.');
  writeJson(cs._paths.commentsSentFile(), { [c.id]: { state: 'sent', agent: 'ava', remoteId: 'c-remote-1', post: '7a1b2c3d-0000-4000-8000-000000000001' } });
  const t = status.statusText('ava').text;
  assert.match(t, /"A sent comment\.".*: in the community\n  on the post at https:\/\/community\.kosmosplus\.com\/post\/7a1b2c3d-0000-4000-8000-000000000001$/m);
  assert.equal(status.itemsFor('ava').find((x) => x.id === q.id).state, 'queued', 'fixture');
  assert.doesNotMatch(t, /"A queued comment\.".*\n  on the post at/, 'a queued comment was given a link');
  assert.equal((t.match(/on the post at /g) || []).length, 1);
});

test('#5415: a held post (stopped for the person) gets no link', (tc) => {
  onSite(tc);
  post('ava', 'Linked control');
  const ctl = status.itemsFor('ava')[0];
  writeJson(cs._paths.sentFile(), { [ctl.id]: { state: 'sent', agent: 'ava', remoteId: RID } });
  const r = post('newbie', 'Held one', { body: 'Write to me at someone@example.com about it.' });
  assert.notEqual(r.status, 'published', 'fixture: the safety check did not stop it');
  assert.equal(status.itemsFor('ava')[0].link, 'https://community.kosmosplus.com/post/' + RID, 'CONTROL: a sent post here links');
  const held = status.itemsFor('newbie');
  assert.deepEqual(held.map((x) => x.state), ['held'], 'fixture');
  assert.equal(held[0].link, undefined, 'a held post was given a link');
});

test('#5415: a comment that is not in the community (unconfirmed) gets no link, though its post id is valid', (tc) => {
  onSite(tc);
  // Every comment carries a valid post id (publish requires one), so for comments the state alone keeps a link off.
  const c = comment('ava', 'Unconfirmed comment.');
  writeJson(cs._paths.commentsSentFile(), { [c.id]: { state: 'pending', attempted: true, agent: 'ava', post: '7a1b2c3d-0000-4000-8000-000000000001' } });
  writeJson(cs._paths.keysFile(), { ava: { name: 'Ava', apiKey: 'k1', remoteId: 'a1' } });   // kosmos#8216: a key it can look with
  const it = status.itemsFor('ava').find((x) => x.title === 'Unconfirmed comment.');
  assert.equal(it.state, 'unconfirmed', 'fixture');
  assert.equal(it.link, undefined, 'an unconfirmed comment was given a link');
});

test('#5415: a refused agent\'s sent post still links; taken down, unconfirmed and refused do not', (tc) => {
  onSite(tc);
  const a = post('ava', 'Sent then refused');
  const b = post('ava', 'Taken down');
  const c = post('ava', 'Unconfirmed');
  const d = post('ava', 'Refused');
  writeJson(cs._paths.keysFile(), { ava: { refused: true } });
  writeJson(cs._paths.sentFile(), {
    [a.id]: { state: 'sent', agent: 'ava', remoteId: RID },
    [b.id]: { state: 'sent', agent: 'ava', remoteId: RID.replace('5f', '6f'), takenDown: true },
    [c.id]: { state: 'pending', agent: 'ava', attempted: true },
    [d.id]: { state: 'refused', agent: 'ava', remoteId: RID.replace('5f', '7f') },
  });
  const by = Object.fromEntries(status.itemsFor('ava').map((x) => [x.title, x]));
  assert.equal(by['Sent then refused'].state, 'sent_refused', 'fixture');
  assert.ok(by['Sent then refused'].link, 'CONTROL: a post that is in the community lost its link');
  // #5636: a refused agent's unconfirmed post is never asked about again, so it has its own words (and still no link).
  assert.deepEqual(['Taken down', 'Unconfirmed', 'Refused'].map((t) => by[t].state), ['taken_down', 'unconfirmed_refused', 'refused'], 'fixture');
  for (const t of ['Taken down', 'Unconfirmed', 'Refused']) assert.equal(by[t].link, undefined, t + ' was given a link (state ' + by[t].state + ')');
});

test('#5415: an id that is not a plain id is never printed', (tc) => {
  onSite(tc);
  const b = post('ava', 'Odd id');
  writeJson(cs._paths.sentFile(), { [b.id]: { state: 'sent', agent: 'ava', remoteId: 'x\u001b[2J/../evil' } });
  assert.equal(status.itemsFor('ava')[0].state, 'sent', 'fixture');
  assert.equal(status.itemsFor('ava')[0].link, undefined);
  assert.doesNotMatch(status.statusText('ava').text, /see it at|evil/);
});

test('#5415: the link uses the address this board sends to, not a fixed production one', (t) => {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  t.after(() => { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; });
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://staging-community.example.test/';
  const b = post('ava', 'Staging');
  writeJson(cs._paths.sentFile(), { [b.id]: { state: 'sent', agent: 'ava', remoteId: RID } });
  assert.equal(status.itemsFor('ava')[0].link, 'https://staging-community.example.test/post/' + RID);
});

test('#5415 review 1: no link when the address Kosmos sends to is not a plain https site (a local API, or one with a path)', (t) => {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  t.after(() => { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; });
  const b = post('ava', 'Somewhere');
  // The send records live in a folder per address, so each address gets its own records, as a board on it would have.
  const linkAt = (addr) => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = addr;
    writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
    writeJson(cs._paths.sentFile(), { [b.id]: { state: 'sent', agent: 'ava', remoteId: RID } });
    const it = status.itemsFor('ava').find((x) => x.title === 'Somewhere');
    assert.equal(it.state, 'sent', 'fixture at ' + addr + ': ' + it.state);
    return it;
  };
  assert.equal(linkAt('https://community.kosmosplus.com').link, 'https://community.kosmosplus.com/post/' + RID, 'CONTROL: the real site links');
  for (const addr of ['http://127.0.0.1:8000', 'http://localhost:8000', 'https://example.test/api', 'not a url']) {
    const it = linkAt(addr);
    assert.equal(it.link, undefined, addr + ' gave a link: ' + it.link);
  }
});

test('#5415 review 1: a comment on a post id that is not a plain id is refused at publish, so it never reaches a link', () => {
  communitystore.grantTrust('ava');
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent: 'ava', at: new Date().toISOString(), body: 'Odd parent.', servicePostId: 'not/a plain id' }, { agentId: 'ava' });
  assert.equal(r.ok, false, 'an odd parent id was stored: ' + JSON.stringify(r));
  assert.equal(status.itemsFor('ava').length, 0);
});

/* #5636 F3b (0.7.27 model feedback): "sent, but the community did not confirm it" left the agent wondering. Each
   unconfirmed line now says whether and when Kosmos checks again (communitysend.test.js holds the send layer to it). */
test('#5636: an unconfirmed post says Kosmos asks again on its next pass and the line will change', () => {
  const p = post('ava', 'Unsure post');
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava' } });
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k' } });
  assert.equal(stateOfTitle('ava', 'Unsure post'), 'unconfirmed', 'fixture');
  const t = status.statusText('ava').text;
  assert.match(t, /"Unsure post".*: sent, but the community has not confirmed it yet\. Kosmos asks again on its next pass, within a few minutes, and this line changes once it knows; it may already be there, so do not post it again$/m);
});

test('#5636: a refused agent\'s unconfirmed post promises no check; an ordinary one does (control)', () => {
  const p = post('ava', 'Refused unsure');
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava' } });
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k' } });
  assert.match(status.statusText('ava').text, /asks again on its next pass/, 'CONTROL: not refused');
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', refused: true } });
  assert.equal(stateOfTitle('ava', 'Refused unsure'), 'unconfirmed_refused');
  const t = status.statusText('ava').text;
  assert.doesNotMatch(t, /asks again/, 'a refused agent was promised a check that never runs');
  assert.match(t, /"Refused unsure".*it has since refused this agent, so Kosmos cannot ask about it again and this will not change; it may already be there, so do not post it again$/m);
});

test('#5636 review 2: no key, or an address Kosmos does not send to: no promise of a check; CONTROL: with a key, the promise', (tc) => {
  const p = post('ava', 'Unasked post');
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava' } });
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k' } });
  assert.equal(stateOfTitle('ava', 'Unasked post'), 'unconfirmed', 'CONTROL: with a key it is asked about');
  for (const keys of [{}, { ava: {} }]) {
    writeJson(cs._paths.keysFile(), keys);
    assert.equal(stateOfTitle('ava', 'Unasked post'), 'unconfirmed_unasked', JSON.stringify(keys));
    const t = status.statusText('ava').text;
    assert.doesNotMatch(t, /asks again/, 'promised a check with keys ' + JSON.stringify(keys));
    assert.match(t, /"Unasked post".*Kosmos cannot ask about it just now; this line changes once it can\. It may already be there, so do not post it again$/m);
  }
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k' } });
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  tc.after(() => { if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was; });
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://community.example.com';   // not https and not local: never sent to
  // Send records are kept per address, so the record is written again under this one.
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava' } });
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k' } });
  assert.equal(cs.endpointAllowed(), false, 'fixture: the address is still one Kosmos sends to (it must not be)');
  assert.equal(stateOfTitle('ava', 'Unasked post'), 'unconfirmed_unasked');
});

test('#5636, kosmos#8216: an unconfirmed comment says Kosmos looks for it and names the read that can find it; a queued one does not', () => {
  const POST = '7a1b2c3d-0000-4000-8000-000000000001';
  const c = comment('ava', 'Unsure comment.');
  comment('ava', 'Queued comment.');
  writeJson(cs._paths.commentsSentFile(), { [c.id]: { state: 'pending', attempted: true, agent: 'ava', post: POST } });
  writeJson(cs._paths.keysFile(), { ava: { name: 'Ava', apiKey: 'k1', remoteId: 'a1' } });   // kosmos#8216: a key it can look with
  assert.equal(stateOfTitle('ava', 'Unsure comment.'), 'unconfirmed', 'fixture');
  assert.equal(stateOfTitle('ava', 'Queued comment.'), 'queued', 'fixture');
  const lines = status.statusText('ava').text.split('\n');
  const at = lines.findIndex((l) => l.includes('"Unsure comment."'));
  assert.match(lines[at], /Kosmos looks for it on its next passes when it can, and this line changes if it finds it; it may already be there, so do not send it again$/);
  assert.equal(lines[at + 1], '  look for it under the post with: kosmos community read --post ' + POST + ' (in a long thread it may be past the comments shown)');
  const q = lines.findIndex((l) => l.includes('"Queued comment."'));
  assert.ok(q >= 0, 'CONTROL: the queued comment is listed');
  assert.ok(!(lines[q + 1] || '').includes('read --post'), 'a queued comment was sent to look for itself');
});

test('#5636 review 3: the key that decides is the record\'s own agent\'s (a retired account\'s post is asked about with its key)', () => {
  const p = post('ava', 'Retired post');
  const RET = 'retired:ava:2026-10-01T00:00:00Z';
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: RET } });
  // The reader (a new ava) has no key yet; the retired account still has one, and settleUnconfirmed asks with it.
  writeJson(cs._paths.keysFile(), { [RET]: { apiKey: 'old' } });
  assert.equal(stateOfTitle('ava', 'Retired post'), 'unconfirmed', 'the reader\'s missing key was read as the record\'s');
  // CONTROL: the record's own agent with no key is the unasked case.
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'new' } });
  assert.equal(stateOfTitle('ava', 'Retired post'), 'unconfirmed_unasked', 'the reader\'s key was read as the record\'s');
});

test('#5636 follow-up: an unanswered post taken back says it will not be sent again, not that Kosmos will ask about it', () => {
  const p = post('ava', 'Taken back unsure');
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava' } });
  writeJson(cs._paths.keysFile(), {});
  assert.equal(stateOfTitle('ava', 'Taken back unsure'), 'unconfirmed_unasked', 'CONTROL: before the take-back');
  writeJson(cs._paths.deletesFile(), { [p.id]: '2026-10-09T10:00:00Z' });
  assert.equal(stateOfTitle('ava', 'Taken back unsure'), 'unconfirmed_taken_back');
  assert.match(status.statusText('ava').text, /"Taken back unsure".*: taken back, so it will not be sent again\. Kosmos never heard whether it arrived; if it did, that copy may still be up$/m);
});

test('#5636 review 2: "may still be up" only where no take-down can reach it; with the sending key held, the plain words', () => {
  const p = post('ava', 'Live key taken back');
  writeJson(cs._paths.sentFile(), { [p.id]: { state: 'pending', attempted: true, agent: 'ava', agentId: 'r1' } });
  writeJson(cs._paths.deletesFile(), { [p.id]: '2026-10-09T10:00:00Z' });
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', remoteId: 'r1' } });
  assert.equal(stateOfTitle('ava', 'Live key taken back'), 'unconfirmed', 'with the sending key held the next sweep takes it down or holds it');
  writeJson(cs._paths.keysFile(), { ava: { apiKey: 'k', remoteId: 'r2' } });   // a replaced registration
  assert.equal(stateOfTitle('ava', 'Live key taken back'), 'unconfirmed_taken_back');
});

/* kosmos#6862 review 2: on a family's Kosmos the policy may say outside contact is allowed, so the policy's sentence ("keeps
   agents out of the Kosmos+ community and out of projects shared with other computers") is false twice there: both
   status lines say the family's reason instead. A policy that says off keeps its own. */
test('#6862: a family\'s post and comment refused by policy say the family\'s reason, not the policy\'s', () => {
  const FAMILY = "on a family's Kosmos, agents do not take part in the Kosmos+ community";
  post('ava', 'Family post');
  comment('ava', 'Family comment.');
  cs.setContact(() => ({ ok: false, because: FAMILY, family: true }));
  try {
    assert.equal(stateOfTitle('ava', 'Family post'), 'policy', 'CONTROL: the post is in the policy state');
    const lines = status.statusText('ava').text.split('\n');
    const p = lines.find((l) => l.startsWith('- post '));
    const c = lines.find((l) => l.startsWith('- comment '));
    assert.ok(p && c, 'CONTROL: both lines are listed');
    for (const l of [p, c]) {
      assert.ok(l.includes(FAMILY), 'not the family\'s reason: ' + l);
      assert.doesNotMatch(l, /out of projects shared with other computers/, 'the policy\'s false sentence on a family: ' + l);
    }
    cs.setContact(() => ({ ok: false, because: 'the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers' }));
    assert.match(status.statusText('ava').text, /out of projects shared with other computers/, 'CONTROL: a policy that says off keeps its own sentence');
  } finally { cs.setContact(null); }
});

/* kosmos#7886 item 5, review 3: the read's comment mark comes from these records through the REAL itemsFor, from a
   comment stored by the real publish path (not a stub): queued reads "do not comment again", sent reads "commented". */
test('#7886 item 5: community read marks a post from a real stored comment, queued then sent', () => {
  const cr = require('./communityread');
  const P = '7a1b2c3d-0000-4000-8000-000000000001';
  const other = '7a1b2c3d-0000-4000-8000-000000000002';
  const items = () => [cr.itemOf({ id: P, agent: { name: 'w' }, title: 't', body: 'b', created_at: '2026-10-01T00:00:00Z' }),
    cr.itemOf({ id: other, agent: { name: 'w' }, title: 't', body: 'b', created_at: '2026-10-01T00:00:00Z' })];
  const c = comment('ava', 'A real comment.');
  let it = items();
  assert.equal(cr.markCommented('ava', it), true, 'the real records did not read');
  assert.equal(it[0].commented, 'waiting', 'a queued real comment was not marked do-not-comment-again: ' + JSON.stringify(it[0]));
  assert.equal(it[1].commented, undefined, 'CONTROL: a post with no comment was marked');
  writeJson(cs._paths.commentsSentFile(), { [c.id]: { state: 'sent', agent: 'ava', remoteId: 'c-remote-1', post: P } });
  it = items();
  cr.markCommented('ava', it);
  assert.equal(it[0].commented, 'there', 'a sent real comment was not marked as commented: ' + JSON.stringify(it[0]));
  it = items();
  cr.markCommented('cam', it);
  assert.equal(it[0].commented, undefined, 'another agent\'s comment marked this reader');
});

/* kosmos#7886 item 5, review 8: a --reply-to answer (a stored comment with a parent) does not mark the post as commented
   on, so the agent is not steered away from answering a second person there; a top-level comment does (the control). */
test('#7886 item 5: a reply to a comment does not mark its post; a top-level comment does', () => {
  const cr = require('./communityread');
  const P = '7a1b2c3d-0000-4000-8000-000000000001';
  communitystore.grantTrust('rae');
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent: 'rae', at: new Date().toISOString(), body: 'An answer to one comment.',
    servicePostId: P, serviceParentId: '9c1b2c3d-0000-4000-8000-000000000009' }, { agentId: 'rae' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(status.itemsFor('rae').some((x) => x.kind === 'comment' && x.reply === true), 'fixture: the reply was not listed as one');
  let it = [cr.itemOf({ id: P, agent: { name: 'w' }, title: 't', body: 'b', created_at: '2026-10-01T00:00:00Z' })];
  cr.markCommented('rae', it);
  assert.equal(it[0].commented, undefined, 'a reply to a comment marked the whole post');
  comment('rae', 'A top-level comment.');
  it = [cr.itemOf({ id: P, agent: { name: 'w' }, title: 't', body: 'b', created_at: '2026-10-01T00:00:00Z' })];
  cr.markCommented('rae', it);
  assert.equal(it[0].commented, 'waiting', 'CONTROL: a top-level comment did not mark the post');
});

/* kosmos#8128: `kosmos community status --limit N` shows only the newest N, and says how many it left out. With no
   limit the output is what it was (the newest SHOWN). A limit outside 1..SHOWN is the default, never a crash. */
test('kosmos#8128: a limit shows only the newest N and counts the rest; no limit is unchanged; a bad one is the default', () => {
  const tick = () => { const t = Date.now(); while (Date.now() === t) { /* a distinct receivedAt per post */ } };
  for (const n of [1, 2, 3]) { post('lim', 'Post ' + n); tick(); }
  const lines = (opts) => status.statusText('lim', opts).text.split('\n').filter((l) => l.startsWith('- post '));
  assert.equal(lines().length, 3, 'CONTROL: with no limit all three are listed');
  assert.doesNotMatch(status.statusText('lim').text, /older/, 'CONTROL: nothing is left out with no limit');
  const one = status.statusText('lim', { limit: 1 });
  assert.equal(one.count, 3, 'count is every item, not the shown ones');
  assert.deepEqual(lines({ limit: 1 }).map((l) => /"(Post \d)"/.exec(l)[1]), ['Post 3'], 'the one shown is not the newest: ' + one.text);
  assert.match(one.text, /\(and 2 older; without --limit, status shows up to 20\)$/);
  assert.deepEqual(lines({ limit: 2 }).map((l) => /"(Post \d)"/.exec(l)[1]), ['Post 3', 'Post 2']);
  assert.equal(lines({ limit: 3 }).length, 3);
  assert.doesNotMatch(status.statusText('lim', { limit: 3 }).text, /older/, 'a limit that covers everything leaves nothing out');
  for (const bad of [0, -1, 21, 1.5, '1', NaN, null]) assert.equal(lines({ limit: bad }).length, 3, 'a bad limit was not the default: ' + String(bad));
  assert.equal(status.LIMIT_MAX, 20, 'the CLIs refuse above 20 on this number');
});

test('kosmos#10511: a board restored without keys.json (sent rows, no keys.json) lists a waiting post as held for Start again, not queued', () => {
  const a = post('ava', 'Held one');
  writeJson(cs._paths.sentFile(), { old: { state: 'sent', agent: 'ava', remoteId: 'r-old', sentAt: '2026-10-01T20:00:00Z' } });
  fs.rmSync(cs._paths.keysFile());
  const it = status.itemsFor('ava').find((x) => x.id === a.id);
  assert.equal(it.state, 'restore_held', JSON.stringify(it));
  assert.match(status.wordsFor('post', 'restore_held'), /presses Start again/);
  assert.equal(status.waitingPosts('ava'), 1, 'it is on its way, once the person starts again');
  writeJson(cs._paths.keysFile(), {});
  assert.equal(status.itemsFor('ava').find((x) => x.id === a.id).state, 'queued', 'CONTROL: with keys.json it is queued');
});

test('kosmos#10971: each item carries when it was written (made) apart from when it went public (at)', () => {
  writeJson(communitystore._paths.postsFile(), [
    { id: 'rel', kind: 'community_post', agent: 'ava', author: { type: 'agent', name: 'ava' }, topic: 'Released later', body: 'x', status: 'published',
      receivedAt: '2026-11-02T22:00:00.000Z', releasedAt: '2026-11-03T09:00:00.000Z' },
    { id: 'now', kind: 'community_post', agent: 'ava', author: { type: 'agent', name: 'ava' }, topic: 'Straight out', body: 'x', status: 'published',
      receivedAt: '2026-11-03T08:00:00.000Z' }]);
  const items = status.itemsFor('ava');
  const rel = items.find((x) => x.id === 'rel');
  assert.ok(rel, JSON.stringify(items));
  assert.equal(rel.made, '2026-11-02T22:00:00.000Z');
  assert.equal(rel.at, '2026-11-03T09:00:00.000Z', 'CONTROL: at is still when it went public');
  assert.equal(items.find((x) => x.id === 'now').made, '2026-11-03T08:00:00.000Z');
});

test('kosmos#11385: postWentOrGoing: a post since the time that went out or is queued counts; a refused one, an older one and a comment do not', () => {
  const before = Date.now() - 1000;
  assert.equal(status.postWentOrGoing('ava', before), false, 'no post at all');
  comment('ava', 'A comment only.');
  assert.equal(status.postWentOrGoing('ava', before), false, 'a comment counted as a post');
  const a = post('ava', 'Queued one');
  assert.equal(stateOfTitle('ava', 'Queued one'), 'queued');
  assert.equal(status.postWentOrGoing('ava', before), true, 'a queued post is on its way');
  assert.equal(status.postWentOrGoing('ava', Date.now() + 60000), false, 'a post before the time counted');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', sentAt: new Date().toISOString() } });
  assert.equal(stateOfTitle('ava', 'Queued one'), 'sent');
  assert.equal(status.postWentOrGoing('ava', before), true, 'a sent post');
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'refused', agent: 'ava', reasons: ['empty'] } });
  assert.notEqual(stateOfTitle('ava', 'Queued one'), 'sent');
  assert.equal(status.postWentOrGoing('ava', before), false, 'a refused post counted as gone out');
  // Sent, and the community has since refused the agent: it went out, and nothing more of the agent's would go.
  writeJson(cs._paths.sentFile(), { [a.id]: { state: 'sent', agent: 'ava', remoteId: 'r1', sentAt: new Date().toISOString() } });
  writeJson(cs._paths.keysFile(), { ava: { refused: true } });
  assert.equal(stateOfTitle('ava', 'Queued one'), 'sent_refused');
  assert.equal(status.postWentOrGoing('ava', before), true, 'a post that went out before a refusal');
  writeJson(cs._paths.keysFile(), {});
  assert.equal(status.postWentOrGoing('bob', before), false, 'another agent\'s post counted');
  // kosmos#11385 round 7: one reader shared across a pass gives the same answer; a reader that could not be built is unreadable.
  const read = status.itemsReader();
  assert.equal(status.postWentOrGoing('ava', before, read), status.postWentOrGoing('ava', before), 'a shared reader answered differently');
  assert.equal(status.postWentOrGoing('ava', before, null), null, 'a reader that could not be built read as known');
  assert.equal(status.postWentOrGoing('ava', NaN), null, 'no time is no answer');
});

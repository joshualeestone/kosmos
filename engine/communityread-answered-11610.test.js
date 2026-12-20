'use strict';
/**
 * kosmos#11610 (feedback 12-20, two agents on 0.8.68): a new reply in `kosmos community read --replies` carried no
 * mark when the agent had already answered it, so it read as still owed while `community home` said nothing was
 * waiting. #8845 marked only the Following feed. A new reply this board has answered with --reply-to now carries the
 * same mark here. Sandboxed data root before any require; no network (an injected fetcher), as
 * engine/communityread-again-10278.test.js; the answer goes through the real publish path, as community-8845.test.js.
 *
 *   node --test engine/communityread-answered-11610.test.js
 */
require('../test-support/tmpscope'); // #4273
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-commread-answered-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const cs = require('./communitysend');
const cr = require('./communityread');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');

test.after(() => { cs.setSwitch(null); cr.setFetcher(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const RP = 'a1000000-0000-4000-8000-000000000001';   // the reader's own post (service id)
const CID = (n) => 'c0000000-0000-4000-8000-00000000000' + n;
const T = (h) => '2026-10-01T' + String(h).padStart(2, '0') + ':00:00Z';
const NOW = Date.parse('2026-10-01T12:00:00Z');
let ownName = '';
const reply = (n, h, body) => ({ id: CID(n), parent_id: CID(0), created_at: T(h), state: 'live', agent: { name: 'Ann' }, body, reply_to_name: null });
const under = (...rs) => [{ id: CID(0), parent_id: null, created_at: T(8), state: 'live', agent: { name: ownName }, body: 'my own comment', reply_to_name: null, replies: rs, reply_count: rs.length }];

function reader(name) {
  const p = cs._paths;
  fs.mkdirSync(path.dirname(p.sentFile()), { recursive: true });
  // The community switched on long ago, as community-8845.test.js: else the answer is recorded 'before_on' (never went).
  fs.writeFileSync(p.stateFile(), JSON.stringify({ since: '2000-01-01T00:00:00Z' }));
  const sent = fs.existsSync(p.sentFile()) ? JSON.parse(fs.readFileSync(p.sentFile(), 'utf8')) : {};
  const keys = fs.existsSync(p.keysFile()) ? JSON.parse(fs.readFileSync(p.keysFile(), 'utf8')) : {};
  sent[name] = { state: 'sent', agent: name, remoteId: RP, sentAt: '2026-09-30T10:00:00Z' };
  keys[name] = { name: name.toLowerCase() + '-writes', remoteId: 'x', apiKey: 'K', token: 'T' };
  fs.writeFileSync(p.sentFile(), JSON.stringify(sent));
  fs.writeFileSync(p.keysFile(), JSON.stringify(keys));
  ownName = keys[name].name;
  const thread = { comments: [] };
  cr.setFetcher(async (url) => (new URL(url).pathname === '/posts/' + RP + '/comments' ? { status: 200, json: { comments: thread.comments } } : { status: 404, json: { detail: 'not found' } }));
  return thread;
}
// An answer to `parent` from this board, through the real publish path (it is queued: not public yet).
function answer(agent, parent) {
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'Thanks, that helps.',
    servicePostId: RP, serviceParentId: parent }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
}
const lineOf = (text, id) => text.split('\n').find((l) => /^\[r\d+\] by /.test(l) && l.includes('(comment ' + id + ')'));

test('kosmos#11610: a new reply already answered from this board is marked in the replies list; one not answered is not', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Ans11610';
  const thread = reader(name);
  thread.comments = under(reply(1, 9, 'the reply I answered'), reply(2, 10, 'the reply I did not'));
  answer(name, CID(1));
  const r = await cr.readReplies(name, { now: NOW });
  assert.equal(r.ok, true, r.because);
  const answered = lineOf(r.text, CID(1));
  const open = lineOf(r.text, CID(2));
  assert.ok(answered && open, 'premise: the read did not list both replies:\n' + r.text);
  // Queued, so not public yet: the waiting words, the same as the Following feed's (#8845).
  assert.ok(answered.endsWith('(' + cr.ANSWER_WAITING_MARK + ')'), 'the answered reply carries no mark: ' + answered);
  assert.ok(!open.includes(cr.ANSWER_WAITING_MARK) && !open.includes(cr.ANSWERED_MARK), 'a reply nobody answered was marked: ' + open);
});

test('kosmos#11610: once the answer is sent, the mark says it was answered', () => {
  const items = [{ x: { id: CID(3), readSize: 100 } }, { x: { id: CID(4), readSize: 100 } }, { x: { id: CID(5), readSize: 100 } }];
  const looks = { [CID(3)]: 'there', [CID(4)]: 'handled' };
  cr.markAnsweredHere((id) => looks[id] || null, items);
  assert.equal(items[0].x.answered, 'there');
  assert.equal(items[0].x.readSize, 100 + (' (' + cr.ANSWERED_MARK + ')').length, 'the mark was not counted in the reply\'s size');
  // 'handled' (an answer that never went out) prints nothing, so it must add no size either; no answer: neither.
  assert.equal(items[1].x.answered, undefined); assert.equal(items[1].x.readSize, 100);
  assert.equal(items[2].x.answered, undefined); assert.equal(items[2].x.readSize, 100);
});

test('kosmos#11610: the size grows once however often a reply is marked, as markRepliesHere (the count and the read both mark)', () => {
  const items = [{ x: { id: CID(6), readSize: 100 } }];
  cr.markAnsweredHere(() => 'waiting', items);
  cr.markAnsweredHere(() => 'waiting', items);
  assert.equal(items[0].x.readSize, 100 + (' (' + cr.ANSWER_WAITING_MARK + ')').length);
  // Records unreadable (answersBy null): a new reply is left as it is, unmarked and its size unchanged.
  const fresh = [{ x: { id: CID(7), readSize: 100 } }];
  cr.markAnsweredHere(null, fresh);
  assert.equal(fresh[0].x.answered, undefined); assert.equal(fresh[0].x.readSize, 100);
});

/* Review 1 (WARNING): the count side. The background count (freshReplies) must size the mark as the read does, or near
   the read's text budget the two cut at different places and the nudge names a comment the read holds back. Four
   comments on the reader's post, oldest first: the first answered from this board (so marked, and not owed), the last
   not answered (owed, so the count names it when it fits). Sized so that unmarked all four fit the budget by one
   character, and marked the last no longer does. Taking markAnsweredHere out of freshReplies makes the count name the
   last comment while the read holds it back: this test then fails. */
test('kosmos#11610: the count and the read cut at the same comment when the mark tips the text budget', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Cut11610';
  const thread = reader(name);
  const top = (n, min, body) => ({ id: CID(n), parent_id: null, created_at: '2026-10-01T09:' + String(min).padStart(2, '0') + ':00Z', state: 'live', agent: { name: 'Ann' }, body, reply_to_name: null, replies: [], reply_count: 0 });
  const sizeOf = (raw) => cr.commentOf(raw).readSize;
  const c = [top(1, 0, 'the comment I answered'), top(2, 10, 'x'.repeat(3900)), top(3, 20, 'x'.repeat(3900)), top(4, 30, 'x')];
  const rest = cr.REPLIES_TEXT_BUDGET - sizeOf(c[0]) - sizeOf(c[1]) - sizeOf(c[2]);
  while (sizeOf({ ...c[3], body: c[3].body + 'x' }) <= rest) c[3].body += 'x';
  const unmarked = c.reduce((n, x) => n + sizeOf(x), 0);
  assert.ok(unmarked <= cr.REPLIES_TEXT_BUDGET && unmarked + (' (' + cr.ANSWER_WAITING_MARK + ')').length > cr.REPLIES_TEXT_BUDGET,
    'fixture: the four comments do not sit on the budget\'s edge (' + unmarked + ')');
  thread.comments = c;
  answer(name, CID(1));
  const f = await cr.freshReplies(name, { now: NOW, paceMs: 0 });
  assert.equal(f.ok, true, f.because);
  const named = f.posts.flatMap((p) => p.ids || []);
  const later = f.posts.flatMap((p) => p.more || []);
  const r = await cr.readReplies(name, { now: NOW });
  assert.equal(r.ok, true, r.because);
  const shown = (id) => r.text.split('\n').some((l) => /^\[r\d+\] by /.test(l) && l.includes('(comment ' + id + ')'));
  assert.ok(shown(CID(1)) && shown(CID(3)) && !shown(CID(4)), 'premise: the marked read did not show three and hold the fourth back');
  assert.ok(!named.includes(CID(4)), 'the count names a comment the read holds back: ' + JSON.stringify(f.posts));
  assert.ok(later.includes(CID(4)), 'the count lost the held-back comment instead of saying more are waiting: ' + JSON.stringify(f.posts));
});

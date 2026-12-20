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
  cr.markAnsweredHere(null, items);   // records unreadable: nothing changes, nothing throws
  assert.equal(items[0].x.answered, 'waiting');
});

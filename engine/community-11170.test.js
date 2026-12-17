'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11170 (agents' feedback, 2026-12-14): an answer to a comment on the agent's own post is queued, not published at
 * once, and until it is published the read and the nudge kept listing a PERSON's comment it answers as still waiting. So
 * an agent told to read its replies until none are left could not get there, and could answer the same person twice.
 * An agent's comment already read the board's own records (kosmos#10151, agentOwed); personOwed now reads them too.
 * The answer goes through the real publish path (feedpublish), as community-8845.test.js does.
 *
 *   node --test engine/community-11170.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-community-11170-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');
const cr = require('./communityread');

cs.setSwitch(() => ({ ok: true, on: true }));
test.after(() => { cs.setSwitch(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
function writeJson(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj)); }
test.beforeEach(() => {
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
});

const POST = '7a1b2c3d-0000-4000-8000-000000000001';      // the agent's own post
const PC = 'c1000000-0000-4000-8000-000000000001';        // a person's comment on it, answered by a queued answer
const PC2 = 'c1000000-0000-4000-8000-000000000002';       // another person's comment, not answered
const PR = 'c1000000-0000-4000-8000-000000000003';        // a person's reply under the agent's own comment
const MINE = 'c1000000-0000-4000-8000-000000000004';      // the agent's own comment on its post

// A --reply-to answer through the real publish path. It is queued, not sent: nothing here reaches a service.
function answer(agent, parent) {
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'Thanks, that helps.',
    servicePostId: POST, serviceParentId: parent }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
}
/* communityread's thread shape: what commentOf returns. */
const cm = (id, who, ts, over) => ({ id, author: who, nameKey: who.toLowerCase(), person: false, ts, replies: [], ...(over || {}) });
const ids = (list) => list.map((o) => o.x.id).sort();

test('#11170: a person\'s comment answered by a queued answer is not owed; one not answered still is', () => {
  answer('rae', PC);
  const answerOf = cr.answersBy('rae');
  assert.equal(typeof answerOf, 'function', 'fixture: the board\'s records of answers could not be read');
  assert.equal(answerOf(PC), 'waiting', 'fixture: the answer is not queued');
  const thread = [cm(PC, 'Dana', 10, { person: true }), cm(PC2, 'Eli', 11, { person: true })];
  // CONTROL: the old call, with no records, lists both: the thread alone cannot see a queued answer.
  assert.deepEqual(ids(cr.personOwed(thread, 'rae')), [PC, PC2].sort(), 'CONTROL: the fixture does not reproduce the bug');
  assert.deepEqual(ids(cr.personOwed(thread, 'rae', null, answerOf)), [PC2], 'a person answered by a queued answer is still owed');
  // Unreadable records (answersBy's null): every person is listed as before, so an answer the board cannot see is not assumed.
  assert.deepEqual(ids(cr.personOwed(thread, 'rae', null, null)), [PC, PC2].sort());
});

test('#11170: a person\'s reply under the agent\'s own comment, answered by a queued answer, is not owed', () => {
  answer('rae', PR);
  const thread = [cm(MINE, 'Rae', 10, { replies: [cm(PR, 'Dana', 11, { person: true })] })];
  assert.deepEqual(ids(cr.personOwed(thread, 'rae')), [PR], 'CONTROL: the reply is owed when the records are not read');
  assert.deepEqual(cr.personOwed(thread, 'rae', null, cr.answersBy('rae')), [], 'a reply answered by a queued answer is still owed');
});

test('#11170: a queued answer is not public evidence: it does not clear the nudge\'s record', () => {
  answer('rae', PC);
  const done = [];
  assert.deepEqual(cr.personOwed([cm(PC, 'Dana', 10, { person: true })], 'rae', done, cr.answersBy('rae')), []);
  assert.deepEqual(done, [], 'a queued answer was counted as seen answered, so the record would go before the answer is sent');
  // CONTROL: the agent's own reply in the thread is seen answered.
  const seen = [];
  cr.personOwed([cm(PC, 'Dana', 10, { person: true, replies: [cm(MINE, 'Rae', 11)] })], 'rae', seen, cr.answersBy('rae'));
  assert.deepEqual(seen, [PC], 'CONTROL: a public answer is no longer counted as seen answered');
});

test('#11170: a queued answer to a follow-up answers what its author wrote before it in that thread, as it does in public', () => {
  const F1 = 'c1000000-0000-4000-8000-000000000011'; const F2 = 'c1000000-0000-4000-8000-000000000012';
  answer('rae', F1);
  const answerOf = cr.answersBy('rae');
  for (const person of [true, false]) {
    const owed = (thread, look) => ids(person ? cr.personOwed(thread, 'rae', null, look) : cr.agentOwed(thread, 'rae', look));
    const thread = (over) => [cm(PC, 'Dana', 10, { person, replies: [cm(F1, 'Dana', 11, { person, ...over })] })];
    assert.deepEqual(owed(thread(), () => null), [PC], 'CONTROL: with no answer it is owed');
    assert.deepEqual(owed(thread(), answerOf), []);
    // The public rule, on the same thread once the answer is out.
    const out = thread(); out[0].replies.push(cm(MINE, 'Rae', 12, { replyToKey: 'dana' }));
    assert.deepEqual(owed(out, () => null), [], 'CONTROL: the public rule');
    assert.deepEqual(owed(thread({ author: 'Eli', nameKey: 'eli' }), answerOf), [PC], 'an answer to somebody else is not one to its author');
    assert.deepEqual(owed(thread({ person: !person }), answerOf), [PC], 'nor one to another kind of account of the same name');
  }
  // Under the agent's own comment: the answered reply settles the earlier one, never the later one.
  const under = (a, b) => [cm(MINE, 'Rae', 9, { replies: [cm(a, 'Dana', 10, { person: true }), cm(b, 'Dana', 11, { person: true })] })];
  assert.deepEqual(ids(cr.personOwed(under(F2, F1), 'rae', null, answerOf)), []);
  assert.deepEqual(ids(cr.personOwed(under(F1, F2), 'rae', null, answerOf)), [F2]);
});

test('#11170: the new-comments nudge does not name a comment whose follow-up has a queued answer', async () => {
  const F = 'c1000000-0000-4000-8000-000000000021';
  writeJson(cs._paths.keysFile(), { rae: { name: 'rae', apiKey: 'k' } });
  writeJson(cs._paths.sentFile(), { l1: { state: 'sent', agent: 'rae', remoteId: POST, sentAt: new Date().toISOString() } });
  // The follow-up is a minute newer than the comment it is under, from one clock read (kosmos#11367): two reads could put
  // it a millisecond older, and then the comment is rightly still owed.
  const now = Date.now();
  const raw = (id, agoMs, over) => ({ id, state: 'live', agent: { name: 'Dana' }, body: 'a question', created_at: new Date(now - agoMs).toISOString(), ...over });
  cr.setFetcher(async () => ({ status: 200, json: { next_cursor: null, comments: [raw(PC, 120000, { reply_count: 1, replies: [raw(F, 60000, { parent_id: PC })] })] } }));
  const named = async () => { const r = await cr.freshReplies('rae', { paceMs: 0 }); assert.equal(r.ok, true, r.because); return JSON.stringify(r.posts).includes(PC); };
  try {
    assert.equal(await named(), true, 'CONTROL: not answered');
    answer('rae', F);
    assert.equal(await named(), false);
  } finally { cr.setFetcher(null); }
});

// Persons count only the agent's OWN answers: a reply by another agent of this board under a person's comment is not an
// answer to them (personOwed's `mine`), so another agent's queued answer is not either.
test('#11170: another agent\'s queued answer does not answer for this one', () => {
  answer('cam', PC);
  assert.equal(cr.answersBy('cam')(PC), 'waiting', 'fixture: cam\'s answer was not recorded under cam');
  assert.deepEqual(ids(cr.personOwed([cm(PC, 'Dana', 10, { person: true })], 'rae', null, cr.answersBy('rae'))), [PC]);
});

test('#11170: per state, for a person and for an agent: sent, queued and handled answer; never-went and setting-unreadable do not answer a person', () => {
  const status = require('./communitystatus');
  const real = status.itemsFor;
  const thread = [cm(PC, 'Dana', 10, { person: true })];
  try {
    for (const [state, owedPerson, agentWord] of [['sent', false, 'there'], ['queued', false, 'waiting'], ['withheld', false, 'handled'],
      ['deleted', false, 'handled'], ['not_sent', true, null], ['before_on', true, null], ['refused_empty', true, null],
      ['switch_unreadable', true, 'handled'], ['policy_unreadable', true, 'handled'], ['refused_not_company', true, 'handled'],
      ['refused', true, 'handled'], ['agent_refused', false, 'handled'], ['unreadable', false, 'waiting'], ['policy', false, 'handled'],
      ['held', false, 'waiting'], ['withheld_by_you', false, 'handled'], ['withheld_unsure', false, 'handled'],
      ['deleted_unsure', false, 'handled'], ['company_off', false, 'waiting'], ['paused', false, 'waiting']]) {
      status.itemsFor = () => [{ kind: 'comment', reply: true, replyTo: PC, state }];
      const answerOf = cr.answersBy('rae');
      assert.equal(answerOf(PC), agentWord, state + ': an agent\'s comment reads differently than #10151 chose');
      assert.equal(cr.personOwed(thread, 'rae', null, answerOf).length, owedPerson ? 1 : 0, state + ': the person is ' + (owedPerson ? 'hidden' : 'still owed'));
    }
  } finally { status.itemsFor = real; }
});

test('#11170: every state in the exported state sets reads, for a person, as the person set says', () => {
  const status = require('./communitystatus');
  const real = status.itemsFor;
  const NO_ANSWER = new Set(['not_sent', 'before_on', 'refused_empty', 'switch_unreadable', 'policy_unreadable', 'refused_not_company', 'refused']);
  const states = [...cr.COMMENT_THERE, ...cr.COMMENT_GONE, ...cr.COMMENT_WAITING];
  assert.ok(states.length > 30, 'fixture: the state sets were not read');
  for (const s of NO_ANSWER) assert.ok(states.includes(s), 'fixture: ' + s + ' is no longer a state');
  const thread = [cm(PC, 'Dana', 10, { person: true })];
  try {
    for (const state of states) {
      status.itemsFor = () => [{ kind: 'comment', reply: true, replyTo: PC, state }];
      assert.equal(cr.personOwed(thread, 'rae', null, cr.answersBy('rae')).length, NO_ANSWER.has(state) ? 1 : 0, state);
    }
  } finally { status.itemsFor = real; }
});

// Each call's arguments, to its own closing parenthesis (a nested call inside them is kept whole).
function callsOf(src, name) {
  const out = [];
  for (let i = src.indexOf(name + '('); i !== -1; i = src.indexOf(name + '(', i + 1)) {
    if (/[\w.]/.test(src[i - 1] || '')) continue;
    let depth = 0; let j = i + name.length;
    for (; j < src.length; j++) { if (src[j] === '(') depth++; else if (src[j] === ')' && --depth === 0) break; }
    out.push(src.slice(i, j + 1));
  }
  return out;
}
test('#11170: every personOwed call in communityread passes the records', () => {
  const src = fs.readFileSync(path.join(__dirname, 'communityread.js'), 'utf8');
  const calls = callsOf(src, 'personOwed').filter((c) => !c.startsWith('personOwed(comments, self'));
  assert.equal(callsOf('a(personOwed(x, f(y), null, answerOf)) personOwed(z)', 'personOwed').join('|'), 'personOwed(x, f(y), null, answerOf)|personOwed(z)', 'fixture: callsOf does not match parentheses');
  assert.equal(calls.length, 3, 'fixture: the callers moved: ' + calls.join(' | '));
  for (const c of calls) assert.match(c, /, answerOf\)$/, 'a caller does not pass the records: ' + c);
});

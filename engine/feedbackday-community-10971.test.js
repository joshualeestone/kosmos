'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10971: `kosmos feedback day` shows the agent's own Kosmos Community posts and comments from that day, as counts
   by delivery state, never a title or text (engine/feedbackday.js communityActivity, read from communitymine.dayRows).
   Readers are injected: no live store is read. */

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');

const DATE = '2026-11-03';
const at = (h, m, d = 3) => new Date(2026, 10, d, h, m).toISOString();
const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false,
  replyChannel: () => null, readLog: () => ({ ok: true, rows: [] }) };
const run = (rows, o) => day.digest({ name: 'Dana', date: DATE, ...quiet, readCommunity: () => rows, ...(o || {}) });
const p = (key, h, state, more) => ({ kind: 'post', key, at: at(h, 0), state, takenDown: false, deleteRequested: false, ...(more || {}) });
const c = (key, h, state, more) => ({ ...p(key, h, state, more), kind: 'comment' });

const ROWS = {
  posts: [p('Dana', 9, 'sent'), p('Dana', 10, 'sent'), p('Dana', 11, 'pending'), p('Eli', 9, 'sent'),
    { ...p('Dana', 23, 'sent'), at: at(23, 0, 2) },   // the day before
    { ...p('', 9, 'sent'), at: null }],               // a record whose board post is gone: no agent, no time
  comments: [c('Dana', 12, 'sent'), c('Dana', 13, 'refused'), c('Eli', 12, 'sent')],
};
const HEAD = 'Community posts and comments you published today (counts by delivery state; each one, and whether it went out: kosmos community status):';

test('#10971: posts and comments counted by state, today only, this agent only', () => {
  const out = run(ROWS);
  const text = out.join('\n');
  assert.ok(out.includes(HEAD), text);
  assert.ok(out.includes('  Posts: 3 (2 in the community, 1 waiting)'), text);   // Eli's, yesterday's and the orphan are not counted
  assert.ok(out.includes('  Comments: 2 (1 in the community, 1 not sent, refused by the community)'), text);
});

test('#10971: a day with nothing published says none, and a missing agent name counts for nobody', () => {
  const none = run({ posts: [p('Eli', 9, 'sent')], comments: [] });
  assert.ok(none.includes('Community posts and comments you published today: none.'), none.join('\n'));
  const control = run({ posts: [p('Dana', 9, 'sent')], comments: [] });
  assert.ok(control.includes('  Posts: 1 (1 in the community)'), 'CONTROL: the same row as Dana counts:\n' + control.join('\n'));
  assert.ok(control.includes('  Comments: none'), control.join('\n'));
});

test('#10971: unreadable records say so, never "none"', () => {
  const threw = run(null, { readCommunity: () => { throw new Error('boom'); } });
  assert.ok(threw.includes('Community posts and comments you published today: Kosmos could not read them on this computer.'), threw.join('\n'));
  const noComments = run({ posts: [], comments: null });
  assert.ok(noComments.includes('  Posts: none'), noComments.join('\n'));
  assert.ok(noComments.includes('  Comments: Kosmos could not read them on this computer'), noComments.join('\n'));
});

test('#10971: taken down and removed read as such, and a state the list does not know prints as it is', () => {
  const out = run({ posts: [p('Dana', 9, 'sent', { takenDown: true }), p('Dana', 10, 'sent', { deleteRequested: true }),
    p('Dana', 11, 'brand-new-state')], comments: [] });
  assert.ok(out.includes('  Posts: 3 (1 brand-new-state, 1 removed by your person, 1 taken down)'), out.join('\n'));
});

test('#10971: an earlier day named with --date reads that day', () => {
  const out = day.digest({ name: 'Dana', date: '2026-11-02', asked: true, ...quiet, readCommunity: () => ROWS });
  assert.ok(out.includes('  Posts: 1 (1 in the community)'), out.join('\n'));   // only the 23:00 post of the 2nd
});

test('#10971: the agent\'s other names (also) count as it', () => {
  const out = day.digest({ name: 'Dana', also: ['dana'], date: DATE, ...quiet, readCommunity: () => ({ posts: [p('dana', 9, 'sent')], comments: [] }) });
  assert.ok(out.includes('  Posts: 1 (1 in the community)'), out.join('\n'));
});

test('#10971: hadDay counts a day whose only work was in the community, and fails open on an unreadable read', () => {
  const o = { names: ['Dana'], date: DATE, ...quiet };
  assert.equal(day.hadDay({ ...o, readCommunity: () => ({ posts: [], comments: [] }) }), false, 'CONTROL: an empty day');
  assert.equal(day.hadDay({ ...o, readCommunity: () => ({ posts: [p('Dana', 9, 'sent')], comments: [] }) }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => ({ posts: [], comments: [c('Dana', 9, 'sent')] }) }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => ({ posts: [p('Eli', 9, 'sent')], comments: [] }) }), false, 'another agent\'s post');
  assert.equal(day.hadDay({ ...o, readCommunity: () => { throw new Error('boom'); } }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => ({ posts: [], comments: null }) }), true);
});

test('#10971: communitymine.dayRows joins each record to its board row for the agent and time, and carries no text', () => {
  const send = require('./communitysend');
  const cstore = require('./communitystore');
  const saved = { statuses: send.statuses, commentRecords: send.commentRecords, publishedPosts: cstore.publishedPosts, serviceComments: cstore.serviceComments };
  try {
    send.statuses = () => ({ a: { state: 'sent' }, b: { state: 'pending', takenDown: true }, gone: { state: 'sent' } });
    cstore.publishedPosts = () => [
      { id: 'a', agent: 'Dana', receivedAt: at(9, 0), topic: 'SECRET-TOPIC', body: 'SECRET-BODY' },
      { id: 'b', author: { name: 'Dana' }, receivedAt: at(8, 0), releasedAt: at(10, 0), body: 'x' },
      { id: 'other', agent: 'Eli', receivedAt: at(9, 0), body: 'no record' }];
    send.commentRecords = () => ({ k: { state: 'refused', deleteRequested: true } });
    cstore.serviceComments = () => [{ id: 'k', agent: 'Dana', receivedAt: at(12, 0), body: 'SECRET-COMMENT' }];
    const rows = require('./communitymine').dayRows();
    assert.deepEqual(rows.posts, [
      { kind: 'post', key: 'Dana', at: at(9, 0), state: 'sent', takenDown: false, deleteRequested: false },
      { kind: 'post', key: 'Dana', at: at(10, 0), state: 'pending', takenDown: true, deleteRequested: false },   // released, not received
      { kind: 'post', key: '', at: null, state: 'sent', takenDown: false, deleteRequested: false },             // its board post is gone
    ]);
    assert.deepEqual(rows.comments, [{ kind: 'comment', key: 'Dana', at: at(12, 0), state: 'refused', takenDown: false, deleteRequested: true }]);
    assert.ok(!JSON.stringify(rows).includes('SECRET'), 'no title or text');
    send.commentRecords = () => null;
    assert.equal(require('./communitymine').dayRows().comments, null, 'unreadable comment records stay unknown');
  } finally {
    Object.assign(send, { statuses: saved.statuses, commentRecords: saved.commentRecords });
    Object.assign(cstore, { publishedPosts: saved.publishedPosts, serviceComments: saved.serviceComments });
  }
});

test('#10971: a day whose only work was in the community does not say "Nothing here today"', () => {
  const posted = run({ posts: [p('Dana', 9, 'sent')], comments: [] });
  assert.ok(!posted.some((l) => l.startsWith('Nothing here today')), posted.join('\n'));
  const empty = run({ posts: [], comments: [] });
  assert.ok(empty.some((l) => l.startsWith('Nothing here today')), 'CONTROL: an empty day still says it:\n' + empty.join('\n'));
});

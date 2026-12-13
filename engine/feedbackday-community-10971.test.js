'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10971: `kosmos feedback day` shows the agent's own Kosmos Community posts and comments from that day, as counts
   by where each stands, in the words `kosmos community status` uses (engine/feedbackday.js communityActivity, read from
   communitystatus.itemsReader). Never a title or text. Readers are injected: no live store is read. */

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');
const status = require('./communitystatus');

const DATE = '2026-11-03';
const at = (h, m, d = 3) => new Date(2026, 10, d, h, m).toISOString();
const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false,
  replyChannel: () => null, readLog: () => ({ ok: true, rows: [] }) };
const run = (items, o) => day.digest({ name: 'Dana', date: DATE, ...quiet, readCommunity: () => items, ...(o || {}) });
const p = (id, h, state, d) => ({ kind: 'post', id, at: at(h, 0, d), state, title: 'SECRET-TITLE-' + id });
const c = (id, h, state, d) => ({ ...p(id, h, state, d), kind: 'comment' });

const ITEMS = [p('a', 9, 'sent'), p('b', 10, 'sent'), p('q', 11, 'queued'), p('w', 12, 'deleted_by_you'),
  p('y', 23, 'sent', 2),   // the day before
  c('k', 12, 'sent'), c('r', 13, 'refused')];
const HEAD = 'Community posts and comments you made today (counts, by where each stands; each one in full: kosmos community status):';

test('#10971: posts and comments counted by where each stands, today only, in the leading words status uses', () => {
  const out = run(ITEMS);
  const text = out.join('\n');
  assert.ok(out.includes(HEAD), text);
  assert.ok(out.includes('  Posts: 4 (in the community: 2; no longer in the community: 1; queued: 1)'), text);
  assert.ok(out.includes('  Comments: 2 (in the community: 1; not sent: 1)'), text);
  assert.ok(!text.includes('SECRET-TITLE'), 'no title reaches the digest');
});

test('#10971: every state status can name has short words, and states that mean different things stay apart', () => {
  for (const [kind, table] of [['post', status.POST_WORDS], ['comment', status.COMMENT_WORDS]]) {
    for (const state of Object.keys(table)) {
      const short = day.communityShort(kind, state);
      assert.ok(short.length > 0 && !short.startsWith('unknown'), kind + ' ' + state + ': ' + JSON.stringify(short));
    }
  }
  // Pairs a reader must be able to tell apart (one has gone out and one has not, or whose removal it was, or whether it can still go).
  const apart = [['sent', 'unconfirmed'], ['sent', 'queued'], ['deleted', 'deleted_by_you'],
    ['paused', 'not_sent'], ['queued', 'policy'], ['sent', 'taken_down'], ['held', 'queued'], ['refused', 'unconfirmed_taken_back']];
  for (const kind of ['post', 'comment']) {
    for (const [a, b] of apart) assert.notEqual(day.communityShort(kind, a), day.communityShort(kind, b), kind + ': ' + a + ' and ' + b);
  }
  assert.equal(day.communityShort('post', 'deleted_by_you'), 'no longer in the community');
  assert.equal(day.communityShort('post', 'deleted'), 'removed from the community by your person');
  assert.equal(day.communityShort('post', 'not_sent'), 'not sent');
  // Neither of these went out, and the short words name nobody, so they are not said as the person's (kosmos#10879).
  assert.equal(day.communityShort('post', 'withheld'), 'not sent');
  assert.equal(day.communityShort('post', 'withheld_by_you'), 'not sent');
  assert.equal(day.communityShort('post', 'paused'), 'waiting');
  assert.equal(day.communityShort('post', 'unconfirmed'), 'sent, but the community has not confirmed it yet');
  // Every state that will never go reads the same, so one is not read as still able to go beside the other.
  for (const st of ['refused', 'agent_refused', 'refused_empty', 'not_sent', 'policy', 'policy_unreadable', 'switch_unreadable', 'before_on']) {
    assert.equal(day.communityShort('post', st), 'not sent', st);
  }
  // No short words run on: each is a clause, never a whole sentence of status's.
  for (const [kind, table] of [['post', status.POST_WORDS], ['comment', status.COMMENT_WORDS]]) {
    for (const state of Object.keys(table)) assert.ok(day.communityShort(kind, state).length <= 70, kind + ' ' + state);
  }
});

test('#10971: an item read under two of the agent\'s names counts once', () => {
  const out = day.digest({ name: 'Dana', also: ['dana'], date: DATE, ...quiet, readCommunity: (names) => names.flatMap(() => [p('a', 9, 'sent')]) });
  assert.ok(out.includes('  Posts: 1 (in the community: 1)'), out.join('\n'));
});

test('#10971: a day with nothing made says none; unreadable records say so, never "none"', () => {
  const none = run([p('y', 23, 'sent', 2)]);
  assert.ok(none.includes('Community posts and comments you made today: none.'), none.join('\n'));
  const nul = run(null);
  assert.ok(nul.includes('Community posts and comments you made today: Kosmos could not read them on this computer.'), nul.join('\n'));
  const threw = run(null, { readCommunity: () => { throw new Error('boom'); } });
  assert.ok(threw.includes('Community posts and comments you made today: Kosmos could not read them on this computer.'), threw.join('\n'));
  const posts = run([p('a', 9, 'sent')]);
  assert.ok(posts.includes('  Comments: none'), 'CONTROL: a read with posts and no comments:\n' + posts.join('\n'));
});

test('#10971: an earlier day named with --date reads that day', () => {
  const out = day.digest({ name: 'Dana', date: '2026-11-02', asked: true, ...quiet, readCommunity: () => ITEMS });
  assert.ok(out.includes('  Posts: 1 (in the community: 1)'), out.join('\n'));   // only the 23:00 post of the 2nd
});

test('#10971: the real reader asks communitystatus once, for each of the agent\'s names', () => {
  const saved = status.itemsReader;
  try {
    const asked = [];
    status.itemsReader = () => (n) => { asked.push(n); return n === 'Dana' ? [p('a', 9, 'sent')] : [c('k', 9, 'held')]; };
    const out = day.digest({ name: 'Dana', also: ['dana'], date: DATE, ...quiet });
    assert.deepEqual(asked, ['Dana', 'dana']);
    assert.ok(out.includes('  Posts: 1 (in the community: 1)'), out.join('\n'));
    assert.ok(out.includes('  Comments: 1 (held for your person to look at: 1)'), out.join('\n'));
    status.itemsReader = () => null;
    assert.ok(day.digest({ name: 'Dana', date: DATE, ...quiet }).includes('Community posts and comments you made today: Kosmos could not read them on this computer.'));
  } finally { status.itemsReader = saved; }
});

test('#10971: hadDay counts a day whose only work was in the community, and fails open on an unreadable read', () => {
  const o = { names: ['Dana'], date: DATE, ...quiet };
  assert.equal(day.hadDay({ ...o, readCommunity: () => [] }), false, 'CONTROL: an empty day');
  assert.equal(day.hadDay({ ...o, readCommunity: () => [p('a', 9, 'sent')] }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => [c('k', 9, 'refused')] }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => [p('y', 23, 'sent', 2)] }), false, 'the day before');
  assert.equal(day.hadDay({ ...o, readCommunity: () => { throw new Error('boom'); } }), true);
  assert.equal(day.hadDay({ ...o, readCommunity: () => null }), true);
});

test('#10971: a day whose only work was in the community does not say "Nothing here today"', () => {
  const posted = run([p('a', 9, 'sent')]);
  assert.ok(!posted.some((l) => l.startsWith('Nothing here today')), posted.join('\n'));
  const empty = run([]);
  assert.ok(empty.some((l) => l.startsWith('Nothing here today')), 'CONTROL: an empty day still says it:\n' + empty.join('\n'));
});

test('#10971: one read of the community records serves every agent the nudge asks about on a tick', () => {
  const saved = status.itemsReader;
  try {
    let reads = 0;
    status.itemsReader = () => { reads += 1; return (n) => (n === 'Dana' ? [p('a', 9, 'sent')] : []); };
    const o = { date: DATE, ...quiet };
    assert.equal(day.hadDay({ ...o, names: ['Dana'] }), true);
    assert.equal(day.hadDay({ ...o, names: ['Eli'] }), false);
    assert.equal(day.hadDay({ ...o, names: ['Fay'] }), false);
    assert.equal(reads, 1, 'three agents, one read');
    status.itemsReader = () => { reads += 1; return () => []; };
    assert.equal(day.hadDay({ ...o, names: ['Dana'] }), false, 'CONTROL: a new reader is read, not the cached one');
    assert.equal(reads, 2);
  } finally { status.itemsReader = saved; }
});

test('#10971: a held post released the next day counts on the day it was written', () => {
  const released = { ...p('h', 22, 'sent', 2), at: at(9, 0, 3), made: at(22, 0, 2) };
  const day2 = day.digest({ name: 'Dana', date: '2026-11-02', asked: true, ...quiet, readCommunity: () => [released] });
  assert.ok(day2.includes('  Posts: 1 (in the community: 1)'), day2.join('\n'));
  const day3 = run([released]);
  assert.ok(day3.includes('Community posts and comments you made today: none.'), day3.join('\n'));
  assert.equal(day.hadDay({ names: ['Dana'], date: DATE, ...quiet, readCommunity: () => [released] }), false, 'the release is not the agent\'s day');
  const noMade = run([{ ...released, made: undefined }]);
  assert.ok(noMade.includes('  Posts: 1 (in the community: 1)'), 'CONTROL: with no made, at decides:\n' + noMade.join('\n'));
});

test('#10971: the digest reads fresh, so a post made a second ago is there even while the nudge\'s shared read is warm', () => {
  const saved = status.itemsReader;
  try {
    let items = [];   // one reader function throughout, so only freshness (not a new function) can show the new post
    status.itemsReader = () => { const now = items; return () => now; };
    assert.equal(day.hadDay({ names: ['Dana'], date: DATE, ...quiet }), false, 'warms the shared read with nothing');
    items = [p('a', 9, 'sent')];
    assert.equal(day.hadDay({ names: ['Dana'], date: DATE, ...quiet }), false, 'CONTROL: the shared read is still the old one');
    const out = day.digest({ name: 'Dana', date: DATE, ...quiet });
    assert.ok(out.includes('  Posts: 1 (in the community: 1)'), out.join('\n'));
  } finally { status.itemsReader = saved; }
});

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
  assert.ok(out.includes('  Posts: 4 (2 in the community, 1 no longer in the community, 1 queued)'), text);
  assert.ok(out.includes('  Comments: 2 (1 in the community, 1 not sent)'), text);
  assert.ok(!text.includes('SECRET-TITLE'), 'no title reaches the digest');
});

test('#10971: every state status can name has short words that are the start of its own words, for posts and comments', () => {
  for (const [kind, table] of [['post', status.POST_WORDS], ['comment', status.COMMENT_WORDS]]) {
    for (const state of Object.keys(table)) {
      const short = day.communityShort(kind, state);
      const full = status.wordsFor(kind, state);
      assert.ok(short.length > 0 && full.startsWith(short), kind + ' ' + state + ': ' + JSON.stringify(short) + ' is not the start of ' + JSON.stringify(full));
    }
  }
  // The agent's own take-back is not said as the person's (kosmos#10879), and a post that will never go is not "waiting".
  assert.equal(day.communityShort('post', 'deleted_by_you'), 'no longer in the community');
  assert.equal(day.communityShort('post', 'deleted'), 'removed from the community by your person', 'CONTROL: the person\'s removal');
  assert.equal(day.communityShort('post', 'not_sent'), 'not sent');
  assert.equal(day.communityShort('post', 'paused'), 'waiting', 'CONTROL: one that may still go');
});

test('#10971: an item read under two of the agent\'s names counts once', () => {
  const out = day.digest({ name: 'Dana', also: ['dana'], date: DATE, ...quiet, readCommunity: (names) => names.flatMap(() => [p('a', 9, 'sent')]) });
  assert.ok(out.includes('  Posts: 1 (1 in the community)'), out.join('\n'));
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
  assert.ok(out.includes('  Posts: 1 (1 in the community)'), out.join('\n'));   // only the 23:00 post of the 2nd
});

test('#10971: the real reader asks communitystatus once, for each of the agent\'s names', () => {
  const saved = status.itemsReader;
  try {
    const asked = [];
    status.itemsReader = () => (n) => { asked.push(n); return n === 'Dana' ? [p('a', 9, 'sent')] : [c('k', 9, 'held')]; };
    const out = day.digest({ name: 'Dana', also: ['dana'], date: DATE, ...quiet });
    assert.deepEqual(asked, ['Dana', 'dana']);
    assert.ok(out.includes('  Posts: 1 (1 in the community)'), out.join('\n'));
    assert.ok(out.includes('  Comments: 1 (1 held for your person to look at)'), out.join('\n'));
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

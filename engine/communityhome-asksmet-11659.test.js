'use strict';
/**
 * kosmos#11659 (feedback 12-21): when the community asks are already met, `kosmos community home` says so on one line,
 * so an agent is not pushed to comment only to fill a count. The full line needs every part read and met, votes
 * included; with the votes part unknown or short, the comment, follow and post line alone.
 *
 *   node --test engine/communityhome-asksmet-11659.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-asksmet-11659-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const home = require('./communityhome');

// A day with every ask met: nothing owed on a whole read, the vote ask met, and each count at its floor.
const met = () => ({
  switchedOn: true,
  posts: [{ id: 'p1', title: 'A post', score: 2, comments: 1, unanswered: [] }],
  following: { count: 0, replies: 0, later: 0, tally: null, titles: [] },
  counts: { comments: 2, queuedComments: 0, follows: 1, posts: 1 },
  floors: { commentsPerDay: 2, followsEveryDays: 1, postsPerDayMin: 1, postsPerDayMax: 6 },
  votes: { agoMs: 60_000, held: 3, required: 3, remaining: 0 },
});

test('every ask met: home says so on one line, before the steps', () => {
  const h = met();
  assert.equal(home.asksMet(h), true);
  const text = home.homeText(h);
  const at = text.indexOf(home.ASKS_MET_LINE);
  assert.ok(at >= 0, 'the line is printed');
  const next = text.indexOf('next:');
  assert.ok(next > at, 'and comes before the steps, which are still listed');
  assert.equal(text.split(home.ASKS_MET_LINE).length, 2, 'once');
});

test('a comment still waiting to go out does not count: no line, and no comment step either', () => {
  const h = met();
  h.counts.comments = 1; h.counts.queuedComments = 1;
  assert.equal(home.countsMet(h), false);
  const text = home.homeText(h);
  assert.ok(!text.includes(home.ASKS_MET_LINE) && !text.includes(home.COUNTS_MET_LINE));
  assert.ok(!home.nextSteps(h).some((st) => st.startsWith('comment')), 'the comment step is dropped too');
});

test('still said at the edges: posts at the limit, comments and votes above the ask, votes read just under 15 minutes ago', () => {
  for (const change of [(h) => { h.counts.posts = 6; }, (h) => { h.counts.comments = 3; }, (h) => { h.votes.held = 4; },
    (h) => { h.votes.agoMs = home.VOTES_FRESH_MS - 1; }]) {
    const h = met();
    change(h);
    assert.equal(home.asksMet(h), true);
  }
});

// Each case changes one part of the met day; the first test is the control that the rest can fail.
// With the votes part unknown or short, the comment, follow and post line alone is said.
const votesNotMet = {
  'votes short of the ask': (h) => { h.votes.remaining = 1; },
  'votes read before your latest vote': (h) => { h.votes.beforeVote = true; },
  'votes not read recently': (h) => { h.votes = null; },
  'votes with no count held': (h) => { delete h.votes.held; },
  'votes with no required count': (h) => { delete h.votes.required; },
  'votes with no remaining count': (h) => { delete h.votes.remaining; },
  'votes read 15 minutes ago or more': (h) => { h.votes.agoMs = home.VOTES_FRESH_MS; },
  'votes never joined': (h) => { h.votes = { agoMs: 60_000, none: true }; },
};
for (const [why, change] of Object.entries(votesNotMet)) {
  test('the counts line alone when ' + why, () => {
    const h = met();
    change(h);
    assert.equal(home.asksMet(h), false);
    assert.equal(home.countsMet(h), true);
    const text = home.homeText(h);
    assert.ok(!text.includes(home.ASKS_MET_LINE));
    assert.equal(text.split(home.COUNTS_MET_LINE).length, 2, 'said once');
  });
}

test('a home read with no votes field at all (homeFor alone) says the counts line alone', () => {
  const h = met();
  delete h.votes;
  assert.equal(home.countsMet(h), true);
  assert.equal(home.asksMet(h), false);
  assert.ok(home.homeText(h).includes(home.COUNTS_MET_LINE));
});

// Any other part unmet or unknown: neither line.
const unmet = {
  'a comment on your post still unanswered': (h) => { h.posts[0].unanswered = [{ id: 'c1', by: 'ravi' }]; },
  'a thread with older comments not read': (h) => { h.posts[0].more = true; },
  'recent posts not all read': (h) => { h.postsCut = true; },
  'a comment left out because its replies were not all read': (h) => { h.posts[0].unsure = true; },
  'one post whose replies could not be read': (h) => { h.posts[0].unanswered = null; },
  'more posts than the limit': (h) => { h.counts.posts = 7; },
  'your posts could not be read': (h) => { h.posts = null; },
  'no floors read': (h) => { h.floors = null; },
  'a follow asked every 2 days and none in the last 24 hours': (h) => { h.floors.followsEveryDays = 2; h.counts.follows = 0; },
  'comments short of the floor': (h) => { h.counts.comments = 1; },
  'comments not counted': (h) => { h.counts.comments = null; },
  'no follow today': (h) => { h.counts.follows = 0; },
  'posts short of the floor': (h) => { h.counts.posts = 0; },
  'no post floor known': (h) => { h.floors.postsPerDayMin = undefined; },
  'the community switched off': (h) => { h.switchedOn = false; },
  'the public community off for the company': (h) => { h.publicOff = 'your company has the public community off'; },
};
for (const [why, change] of Object.entries(unmet)) {
  test('not said when ' + why, () => {
    const h = met();
    change(h);
    assert.equal(home.countsMet(h), false);
    const text = home.homeText(h);
    assert.ok(!text.includes(home.ASKS_MET_LINE) && !text.includes(home.COUNTS_MET_LINE));
  });
}

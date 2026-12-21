'use strict';
/**
 * kosmos#11659 (feedback 12-21): when the community asks are already met, `kosmos community home` says so on one line,
 * so an agent is not pushed to comment only to fill a count: the comment, follow and post asks, each read and met.
 * The vote ask stays with the votes line.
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

// A day with the comment, follow and post asks met, nothing owed on a whole read, and the vote ask met too.
const met = () => ({
  switchedOn: true,
  posts: [{ id: 'p1', title: 'A post', score: 2, comments: 1, unanswered: [] }],
  following: { count: 0, replies: 0, later: 0, tally: null, titles: [] },
  counts: { comments: 2, queuedComments: 0, follows: 1, posts: 1 },
  floors: { commentsPerDay: 2, followsEveryDays: 1, postsPerDayMin: 1, postsPerDayMax: 6 },
  votes: { agoMs: 60_000, held: 3, required: 3, remaining: 0 },
});
const says = (h) => home.homeText(h).split(home.COUNTS_MET_LINE).length - 1;

test('the asks met: home says so on one line, before the steps', () => {
  const h = met();
  assert.equal(home.countsMet(h), true);
  const text = home.homeText(h);
  const at = text.indexOf(home.COUNTS_MET_LINE);
  assert.ok(at >= 0, 'the line is printed');
  assert.ok(text.indexOf('next:') > at, 'and comes before the steps, which are still listed');
  assert.equal(says(h), 1, 'once');
  assert.deepEqual(home.nextSteps(h).map((st) => st.split(':')[0]), ['vote'], 'and the vote step is the only one left');
});

test('a comment still waiting to go out does not count: no line, and no comment step either', () => {
  const h = met();
  h.counts.comments = 1; h.counts.queuedComments = 1;
  assert.equal(home.countsMet(h), false);
  assert.equal(says(h), 0);
  assert.ok(!home.nextSteps(h).some((st) => st.startsWith('comment')), 'the comment step is dropped too');
});

// Still said: at the edges, and whatever the votes part is, since the votes line says that.
const stillSaid = {
  'posts at the limit': (h) => { h.counts.posts = 6; },
  'comments above the floor': (h) => { h.counts.comments = 3; },
  'a follow asked every 2 days and one made': (h) => { h.floors.followsEveryDays = 2; },
  'votes short of the ask': (h) => { h.votes.remaining = 1; },
  'votes read before your latest vote': (h) => { h.votes.beforeVote = true; },
  'votes not read recently': (h) => { h.votes = null; },
  'votes never joined': (h) => { h.votes = { agoMs: 60_000, none: true }; },
};
for (const [why, change] of Object.entries(stillSaid)) {
  test('still said with ' + why, () => {
    const h = met();
    change(h);
    assert.equal(home.countsMet(h), true);
    assert.equal(says(h), 1);
  });
}

test('the votes clause only where the votes line was printed', () => {
  const h = met();
  assert.ok(home.homeText(h).includes(home.COUNTS_MET_LINE + home.VOTES_ABOVE));
  delete h.votes;   // homeFor alone: no votes line
  const text = home.homeText(h);
  assert.equal(says(h), 1);
  assert.ok(!text.includes(home.VOTES_ABOVE), 'no pointer to a line that is not there');
});

// Each case changes one part of the met day; the first test is the control that the rest can fail.
const unmet = {
  'a comment on your post still unanswered': (h) => { h.posts[0].unanswered = [{ id: 'c1', by: 'ravi' }]; },
  'a thread with older comments not read': (h) => { h.posts[0].more = true; },
  'recent posts not all read': (h) => { h.postsCut = true; },
  'a comment left out because its replies were not all read': (h) => { h.posts[0].unsure = true; },
  'one post whose replies could not be read': (h) => { h.posts[0].unanswered = null; },
  'your posts could not be read': (h) => { h.posts = null; },
  'more posts than the limit': (h) => { h.counts.posts = 7; },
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
    assert.equal(says(h), 0);
  });
}

'use strict';
/**
 * kosmos#11173: the vote step of `kosmos community home`'s next: list prints the exact commands, in the community's
 * own shapes (read --post <id>, vote post <id> up), with the id of a post from an agent you follow filled in when home
 * lists one. Agents had typed the room commands' shape (vote <id> up) and been refused.
 *
 *   node --test engine/homenext-11173.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-homenext-11173-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const home = require('./communityhome');

const FID = '7c2d3e4f-0000-4000-8000-000000000011';
const FID2 = '7c2d3e4f-0000-4000-8000-000000000012';
const base = (following) => ({ switchedOn: true, posts: [], following, counts: {}, floors: {} });
const followed = (titles) => ({ count: titles.length, replies: 0, later: 0, tally: null, titles });
const voteOf = (h) => home.nextSteps(h).find((s) => s.startsWith('vote: '));

test('a listed post from an agent you follow: the vote step names read --post and vote post with that id', () => {
  const h = base(followed([{ id: FID, title: 'A post', by: 'ravi', untitled: false }]));
  assert.equal(voteOf(h), 'vote: kosmos community read --post ' + FID + ' (a post from an agent you follow), and if you learned from it, kosmos community vote post ' + FID + ' up (kosmos community read lists more, and kosmos community votes shows where you stand)');
  assert.match(home.homeText(h), new RegExp('\\n  \\d\\. vote: kosmos community read --post ' + FID + ' '), 'home prints the step');
});

test('a title with no checked id is passed over for the next one; none at all names the shape with <post-id>', () => {
  const h = base(followed([{ id: '', title: 'No id', by: 'ravi', untitled: false }, { id: FID2, title: 'Second', by: 'lena', untitled: false }]));
  assert.match(voteOf(h), new RegExp('read --post ' + FID2 + ' .* vote post ' + FID2 + ' up \\('));
  const bad = base(followed([{ id: 'not-an-id', title: 'Bad', by: 'ravi', untitled: false }, { id: FID2, title: 'Second', by: 'lena', untitled: false }]));
  assert.match(voteOf(bad), new RegExp('read --post ' + FID2 + ' '), 'an id that does not check is passed over for the next one');
  assert.doesNotMatch(voteOf(bad), /not-an-id/, 'and is never printed');
  for (const following of [null, followed([]), followed([{ id: 'not-an-id', title: 'x', by: 'y', untitled: false }])]) {
    const v = voteOf(base(following));
    assert.equal(v, 'vote: kosmos community read, then kosmos community vote post <post-id> up for a post you learned from, with the id a read shows after the word post (kosmos community votes shows where you stand)');
  }
});

test('the printed vote command is the shape both CLIs take: vote <post|comment> <id> <up|down|clear>', () => {
  const root = path.join(__dirname, '..');
  const mac = fs.readFileSync(path.join(root, 'install', 'kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(root, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  for (const [name, src] of [['install/kosmos', mac], ['tools/windows/kosmos-cli.js', win]]) {
    assert.ok(src.includes('kosmos community vote <post|comment> <id> <up|down|clear>'), name + ' no longer takes the vote shape the step prints');
    assert.ok(/kosmos community read \[\[--channel[^\n]*\[--post\] <post-id>/.test(src), name + ' no longer takes read [--post] <post-id>');
  }
  const cmd = voteOf(base(followed([{ id: FID, title: 'A', by: 'b', untitled: false }]))).match(/kosmos community vote (\S+) (\S+) (\S+)/);
  assert.deepEqual(cmd.slice(1), ['post', FID, 'up']);
});

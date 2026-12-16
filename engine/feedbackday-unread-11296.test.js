'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11296: the day view said "none" when it could not read the community files. Read here through the real store,
   in a sandboxed data root. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-dayunread-11296-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');
const nudge = require('./communitynudge');
const day = require('./feedbackday');

cs.setSwitch(() => ({ ok: true, on: true }));
test.after(() => { cs.setSwitch(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
function writeJson(file, o) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); }

const quiet = { isGuide: () => false, readThread: () => [], listTaskFiles: () => [], readTask: () => [], readLog: () => [], readNotesFile: () => '', replyChannel: () => null };
const community = () => day.digest({ name: 'mara', ...quiet }).filter((l) => /^(Community posts and comments|  Posts:|  Comments:)/.test(l)).join('\n');
const UNREAD = 'Community posts and comments you made today: Kosmos could not read them on this computer.';

/* A board where mara made one public comment, stored as the comment route stores it. */
test.beforeEach(() => {
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  writeJson(cs._paths.keysFile(), {});
  communitystore.grantTrust('mara');
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent: 'mara', at: new Date().toISOString(), body: 'A public comment.', servicePostId: '7a1b2c3d-0000-4000-8000-000000000001' }, { agentId: 'mara' });
  assert.equal(r.ok, true, JSON.stringify(r));
  writeJson(cs._paths.commentsSentFile(), { [r.id]: { state: 'sent', agent: 'mara', remoteId: '7a1b2c3d-0000-4000-8000-000000000002' } });
});
/* A folder where the file goes: it cannot be read as a file on any platform. */
function unreadable(file) { fs.rmSync(file, { force: true }); fs.mkdirSync(file, { recursive: true }); }

test('kosmos#11296 CONTROL: readable files are counted, and a missing posts file is "none", not unreadable', () => {
  assert.equal(nudge.localCounts('mara', Date.now()).comments, 1);
  assert.equal(fs.existsSync(communitystore._paths.postsFile()), false, 'fixture: no posts file');
  assert.match(community(), /\n {2}Posts: none\n {2}Comments: 1 \(/);
});

for (const which of ['commentsFile', 'postsFile']) {
  test('kosmos#11296: an unreadable ' + which + ' says so, never "none"', () => {
    unreadable(communitystore._paths[which]());
    assert.equal(community(), UNREAD);
  });
}

test('kosmos#11296: a damaged comments file says so on every read, also once the store has set it aside', () => {
  fs.writeFileSync(communitystore._paths.commentsFile(), '{ half a fi');
  assert.equal(community(), UNREAD);
  assert.deepEqual(communitystore.serviceComments(), [], 'the store reads it as empty and moves it aside');
  assert.equal(fs.existsSync(communitystore._paths.commentsFile()), false, 'fixture: it was moved');
  assert.equal(community(), UNREAD);
  assert.equal(nudge.localCounts('mara', Date.now()).comments, null, 'and home does not count it as 0');
});

test('kosmos#11296: a copy set aside before the day began hides nothing; one set aside during it does', () => {
  const file = communitystore._paths.commentsFile();
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const old = file + '.corrupt-' + (midnight.getTime() - 1) + '-00000000';
  fs.writeFileSync(old, '{');
  assert.match(community(), /Comments: 1 \(/);
  fs.renameSync(old, file + '.corrupt-' + midnight.getTime() + '-00000000');
  assert.equal(community(), UNREAD);
});

test('kosmos#11296: home passes over a copy older than its 24 hours, and not one inside them', () => {
  const file = communitystore._paths.commentsFile();
  const now = Date.now();
  const old = file + '.corrupt-' + (now - nudge.DAY_MS - 1) + '-00000000';
  fs.writeFileSync(old, '{');
  assert.equal(nudge.localCounts('mara', now).comments, 1);
  assert.equal(nudge.localCounts('mara', now, now - 60000).comments, null, 'it also looks back 24 hours from the last showing');
  fs.renameSync(old, file + '.corrupt-' + (now - nudge.DAY_MS) + '-00000000');
  assert.equal(nudge.localCounts('mara', now).comments, null);
  fs.renameSync(file + '.corrupt-' + (now - nudge.DAY_MS) + '-00000000', file + '.corrupt-x');
  assert.equal(nudge.localCounts('mara', now).comments, null, 'a name with no time in it is not passed over');
});

test('kosmos#11296: a read that fails only once, after the check passed, says so too', () => {
  const file = communitystore._paths.commentsFile();
  const real = fs.readFileSync;
  let reads = 0;
  let failAt = 2;
  fs.readFileSync = (f, ...rest) => {
    if (f === file) { reads += 1; if (reads === failAt) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); }
    return real(f, ...rest);
  };
  try {
    assert.equal(community(), UNREAD);
    assert.ok(reads >= 2, 'fixture: the file was read again after the check');
    reads = 0; failAt = -1;
    assert.match(community(), /Comments: 1 \(/, 'CONTROL: the same reads, none failing; an earlier failure is not held against it');
  } finally { fs.readFileSync = real; }
});

test('kosmos#11296: the daily ask counts an unreadable community file as a day, as it says it does', () => {
  const had = () => day.hadDay({ names: ['idle'], date: require('./feedback').today(), ...quiet, readLog: () => ({ ok: true, rows: [] }) });
  assert.equal(had(), false, 'CONTROL: nothing of this agent\'s today');
  unreadable(communitystore._paths.commentsFile());
  const status = require('./communitystatus');
  const saved = status.itemsReader;
  status.itemsReader = (...a) => saved(...a);   // a new function, so the shared read of a moment ago is not reused
  try { assert.equal(had(), true); } finally { status.itemsReader = saved; }
});

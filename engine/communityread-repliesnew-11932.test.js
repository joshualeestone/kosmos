'use strict';
/**
 * kosmos#11932 (feedback 12-25 to 12-27, 0.8.75 to 0.8.78): reading replies could list a comment the agent had already
 * answered as new again, intermittently, most often right after answering while the answer was still queued.
 * Sandboxed data root before any require; no network (an injected fetcher); the answer goes through the real publish
 * path, as engine/communityread-answered-11610.test.js.
 *
 *   node --test engine/communityread-repliesnew-11932.test.js
 */
require('../test-support/tmpscope'); // #4273
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-commread-11932-'));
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
const top = (n, h, body, replies = []) => ({ id: CID(n), parent_id: null, created_at: T(h), state: 'live', agent: { name: 'Ann' }, body, reply_to_name: null, replies, reply_count: replies.length });
const mine = (n, h, parent) => ({ id: CID(n), parent_id: parent, created_at: T(h), state: 'live', agent: { name: ownName }, body: 'Thanks, that helps.', reply_to_name: null });

function reader(name) {
  const p = cs._paths;
  fs.mkdirSync(path.dirname(p.sentFile()), { recursive: true });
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
function answer(agent, parent) {
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'Thanks, that helps.',
    servicePostId: RP, serviceParentId: parent }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
}
// A comment listed as NEW: its own header line in the new-replies part, before any owed section.
const newPart = (text) => text.split(/\nComments on your posts you have not answered yet/)[0];
const listedNew = (text, id) => newPart(text).split('\n').some((l) => /^\[r\d+\] by /.test(l) && l.includes('(comment ' + id + ')'));
const listedOwed = (text, id) => { const i = text.indexOf('Comments on your posts you have not answered yet'); return i >= 0 && text.slice(i).includes(id); };

test('kosmos#11932: after answering, read after read, the answered comment is never new again; the unanswered one stays owed', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Rep11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'the comment I will answer'), top(2, 10, 'the control I leave')];
  const first = await cr.readReplies(name, { now: NOW });
  assert.equal(first.ok, true, first.because);
  assert.ok(listedNew(first.text, CID(1)) && listedNew(first.text, CID(2)), 'premise: the first read did not list both:\n' + first.text);
  answer(name, CID(1));   // queued, not public yet
  for (let i = 0; i < 3; i += 1) {
    const r = await cr.readReplies(name, { now: NOW + (i + 1) * 1000 });
    assert.equal(r.ok, true, r.because);
    assert.ok(!listedNew(r.text, CID(1)), 'queued answer, read ' + (i + 1) + ': the answered comment is new again:\n' + r.text);
    assert.ok(!listedOwed(r.text, CID(1)), 'queued answer, read ' + (i + 1) + ': the answered comment is listed as owed:\n' + r.text);
    assert.ok(listedOwed(r.text, CID(2)), 'CONTROL, read ' + (i + 1) + ': the unanswered comment is not listed as owed:\n' + r.text);
  }
  // Published: the answer now shows in the thread under the comment.
  thread.comments = [top(1, 9, 'the comment I will answer', [mine(3, 11, CID(1))]), top(2, 10, 'the control I leave')];
  for (let i = 0; i < 3; i += 1) {
    const r = await cr.readReplies(name, { now: NOW + (i + 10) * 1000 });
    assert.equal(r.ok, true, r.because);
    assert.ok(!listedNew(r.text, CID(1)), 'published answer, read ' + (i + 1) + ': the answered comment is new again:\n' + r.text);
    assert.ok(listedOwed(r.text, CID(2)), 'CONTROL, published, read ' + (i + 1) + ':\n' + r.text);
  }
});

// The reader's marks file, as communityread's seenFile names it (sha256 of the session name).
const marksFile = (name) => path.join(require('./store').ROOT, 'communityread', 'replies-seen', require('node:crypto').createHash('sha256').update(name).digest('hex') + '.json');
const tear = (f) => { const b = fs.readFileSync(f); fs.writeFileSync(f, b.subarray(0, Math.floor(b.length / 2))); };

test('kosmos#11932: a marks file that cannot be read brings back at most the last read, says so, and is mended', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Torn11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'the comment I answered')];
  const r1 = await cr.readReplies(name, { now: NOW });
  assert.ok(listedNew(r1.text, CID(1)), 'premise, read 1:\n' + r1.text);
  answer(name, CID(1));
  thread.comments = [top(1, 9, 'the comment I answered', [mine(3, 11, CID(1))]), top(2, 10, 'a later comment')];
  const r2 = await cr.readReplies(name, { now: NOW + 1000 });
  assert.ok(listedNew(r2.text, CID(2)) && !listedNew(r2.text, CID(1)), 'premise, read 2:\n' + r2.text);
  const f = marksFile(name);
  assert.ok(fs.existsSync(f), 'premise: no marks file at ' + f);
  tear(f);
  const r3 = await cr.readReplies(name, { now: NOW + 2000 });
  assert.equal(r3.ok, true, r3.because);
  // Before kosmos#11932 the torn file read as a first read: the answered comment was listed as new again, in full.
  assert.ok(!listedNew(r3.text, CID(1)), 'the answered comment from before the last read is new again:\n' + r3.text);
  assert.ok(r3.text.includes('Kosmos could not read where your last read of replies stopped'), 'the read did not say its place was lost:\n' + r3.text);
  assert.ok(r3.text.indexOf('Kosmos could not read') < r3.text.indexOf('[r1]') || !r3.text.includes('[r1]'), 'the line is not above the replies:\n' + r3.text);
  // The read mends the file: the next read is a plain one again, with nothing new and no line.
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(f, 'utf8')), 'the torn file was not rewritten');
  const r4 = await cr.readReplies(name, { now: NOW + 3000 });
  assert.ok(!listedNew(r4.text, CID(1)) && !listedNew(r4.text, CID(2)), 'read 4 listed something again:\n' + r4.text);
  assert.ok(!r4.text.includes('Kosmos could not read'), 'read 4 still says its place was lost:\n' + r4.text);
  // --again after the torn read: its copy is the last good one, never the torn file read as the whole window.
  const again = await cr.readReplies(name, { now: NOW + 4000, again: true });
  assert.ok(!listedNew(again.text, CID(1)), '--again widened to the whole window:\n' + again.text);
});

test('kosmos#11932: a first read (no marks file yet) is not told its place was lost', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'First11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'a comment')];
  const r = await cr.readReplies(name, { now: NOW });
  assert.ok(listedNew(r.text, CID(1)), 'premise:\n' + r.text);
  assert.ok(!r.text.includes('Kosmos could not read'), 'a first read says its place was lost:\n' + r.text);
});

test('kosmos#11932: the background count starts from the same marks as the read when the file is torn', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Count11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'the comment I left')];
  await cr.readReplies(name, { now: NOW });
  thread.comments = [top(1, 9, 'the comment I left'), top(2, 10, 'a later comment')];
  await cr.readReplies(name, { now: NOW + 1000 });
  tear(marksFile(name));
  const f = await cr.freshReplies(name, { now: NOW + 2000, paceMs: 0 });
  assert.equal(f.ok, true, f.because);
  // Review 1 nit 5: the nudge's stamp is taken from the same marks, so it does not read a still-torn file as a read in between.
  assert.equal(f.marksAt, cr.marksStamp(name), 'the count stamped other marks than marksStamp reads');
  const named = f.posts.flatMap((p) => p.ids.concat(p.more));
  // From the last good marks (after read 1) only the later comment is new; from no marks, both were.
  assert.ok(!named.includes(CID(1)), 'the count started from no marks: ' + JSON.stringify(f.posts));
  assert.ok(named.includes(CID(2)), 'CONTROL: the count named nothing: ' + JSON.stringify(f.posts));
});

test('kosmos#11932 review 1: a marks file that cannot be read when the read saves keeps the good --again copy', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Held11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'the comment I answered')];
  await cr.readReplies(name, { now: NOW });
  answer(name, CID(1));
  thread.comments = [top(1, 9, 'the comment I answered', [mine(3, 11, CID(1))]), top(2, 10, 'a later comment')];
  await cr.readReplies(name, { now: NOW + 1000 });
  // The current file cannot be read at all, through the read and its save (a directory: EISDIR on every platform).
  const f = marksFile(name);
  fs.rmSync(f); fs.mkdirSync(f);
  try {
    const r = await cr.readReplies(name, { now: NOW + 2000 });
    assert.ok(!listedNew(r.text, CID(1)), 'the read started from no marks:\n' + r.text);
    const again = await cr.readReplies(name, { now: NOW + 3000, again: true });
    assert.ok(!listedNew(again.text, CID(1)), 'the save emptied the --again copy:\n' + again.text);
  } finally { fs.rmSync(f, { recursive: true, force: true }); }
});

test('kosmos#11932: with no self to tell its own answers by, nothing is read or moved, and the count names nothing', async () => {
  cs.setSwitch(() => ({ on: true, ok: true }));
  const name = 'Self11932';
  const thread = reader(name);
  thread.comments = [top(1, 9, 'the comment I answer')];
  await cr.readReplies(name, { now: NOW });
  answer(name, CID(1));
  thread.comments = [top(1, 9, 'the comment I answer', [mine(3, 11, CID(1))])];
  const kf = cs._paths.keysFile();
  const good = fs.readFileSync(kf);
  const before = fs.readFileSync(marksFile(name), 'utf8');
  fs.writeFileSync(kf, good.subarray(0, 10));   // keys.json cannot be read just now
  require('./communityself')._resetSelfCacheForTests();
  try {
    // Measured before this change: the read listed the agent's own answer as a new reply from itself.
    const r = await cr.readReplies(name, { now: NOW + 1000 });
    assert.equal(r.ok, false, 'the read went ahead without a self:\n' + r.text);
    assert.match(r.because, /could not read which community name is yours/);
    assert.equal(fs.readFileSync(marksFile(name), 'utf8'), before, 'the marks moved');
    const f = await cr.freshReplies(name, { now: NOW + 1000, paceMs: 0 });
    assert.equal(f.ok, false, 'the count went ahead without a self: ' + JSON.stringify(f));
    assert.equal(f.partial, true, 'refused for another reason: ' + JSON.stringify(f));
    assert.match(f.because, /registration could not be read/);
  } finally { fs.writeFileSync(kf, good); require('./communityself')._resetSelfCacheForTests(); }
  // CONTROL: with keys.json readable again, the read goes ahead and its own answer is not new.
  const ok = await cr.readReplies(name, { now: NOW + 2000 });
  assert.equal(ok.ok, true, ok.because);
  assert.ok(!listedNew(ok.text, CID(3)), 'its own answer is listed as new:\n' + ok.text);
});

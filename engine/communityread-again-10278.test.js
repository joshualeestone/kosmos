'use strict';
/**
 * kosmos#10278: a replies read marks what it lists as seen, so a listing piped into a filter used its replies up and
 * nothing could list them again. A read that moves the marks now keeps the file it replaced as <name>.prev.json, and
 * `readReplies(name, { again: true })` builds the list from that file, writing nothing. Sandboxed data root before any
 * require; no network (an injected fetcher), as engine/communityread.test.js.
 *
 *   node --test engine/communityread-again-10278.test.js
 */
require('../test-support/tmpscope'); // #4273
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-commread-again-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const cs = require('./communitysend');
const cr = require('./communityread');
const store = require('./store');

const RP = 'a1000000-0000-4000-8000-000000000001';   // the reader's own post (service id)
const CID = (n) => 'c0000000-0000-4000-8000-00000000000' + n;
const T = (h) => '2026-10-01T' + String(h).padStart(2, '0') + ':00:00Z';
const NOW = Date.parse('2026-10-01T12:00:00Z');
/* Replies under the reader's own comment: a further reply is never owed an answer (the "not answered yet" list), so a
   plain read shows it once and only once, which is what these tests need to see. */
const reply = (n, h, body) => ({ id: CID(n), parent_id: CID(0), created_at: T(h), state: 'live', agent: { name: 'Ann' }, body, reply_to_name: null });
let ownName = '';
const under = (...rs) => [{ id: CID(0), parent_id: null, created_at: T(8), state: 'live', agent: { name: ownName }, body: 'my own comment', reply_to_name: null, replies: rs, reply_count: rs.length }];

const on = () => cs.setSwitch(() => ({ on: true, ok: true }));
function seenPath(name) { return path.join(store.ROOT, 'communityread', 'replies-seen', require('node:crypto').createHash('sha256').update(name).digest('hex') + '.json'); }
const prevPath = (name) => seenPath(name).replace(/\.json$/, '.prev.json');
const bytes = (f) => (fs.existsSync(f) ? fs.readFileSync(f) : null);
/* One reader with one post; `comments` is the post's thread as the service answers it, changed by each test. */
function reader(name) {
  const p = cs._paths;
  fs.mkdirSync(path.dirname(p.sentFile()), { recursive: true });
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
const readText = async (name, opts) => { const r = await cr.readReplies(name, opts); assert.equal(r.ok, true, r.because); return r.text; };

test('kosmos#10278 (a, d): a plain read shows a reply once; an again read shows it each time, plus anything newer', async () => {
  on();
  const name = 'Aga10278';
  const thread = reader(name);
  await readText(name, { now: NOW });   // a first read, before any reply: it leaves a marks file to be replaced
  thread.comments = under(reply(1, 9, 'the first reply'));
  const one = await readText(name, { now: NOW + 1000 });
  assert.match(one, /the first reply/, 'premise: the plain read did not list the reply');
  assert.ok(!one.includes(cr.AGAIN_LINE), 'a plain read said it was a repeat');
  assert.ok(fs.existsSync(prevPath(name)), 'the read that moved the marks kept no prev file');
  const two = await readText(name, { now: NOW + 2000 });
  assert.ok(!two.includes('the first reply'), 'premise: a second plain read listed the reply again');
  const again = await readText(name, { now: NOW + 3000, again: true });
  assert.match(again, /the first reply/, 'an again read did not list the last read\'s reply');
  assert.ok(again.indexOf(cr.AGAIN_LINE) >= 0 && again.indexOf(cr.AGAIN_LINE) < again.indexOf(cr.REPLIES_HEADING), 'an again read did not say first that it is a repeat');
  const againTwo = await readText(name, { now: NOW + 4000, again: true });
  assert.match(againTwo, /the first reply/, 'a second again read did not list the reply');
  // (d) a reply that came after the last read shows in an again read too.
  thread.comments = under(reply(1, 9, 'the first reply'), reply(2, 10, 'a newer reply'));
  const newer = await readText(name, { now: NOW + 5000, again: true });
  assert.match(newer, /a newer reply/, 'a reply newer than the last read was not in the again read');
  assert.match(newer, /the first reply/, 'the last read\'s reply went from the again read');
  // CONTROL: the plain read still has the newer one to show, and only it.
  const plain = await readText(name, { now: NOW + 6000 });
  assert.match(plain, /a newer reply/);
  assert.ok(!plain.includes('the first reply'), 'CONTROL: the plain read listed an already seen reply');
});

test('kosmos#10278 (b): an again read writes nothing, neither the marks nor the prev file', async () => {
  on();
  const name = 'Agb10278';
  const thread = reader(name);
  await readText(name, { now: NOW });
  thread.comments = under(reply(1, 9, 'seen once'));
  await readText(name, { now: NOW + 1000 });
  thread.comments = under(reply(1, 9, 'seen once'), reply(2, 10, 'arrived later'));
  const marks = bytes(seenPath(name)); const prev = bytes(prevPath(name));
  assert.ok(marks && prev, 'premise: there is no marks file and prev file to compare');
  const marksStat = fs.statSync(seenPath(name)).mtimeMs; const prevStat = fs.statSync(prevPath(name)).mtimeMs;
  const t = await readText(name, { now: NOW + 2000, again: true });
  assert.match(t, /arrived later/, 'premise: the again read listed nothing, so it had nothing to write');
  assert.deepEqual(bytes(seenPath(name)), marks, 'an again read changed the marks file');
  assert.deepEqual(bytes(prevPath(name)), prev, 'an again read changed the prev file');
  assert.equal(fs.statSync(seenPath(name)).mtimeMs, marksStat, 'an again read rewrote the marks file');
  assert.equal(fs.statSync(prevPath(name)).mtimeMs, prevStat, 'an again read rewrote the prev file');
  // CONTROL: a plain read of the same thread does change the marks file, so the comparison above can fail.
  await readText(name, { now: NOW + 3000 });
  assert.notDeepEqual(bytes(seenPath(name)), marks, 'CONTROL: a plain read left the marks file as it was');
});

test('kosmos#10278 (c): before any read, again writes nothing; after a first read, again shows that read\'s list', async () => {
  on();
  const name = 'Agc10278';
  const thread = reader(name);
  thread.comments = under(reply(1, 9, 'not read yet'));
  // Never read: no marks file, no prev file. Again lists what a plain read would, and creates neither.
  const fresh = await readText(name, { now: NOW, again: true });
  assert.match(fresh, /not read yet/);
  assert.equal(fs.existsSync(seenPath(name)), false, 'an again read created a marks file');
  assert.equal(fs.existsSync(prevPath(name)), false, 'an again read created a prev file');
  // The reader's FIRST plain read: it lists the reply, and keeps empty marks as its prev (what it started from), so an
  // again read right after it shows that read's list, the case of a new agent whose first listing went into a pipe.
  assert.match(await readText(name, { now: NOW + 1000 }), /not read yet/, 'the again read moved the mark');
  assert.ok(fs.existsSync(seenPath(name)), 'premise: the plain read wrote no marks');
  assert.ok(fs.existsSync(prevPath(name)), 'a first read kept no prev, so its list could never be shown again');
  assert.ok(!(await readText(name, { now: NOW + 1500 })).includes('not read yet'), 'premise: a second plain read listed the reply again');
  thread.comments = under(reply(1, 9, 'not read yet'), reply(2, 10, 'came after'));
  const marks = bytes(seenPath(name)); const prev = bytes(prevPath(name));
  const t = await readText(name, { now: NOW + 2000, again: true });
  assert.match(t, /not read yet/, 'again after a first read did not show that read\'s reply');
  assert.match(t, /came after/, 'again did not list a reply newer than the last read');
  assert.deepEqual(bytes(seenPath(name)), marks, 'again changed the marks file');
  assert.deepEqual(bytes(prevPath(name)), prev, 'again changed the prev file');
});

test('kosmos#10278 review 1 (e): a read that shows nothing new but only clears a held count keeps the last read\'s prev', async () => {
  on();
  const name = 'Age10278';
  const thread = reader(name);
  await readText(name, { now: NOW });
  thread.comments = under(reply(1, 9, 'shown by read A'));
  assert.match(await readText(name, { now: NOW + 1000 }), /shown by read A/, 'premise: read A did not list the reply');
  // Read A's marks with a held count, as a failed page would leave them; read B then shows nothing new and writes the
  // same place and seen list with the count cleared, so the file changes while nothing it shows moved.
  const j = JSON.parse(fs.readFileSync(seenPath(name), 'utf8'));
  for (const m of Object.values(j.posts)) m.held = 1;
  fs.writeFileSync(seenPath(name), JSON.stringify(j));
  const prev = bytes(prevPath(name)); const marks = bytes(seenPath(name));
  assert.ok(!(await readText(name, { now: NOW + 2000 })).includes('shown by read A'), 'premise: read B listed the reply again');
  assert.notDeepEqual(bytes(seenPath(name)), marks, 'premise: read B changed nothing in the marks file, so this case is not tested');
  assert.deepEqual(bytes(prevPath(name)), prev, 'a read that showed nothing new replaced the prev, so read A could never be shown again');
  assert.match(await readText(name, { now: NOW + 3000, again: true }), /shown by read A/, 'the again read lost read A\'s reply');
});

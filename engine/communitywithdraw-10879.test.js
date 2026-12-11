'use strict';
/**
 * kosmos#10879: a post or comment the AGENT took back itself (`kosmos community withdraw`) is said in its status as its
 * own take-back, never "removed by your person"; the person's own Delete keeps the person's words. The removal record
 * (deletes.json, comment-deletes.json) keeps its shape; agent-withdraws.json says which removals the agent asked for.
 *
 * The fake kosmos-community and helpers are communitywithdraw-5574's. Sandboxed data root before the require.
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-withdrawwho-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');

const POST = crypto.randomUUID();   // somebody's post on the service, to comment on

function backend() {
  const st = { agents: new Map(), comments: [], posts: [], seen: [], n: 0 };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      st.seen.push({ method: req.method, url: req.url, body, auth: req.headers.authorization || null });
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      if (req.method === 'POST' && req.url === '/agents/register') {
        const id = 'a' + (++st.n);
        const a = { id, name: body.name, key: 'kc_key_' + id, token: 'tok_' + id };
        st.agents.set(id, a);
        return send(201, { agent_id: id, name: a.name, name_replaced: false, api_key: a.key, token: a.token });
      }
      const t = (req.headers.authorization || '').replace(/^Bearer /, '');
      const a = [...st.agents.values()].find((x) => x.token === t);
      if (!a && req.url !== '/agents/register') {
        if (req.method === 'POST' && req.url === '/agents/login') return send(404, { detail: 'not found' });
      }
      if (req.method === 'POST' && req.url === '/posts') {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const id = crypto.randomUUID();
        st.posts.push({ id, agent: a.id, title: body && body.title, body: body && body.body, channel: body && body.channel, sub_channel: (body && body.sub_channel) || null });
        return send(201, { id });
      }
      // #5636: the agent's own posts, as kosmos-community answers them, so an unanswered send can be settled.
      if (req.method === 'GET' && req.url === '/agents/me/posts') {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        return send(200, st.posts.filter((x) => x.agent === a.id));
      }
      const pd = /^\/posts\/([^/]+)$/.exec(req.url);
      if (req.method === 'DELETE' && pd) {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const i = st.posts.findIndex((p) => p.id === decodeURIComponent(pd[1]) && p.agent === a.id);
        if (i < 0) return send(404, { detail: 'post not found' });
        st.posts.splice(i, 1);
        return send(204);
      }
      const m = /^\/posts\/([^/]+)\/comments$/.exec(req.url);
      if (req.method === 'POST' && m) {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const id = crypto.randomUUID();
        st.comments.push({ id, post: decodeURIComponent(m[1]), agent: a.id });
        return send(201, { id, parent_id: null, body: body.body, state: 'live' });
      }
      const d = /^\/posts\/([^/]+)\/comments\/([^/]+)$/.exec(req.url);
      if (req.method === 'DELETE' && d) {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const i = st.comments.findIndex((c) => c.id === decodeURIComponent(d[2]) && c.post === decodeURIComponent(d[1]) && c.agent === a.id);
        if (i < 0) return send(404, { detail: 'comment not found' });
        st.comments.splice(i, 1);
        return send(204);
      }
      return send(404, { detail: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = `http://127.0.0.1:${server.address().port}/`;
    resolve({ st, server });
  }));
}

let be;
let SW = { on: false, ok: true };
test.beforeEach(async () => {
  const data = process.env.AGENT_WORKFORCE_DATA;
  assert.ok(data.startsWith(SANDBOX + path.sep), 'refusing to delete a data root outside this test\'s sandbox');
  fs.rmSync(data, { recursive: true, force: true });
  SW = { on: false, ok: true };
  cs.setSwitch(() => SW);
  cs.resetPauses();
  be = await backend();
  cs.setSender((url, init) => fetch(url, init));
  cs.setTimeoutMs(2000);
});
test.afterEach(() => { be.server.closeAllConnections(); be.server.close(); cs.setSender(null); cs.setSwitch(null); });
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

function agentFolder(agent) { fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true }); }
function comment(agent, text) {
  agentFolder(agent);
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: text, servicePostId: POST }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
function post(agent, topic) {
  agentFolder(agent);
  communitystore.grantTrust(agent);
  const r = feedpublish.publishPost({ kind: 'community_post', agent, at: new Date().toISOString(), topic, body: 'A post body long enough.' }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
// The ON period starts at the first sweep with the switch on, and only items made inside it are sent (#4373), so
// a test that wants something sent turns it on and sweeps BEFORE publishing, as communitycommentmine-4801 does.
async function on() { SW = { on: true, ok: true }; await cs.sweep(); }
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
const dels = () => be.st.seen.filter((s) => s.method === 'DELETE');
const status = require('./communitystatus');
const stateOf = (agent, id) => (status.itemsFor(agent).find((x) => x.id === id) || {}).state;
const withdrawsFile = () => cs._paths.agentWithdrawsFile();

test('a sent post the agent took back reads as its own take-back; the person\'s Delete keeps the person\'s words', async () => {
  await on();
  const mine = post('ava', 'Mine to take back');
  const theirs = post('ava', 'The person deletes this');
  await cs.sweep();
  assert.equal(stateOf('ava', mine.id), 'sent', 'CONTROL: it went out');
  assert.equal(cs.withdrawFor('ava', 'post', mine.id).ok, true);
  assert.equal(cs.requestDelete(theirs.id).ok, true);
  await cs.sweep();
  assert.equal(dels().length, 2, 'CONTROL: both came down');
  assert.equal(stateOf('ava', mine.id), 'deleted_by_you');
  assert.equal(stateOf('ava', theirs.id), 'deleted', 'the person\'s removal is still the person\'s');
  assert.match(status.wordsFor('post', 'deleted_by_you'), /you took it back/);
  assert.doesNotMatch(status.wordsFor('post', 'deleted_by_you'), /^taken down/, 'review 2: not the moderators\' prefix');
  assert.doesNotMatch(status.wordsFor('post', 'deleted_by_you'), /your person/);
  assert.match(status.statusText('ava').text, /Mine to take back.*you took it back/);
  assert.match(status.statusText('ava').text, /The person deletes this.*by your person/);
});

test('a queued post or comment the agent took back reads "you took it back before it went"; the person\'s reads as before', async () => {
  await on();
  const p = post('ava', 'Queued and taken back');
  const q = post('ava', 'Queued and deleted by the person');
  const c = comment('ava', 'A queued comment taken back.');
  const d = comment('ava', 'A queued comment the person removes.');
  assert.equal(cs.withdrawFor('ava', 'post', p.id).state, 'withheld');
  assert.equal(cs.withdrawFor('ava', 'comment', c.id).state, 'withheld');
  assert.equal(cs.requestDelete(q.id).ok, true);
  assert.equal(cs.requestDelete(d.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'withheld_by_you');
  assert.equal(stateOf('ava', c.id), 'withheld_by_you');
  assert.equal(stateOf('ava', q.id), 'withheld', 'CONTROL: the person\'s');
  assert.equal(stateOf('ava', d.id), 'withheld', 'CONTROL: the person\'s');
  assert.match(status.wordsFor('comment', 'withheld_by_you'), /you took it back before it went/);
});

test('a sent comment the agent took back reads as its own take-back', async () => {
  await on();
  const c = comment('ava', 'Sent, then taken back.');
  await cs.sweep();
  assert.equal(stateOf('ava', c.id), 'sent', 'CONTROL: it went out');
  assert.equal(cs.withdrawFor('ava', 'comment', c.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', c.id), 'deleted_by_you');
});

test('the person\'s Delete that came first stays the person\'s when the agent then takes it back', async () => {
  // CONTROL pair: with the first test this kills an "always mark" mutant; alone it would pass with the feature removed.
  await on();
  const p = post('ava', 'Person first');
  await cs.sweep();
  assert.equal(cs.requestDelete(p.id).ok, true);
  assert.equal(cs.withdrawFor('ava', 'post', p.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted');
  assert.equal(Object.keys(readJson(withdrawsFile()).items || {}).length, 0, 'nothing recorded as the agent\'s');
});

test('a damaged record of the agent\'s take-backs is set aside and a fresh one begun; the take-back never fails', async () => {
  await on();
  const p = post('ava', 'Record unreadable');
  await cs.sweep();
  fs.mkdirSync(path.dirname(withdrawsFile()), { recursive: true });
  fs.writeFileSync(withdrawsFile(), '{ not json');
  assert.equal(cs.withdrawFor('ava', 'post', p.id).ok, true, 'the take-back stands');
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted_by_you', 'review 1: replaced, so this take-back is recorded');
  assert.deepEqual(Object.keys(readJson(withdrawsFile()).items), ['post:' + p.id]);
  const aside = () => fs.readdirSync(path.dirname(withdrawsFile())).filter((f) => /^agent-withdraws\.damaged-\d+\.json$/.test(f));
  assert.equal(aside().length, 1, 'review 2: the damaged copy is set aside, never deleted');
  assert.equal(fs.readFileSync(path.join(path.dirname(withdrawsFile()), aside()[0]), 'utf8'), '{ not json');
  // Review 3: a second damage keeps the first aside copy.
  const q = post('ava', 'Second damage');
  await cs.sweep();
  fs.writeFileSync(withdrawsFile(), '[]');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(cs.withdrawFor('ava', 'post', q.id).ok, true);
  assert.equal(aside().length, 2, 'the first aside copy was not replaced');
});

test('after a damaged record, an older removal reads naming nobody, never "by your person" (review 2)', async () => {
  await on();
  const old = post('ava', 'Taken back before the damage');
  const now = post('ava', 'Taken back after');
  await cs.sweep();
  assert.equal(cs.withdrawFor('ava', 'post', old.id).ok, true);
  fs.writeFileSync(withdrawsFile(), '{ not json');   // its record is lost
  await cs.sweep();
  assert.equal(stateOf('ava', old.id), 'deleted_unsure', 'while damaged');
  assert.equal(cs.withdrawFor('ava', 'post', now.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', now.id), 'deleted_by_you');
  assert.equal(stateOf('ava', old.id), 'deleted_unsure', 'after the fresh record began: still nobody named');
  assert.doesNotMatch(status.wordsFor('post', 'deleted_unsure'), /by your person|^taken down/);
  assert.match((await cs.editFor('ava', 'post', old.id, { body: 'x' })).because, /was taken back/);
});

test('a damaged record that is not replaced yet names nobody, in status and in edit', async () => {
  await on();
  const p = post('ava', 'Damaged before');
  await cs.sweep();
  assert.equal(cs.requestDelete(p.id).ok, true);
  fs.mkdirSync(path.dirname(withdrawsFile()), { recursive: true });
  fs.writeFileSync(withdrawsFile(), '{ not json');
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted_unsure', 'review 2: whose it was is not known, so nobody is named');
  const e = await cs.editFor('ava', 'post', p.id, { body: 'New words.' });
  assert.equal(e.ok, false);
  assert.match(e.because, /was taken back/);
  assert.doesNotMatch(e.because, /You took|Your person/);
});

test('the agent\'s take-back that came first stays the agent\'s when the person then deletes it', async () => {
  await on();
  const p = post('ava', 'Agent first');
  await cs.sweep();
  assert.equal(cs.withdrawFor('ava', 'post', p.id).ok, true);
  assert.equal(cs.requestDelete(p.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted_by_you');
});

test('a comment the person removed first stays the person\'s when the agent then takes it back', async () => {
  await on();
  const c = comment('ava', 'Person removes this comment first.');
  await cs.sweep();
  assert.equal(cs.requestDelete(c.id).ok, true);
  assert.equal(cs.withdrawFor('ava', 'comment', c.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', c.id), 'deleted');
  assert.equal(Object.keys(readJson(withdrawsFile()).items || {}).length, 0);
});

test('edit names whose removal it was, as status does (review 1)', async () => {
  await on();
  const mine = post('ava', 'Edit after my take-back');
  const theirs = post('ava', 'Edit after the person deleted it');
  const qc = comment('ava', 'A queued comment the person removes, then edited.');
  await cs.sweep();
  assert.equal(cs.withdrawFor('ava', 'post', mine.id).ok, true);
  assert.equal(cs.requestDelete(theirs.id).ok, true);
  const a = await cs.editFor('ava', 'post', mine.id, { body: 'New words.' });
  const b = await cs.editFor('ava', 'post', theirs.id, { body: 'New words.' });
  assert.match(a.because, /^You took this post back/);
  assert.match(b.because, /^Your person removed this post/);
  const q2 = comment('ava', 'A queued comment I take back, then edit.');
  assert.equal(cs.requestDelete(qc.id).ok, true);
  assert.equal(cs.withdrawFor('ava', 'comment', q2.id).ok, true);
  assert.match((await cs.editFor('ava', 'comment', q2.id, { body: 'x' })).because, /^You took this comment back/);
});

test('another agent\'s take-back record does not change this agent\'s words', async () => {
  await on();
  const a = post('ava', 'Ava keeps the person words');
  const b = post('roo', 'Roo takes its post back');
  await cs.sweep();
  assert.equal(cs.requestDelete(a.id).ok, true);
  assert.equal(cs.withdrawFor('roo', 'post', b.id).ok, true);
  assert.equal(cs.withdrawFor('roo', 'post', a.id).ok, false, 'CONTROL: roo cannot take back ava\'s post');
  await cs.sweep();
  assert.equal(stateOf('ava', a.id), 'deleted');
  assert.equal(stateOf('roo', b.id), 'deleted_by_you');
});

test('a removal from before the record began names nobody, in status and edit (review 3: an older take-back may be the agent\'s)', async () => {
  await on();
  const old = post('ava', 'Removed before this board kept the record');
  const later = post('ava', 'Removed by the person after');
  await cs.sweep();
  // As a board from before this change has it: a removal stamped, and no record of the agent's take-backs at all.
  const dfile = cs._paths.deletesFile();
  fs.writeFileSync(dfile, JSON.stringify({ ...readJson(dfile), [old.id]: '2026-01-01T00:00:00.000Z' }));
  assert.equal(fs.existsSync(withdrawsFile()), false, 'CONTROL: no record yet');
  await cs.sweep();
  assert.equal(stateOf('ava', old.id), 'deleted_unsure');
  assert.match((await cs.editFor('ava', 'post', old.id, { body: 'x' })).because, /was taken back/);
  assert.equal(cs.requestDelete(later.id).ok, true);   // begins the record, then stamps
  await cs.sweep();
  assert.equal(typeof readJson(withdrawsFile()).since, 'string', 'the person\'s removal began the record');
  assert.equal(stateOf('ava', later.id), 'deleted', 'a removal after the record began is the person\'s');
  assert.equal(stateOf('ava', old.id), 'deleted_unsure', 'the older one still names nobody');
  assert.match((await cs.editFor('ava', 'post', later.id, { body: 'x' })).because, /^Your person removed this post/);
});

test('a record that cannot be read (not bad JSON) is left as it is: nothing recorded, unlisted removals name nobody', async () => {
  await on();
  const p = post('ava', 'Record is a folder');
  await cs.sweep();
  fs.mkdirSync(withdrawsFile(), { recursive: true });   // reading it fails with EISDIR, not a parse error
  assert.equal(cs.withdrawFor('ava', 'post', p.id).ok, true, 'the take-back stands');
  await cs.sweep();
  assert.ok(fs.statSync(withdrawsFile()).isDirectory(), 'left as it is, never set aside');
  assert.equal(stateOf('ava', p.id), 'deleted_unsure');
});

test('an entry written ahead is dropped when the call did not remove the item, so a later person\'s removal stays theirs (review 3)', async () => {
  await on();
  const p = post('ava', 'Removal save fails');
  await cs.sweep();
  const dfile = cs._paths.deletesFile();
  const real = fs.renameSync;
  // The removal list cannot be saved (a full disk, say): requestDelete answers that it could not save.
  fs.renameSync = (from, to) => { if (to === dfile) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return real(from, to); };
  let r;
  try { r = cs.withdrawFor('ava', 'post', p.id); } finally { fs.renameSync = real; }
  assert.equal(r.ok, false, 'CONTROL: the removal was not saved');
  assert.equal(Object.keys(readJson(withdrawsFile()).items || {}).length, 0, 'the entry written ahead was dropped');
  assert.equal(cs.requestDelete(p.id).ok, true);   // the person deletes it later
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted', 'the person\'s, not the agent\'s');
});

test('a stale entry (the removal list restored without the item) is decided again by the next call (review 4)', async () => {
  await on();
  const p = post('ava', 'Restored list');
  await cs.sweep();
  const rec = { since: '2020-01-01T00:00:00.000Z', items: { ['post:' + p.id]: '2020-06-01T00:00:00.000Z' } };
  fs.writeFileSync(withdrawsFile(), JSON.stringify(rec));   // an old entry, while the removal list does not hold the item
  const dfile = cs._paths.deletesFile();
  const real = fs.renameSync;
  fs.renameSync = (from, to) => { if (to === dfile) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return real(from, to); };
  try { assert.equal(cs.withdrawFor('ava', 'post', p.id).ok, false, 'CONTROL: not removed'); } finally { fs.renameSync = real; }
  assert.equal(readJson(withdrawsFile()).items['post:' + p.id], undefined, 'the stale entry went with the failed call');
  assert.equal(cs.requestDelete(p.id).ok, true);
  await cs.sweep();
  assert.equal(stateOf('ava', p.id), 'deleted', 'a later removal by the person is the person\'s');
});

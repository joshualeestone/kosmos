'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9817: POST /api/agent/<name>/restart with { newConversation: true }, "Start a new conversation" for a Meta
 * Muse agent whose conversation Meta will not continue. The saved conversation is set aside (renamed, never deleted)
 * inside the restart, after the restart's own checks; an agent that is not a Muse agent is refused and nothing moves.
 * Driven through the real board. removal.restart, create.readJob and create.workerDir are stubbed, so nothing is
 * started and the only folder touched is this file's sandbox.
 *
 *   node --test server.restart-newconversation-9817.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-newconv-9817-'));
for (const d of ['home', 'bin', 'data', 'workers', 'launch', 'projects']) fs.mkdirSync(nodePath.join(SANDBOX, d), { recursive: true });
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
delete process.env.TMUX;
delete process.env.TMUX_PANE;
for (const b of ['claude', 'tmux']) fs.writeFileSync(nodePath.join(SANDBOX, 'bin', b), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'bin', 'claude');
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(SANDBOX, 'bin', 'tmux');

const removal = require('./engine/remove');
const create = require('./engine/create');
const musefront = require('./engine/musefront');

const REAL = { restart: removal.restart, readJob: create.readJob, workerDir: create.workerDir };
const DIR = nodePath.join(SANDBOX, 'workers', 'mira');
let runner = 'muse';
let gate = null;      // a refusal the restart's own checks give, before beforeSteps
let after = null;     // what the restart answers once it acts (null: restarted)
let acted = [];
removal.restart = (n, cause, opts) => {
  if (gate) return gate;
  if (opts && typeof opts.beforeSteps === 'function') { const stop = opts.beforeSteps(); if (stop) return stop; }
  acted.push(n);
  return after || { outcome: removal.OUTCOME.RESTARTED, because: `${n} is starting again.`, steps: [] };
};
create.readJob = (n) => (n === 'mira' ? { runner } : null);
create.workerDir = () => DIR;

const { start, server } = require('./server');
let base;
let first;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.beforeEach(() => {
  runner = 'muse'; gate = null; after = null; acted = [];
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  first = musefront.loadSession(DIR).id;
  // Review 3: the route sets aside only a conversation Meta refused, as the front keeps it.
  musefront.keepRefused(DIR, first, REFUSED_WORDS);
});
const REFUSED_WORDS = 'Meta would not continue this conversation: its saved reasoning belongs to a different Muse sign-in, so Muse Code stopped. Meta said: API error 400: reasoning encrypted_content was not issued to this caller';
test.after(() => {
  Object.assign(removal, { restart: REAL.restart });
  Object.assign(create, { readJob: REAL.readJob, workerDir: REAL.workerDir });
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
const post = async (name, body) => {
  const r = await fetch(`${base}/api/agent/${encodeURIComponent(name)}/restart`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { code: r.status, j: await r.json() };
};
const kosmosFiles = () => fs.readdirSync(nodePath.join(DIR, '.kosmos')).sort();
const saved = () => { try { return fs.readFileSync(musefront.sessionFile(DIR), 'utf8').trim(); } catch { return null; } };

test('kosmos#9817: newConversation sets the saved conversation aside, restarts, and says what it kept', async () => {
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal(r.j.outcome, removal.OUTCOME.RESTARTED);
  assert.equal(r.j.newConversation, true);
  assert.match(r.j.keptAs, /^muse-session\.aside-\d{8}T\d{6}Z$/);
  assert.deepEqual(kosmosFiles().filter((f) => f !== 'muse-refused'), [r.j.keptAs], 'the old file is renamed, and no session file is left');
  assert.equal(fs.readFileSync(nodePath.join(DIR, '.kosmos', r.j.keptAs), 'utf8').trim(), first, 'the earlier conversation is still findable');
  assert.deepEqual(acted, ['mira']);
  assert.notEqual(musefront.loadSession(DIR).id, first, 'the next start makes a new conversation');
});

test('kosmos#9817 CONTROL: a plain restart moves nothing', async () => {
  for (const body of [{}, { offerJob: true }, { newConversation: 'yes' }, { newConversation: 1 }]) {
    const r = await post('mira', body);
    assert.equal(r.code, 200, JSON.stringify(body));
    assert.equal(r.j.newConversation, undefined, JSON.stringify(body));
    assert.equal(saved(), first, JSON.stringify(body) + ': the conversation moved');
  }
});

test('kosmos#9817: an agent that is not a Muse agent is refused before anything runs', async () => {
  runner = 'claude';
  let r = await post('mira', { newConversation: true });
  assert.equal(r.code, 400);
  assert.match(r.j.because, /is not a Meta Muse agent/);
  assert.match(r.j.because, /Nothing was changed/);
  assert.deepEqual(acted, []);
  assert.equal(saved(), first);
  // An agent with no job at all.
  r = await post('nobody', { newConversation: true });
  assert.equal(r.code, 400);
  assert.deepEqual(acted, []);
});

test('kosmos#9817: a restart its own checks refuse moves nothing', async () => {
  gate = { outcome: removal.OUTCOME.REFUSED, steps: [], because: 'mira is in quiet hours. Nothing was changed.' };
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 400);
  assert.equal(r.j.newConversation, undefined);
  assert.equal(saved(), first, 'a refused restart set the conversation aside');
});

test('kosmos#9817: a saved conversation that is not an ordinary file is left alone, and nothing is restarted', async () => {
  fs.rmSync(musefront.sessionFile(DIR));
  fs.mkdirSync(musefront.sessionFile(DIR));   // not an ordinary file: no conversation Kosmos can say Meta refused
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 400);
  assert.match(r.j.because, /Nothing was changed\./);
  assert.deepEqual(acted, []);
});

test('kosmos#9817: set aside, but the restart did not take: the answer says the next start is a new conversation', async () => {
  after = { outcome: removal.OUTCOME.PARTIAL, steps: [], because: 'We could not close its window. Nothing was changed.' };
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 200);
  assert.equal(r.j.newConversation, true);
  assert.match(r.j.because, /Its earlier conversation is set aside, so mira begins a new one the next time it starts\.$/);
  assert.doesNotMatch(r.j.because, /Nothing was changed/);
  assert.equal(saved(), null);
});

test('kosmos#9817: with no saved conversation there is nothing Meta refused, so nothing is restarted', async () => {
  fs.rmSync(nodePath.join(DIR, '.kosmos'), { recursive: true, force: true });
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 400);
  assert.match(r.j.because, /has no record that Meta refused/);
  assert.deepEqual(acted, []);
});

test('kosmos#9817: newConversation together with writeJob is refused by the job check, and nothing is set aside', async () => {
  const r = await post('mira', { newConversation: true, writeJob: true });
  assert.equal(r.code, 400);
  assert.match(r.j.because, /does not need setting up/);   // the older check: this pins that the pair never reaches the set-aside
  assert.deepEqual(acted, []);
  assert.equal(saved(), first);
});

test('kosmos#9817 review 3: a conversation Meta has not refused is never set aside (a second press, another tab, a reload)', async () => {
  musefront.forgetRefused(DIR);
  const r = await post('mira', { newConversation: true });
  assert.equal(r.code, 400);
  assert.match(r.j.because, /has no record that Meta refused .* current conversation.* Nothing was changed\./);
  assert.deepEqual(acted, [], 'the restart ran');
  assert.equal(saved(), first, 'a working conversation was set aside');
  // The same after a new conversation has begun: the record kept for the old one does not count for the new one.
  musefront.keepRefused(DIR, first, REFUSED_WORDS);
  const ok = await post('mira', { newConversation: true });
  assert.equal(ok.code, 200, 'CONTROL: the refused conversation is set aside');
  const second = musefront.loadSession(DIR).id;
  assert.notEqual(second, first);
  acted = [];
  const again = await post('mira', { newConversation: true });
  assert.equal(again.code, 400, 'the second press set the NEW conversation aside');
  assert.equal(saved(), second);
});

test('kosmos#9817 review 4: set aside already, the restart did not take: a second press restarts, with nothing left to set aside', async () => {
  after = { outcome: removal.OUTCOME.PARTIAL, steps: [], because: 'its window would not close' };
  const one = await post('mira', { newConversation: true });
  assert.equal(one.j.newConversation, true, JSON.stringify(one.j));
  assert.equal(fs.existsSync(musefront.sessionFile(DIR)), false, 'CONTROL: the conversation is aside and no new one has begun');
  after = null; acted = [];
  const two = await post('mira', { newConversation: true });
  assert.equal(two.code, 200, 'the button the person is still shown no longer works: ' + JSON.stringify(two.j));
  assert.deepEqual(acted, ['mira']);
  assert.equal(two.j.keptAs, null);
});

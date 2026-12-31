'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11853: POST .../task/<n>/told on a for-you hold of a task that does not repeat marks the hold told by the
 * agent's direct message that asked (holdtold.markTold), and refuses with why when there is none.
 *
 *   node --test server.holdtold-mark-11853.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-holdtold-11853-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const sendertoken = require('./engine/sendertoken');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('told on a for-you hold: refused before any message, then marked by a reply that never named the task', async () => {
  const board = fleet.install([fleet.agent('cy', { state: 'idle' })]);
  chat.setRunner((args) => (args[0] === 'display-message'
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : { ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  chat.setDryRun(false);
  chat.setPauser(() => {});
  const agent = { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('cy').token };
  try {
    const p = projects.create({ name: 'Told Mark' });
    projects.addAgent(p.id, 'cy', board.agents);
    const t = tasks.create(p.id, { sentence: 'pick a price', who: 'cy' }, board.agents);
    tasks.setOnHold(p.id, t.number, true, { forPerson: true });
    const now = () => tasks.byNumber(projects.get(p.id), t.number);
    const told = () => fetch(`${base}/api/project/${encodeURIComponent(p.id)}/task/${t.number}/told`, { method: 'POST', headers: agent, body: '{}' });
    const first = await told();
    assert.equal(first.status, 409, 'no message to the person yet');
    assert.match((await first.json()).error, /no message since/);
    assert.equal(now().onHoldToldAt, undefined);
    const reply = await fetch(`${base}/api/reply`, { method: 'POST', headers: agent, body: JSON.stringify({ text: 'Is 40 the price you want?' }) });
    assert.equal(reply.status, 200, await reply.text());
    assert.equal(now().onHoldToldAt, undefined, 'CONTROL: a reply that does not name the task tells nothing by itself');
    const marked = await told();
    const body = await marked.json();
    assert.equal(marked.status, 200, JSON.stringify(body));
    assert.equal(body.hold_told.first, true);
    assert.equal(now().onHoldToldVia, 'reply');
    assert.equal(now().onHoldToldAt, body.hold_told.at);
    const again = await (await told()).json();
    assert.equal(again.hold_told.already, true, 'the same message again is not a second ask');
    assert.equal(now().onHoldToldCount, 1);
  } finally {
    chat.setRunner(null); chat.setDryRun(true); board.restore();
  }
});

test('told on a REPEATING task on a for-you hold keeps the reading meaning (#5836), never the hold path', async () => {
  const board = fleet.install([fleet.agent('dee', { state: 'idle' })]);
  chat.setRunner((args) => (args[0] === 'display-message'
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : { ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  chat.setDryRun(false);
  chat.setPauser(() => {});
  const agent = { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('dee').token };
  try {
    const p = projects.create({ name: 'Told Repeat' });
    projects.addAgent(p.id, 'dee', board.agents);
    const t = tasks.create(p.id, { sentence: 'read the price', who: 'dee' }, board.agents);
    const rep = await fetch(`${base}/api/project/${encodeURIComponent(p.id)}/task/${t.number}/repeat`, { method: 'POST', headers: agent, body: JSON.stringify({ every: 'daily', at: '09:00' }) });
    assert.equal(rep.status, 200, await rep.text());
    tasks.setOnHold(p.id, t.number, true, { forPerson: true });
    const now = () => tasks.byNumber(projects.get(p.id), t.number);
    assert.ok(now().repeat, 'CONTROL: the task repeats');
    assert.equal(now().onHoldForPerson, true, 'CONTROL: and is on hold for the person');
    const reply = await fetch(`${base}/api/reply`, { method: 'POST', headers: agent, body: JSON.stringify({ text: 'Is 40 still the price?' }) });
    assert.equal(reply.status, 200, await reply.text());
    const r = await fetch(`${base}/api/project/${encodeURIComponent(p.id)}/task/${t.number}/told`, { method: 'POST', headers: agent, body: '{}' });
    const j = await r.json();
    assert.equal(j.hold_told, undefined, JSON.stringify(j));
    assert.equal(now().onHoldToldAt, undefined, 'the hold is not marked: told on a repeating task is about its reading');
  } finally {
    chat.setRunner(null); chat.setDryRun(true); board.restore();
  }
});

/* kosmos#12073: a task that does not repeat and is not (or no longer) a for-you hold is answered by markTold's own reasons,
   never by setTold's "does not repeat", which led an agent following the hold advice to think the advice was wrong. */
test('told by an agent on a task that does not repeat names the real reason it cannot be marked (#12073)', async () => {
  const board = fleet.install([fleet.agent('eve', { state: 'idle' }), fleet.agent('fay', { state: 'idle' })]);
  const agent = (who) => ({ 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint(who).token });
  try {
    const p = projects.create({ name: 'Told Why' });
    projects.addAgent(p.id, 'eve', board.agents);
    projects.addAgent(p.id, 'fay', board.agents);
    const told = async (n, who) => {
      const r = await fetch(`${base}/api/project/${encodeURIComponent(p.id)}/task/${n}/told`, { method: 'POST', headers: agent(who), body: '{}' });
      return { status: r.status, j: await r.json() };
    };
    // Not on hold at all.
    const plain = tasks.create(p.id, { sentence: 'write the page', who: 'eve' }, board.agents);
    let r = await told(plain.number, 'eve');
    assert.equal(r.status, 409, JSON.stringify(r.j));
    assert.match(r.j.error, /not on hold waiting on your person/);
    assert.doesNotMatch(r.j.error, /repeat/, 'never the repeating-only reason');
    // On hold, but not for the person (an outside wait).
    const wait = tasks.create(p.id, { sentence: 'wait for the merge', who: 'eve' }, board.agents);
    tasks.setOnHold(p.id, wait.number, true, {});
    assert.notEqual(tasks.byNumber(projects.get(p.id), wait.number).onHoldForPerson, true, 'CONTROL: not a for-you hold');
    r = await told(wait.number, 'eve');
    assert.equal(r.status, 409, JSON.stringify(r.j));
    assert.match(r.j.error, /not on hold waiting on your person/);
    // A for-you hold that is another agent's: the reason is that no part of it is yours.
    const theirs = tasks.create(p.id, { sentence: 'pick a colour', who: 'fay' }, board.agents);
    tasks.setOnHold(p.id, theirs.number, true, { forPerson: true });
    r = await told(theirs.number, 'eve');
    assert.equal(r.status, 403, JSON.stringify(r.j));
    assert.match(r.j.error, /you hold no open part of this task/);
    for (const n of [plain.number, wait.number, theirs.number]) assert.equal(tasks.byNumber(projects.get(p.id), n).onHoldToldAt, undefined, 'nothing marked');
    // A task number that does not exist still gets the plain answer.
    r = await told(999, 'eve');
    assert.match(r.j.error, /no task by that number/);
  } finally {
    board.restore();
  }
});

test('told on a for-you hold from the person\'s screen is not the hold path (the screen has nothing to mark)', async () => {
  const p = projects.create({ name: 'Told Screen' });
  const t = tasks.create(p.id, { sentence: 'pick a price' });
  tasks.setOnHold(p.id, t.number, true, { forPerson: true });
  const r = await fetch(`${base}/api/project/${encodeURIComponent(p.id)}/task/${t.number}/told`, { method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: '{}' });
  const j = await r.json();
  assert.equal(j.hold_told, undefined, JSON.stringify(j));
  // The repeating-reading path answered (a task that does not repeat keeps no reading), not the hold path's refusal.
  assert.equal(r.status, 400, JSON.stringify(j));
  assert.match(j.error, /does not repeat/);
  assert.equal(tasks.byNumber(projects.get(p.id), t.number).onHoldToldAt, undefined);
});

'use strict';

/**
 * kosmos#10591: POST /api/msg with `to` as a list is one message to several agents, answered as { group }. This drives
 * the real route (harness from server.msg-starting-8658.test.js): the raw answer is read with install/kosmos's own
 * patterns, --in-reply-to with a list is refused and logged, and an agent that has only just started is waited for.
 *
 * (Harness notes from #8658 follow.) kosmos#8658: an agent's message (`kosmos msg`, POST /api/msg) to an agent that has only just started on Windows
 * was answered "we cannot see an agent by exactly this name" and not kept, the same race #8652 closed for a person's
 * message. It now waits for the roster row the same way (server.js startingAgent / awaitRosterRow), then sends, or
 * answers that the agent is still starting. A name that is really missing answers as before, without the start wait.
 *
 * The sender is identified by its agent token (the header form `kosmos msg` uses), and the roster comes through
 * status.setPaneSource, so this runs on every platform.
 *
 *   node --test server.msg-starting-8658.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-groupmsg-10591-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');
const { start, server } = app;
const status = require('./engine/status');
const store = require('./engine/store');
const create = require('./engine/create');
const chat = require('./engine/chat');
const messagesEngine = require('./engine/messages');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

const RECORD = path.join(store.ROOT, 'win32-sessions', 'record.json');
const STATE_DIR = path.join(store.ROOT, 'win32-state');   // the supervisors' state files (engine/win32streamstate.js)
const SENDER = 'writer';

/* The roster: the sender is always there; `name`'s tied row is listed only from `visibleAt` on. */
let roster = { name: null, visibleAt: Infinity };
function rosterSource() {
  const lines = [fleet.line({ session: SENDER, claim: SENDER }), fleet.line({ session: 'mara', claim: 'mara' })];
  // kosmos#9231: visibleAt 'step' lists the row from the start wait's first counted step on (load cannot move it).
  const shown = roster.visibleAt === 'step' ? waitSteps >= 1 : Date.now() >= roster.visibleAt;
  if (roster.name && shown) lines.push(fleet.line({ session: roster.name, claim: roster.name }));
  return lines.join('\n') + '\n';
}

function worker(name) { fs.mkdirSync(create.workerDir(name), { recursive: true }); }
function recordRow(name, agoMs) {
  fs.mkdirSync(path.dirname(RECORD), { recursive: true });
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch { cur = {}; }
  const id = '00000000-0000-4000-8000-' + String(Object.keys(cur).length + 1).padStart(12, '0');
  cur[id] = { name, runner: 'claude', at: new Date(Date.now() - agoMs).toISOString() };
  fs.writeFileSync(RECORD, JSON.stringify(cur));
}

let base;
let token;
test.before(async () => {
  status.setPaneSource(rosterSource);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  worker(SENDER);
  worker('mara');
  const minted = sendertoken.mint(SENDER);
  assert.ok(minted.ok, 'could not mint the sender\'s token: ' + minted.because);
  token = minted.token;
  /* Delivery itself is the tmux runner: the check just before typing (chat.js verifyAtSend) is answered as the
     agent's own live Claude pane, its claim being the session it was asked about, so a message that gets past the
     name reads as placed. */
  chat.setRunner((args) => {
    if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    const target = String(args[args.indexOf('-t') + 1] || '');
    const session = target.split(':')[0].replace(/^=/, '');
    return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
  });
  chat.setDryRun(false);
});
/* kosmos#9231: whether a message PAID the start wait is counted, not timed. The wait's own step hook (refresh, called
   once per 100 ms step while server.js waitForRosterRow is waiting) counts the steps, so a path that must not wait is
   checked by 0 steps: ordinary load cannot make that red (only a stall longer than the whole 2 s wait, before its first
   step, would end it with no step counted: review 2, stated), and a path that wrongly waits makes about 19 (the CONTROL in
   the "never appears" test proves the count moves). Time limits that remain are scaled (test-support/eventually.js).
   Review 1: so these checks say "without the start wait", not "at once": a NEW slowness on those paths (a delivery retry, a
   slow roster read) is not what they measure, and a fixed time limit there is what a loaded box reddened. */
let waitSteps = 0;
const { scaleBudget } = require('./test-support/eventually');
test.beforeEach(() => {
  roster = { name: null, visibleAt: Infinity };
  waitSteps = 0;
  app._setStartWaitForTest(null);
  app._setStartWaitForTest({ maxMs: 2000, stepMs: 100, refresh: () => { waitSteps += 1; } });
  fs.rmSync(RECORD, { force: true });
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
  messagesEngine.resetForTests();
});
test.after(() => {
  chat.setRunner(null);
  chat.setDryRun(true);
  app._setStartWaitForTest(null);
  status.setPaneSource(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function post(payload) {
  const res = await fetch(`${base}/api/msg`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token },
    body: JSON.stringify(payload),
  });
  return { status: res.status, raw: await res.text() };
}
const rows = () => {
  try { return fs.readFileSync(messagesEngine.LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
};

test('kosmos#10591: a list is one group, and the route\'s raw answer reads with the CLI\'s own patterns', async () => {
  worker('raph2'); recordRow('raph2', 60 * 60 * 1000);
  roster.name = 'raph2'; roster.visibleAt = 0;
  const r = await post({ to: ['mara', 'raph2'], text: 'the release is held' });
  assert.equal(r.status, 200, r.raw);
  // install/kosmos: the id from the start, the outcome anywhere, the report from the end.
  const id = (r.raw.match(/^{"group":{"id":"(m[0-9]*)"/) || [])[1];
  assert.ok(id, 'the group id is not the first key: ' + r.raw);
  assert.equal((r.raw.match(/"outcome":"([a-z]*)"/) || [])[1], 'all', r.raw);
  const report = (r.raw.match(/"report":"(.*)"}}$/) || [])[1];
  assert.ok(report, 'the report is not the last key: ' + r.raw);
  assert.match(report, /mara: placed/);
  assert.match(report, /raph2: placed/);
  assert.equal(rows().filter((x) => x.kind === 'group' && x.id === id).length, 1);
});

test('kosmos#10591: --in-reply-to with a list is refused by the route, and the refusal is an event', async () => {
  const before = rows().length;   // the log is shared by this file's tests; count only what this request adds
  const r = await post({ to: ['mara', 'raph'], text: 'yes', in_reply_to: 'm1' });
  assert.equal(r.status, 200, r.raw);
  assert.match(JSON.parse(r.raw).group.refused, /takes one name/);
  const added = rows().slice(before);
  const refused = added.filter((x) => x.kind === 'refused');
  assert.equal(refused.length, 1, JSON.stringify(added));
  assert.equal(refused[0].from, SENDER);
  assert.equal(added.filter((x) => x.kind === 'group' || x.kind === 'message').length, 0);
});

test('kosmos#10591: an agent in the list that has only just started is waited for, and its copy placed', async () => {
  worker('fresh'); recordRow('fresh', 1000);
  roster.name = 'fresh'; roster.visibleAt = 'step';
  const r = await post({ to: ['mara', 'fresh'], text: 'welcome aboard' });
  const g = JSON.parse(r.raw).group;
  assert.equal(g.outcome, 'all', r.raw);
  assert.ok(waitSteps >= 1, 'premise: placed without waiting (' + waitSteps + ' steps)');
});

test('kosmos#10591 CONTROL: with the wait off, the starting agent\'s copy is not delivered', async () => {
  app._setStartWaitForTest({ maxMs: 0 });
  worker('fresh3'); recordRow('fresh3', 1000);
  roster.name = 'fresh3'; roster.visibleAt = 'step';
  const r = await post({ to: ['mara', 'fresh3'], text: 'welcome aboard' });
  const g = JSON.parse(r.raw).group;
  assert.equal(g.outcome, 'some', r.raw);
});

/* kosmos#10591 slice 2: the status route reads the whole message log (msgStatusReaders), so a group row and its copies
   reach engine/msgstatus.js through the real route, by the group's id and by its send id. */
async function postStatus(id) {
  const res = await fetch(`${base}/api/msg/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token },
    body: JSON.stringify({ id }),
  });
  return { status: res.status, body: await res.json() };
}

test('kosmos#10591 slice 2: --status on a group id, and on its send id, answers for each copy through the route', async () => {
  worker('raph2'); recordRow('raph2', 60 * 60 * 1000);
  roster.name = 'raph2'; roster.visibleAt = 0;
  const sid = 'c'.repeat(32);
  const r = await post({ to: ['mara', 'raph2'], text: 'the release is held', send_id: sid });
  assert.equal(r.status, 200, r.raw);
  const gid = JSON.parse(r.raw).group.id;
  const byId = await postStatus(gid);
  assert.equal(byId.status, 200);
  assert.equal(byId.body.found, true, JSON.stringify(byId.body));
  assert.equal(byId.body.group, true);
  assert.deepEqual(byId.body.copies.map((c) => c.to).sort(), ['mara', 'raph2']);
  assert.match(byId.body.sentence, new RegExp('^Message ' + gid + ' was sent to several agents, one copy each with its own id:\\nm\\d+: .*\\nm\\d+: '));
  const bySid = await postStatus(sid);
  assert.equal(bySid.body.found, true, JSON.stringify(bySid.body));
  assert.equal(bySid.body.id, gid);
  assert.match(bySid.body.sentence, new RegExp('^Send id ' + sid + ' is message ' + gid + '\\. Message ' + gid + ' was sent to several agents'));
});

test('kosmos#10591 slice 2 control: another agent asking for the group, by its id or its send id, is refused through the route', async () => {
  worker('raph2'); recordRow('raph2', 60 * 60 * 1000);
  roster.name = 'raph2'; roster.visibleAt = 0;
  const sid = 'd'.repeat(32);
  const r = await post({ to: ['mara', 'raph2'], text: 'only the sender may ask', send_id: sid });
  assert.equal(r.status, 200, r.raw);
  const gid = JSON.parse(r.raw).group.id;
  const other = sendertoken.mint('mara');
  assert.ok(other.ok, other.because);
  for (const id of [gid, sid]) {
    const res = await fetch(`${base}/api/msg/status`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': other.token }, body: JSON.stringify({ id }) });
    const body = await res.json();
    assert.equal(body.found, false, JSON.stringify(body));
    assert.equal(body.copies, undefined);
  }
  // The sender, same request: found (so the refusal above is about who asks).
  assert.equal((await postStatus(gid)).body.found, true);
});

/* kosmos#10591 slice 2b: `corrects` on /api/msg (messages.correctAsync), through the real route. */
test('kosmos#10591 slice 2b: corrects on the route resends to the group\'s agents, and refuses names or an answer beside it', async () => {
  worker('raph2'); recordRow('raph2', 60 * 60 * 1000);
  roster.name = 'raph2'; roster.visibleAt = 0;
  const r = await post({ to: ['mara', 'raph2'], text: 'the release is at 3pm' });
  assert.equal(r.status, 200, r.raw);
  const gid = JSON.parse(r.raw).group.id;
  const before = rows().length;
  const c = await post({ corrects: gid, text: 'the release is at 4pm' });
  assert.equal(c.status, 200, c.raw);
  const group = JSON.parse(c.raw).group;
  assert.ok(group && group.id && group.id !== gid, c.raw);
  const added = rows().slice(before);
  assert.deepEqual(added.filter((x) => x.kind === 'group').map((x) => x.corrects), [gid]);
  assert.deepEqual(added.filter((x) => x.kind === 'message').map((x) => x.to).sort(), ['mara', 'raph2']);
  for (const [extra, words] of [[{ to: 'mara' }, /takes no names/], [{ to: ['mara', 'raph2'] }, /takes no names/], [{ in_reply_to: gid }, /cannot also answer one/]]) {
    const n = rows().length;
    const bad = await post({ corrects: gid, text: 'x', ...extra });
    const delivery = JSON.parse(bad.raw).delivery;
    assert.equal(delivery.state, 'could_not', bad.raw);
    assert.match(delivery.because, words);
    assert.equal(rows().slice(n).filter((x) => x.kind === 'message' || x.kind === 'group').length, 0);
  }
});

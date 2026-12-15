'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11115 slice 1: the current decision of a direct conversation, server half, through the real routes.
 *
 * - POST /api/agent/<name>/thread/pin and .../thread/unpin: the person (the screen) and the agent itself (its own
 *   token) may pin; another agent's token is refused; a newer pin replaces the old one and says which; a time no message
 *   has (404) and two messages sharing one time (409) are refused and change nothing.
 * - GET /api/agent/<name>/thread carries `pinned` ({ at, from, by, setAt, excerpt } or null).
 * - The agent's plain read of its conversation (`kosmos inbox`, GET /api/inbox?as=text) prints the pin first; with no
 *   pin it is byte for byte what it was (the control: the read before any pin equals the read after the unpin).
 * - Deleting the pinned message takes the pin with it.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-chatpins-11115-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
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
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const chat = require('./engine/chat');
const chatpins = require('./engine/chatpins');
const setupAssistant = require('./engine/setup-assistant');

const AT1 = '2026-12-14T10:00:00.000Z';
const AT2 = '2026-12-14T10:05:00.000Z';
const AT3 = '2026-12-14T10:09:00.000Z';
const DUP = '2026-12-14T10:20:00.000Z';
let base;
let board;
let leoTok;
let maraTok;

function writeThread(agent, messages) {
  const file = chat.threadFile(chat.DIRECT, agent);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: chat.DIRECT, agent, messages }));
}
function seed() {
  writeThread('leo', [
    { at: AT1, text: 'Which day do we ship?' },
    { at: AT2, from: 'leo', text: 'We ship on Friday.\nThe notes go out the day before.' },
    { at: AT3, from: 'leo', text: 'One more thing.' },
    { at: DUP, from: 'leo', text: 'first of two' },
    { at: DUP, from: 'leo', text: 'second of two' },
  ]);
}

test.before(async () => {
  board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  leoTok = sendertoken.mint('leo').token;
  maraTok = sendertoken.mint('mara').token;
});
test.beforeEach(() => { fs.rmSync(chatpins.fileFor(), { force: true }); seed(); });
test.after(() => {
  try { server.closeAllConnections(); server.close(); } catch { /* down */ }
  try { board.restore(); } catch { /* restored */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const SCREEN = { 'sec-fetch-site': 'same-origin' };
async function pinCall(agent, verb, body, headers = SCREEN) {
  const res = await fetch(`${base}/api/agent/${encodeURIComponent(agent)}/thread/${verb}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = {}; try { json = JSON.parse(text); } catch { /* {} */ }
  return { code: res.status, json, text };
}
async function threadPinned(agent) {
  const res = await fetch(`${base}/api/agent/${encodeURIComponent(agent)}/thread`);
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json).slice(0, 200));
  assert.ok(Object.prototype.hasOwnProperty.call(json, 'pinned'), 'the thread read always carries pinned');
  return json.pinned;
}
async function inbox(tok, query = '?as=text') {
  const res = await fetch(`${base}/api/inbox${query}`, { headers: { 'x-kosmos-agent-token': tok } });
  return { code: res.status, text: await res.text() };
}

test('#11115: the person pins an agent\'s reply; the thread read carries it; unpinning takes it off', async () => {
  assert.equal(await threadPinned('leo'), null);
  const r = await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.pin.by, 'the person');
  assert.equal(r.json.pin.from, 'leo');
  assert.equal(r.json.replaced, undefined);
  const p = await threadPinned('leo');
  assert.deepEqual([p.at, p.from, p.by], [AT2, 'leo', 'the person']);
  assert.equal(p.excerpt, 'We ship on Friday.\nThe notes go out the day before.');
  assert.equal(typeof p.setAt, 'string');

  assert.deepEqual((await pinCall('leo', 'unpin', {})).json, { ok: true, cleared: true });
  assert.equal(await threadPinned('leo'), null);
  assert.deepEqual((await pinCall('leo', 'unpin', {})).json, { ok: true, cleared: false });
});

test('#11115: an Unpin that names the pin it saw leaves a newer one (409, newer); an Undo (ifNone) is refused while one is pinned', async () => {
  await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  await pinCall('leo', 'pin', { at: AT3, from: 'leo' }, { 'x-kosmos-agent-token': leoTok });   // the agent pins meanwhile
  const stale = await pinCall('leo', 'unpin', { at: AT2, from: 'leo' });
  assert.equal(stale.code, 409, stale.text);
  assert.equal(stale.json.newer, true);
  assert.equal((await threadPinned('leo')).at, AT3, 'the newer pin stays');
  const undo = await pinCall('leo', 'pin', { at: AT2, from: 'leo', ifNone: true });
  assert.equal(undo.code, 409, undo.text);
  assert.equal(undo.json.newer, true);
  assert.deepEqual((await pinCall('leo', 'unpin', { at: AT3, from: 'leo' })).json, { ok: true, cleared: true }, 'the pin it saw comes off (control)');
  assert.equal((await pinCall('leo', 'pin', { at: AT2, from: 'leo', ifNone: true })).code, 200, 'with nothing pinned the Undo puts it back');
  await pinCall('leo', 'unpin', {});
});

test('#11115: an Unpin naming the pinned time with the wrong sender still takes that pin off (not "newer")', async () => {
  await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  const r = await pinCall('leo', 'unpin', { at: AT2, from: '' });
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.cleared, true);
  assert.equal(await threadPinned('leo'), null);
});

test('#11115: one pin per conversation: a newer pin replaces the old one and says which', async () => {
  await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  const r = await pinCall('leo', 'pin', { at: AT1, from: '' });
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.replaced.at, AT2);
  const p = await threadPinned('leo');
  assert.equal(p.at, AT1);
  assert.equal(p.from, '', 'the person\'s own message');
});

test('#11115: the agent pins in its own conversation with its token; another agent\'s token is refused', async () => {
  const own = await pinCall('leo', 'pin', { at: AT3, from: 'leo' }, { 'x-kosmos-agent-token': leoTok });
  assert.equal(own.code, 200, own.text);
  assert.equal(own.json.pin.by, 'leo');

  const other = await pinCall('leo', 'pin', { at: AT2, from: 'leo' }, { 'x-kosmos-agent-token': maraTok });
  assert.equal(other.code, 403, other.text);
  assert.match(other.json.error, /own direct conversation/);
  const otherOff = await pinCall('leo', 'unpin', {}, { 'x-kosmos-agent-token': maraTok });
  assert.equal(otherOff.code, 403, otherOff.text);
  assert.equal((await threadPinned('leo')).at, AT3, 'neither refusal changed the pin');

  const bad = await pinCall('leo', 'pin', { at: AT2 }, { 'x-kosmos-agent-token': 'f'.repeat(64) });
  assert.equal(bad.code, 403, 'a token that names nobody is refused, never read as the person');
  assert.equal((await threadPinned('leo')).at, AT3);
});

test('#11115: refusals change nothing: an unknown time, two messages at one time, a bad body', async () => {
  const none = await pinCall('leo', 'pin', { at: '2026-12-14T09:00:00.000Z' });
  assert.equal(none.code, 404, none.text);
  const dup = await pinCall('leo', 'pin', { at: DUP, from: 'leo' });
  assert.equal(dup.code, 409, dup.text);
  assert.match(dup.json.error, /share that time/);
  assert.equal((await pinCall('leo', 'pin', { at: '' })).code, 400);
  assert.equal((await pinCall('leo', 'pin', { at: AT2, from: 7 })).code, 400);
  assert.equal((await pinCall('leo', 'pin', [1])).code, 400);
  assert.equal(await threadPinned('leo'), null);
  assert.equal(fs.existsSync(chatpins.fileFor()), false);
});

test('#11115: the agent\'s plain read prints the pin first; with no pin it is byte for byte what it was', async () => {
  const before = await inbox(leoTok);
  assert.equal(before.code, 200, before.text);
  assert.ok(!before.text.includes('Current decision'), before.text);

  await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  const after = await inbox(leoTok);
  const head = after.text.split('\n\n')[0];
  assert.match(head, /^Current decision in this conversation \(pinned by the person [^\n]*\):\n  [^\n]*you: We ship on Friday\.\n      The notes go out the day before\.$/, head);
  assert.equal(after.text.slice(head.length + 2), before.text, 'the rows follow unchanged');

  // A filtered read says what it is and carries no pin block.
  assert.ok(!(await inbox(leoTok, '?as=text&unanswered=1')).text.includes('Current decision'));
  // Pinned by the agent itself: "by you". The person's message reads as the person's.
  await pinCall('leo', 'pin', { at: AT1, from: '' }, { 'x-kosmos-agent-token': leoTok });
  assert.match((await inbox(leoTok)).text, /^Current decision in this conversation \(pinned by you [^\n]*\):\n  [^\n]*the person: Which day do we ship\?\n\n/);
  // The JSON read carries it only when there is one.
  const js = await (await fetch(`${base}/api/inbox`, { headers: { 'x-kosmos-agent-token': leoTok } })).json();
  assert.equal(js.pinned.at, AT1);

  await pinCall('leo', 'unpin', {});
  assert.equal((await inbox(leoTok)).text, before.text);
  const js2 = await (await fetch(`${base}/api/inbox`, { headers: { 'x-kosmos-agent-token': leoTok } })).json();
  assert.equal(Object.prototype.hasOwnProperty.call(js2, 'pinned'), false);
});

test('#11115: a long message is pinned by its start, and the read says it is the start', async () => {
  writeThread('leo', [{ at: AT1, from: 'leo', text: 'y'.repeat(500) }]);
  await pinCall('leo', 'pin', { at: AT1, from: 'leo' });
  assert.equal((await threadPinned('leo')).excerpt.length, chatpins.EXCERPT_MAX);
  assert.match((await inbox(leoTok)).text, /\(the first 280 characters of it\)\n\n/);
});

test('#11115: the pin survives a restart of the board: it is kept in a file, not in memory', async () => {
  await pinCall('leo', 'pin', { at: AT2, from: 'leo' });
  const kept = JSON.parse(fs.readFileSync(chatpins.fileFor(), 'utf8'));
  assert.equal(kept.leo.at, AT2);
  assert.equal(kept.leo.by, 'the person');
});

test('#11115: deleting the pinned message takes the pin with it; deleting another keeps it', async () => {
  await pinCall('leo', 'pin', { at: AT1, from: '' });
  const keep = await fetch(`${base}/api/agent/leo/thread/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...SCREEN }, body: JSON.stringify({ at: '2026-12-14T08:00:00.000Z' }) });
  await keep.text();
  assert.equal((await threadPinned('leo')).at, AT1, 'a delete of some other time leaves the pin');
  const del = await fetch(`${base}/api/agent/leo/thread/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...SCREEN }, body: JSON.stringify({ at: AT1 }) });
  const txt = await del.text();
  assert.equal(del.status, 200, txt);
  assert.equal(await threadPinned('leo'), null);
});

test('#11115: in the setup guide\'s conversation the pinned words are masked as kept and as served (#3769)', async () => {
  const KEY = ['sk-ant-', 'api03-', 'FakeKeyFor11115Tests_abcdefGHIJ012345'].join('');
  writeThread('mara', [{ at: AT1, from: 'mara', text: 'Paste this: ' + KEY }]);
  const was = setupAssistant.isGuideFolder;
  setupAssistant.isGuideFolder = (n) => n === 'mara';
  try {
    const r = await pinCall('mara', 'pin', { at: AT1, from: 'mara' });
    assert.equal(r.code, 200, r.text);
    assert.ok(!chatpins.pinOf('mara').excerpt.includes(KEY), 'the key was written into chat-pins.json');
    assert.ok(!(await threadPinned('mara')).excerpt.includes(KEY), 'the key was served');
  } finally { setupAssistant.isGuideFolder = was; }
  // CONTROL: the same row in an ordinary conversation keeps its words, so the check above can fail.
  assert.ok((await threadPinned('mara')).excerpt.includes('Paste this:'));
  writeThread('leo', [{ at: AT1, from: 'leo', text: 'Paste this: ' + KEY }]);
  await pinCall('leo', 'pin', { at: AT1, from: 'leo' });
  assert.ok(chatpins.pinOf('leo').excerpt.includes(KEY), 'an ordinary conversation is not masked');
  await pinCall('mara', 'unpin', {}); await pinCall('leo', 'unpin', {});
});

test('#11115: asked again by time among the agent\'s rows (agentRow), the person\'s row at that time is never pinned', async () => {
  writeThread('leo', [{ at: AT1, text: 'the person at this time' }, { at: AT2, from: 'leo-old', text: 'kept under an earlier name' }]);
  const none = await pinCall('leo', 'pin', { at: AT1, agentRow: true });
  assert.equal(none.code, 404, 'only the person\'s row is at that time: nothing is pinned');
  assert.equal(chatpins.pinOf('leo'), null);
  const old = await pinCall('leo', 'pin', { at: AT2, agentRow: true });
  assert.equal(old.code, 200, old.text);
  assert.equal(old.json.pin.from, 'leo-old');
  assert.equal((await pinCall('leo', 'pin', { at: AT1 })).code, 200, 'by time alone the person\'s row is found (control)');
  await pinCall('leo', 'unpin', {});
});

test('#11115: GET thread/pin reads the whole pinned message; the thread read carries 280 of 281 (Splinter 12-14)', async () => {
  const LONG = 'x'.repeat(280) + 'Z';   // 281 characters: the excerpt drops the Z, the whole read keeps it
  writeThread('leo', [{ at: AT1, text: 'Which day?' }, { at: AT2, from: 'leo', text: LONG }]);
  assert.equal((await pinCall('leo', 'pin', { at: AT2, from: 'leo' })).code, 200);
  assert.equal((await threadPinned('leo')).excerpt.length, 280, 'the thread read carries the excerpt');
  const res = await fetch(`${base}/api/agent/leo/thread/pin`);
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.equal(json.words, LONG, 'the whole message, not the first 280');
  assert.equal(json.pinned.at, AT2);
  // CONTROL: with no pin it answers pinned null and no words.
  await pinCall('leo', 'unpin', {});
  const none = await (await fetch(`${base}/api/agent/leo/thread/pin`)).json();
  assert.deepEqual(none, { pinned: null });
});

test('#11115: GET thread/pin masks the setup guide\'s words as its thread read does (ordinary conversation as control)', async () => {
  const KEY = 'sk-ant-api03-FakeKeyFor11115Tests' + 'a'.repeat(40);
  const real = setupAssistant.isGuideFolder;
  setupAssistant.isGuideFolder = (n) => n === 'mara' || real(n);
  try {
    for (const who of ['mara', 'leo']) {
      writeThread(who, [{ at: AT2, from: who, text: 'x'.repeat(300) + ' key ' + KEY }]);
      fs.rmSync(chatpins.fileFor(), { force: true });
      assert.equal((await pinCall(who, 'pin', { at: AT2, from: who })).code, 200);
      const json = await (await fetch(`${base}/api/agent/${who}/thread/pin`)).json();
      if (who === 'mara') assert.equal(json.words.includes(KEY), false, 'the guide\'s whole words were not masked');
      else assert.equal(json.words.includes(KEY), true, 'CONTROL: an ordinary conversation is not masked');
    }
  } finally { setupAssistant.isGuideFolder = real; }
});

test('#11115: an exactly-280 pin is not called cut in the agent\'s read; 281 is (CONTROL)', async () => {
  for (const [n, cut] of [[280, false], [281, true]]) {
    writeThread('leo', [{ at: AT1, text: 'Which day?' }, { at: AT2, from: 'leo', text: 'q'.repeat(n) }]);
    fs.rmSync(chatpins.fileFor(), { force: true });
    assert.equal((await pinCall('leo', 'pin', { at: AT2, from: 'leo' })).code, 200);
    const read = await inbox(leoTok);
    assert.equal(read.code, 200, read.text);
    assert.equal(/\(the first 280 characters of it\)/.test(read.text), cut, n + ' characters: ' + read.text.slice(0, 300));
  }
});

test('#11115: GET thread/pin answers ambiguous, with no words, when two messages now share the pin\'s time', async () => {
  writeThread('leo', [{ at: AT2, from: 'leo', text: 'x'.repeat(300) }]);
  assert.equal((await pinCall('leo', 'pin', { at: AT2, from: 'leo' })).code, 200);
  writeThread('leo', [{ at: AT2, from: 'leo', text: 'x'.repeat(300) }, { at: AT2, from: 'leo', text: 'another' }]);
  const res = await fetch(`${base}/api/agent/leo/thread/pin`);
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.equal(json.ambiguous, true);
  assert.equal(json.words, null);
  assert.equal(json.pinned.at, AT2);
});

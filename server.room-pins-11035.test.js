'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11035 slice 1: pinned room posts, server half, through the real routes.
 *
 * - A pinned post leads `kosmos room` (?as=text) after 500 newer posts, under its kind and who pinned it, even when the
 *   person's archive marker hides it from agents' reads.
 * - The JSON reads carry { pinned: [{ kind, id, by, setAt, row }] }; an unpinned room's answers are unchanged (the
 *   control: the same room's text read before any pin is byte for byte the read after the last unpin).
 * - POST .../room/pin and .../room/unpin: a new pin of a kind replaces the old one; a post from another room, a bad id
 *   and a bad kind are refused and change nothing.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roompins-11035-'));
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
const projects = require('./engine/projects');
const store = require('./engine/store');
const roomarchive = require('./engine/roomarchive');

const DAY = 24 * 60 * 60 * 1000;
let base;
const room = {};
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  // #7185: a room row stamped before its project's createdAt is hidden, so the projects are dated back.
  const datedBack = (id) => { projects.writeAll(projects.readAll().map((q) => (q.id === id ? { ...q, createdAt: '2020-01-01T00:00:00.000Z' } : q))); return id; };
  room.busy = datedBack(projects.create({ name: 'Pins busy' }).id);
  room.other = datedBack(projects.create({ name: 'Pins other' }).id);
  const lines = [];
  const now = Date.now();
  // busy: m1 is the merge hold, 40 days old; then 600 newer posts from yesterday.
  lines.push({ kind: 'post', id: 'm1', project: room.busy, from: 'barondraxum', to: [], text: 'MERGE HOLD: kosmos', at: new Date(now - 40 * DAY).toISOString(), outcomes: {} });
  for (let i = 2; i <= 601; i++) {
    lines.push({ kind: 'post', id: 'm' + i, project: room.busy, from: 'alpha', to: [], text: 'chatter ' + i, at: new Date(now - DAY + i * 1000).toISOString(), outcomes: {} });
  }
  lines.push({ kind: 'post', id: 'm900', project: room.other, from: 'alpha', to: [], text: 'elsewhere', at: new Date(now - DAY).toISOString(), outcomes: {} });
  fs.appendFileSync(path.join(store.ROOT, 'messages.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  // The person's archive marker hides m1 from agents' reads.
  assert.equal(roomarchive.setMarker(room.busy, new Date(now - 30 * DAY).toISOString()).ok, true);
});
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

async function get(pid, query = '') {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room${query}`);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* text */ }
  return { code: res.status, text, json };
}
// The screen: a browser sends Sec-Fetch-Site, which is what isViaScreen reads.
async function pinCall(pid, verb, body, headers = { 'sec-fetch-site': 'same-origin' }) {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room/${verb}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = {}; try { json = JSON.parse(text); } catch { /* {} */ }
  return { code: res.status, json, text };
}

test('#11035: a pinned post leads the text read after 600 newer posts, though the archive hides it; unpinning restores the read exactly', async () => {
  const before = await get(room.busy, '?as=text&n=200');
  assert.equal(before.code, 200);
  assert.ok(!before.text.includes('MERGE HOLD'), 'm1 is archived and far back, so an unpinned read cannot see it');
  assert.ok(!before.text.includes('Pinned in this room:'));

  const pinned = await pinCall(room.busy, 'pin', { post: 'm1', kind: 'merge-hold' });
  assert.equal(pinned.code, 200, pinned.text);
  assert.equal(pinned.json.pin.kind, 'merge-hold');
  assert.equal(pinned.json.pin.by, 'the person');

  for (const q of ['?as=text', '?as=text&n=5']) {
    const after = await get(room.busy, q);
    assert.ok(after.text.startsWith('Pinned in this room:\n[merge-hold] pinned by the person'), after.text.slice(0, 300));
    const head = after.text.split('\n\n')[0];
    assert.match(head, /MERGE HOLD: kosmos/);
    assert.match(head, /\[m1\]/);
  }
  // Filtered and by-id reads say what they are and carry no pinned block.
  const byId = await get(room.busy, '?as=text&post=m600');
  assert.ok(!byId.text.includes('Pinned in this room:'), byId.text.slice(0, 200));

  assert.deepEqual((await pinCall(room.busy, 'unpin', { kind: 'merge-hold' })).json, { ok: true, cleared: true });
  const again = await get(room.busy, '?as=text&n=200');
  assert.equal(again.text, before.text, 'with no pins the read is byte for byte what it was');
});

test('#11035: the JSON reads carry pinned only when there are pins', async () => {
  const none = await get(room.busy);
  assert.equal(Object.prototype.hasOwnProperty.call(none.json, 'pinned'), false);
  const paged = await get(room.busy, '?n=50&archive=0');
  assert.equal(Object.prototype.hasOwnProperty.call(paged.json, 'pinned'), false);

  await pinCall(room.busy, 'pin', { post: 'm1', kind: 'merge-hold' });
  await pinCall(room.busy, 'pin', { post: 'm600' });
  for (const r of [await get(room.busy), await get(room.busy, '?n=50&archive=0')]) {
    assert.deepEqual(r.json.pinned.map((p) => [p.kind, p.id, p.by]), [['merge-hold', 'm1', 'the person'], ['status', 'm600', 'the person']]);
    assert.equal(r.json.pinned[0].row.text, 'MERGE HOLD: kosmos');
    assert.equal(typeof r.json.pinned[0].setAt, 'string');
  }
  await pinCall(room.busy, 'unpin', { kind: 'merge-hold' });
  await pinCall(room.busy, 'unpin', { kind: 'status' });
});

test('#11035: a new pin of a kind replaces the old one and says which', async () => {
  await pinCall(room.busy, 'pin', { post: 'm10', kind: 'merge-hold' });
  const r = await pinCall(room.busy, 'pin', { post: 'm20', kind: 'merge-hold' });
  assert.equal(r.code, 200);
  assert.equal(r.json.replaced.id, 'm10');
  const txt = (await get(room.busy, '?as=text&n=1')).text;
  assert.match(txt.split('\n\n')[0], /\[m20\]/);
  assert.doesNotMatch(txt.split('\n\n')[0], /\[m10\]/);
  await pinCall(room.busy, 'unpin', { kind: 'merge-hold' });
});

test('#11035: refusals change nothing: another room\'s post, a bad id, a bad kind, an unknown project', async () => {
  assert.equal((await pinCall(room.busy, 'pin', { post: 'm900' })).code, 404, 'm900 is in the other room');
  assert.equal((await pinCall(room.busy, 'pin', { post: 'b12' })).code, 400);
  assert.equal((await pinCall(room.busy, 'pin', { post: 'm5', kind: 'Not A Word' })).code, 400);
  assert.equal((await pinCall(room.busy, 'unpin', { kind: 'Not A Word' })).code, 400);
  assert.equal((await pinCall('no-such-project', 'pin', { post: 'm5' })).code, 404);
  assert.equal(Object.prototype.hasOwnProperty.call((await get(room.busy)).json, 'pinned'), false);
  assert.deepEqual((await pinCall(room.busy, 'unpin', { kind: 'status' })).json, { ok: true, cleared: false });
});

test('#11035: a pin whose post is not in the room reads as such, not as nothing', async () => {
  require('./engine/roompins').setPin(room.busy, { kind: 'stale', id: 'm99999', by: 'x' });
  const txt = (await get(room.busy, '?as=text&n=1')).text;
  assert.match(txt, /\[stale\] pinned by x[^\n]*:\n  post m99999 is not in this room\./);
  const js = (await get(room.busy)).json;
  assert.equal(js.pinned[0].row, null);
  require('./engine/roompins').clearPin(room.busy, 'stale');
});

test('#11035 review 3: each pinned post carries its day; an agent\'s pin is hidden from agents only when the person archived the post after it', async () => {
  const roompins = require('./engine/roompins');
  const marker = roomarchive.markerFor(room.busy);   // m1 is 40 days old and behind the person's marker, set before these pins
  // Two distinct times, the person's first: pins in the same millisecond list by kind, and by-agent sorts before
  // by-person, which split the head below the wrong way round (a flake on Linux CI, seen by Angel 12-13).
  const pinAt = Date.now();
  roompins.setPin(room.busy, { kind: 'by-person', id: 'm1', by: 'the person' }, pinAt);
  roompins.setPin(room.busy, { kind: 'by-agent', id: 'm1', by: 'leo' }, pinAt + 1);
  const pinnedHead = async () => {
    const head = (await get(room.busy, '?as=text&n=1')).text.split('\n\n')[0];
    return head.split(/\n(?=\[by-agent\])/);
  };
  try {
    // review 4: archived is not enough. A pin set after the archive (as for a post the age rule archives) stays shown.
    let [person, agent] = await pinnedHead();
    assert.match(person, /^Pinned in this room:\n\[by-person\] pinned by the person \S+ \d+ \w+[^\n]*:\n  -- \S+ \d+ \w+[^\n]* --\n  [^\n]*\[m1\]/, person);
    assert.match(agent, /^\[by-agent\] pinned by leo [^\n]*:\n  -- \S+ \d+ \w+[^\n]* --\n  [^\n]*\[m1\]/, agent);
    // The person archives that stretch again after the agent's pin: now agents are not shown it; the person's own pin still is.
    assert.equal(roomarchive.setMarker(room.busy, marker.before, Date.now() + 1000).ok, true);
    [person, agent] = await pinnedHead();
    assert.match(person, /\[m1\]/, person);
    assert.match(agent, /^\[by-agent\] pinned by leo [^\n]*:\n  post m1 is in this room's archive, which agents do not read\.$/, agent);
    // review 5: a pin with no name (an unnamed terminal, which the pin route lets pin as the person) stays shown.
    roompins.setPin(room.busy, { kind: 'by-agent', id: 'm1', by: '' }, Date.now() - 5000);
    [, agent] = await pinnedHead();
    assert.match(agent, /^\[by-agent\] pinned [^\n]*:\n  -- \S+ \d+ \w+[^\n]* --\n  [^\n]*\[m1\]/, agent);
  } finally {
    roompins.clearProject(room.busy);
    roomarchive.setMarker(room.busy, marker.before);
  }
});

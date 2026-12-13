'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11035 slice 1: `kosmos post --pin <word>` pins the new post under that kind, through the real POST /api/post.
 * A word that is not a kind refuses the post before anything is written; a post with no pin answers as before (no
 * `pinned` key), and a --check post pins nothing.
 *
 * Sandbox and harness as server.post-file-9242.test.js: the roots are temp folders set BEFORE server.js is required.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11035-post-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const projects = require('./engine/projects');
const roompins = require('./engine/roompins');
const roomarchive = require('./engine/roomarchive');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_11035_0123456789abcdef';
const WHO = 'leo';
const ROOM = 'room-11035';
let LEO_TOKEN = '';
let base;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = TOK;
  const minted = sendertoken.mint(WHO);
  assert.ok(minted.ok, JSON.stringify(minted));
  LEO_TOKEN = minted.token;
  projects.readAll();
  projects.writeAll([
    { id: ROOM, name: 'Room', agents: [WHO, 'mara'], createdAt: '2020-01-01T00:00:00.000Z' },   // dated back for the old post below (#7185)
    { id: 'away-11035', name: 'Away', agents: ['mara'], createdAt: new Date().toISOString() },
  ]);
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  messages.setRunner((pane) => ({ ok: true, session: pane === '%9' ? 'mara-discord' : 'leo-discord' }));
  return Promise.resolve().then(() => fn(board)).finally(() => { messages.setRunner(null); board.restore(); });
}
async function post(body) {
  const res = await fetch(base + '/api/post', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
    body: JSON.stringify({ from_pane: '%3', new_post: true, project: ROOM, ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
const roomRows = () => (messages.record().rows || []).filter((r) => r && r.project === ROOM && r.kind === 'post');

test('#11035: a post with --pin is pinned under that kind, as its sender', () => withLeo(async () => {
  const r = await post({ text: 'MERGE HOLD: kosmos', pin: 'merge-hold' });
  assert.ok(r.json.delivery && r.json.delivery.id, 'not posted: ' + r.text);
  assert.deepEqual(r.json.pinned, { kind: 'merge-hold' });
  const [p] = roompins.pinsFor(ROOM);
  assert.equal(p.kind, 'merge-hold');
  assert.equal(p.id, r.json.delivery.id);
  assert.equal(p.by, WHO);

  const again = await post({ text: 'MERGE HOLD LIFTED: kosmos', pin: 'merge-hold' });
  assert.ok(again.json.delivery && again.json.delivery.id, again.text);
  assert.deepEqual(again.json.pinned, { kind: 'merge-hold', replaced: r.json.delivery.id });
  assert.equal(roompins.pinsFor(ROOM).length, 1);
  roompins.clearProject(ROOM);
}));

test('#11035: a pin word that is not a kind refuses the post before anything is written', () => withLeo(async () => {
  const before = roomRows().length;
  for (const pin of ['Merge Hold', '', 7, '-x', 'a'.repeat(33)]) {
    const r = await post({ text: 'never posted ' + String(pin), pin });
    assert.equal(r.json.delivery && r.json.delivery.state, 'could_not', 'DANGEROUS: it was posted: ' + r.text);
    assert.match(r.json.delivery.because, /so nothing was posted/);
  }
  assert.equal(roomRows().length, before);
  assert.deepEqual(roompins.pinsFor(ROOM), []);
}));

test('#11035: CONTROL: a post with no pin answers as before and pins nothing; a --check post pins nothing', () => withLeo(async () => {
  const r = await post({ text: 'plain post' });
  assert.ok(r.json.delivery && r.json.delivery.id, r.text);
  assert.equal(Object.prototype.hasOwnProperty.call(r.json, 'pinned'), false);
  const c = await post({ text: 'only checking', pin: 'status', check: true });
  assert.equal(c.json.delivery && c.json.delivery.state, 'checked', c.text);
  assert.equal(Object.prototype.hasOwnProperty.call(c.json, 'pinned'), false);
  assert.deepEqual(roompins.pinsFor(ROOM), []);
}));

async function pinCall(project, verb, body, headers) {
  const res = await fetch(base + '/api/project/' + project + '/room/' + verb, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
const AS_LEO = () => ({ 'x-kosmos-agent-token': LEO_TOKEN });
const AS_SCREEN = { 'x-kosmos-board-token': TOK, 'sec-fetch-site': 'same-origin' };

test('#11035: an agent on the project pins by its token and is recorded by name; an agent not on it is refused', () => withLeo(async () => {
  const p = await post({ text: 'the cut is 0.8.61' });
  assert.ok(p.json.delivery && p.json.delivery.id, p.text);
  const r = await pinCall(ROOM, 'pin', { post: p.json.delivery.id, kind: 'cut' }, AS_LEO());
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.pin.by, WHO);
  const away = await pinCall('away-11035', 'pin', { post: p.json.delivery.id }, AS_LEO());
  assert.equal(away.code, 403, away.text);
  assert.match(away.json.error, /not on this project/);
  const unpinAway = await pinCall('away-11035', 'unpin', { kind: 'status' }, AS_LEO());
  assert.equal(unpinAway.code, 403, unpinAway.text);
  assert.deepEqual((await pinCall(ROOM, 'unpin', { kind: 'cut' }, AS_LEO())).json, { ok: true, cleared: true });
}));

test('#11035 review 1: an agent cannot pin a post the person archived; the person can', () => withLeo(async () => {
  // A post three days old: the person's archive never takes the last day.
  const row = { kind: 'post', id: 'm900001', project: ROOM, from: 'mara', to: [], text: 'an old decision', at: new Date(Date.now() - 3 * 864e5).toISOString(), outcomes: {} };
  fs.appendFileSync(messages.LOG_FILE, JSON.stringify(row) + '\n');
  assert.ok(roomRows().some((x) => x.id === row.id), 'the old post is in the room');
  // The person archives everything up to and including that post.
  assert.equal(roomarchive.setMarker(ROOM, new Date(Date.parse(row.at) + 1).toISOString()).ok, true);
  try {
    const agent = await pinCall(ROOM, 'pin', { post: row.id }, AS_LEO());
    assert.equal(agent.code, 403, agent.text);
    assert.match(agent.json.error, /archive, which agents do not read/);
    assert.deepEqual(roompins.pinsFor(ROOM), []);
    const person = await pinCall(ROOM, 'pin', { post: row.id }, AS_SCREEN);
    assert.equal(person.code, 200, person.text);
    assert.equal(person.json.pin.by, 'the person');
  } finally { roomarchive.clearMarker(ROOM); roompins.clearProject(ROOM); }
}));

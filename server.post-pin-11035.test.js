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
  projects.writeAll([{ id: ROOM, name: 'Room', agents: [WHO, 'mara'], createdAt: new Date().toISOString() }]);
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

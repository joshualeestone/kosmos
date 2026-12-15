'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11115 slice 2: `kosmos reply --pin "the decision"` sends pin: true, and the reply is pinned as the conversation's
 * current decision once it is kept, recorded as pinned by the agent. These arms drive the real /api/reply route and read
 * the pin back the way the page does (GET /api/agent/<name>/thread `pinned`). Sandbox and sender as
 * server.reply-options-10699.test.js.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11115r-')));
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
const chat = require('./engine/chat');
const chatpins = require('./engine/chatpins');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_11115_0123456789abcdef';
const PAGE = { 'x-kosmos-board-token': TOK };
const WHO = 'leo';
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
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
  return Promise.resolve().then(() => fn(board)).finally(() => { messages.setRunner(null); board.restore(); });
}
async function reply(body) {
  const res = await fetch(base + '/api/reply', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
    body: JSON.stringify({ from_pane: '%3', ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
/* install/kosmos reads the pin only from an answer shaped '{"kept":'*',"pinned":{"ok":'*'}}' (its case pattern), so every
   answer carrying a pin is checked against that shape here, the real board's bytes rather than a hand-written stub. */
function assertCliShape(text) {
  assert.ok(text.startsWith('{"kept":'), 'kept is not FIRST, which install/kosmos needs: ' + text);
  assert.match(text, /,"pinned":\{"ok":[^]*\}\}$/, 'pinned is not LAST with ok first, which install/kosmos needs: ' + text);
}
const pageThread = async () => (await fetch(base + '/api/agent/' + encodeURIComponent(WHO) + '/thread', { headers: PAGE })).json();
const rows = () => chat.readThread(chat.DIRECT, WHO).messages.filter((m) => m && m.from === WHO);

test('#11115 slice 2: reply --pin keeps the reply and pins it, by the agent, as the page reads it', () => withLeo(async () => {
  try { chatpins.clearPin(WHO); } catch { /* none */ }
  const r = await reply({ text: 'Decision: ship 0.8.62 on Thursday.', pin: true });
  assert.equal(r.json.kept, true, r.text);
  assert.deepEqual(r.json.pinned, { ok: true });
  assert.ok(r.text.endsWith(',"pinned":{"ok":true}}'), 'pinned is not LAST, which install/kosmos needs: ' + r.text);
  assertCliShape(r.text);
  const row = rows().at(-1);
  const page = await pageThread();
  assert.ok(page.pinned, 'the page reads no pin');
  assert.equal(page.pinned.at, row.at);
  assert.equal(page.pinned.from, WHO);
  assert.equal(page.pinned.by, WHO);
  assert.match(page.pinned.excerpt, /ship 0\.8\.62 on Thursday/);
}));

test('#11115 slice 2: a second reply --pin replaces the first, and says so', () => withLeo(async () => {
  await reply({ text: 'First call.', pin: true });
  const r = await reply({ text: 'Second call.', pin: true });
  assert.deepEqual(r.json.pinned, { ok: true, replaced: true }, r.text);
  assertCliShape(r.text);
  assert.match((await pageThread()).pinned.excerpt, /Second call/);
}));

test('#11115 slice 2 CONTROL: a reply without --pin answers no pinned key and leaves the pin as it was', () => withLeo(async () => {
  await reply({ text: 'Pinned one.', pin: true });
  const r = await reply({ text: 'Just a note.' });
  assert.equal(r.json.kept, true, r.text);
  assert.equal('pinned' in r.json, false);
  assert.match((await pageThread()).pinned.excerpt, /Pinned one/);
  const off = await reply({ text: 'Not this.', pin: false });
  assert.equal('pinned' in off.json, false, off.text);
}));

test('#11115 slice 2: a pin that is not true or false is refused before the reply is kept', () => withLeo(async () => {
  const before = rows().length;
  for (const pin of ['yes', 1, null, {}]) {
    const r = await reply({ text: 'Should not go.', pin });
    assert.equal(r.json.kept, false, JSON.stringify(pin) + ' ' + r.text);
    assert.match(r.json.because, /pin is not something we can read/);
  }
  assert.equal(rows().length, before, 'a refused reply was kept');
}));

test('#11115 slice 2: a pin that cannot be written leaves the reply kept and says why', () => withLeo(async () => {
  const real = chatpins.setPin;
  chatpins.setPin = () => ({ ok: false, status: 503, because: 'we could not write the pin down on this computer' });
  try {
    const before = rows().length;
    const r = await reply({ text: 'Kept anyway.', pin: true });
    assert.equal(r.json.kept, true, r.text);
    assert.deepEqual(r.json.pinned, { ok: false, because: 'we could not write the pin down on this computer' });
    assertCliShape(r.text);
    assert.equal(rows().length, before + 1);
  } finally { chatpins.setPin = real; }
}));

test('#11115 slice 2: a pin write that throws leaves the reply kept and says why, in the shape install/kosmos reads', () => withLeo(async () => {
  const real = chatpins.setPin;
  chatpins.setPin = () => { throw new Error('disk gone'); };
  try {
    const before = rows().length;
    const r = await reply({ text: 'Kept despite a throw.', pin: true });
    assert.equal(r.json.kept, true, r.text);
    assert.deepEqual(r.json.pinned, { ok: false, because: 'we could not read the pins just now' });
    assertCliShape(r.text);
    assert.equal(rows().length, before + 1);
  } finally { chatpins.setPin = real; }
}));

test('#11115 slice 2: a pinned reply with answer buttons still answers pinned LAST, after optionsKept', () => withLeo(async () => {
  const r = await reply({ text: 'Ship it tonight?', options: ['Yes', 'No'], pin: true });
  assert.equal(r.json.kept, true, r.text);
  assert.equal(r.json.optionsKept, 2, r.text);
  assert.ok(r.json.pinned && r.json.pinned.ok === true, r.text);
  assertCliShape(r.text);
}));

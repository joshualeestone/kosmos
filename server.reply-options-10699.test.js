'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10699 part 2: `kosmos reply --option "Yes" --option "No" "the question"` keeps the answers on the reply's row,
 * where the page and the phones draw them as buttons. These arms drive the real /api/reply route and read the row back
 * the way the page does (GET /api/agent/<name>/thread). Sandbox and sender as server.reply-file-6726.test.js: temp
 * roots set before server.js is required, port 0, the sender through the messages.setRunner pane seam, on an enforcing
 * board with the agent's own token.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10699-')));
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
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_10699_0123456789abcdef';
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
const rows = () => chat.readThread(chat.DIRECT, WHO).messages.filter((m) => m && m.from === WHO);

test('kosmos#10699: --option answers are kept on the reply, cleaned, and reach the thread the page reads', () => withLeo(async () => {
  const r = await reply({ text: 'Ship it tonight?', options: ['Yes', '  Not   yet ', 'Ask me tomorrow'] });
  assert.equal(r.json.kept, true, r.text);
  assert.equal(r.json.optionsKept, 3);
  assert.deepEqual(rows().at(-1).options, ['Yes', 'Not yet', 'Ask me tomorrow']);
  const page = await (await fetch(base + '/api/agent/' + encodeURIComponent(WHO) + '/thread', { headers: PAGE })).json();
  const mine = (page.messages || []).filter((m) => m && m.text === 'Ship it tonight?');
  assert.equal(mine.length, 1, 'the reply is not in the page\'s read');
  assert.deepEqual(mine[0].options, ['Yes', 'Not yet', 'Ask me tomorrow'], 'the page\'s read dropped the answers');
}));

test('kosmos#10699: a bad answer list is a 400 and nothing is kept', () => withLeo(async () => {
  const before = rows().length;
  for (const [options, why] of [
    [[], /1 to 6/], ['Yes', /1 to 6/], [['a', 'b', 'c', 'd', 'e', 'f', 'g'], /at most 6/], [['Yes', 7], /each answer is words/],
    [['Yes', '   '], /empty/], [['Yes', 'x'.repeat(81)], /answer 2 is longer than 80 characters/], [['Yes', 'yes'], /answer 2 repeats an earlier one/],
  ]) {
    const r = await reply({ text: 'Q?', options });
    assert.equal(r.code, 400, JSON.stringify(options) + ' ' + r.text);
    assert.match(r.text, why, JSON.stringify(options));
    assert.doesNotMatch(r.text.replace(/^\{"error":"/, '').replace(/"\}$/, ''), /\\"/, 'a refusal quotes an answer, which the Mac command cuts at the quote');
  }
  const none = await reply({ text: '', options: ['Yes', 'No'] });
  assert.equal(none.code, 400, none.text);
  assert.equal(rows().length, before, 'a refused reply was kept');
}));

test('kosmos#10699 CONTROL: a reply without options carries none and answers no optionsKept', () => withLeo(async () => {
  const r = await reply({ text: 'Done.' });
  assert.equal(r.json.kept, true, r.text);
  assert.equal(r.json.optionsKept, undefined);
  assert.equal('options' in rows().at(-1), false);
}));

test('kosmos#10699: the engine keeps answers only on an agent\'s row, never on the person\'s', () => {
  const t = 'opts-' + Date.now();
  const person = chat.appendMessage(chat.DIRECT, t, { text: 'hi', at: new Date().toISOString(), options: ['Yes'] });
  assert.ok(person);
  const got = chat.readThread(chat.DIRECT, t).messages.at(-1);
  assert.equal('options' in got, false, 'a person\'s row kept answers');
});

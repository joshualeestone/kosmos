'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#10626: a line sent automatically for the person (`automatic: true`: a listener forwarding the person's outside
 * chats, a script's notice, the wake hello) is not counted as a message from the person the agent has not answered:
 * not by `kosmos inbox --unanswered`, and not by the restart greeting, which uses the same rule (unansweredOf).
 *
 *   node --test server.fwdunanswered-10626.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10626-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState, keepAgentReply } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const sendertoken = require('./engine/sendertoken');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, chat.threadFile(chat.DIRECT, 'leo')]);

const TOK = 'BOARDTOKEN_10626_0123456789abcde';
const WHO = 'leo';
let base;

let t0;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.token = TOK;
  boardAuthState.on = false;
  t0 = Date.parse('2026-10-25T10:00:00Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const placed = { state: chat.DELIVERY.PLACED };
  chat.appendMessage(chat.DIRECT, WHO, { text: 'answered question', at: at(0), delivery: placed });
  keepAgentReply(WHO, 'Done.', at(10));
  chat.appendMessage(chat.DIRECT, WHO, { text: 'forwarded from the team chat', automatic: true, at: at(20), delivery: placed });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'typed by the person', at: at(30), delivery: placed });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'another forwarded line', automatic: true, at: at(40), delivery: placed });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'marked loosely', automatic: 'yes', at: at(50), delivery: placed });
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

async function get(p) {
  const board = fleet.install([fleet.agent(WHO, { state: 'idle' })]);
  const tok = sendertoken.mint(WHO).token;
  try {
    const res = await fetch(base + p, { headers: { 'x-kosmos-agent-token': tok } });
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* text arm */ }
    return { code: res.status, text, json };
  } finally { sendertoken.revoke(WHO); board.restore(); }
}

test('#10626: --unanswered leaves out lines sent automatically; only exactly true counts as the mark', async () => {
  const r = await get('/api/inbox?unanswered=1');
  assert.equal(r.code, 200, r.text);
  assert.deepEqual(r.json.messages.map((m) => m.text), ['typed by the person', 'marked loosely'],
    'a forwarded line counted as the person\'s, or the typed one was lost: ' + r.text);
  // Control: the plain read still has the forwarded lines, so the unanswered rule is what left them out.
  const all = await get('/api/inbox');
  const texts = all.json.messages.map((m) => m.text);
  assert.ok(texts.includes('forwarded from the team chat') && texts.includes('another forwarded line'), all.text);
});

test('#10626: the restart greeting and the resume answer count through the same rule', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('function unansweredOf('), src.indexOf('function openWorkNow('));
  assert.match(fn, /&& m\.automatic !== true\n/, 'unansweredOf no longer leaves out a line sent automatically');
  // Every unanswered count is unansweredOf's: the startup greeting, the resume answer, and inbox.
  assert.equal((src.match(/unanswered = unansweredOf\(rows, name\)\.length/g) || []).length, 2, 'a greeting counts by another rule');
  assert.match(src, /if \(unanswered\) all = unansweredOf\(all, me\);/);
});

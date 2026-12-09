'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#9602: a resume after a crash. The newest session event is a `started` with no `stopped` after it, which a hard
 * kill leaves. A message the board pressed Enter on just before the kill can be missing from the resumed conversation
 * (measured on the card), so the hooks' ask (GET /api/away?as=waithook) answers `pending` the first time, and when the
 * hooks ask once more and there is still no `stopped`, #9239's line: the open tasks and the person's messages the agent
 * has not answered. A resume after a clean quit, a /clear, and a late `stopped` that lands between the asks are unchanged.
 *
 *   node --test server.resumecrash-9602.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9602resume-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const selfreport = require('./engine/selfreport');
const chat = require('./engine/chat');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, selfreport.fileFor('leo')]);

const TOK = 'BOARDTOKEN_9602_0123456789abcdef';
const M = 60 * 1000;
let base;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.token = TOK;
  boardAuthState.on = false;
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

function withBoard(fn2) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  return Promise.resolve().then(() => fn2()).finally(() => {
    board.restore();
    try { fs.rmSync(selfreport.fileFor('leo'), { force: true }); } catch { /* none */ }
    try { fs.rmSync(chat.threadFile(chat.DIRECT, 'leo'), { force: true }); } catch { /* none */ }
  });
}
function writeHistory(rows) {
  const file = selfreport.fileFor('leo');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify({ ...r, at: new Date(r.at).toISOString() })).join('\n') + '\n');
}
async function ask(tok, q) {
  const res = await fetch(base + '/api/away?' + q, { headers: { 'x-kosmos-agent-token': tok }, redirect: 'manual' });
  return { code: res.status, text: await res.text() };
}
// Two of the person's messages after the agent's last reply: #9239 counts 2 unanswered.
function twoUnanswered(t) {
  chat.appendMessage(chat.DIRECT, 'leo', { text: 'old one', at: new Date(t - 20 * M).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage(chat.DIRECT, 'leo', { from: 'leo', text: 'my reply', at: new Date(t - 19 * M).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage(chat.DIRECT, 'leo', { text: 'new one', at: new Date(t - 2 * M).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
  chat.appendMessage(chat.DIRECT, 'leo', { text: 'the one typed just before the crash', at: new Date(t - 1000).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
  // kosmos#10626: a line sent automatically (a listener forwarding an outside chat) does not make it three.
  chat.appendMessage(chat.DIRECT, 'leo', { text: 'forwarded from the team chat', automatic: true, at: new Date(t - 500).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
}
const crashed = (t) => [
  { state: 'stopped', by: 'auto', because: '', at: t - 90 * M },
  { state: 'started', by: 'auto', because: '', at: t - 60 * M },
  { state: 'working', by: 'auto', because: 'answering a prompt', at: t - 1000 },
];
const said = (r) => JSON.parse(r.text).hookSpecificOutput.additionalContext;

test('a resume after a crash: pending first, then the person\'s unanswered messages when the hook asks again', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory(crashed(t));
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      const first = await ask(tok, 'as=waithook');
      assert.equal(first.code, 200);
      assert.equal(first.text, '{"pending":true}', 'no `stopped` after the newest `started`: the hook is asked to look again');
      const second = await ask(tok, 'as=waithook');
      assert.equal(second.code, 200);
      assert.match(said(second), /2 direct messages from the person it has not answered: kosmos inbox --unanswered/);
      assert.doesNotMatch(said(second), /just before the crash|new one/, 'counts and commands only, never the words');
      // Review 1: inside the window every later ask gets the line too, so a second pane asking at the same time is not
      // left with nothing (it was a new pair before, and one pane could take the other's line).
      assert.match(said(await ask(tok, 'as=waithook')), /2 direct messages from the person/);
    } finally { sendertoken.revoke('leo'); }
  });
});

test('CONTROL: a resume after a clean quit is unchanged: no pending, no line', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory([...crashed(t), { state: 'stopped', by: 'auto', because: '', at: t - 500 }]);
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook')).text, '', 'its `stopped` landed: nothing to say, at once');
      assert.equal((await ask(tok, 'as=waithook')).text, '');
    } finally { sendertoken.revoke('leo'); }
  });
});

test('CONTROL: a /clear in the same shape is unchanged (it always follows its own SessionEnd)', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory(crashed(t));
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook&src=clear')).text, '');
      assert.equal((await ask(tok, 'as=waithook&src=clear')).text, '');
    } finally { sendertoken.revoke('leo'); }
  });
});

test('a late `stopped` that lands between the two asks is not a crash: the second ask says nothing', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory(crashed(t));
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook')).text, '{"pending":true}');
      writeHistory([...crashed(t), { state: 'stopped', by: 'auto', because: '', at: Date.now() }]);   // an in-session /resume's `stopped`, late
      assert.equal((await ask(tok, 'as=waithook')).text, '');
    } finally { sendertoken.revoke('leo'); }
  });
});

test('a second ask about a DIFFERENT started (a new crash) is a first ask again', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory(crashed(t));
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook')).text, '{"pending":true}');
      writeHistory([...crashed(t), { state: 'started', by: 'auto', because: '', at: Date.now() }]);   // another run started and crashed since
      assert.equal((await ask(tok, 'as=waithook')).text, '{"pending":true}', 'keyed by the started row, not by the name alone');
    } finally { sendertoken.revoke('leo'); }
  });
});

test('a crash with nothing waiting on the agent says nothing on the second ask', async () => {
  await withBoard(async () => {
    writeHistory(crashed(Date.now()));
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook')).text, '{"pending":true}');
      assert.equal((await ask(tok, 'as=waithook')).text, '', 'no open tasks and no unanswered messages: no line');
    } finally { sendertoken.revoke('leo'); }
  });
});

test('review 1: a crash in a session a RESUME continued (no `started` of its own) is caught too', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory([
      { state: 'started', by: 'auto', because: '', at: t - 90 * M },
      { state: 'working', by: 'auto', because: 'answering a prompt', at: t - 80 * M },
      { state: 'stopped', by: 'auto', because: '', at: t - 70 * M },   // a clean quit
      { state: 'working', by: 'auto', because: 'answering a prompt', at: t - 10 * M },   // the resumed session's turns
      { state: 'idle', by: 'auto', because: '', at: t - 2000 },
    ]);   // ... and then a crash: no `stopped`
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      assert.equal((await ask(tok, 'as=waithook')).text, '{"pending":true}');
      assert.match(said(await ask(tok, 'as=waithook')), /2 direct messages from the person it has not answered/);
    } finally { sendertoken.revoke('leo'); }
  });
});

test('CONTROL: a resume after a quit, before the resumed session takes a turn, is not a crash', async () => {
  await withBoard(async () => {
    const t = Date.now();
    writeHistory([
      { state: 'started', by: 'auto', because: '', at: t - 90 * M },
      { state: 'working', by: 'auto', because: 'answering a prompt', at: t - 80 * M },
      { state: 'stopped', by: 'auto', because: '', at: t - 70 * M },
      { state: 'needs_you', by: 'agent', because: 'may I merge', at: t - 75 * M },
    ].sort((x, y) => x.at - y.at));
    twoUnanswered(t);
    const tok = sendertoken.mint('leo').token;
    try {
      const r = await ask(tok, 'as=waithook');
      assert.notEqual(r.text, '{"pending":true}', 'a `stopped` with no turn after it is a clean end');
      assert.doesNotMatch(r.text, /direct messages from the person/);
    } finally { sendertoken.revoke('leo'); }
  });
});

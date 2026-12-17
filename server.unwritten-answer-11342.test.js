'use strict';
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#11342, through the REAL thread routes: an answer that went to the agent but could not be written into the
 * conversation closes the question's buttons all the same. The page and the apps draw them from a row's `options` and
 * close them on the person's next row; with no row written, the board serves the question without its `options`.
 *
 *   node --test server.unwritten-answer-11342.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unwritten-11342-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const chat = require('./engine/chat');
const page = require('./test-support/page.js');
const fleet = require('./test-support/fleet');
const { start, server } = require('./server');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT, chat.threadFile(chat.DIRECT, 'one11342')]);

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } });

// The page's own rule, so this holds what a person sees, not only what is served.
const openAt = vm.runInNewContext('(' + page.lift(page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8')), 'dmOpenOptionsAt') + ')');

const { PLACED, UNCONFIRMED, COULD_NOT } = chat.DELIVERY;
/** Runs fn({ ask, answer, open, older }) on a fresh agent. `answer` can have its row refused by the disk. */
async function withAgent(name, fn) {
  const real = { d: chat.deliverAsync, m: chat.deliverAutomaticAsync, h: chat.accountHeldVerdict, a: chat.appendMessage };
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  const url = `${base}/api/agent/${name}/thread`;
  const read = async (u) => { const r = await fetch(u); assert.equal(r.status, 200); return (await r.json()).messages; };
  try {
    chat.accountHeldVerdict = () => null;
    await fn({
      ask: (at, options) => assert.equal(real.a(chat.DIRECT, name, { from: name, text: 'Which?', wire: null, at, options }).recorded, true),
      answer: async (state, { written = false, body = {}, at = new Date().toISOString(), to = url } = {}) => {
        chat.deliverAsync = chat.deliverAutomaticAsync = async () => ({ state, at, because: state === PLACED ? null : 'a reason', paneState: null, paneNote: null });
        if (!written) chat.appendMessage = () => ({ recorded: false, because: 'we could not write this conversation down on this computer' });
        try {
          const r = await fetch(to, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Yes', ...body }) });
          const out = await r.json();
          assert.equal(r.status, 200, JSON.stringify(out));
          assert.deepEqual([out.delivery.state, out.recorded], [state, written]);
        } finally { chat.appendMessage = real.a; }
      },
      open: async () => openAt(await read(url)),
      older: async () => read(`${url}/older?before=100`),
    });
  } finally {
    chat.deliverAsync = real.d; chat.deliverAutomaticAsync = real.m; chat.accountHeldVerdict = real.h; chat.appendMessage = real.a;
    board.restore();
  }
}
const ago = (s) => new Date(Date.now() - s * 1000).toISOString();

test('#11342: it is the time the words went that counts, and the name in any case', async () => {
  await withAgent('four11342', async (a) => {
    const [first, sent, next] = [ago(60), ago(30), ago(20)];
    a.ask(first, ['Yes', 'No']);
    a.ask(next, ['A', 'B']);   // asked after the words went, and before the send was over
    await a.answer(PLACED, { at: sent, to: `${base}/api/agent/Four11342/thread` });
    assert.equal(await a.open(), next, 'a question asked after the answer went lost its buttons');
    await a.answer(PLACED, { at: next });
    assert.equal(await a.open(), null, 'the same millisecond is the question it answers');
  });
  await withAgent('five11342', async (a) => {
    const first = ago(60);
    a.ask(first, ['Yes', 'No']);
    await a.answer(PLACED, { to: `${base}/api/agent/Five11342/thread` });
    assert.equal(await a.open(), null, 'sent under another spelling of the name');
  });
});

for (const [state, name] of [[PLACED, 'one11342'], [UNCONFIRMED, 'two11342']]) {
  test(`#11342: an answer that is ${state} but not written closes its question, and a newer question opens`, async () => {
    await withAgent(name, async (a) => {
      const first = ago(60);
      a.ask(first, ['Yes', 'No']);
      assert.equal(await a.open(), first, 'PRECONDITION: the buttons are up');
      await a.answer(state);
      assert.equal(await a.open(), null, 'the buttons came back');
      const [row] = await a.older();
      assert.equal(row.text, 'Which?');
      assert.equal(row.options, undefined, 'nor from the earlier messages');
      const next = new Date(Date.now() + 1000).toISOString();
      a.ask(next, ['A', 'B']);
      assert.equal(await a.open(), next, 'a newer question has no buttons');
    });
  });
}

test('#11342 CONTROLS: a refused answer leaves the buttons; so does another agent\'s; a written one closes them by its row', async () => {
  await withAgent('three11342', async (a) => {
    const at = ago(60);
    a.ask(at, ['Yes', 'No']);
    assert.equal(await a.open(), at, 'another agent\'s unwritten answer closed this one');
    await a.answer(COULD_NOT);
    assert.equal(await a.open(), at, 'a refused answer can be pressed again');
    await a.answer(PLACED, { body: { automatic: true } });
    assert.equal(await a.open(), at, 'a message Kosmos sent is not the person\'s answer');
    await a.answer(PLACED, { written: true });
    assert.equal(await a.open(), null);
    assert.deepEqual((await a.older())[0].options, ['Yes', 'No'], 'a written answer takes nothing off the question');
  });
});

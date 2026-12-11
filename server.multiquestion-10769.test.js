'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10769 review 3: on Claude Code's form with several questions only a press of a button on the page answers, since a
 * press carries the screen it was drawn for (`asked`). A typed digit names no screen: on this form the screen moves on
 * after every answer, so a "1" typed while the page still showed the last question could submit the whole form.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mq-10769-'));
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
const chat = require('./engine/chat');
const status = require('./engine/status');
const fleet = require('./test-support/fleet');

const SCREENS = path.join(__dirname, 'test-support', 'claude-screens');
const REVIEW = fs.readFileSync(path.join(SCREENS, 'question-menu-multiquestion-review-2.1.345.txt'), 'utf8');
const TAB = fs.readFileSync(path.join(SCREENS, 'question-menu-multiquestion-2.1.345.txt'), 'utf8');
const IDLE = '⏺ Done.\n\n────────\n❯ \n────────\n  ⏸ manual mode on';

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const post = async (body) => {
  const res = await fetch(`${base}/api/agent/casey/thread`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const getThread = async () => (await fetch(`${base}/api/agent/casey/thread`, { headers: { 'sec-fetch-site': 'same-origin' } })).json();

async function withForm(screen, fn) {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen })]);
  let now = screen;
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.345\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: now, err: '' };
    if (args[0] === 'send-keys' && /^(\d|Escape)$/.test(args[args.length - 1])) now = IDLE;
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  calls.keys = () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]);
  calls.pasted = () => calls.filter((a) => a[0] === 'set-buffer').map((a) => a[a.length - 1]).join('');
  calls.setScreen = (s) => { now = s; };
  try { return await fn(calls); } finally { chat.resetForTests(); board.restore(); }
}

for (const [name, screen] of [['its Submit step', REVIEW], ['a question tab', TAB]]) {
  test(`#10769 review 3: a typed digit on ${name} is not sent, and nothing is pasted or pressed`, async () => {
    assert.ok(status.claudeQuestionMenu(screen), 'the control: the reader offers this screen');
    await withForm(screen, async (calls) => {
      const r = await post({ text: '1' });
      assert.deepEqual(calls.keys(), [], 'a typed 1 answered a form step nobody pressed on this page');
      assert.equal(calls.pasted(), '', 'the digit was pasted into the form');
      assert.notEqual(r.status, 200, JSON.stringify(r.json));
    });
  });
}

test('#10769 review 3: a press of Submit answers from the page goes out as its digit', async () => {
  await withForm(REVIEW, async (calls) => {
    const back = await getThread();
    assert.ok(back.asked, 'the Submit step drew no buttons');
    assert.deepEqual(back.options.map((o) => o.n), [1]);
    const r = await post({ text: '1', chose: back.options[0].label, asked: back.asked });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), ['1']);
  });
});

test('#10769 review 7: a stale press of Submit answers is refused before any key (the answers changed on the screen)', async () => {
  const changed = REVIEW.replace('Opening day:  Saturday', 'Opening day:  Friday').replace('Saturday', 'Friday');
  assert.notEqual(changed, REVIEW);
  assert.ok(status.claudeQuestionMenu(changed), 'the control: the changed Submit step is still offered');
  await withForm(REVIEW, async (calls) => {
    const back = await getThread();
    assert.ok(back.asked);
    calls.setScreen(changed);
    const r = await post({ text: '1', chose: back.options[0].label, asked: back.asked });
    assert.notEqual(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), [], 'Submit answers was pressed for answers the page never showed');
  });
});

test('#10769 review 7: a press whose words fail their check is not told it can type its number', async () => {
  await withForm(REVIEW, async (calls) => {
    const back = await getThread();
    const r = await post({ text: '1', asked: back.asked });
    assert.notEqual(r.status, 200);
    assert.doesNotMatch(JSON.stringify(r.json), /typing its number/);
    assert.deepEqual(calls.keys(), []);
  });
});

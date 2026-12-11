'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10782: the PERSON's room post to an agent whose screen has a question or a permission prompt open is kept and
 * told once when that is closed, and the room can say it waits. Real captures, scripted tmux, cards from
 * test-support/fleet, as roomhold-menu-5743.test.js.
 *
 *   node --test engine/personhold-10782.test.js
 */
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = path.join(os.tmpdir(), 'kosmos-personhold-10782-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
delete process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF;

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const roomhold = require('./roomhold');
const personhold = require('./personhold');
const fleet = require('../test-support/fleet');

const SCREENS = path.join(__dirname, '..', 'test-support', 'claude-screens');
const OPEN = {
  question: fs.readFileSync(path.join(SCREENS, 'question-menu-2.1.29x.txt'), 'utf8'),
  'permission prompt': fs.readFileSync(path.join(SCREENS, 'permission-prompt-bash-2.1.345.txt'), 'utf8'),
};
const IDLE = '❯ \n';
const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'april'];

/* One board: leo idle, april as given. `screen` can be changed while the test runs. */
function boardWith(april) {
  const at = { screen: april.screen };
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('april', { runner: 'claude', command: 'claude', ...april })]);
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.345\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: at.screen, err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  const typed = () => {
    const out = []; let cur = '';
    for (const a of calls) {
      if (a[0] === 'set-buffer') cur += a[a.length - 1];
      else if (a[0] === 'paste-buffer') { if (String(a[a.length - 1]).startsWith('=april')) out.push(cur); cur = ''; }
    }
    return out;
  };
  return { board, at, typed };
}
const say = (board, text) => messages.sendPost({ operator: true, project: PROJECT, text }, board.agents, MEMBERS);
const tell = (board, opts = {}) => personhold.tell('april', {
  roster: board.agents, DELIVERY: chat.DELIVERY, deliver: chat.deliverAutomaticAsync,
  canTell: (n) => chat.addressable(n, board.agents).ok === true && !chat.menuHeld(n, board.agents),
  shownOf: () => 'Henderson lease', stale: (p, ids, who) => messages.staleHeld(p, ids, undefined, undefined, who), ...opts });

test.beforeEach(() => {
  chat.resetForTests();
  messages.resetForTests();
  for (const d of [messages.LOG, roomhold.dir()]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* fresh */ } }
});
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

for (const kind of Object.keys(OPEN)) {
  test('#10782: the person\'s post while a ' + kind + ' is open is kept, told once when it is closed, in the person\'s own form', async () => {
    const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN[kind] });
    try {
      const sent = say(board, '@april the flour is late');
      assert.equal(sent.outcomes.april, roomhold.HELD, JSON.stringify(sent));
      assert.equal(sent.state, chat.DELIVERY.PLACED);
      assert.deepEqual(typed(), [], 'something was typed into the ' + kind);
      assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting', 'the room could not say it waits');

      assert.deepEqual(await tell(board), [], 'it was told with the ' + kind + ' still open');
      assert.deepEqual(typed(), []);
      assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting');

      at.screen = IDLE;
      await Promise.all([tell(board), tell(board)]);   // a turn end and the minute's look, at once
      await tell(board);
      const got = typed();
      assert.equal(got.length, 1, 'told ' + got.length + ' times');
      assert.ok(got[0].startsWith('[message from your operator · ' + sent.id + ' · project Henderson lease'), got[0]);
      assert.ok(got[0].includes('to answer, run: kosmos post --in-reply-to ' + sent.id + ' ' + PROJECT), got[0]);
      assert.ok(got[0].includes('kosmos room ' + PROJECT + ' --post ' + sent.id), got[0]);
      assert.equal(personhold.stateOf('april', PROJECT, sent.id), null, 'the room still says it waits');
    } finally { board.restore(); }
  });
}

test('#10782: two posts are one line, oldest first, and a third sent before they were told joins them', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    const b = say(board, 'and the oven is fixed');
    at.screen = IDLE;
    const c = say(board, '@april one more thing');
    assert.equal(c.outcomes.april, roomhold.HELD, 'the third was typed ahead of the two before it');
    await tell(board);
    const got = [typed().join('')];   // a long line goes in chunks
    assert.equal(got[0].split('from your operator').length - 1, 1, 'more than one line: ' + got[0]);
    assert.ok(got[0].startsWith('[3 messages from your operator · ' + [a.id, b.id, c.id].join(', ') + ', oldest first'), got[0]);
    assert.ok(got[0].includes('addressed to you by name: ' + a.id + ', ' + c.id), got[0]);
    const after = say(board, '@april and now?');
    assert.equal(after.outcomes.april, chat.DELIVERY.PLACED, 'once told, the next post is typed as ever');
  } finally { board.restore(); }
});

test('#10782: a board that starts again still has it, and a line that could not be typed is tried again', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const sent = say(board, '@april the flour is late');
    const again = require('node:child_process').execFileSync(process.execPath, ['-e',
      'process.stdout.write(String(require(' + JSON.stringify(path.join(__dirname, 'personhold.js')) + ').stateOf("april", ' + JSON.stringify(PROJECT) + ', ' + JSON.stringify(sent.id) + ')))'],
    { env: { ...process.env }, encoding: 'utf8' });
    assert.equal(again, 'waiting', 'a new board process did not find it');
    at.screen = IDLE;
    await tell(board, { deliver: async () => ({ state: chat.DELIVERY.COULD_NOT }) });
    assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting', 'lost by a refused try');
    await tell(board);
    assert.equal(typed().length, 1);
  } finally { board.restore(); }
});

test('#10782: an agent that is not running keeps it until it runs; after a day it is not told, and the room can say so', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const sent = say(board, '@april the flour is late');
    at.screen = IDLE;
    await tell(board, { canTell: () => false });
    assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting');
    await tell(board, { canTell: () => false, now: Date.now() + personhold.MAX_AGE_MS + 1000 });
    assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'lost');
    await tell(board);
    assert.deepEqual(typed(), [], 'a day-old request was told');
  } finally { board.restore(); }
});

test('#10782: not told once the agent has answered it, the person has deleted it, or the agent has left', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    const b = say(board, '@april and the oven');
    const gone = await messages.deletePostAsync({ projectId: PROJECT, id: b.id, roster: board.agents });
    assert.deepEqual(gone.told, ['leo'], 'april was told a post it never got was withdrawn');
    assert.equal(personhold.stateOf('april', PROJECT, b.id), null);
    at.screen = IDLE;
    const answered = new Set([a.id]);   // what messages.staleHeld gives for a post the member's own post replies to
    await tell(board, { stale: () => Object.assign(new Set(), { evenIfAsked: answered, answered }) });
    assert.deepEqual(typed(), [], 'an answered post was told');
    assert.equal(personhold.stateOf('april', PROJECT, a.id), null);
    personhold.keep('april', PROJECT, 'm99', true);
    roomhold.forgetProject('april', PROJECT);
    assert.equal(personhold.stateOf('april', PROJECT, 'm99'), null);
    personhold.keep('april', PROJECT, 'm99', true);
    roomhold.forget('april');
    assert.equal(personhold.any('april'), false);
  } finally { board.restore(); }
});

test('#10782: a post waiting to be told is not counted as silence, so the reminder does not go out for it', () => {
  const { board } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const sent = say(board, '@april the flour is late');
    const later = Date.now() + 60 * 60 * 1000;
    assert.equal(messages.unanswered(PROJECT, later)[sent.id], undefined);
    personhold.drop('april', PROJECT, [sent.id]);   // told: silence counts from here on
    assert.deepEqual(messages.unanswered(PROJECT, later)[sent.id], ['april']);
  } finally { board.restore(); }
});

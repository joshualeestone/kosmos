'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10782, through the real server: the person's room post to an agent with a question open is kept, the room's
 * own read says who it waits for, the agent's turn end tells it once, and then the room says nothing more.
 * Same sandbox and scripted tmux as server.roomhold-idle-4624.test.js.
 *
 *   node --test server.personhold-10782.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10782-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
delete process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF;

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const messages = require('./engine/messages');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const personhold = require('./engine/personhold');

const SCREENS = path.join(__dirname, 'test-support', 'claude-screens');
const MENU = fs.readFileSync(path.join(SCREENS, 'question-menu-2.1.29x.txt'), 'utf8');
const IDLE = '';   // no question on it
let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
});
test.after(() => {
  chat.setRunner(null);
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
const until = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await new Promise((r) => setTimeout(r, 20)); } return pred(); };

test('#10782: kept, shown as waiting in the room, told once at the turn end, then no longer shown', async () => {
  let screen = MENU;
  const calls = [];
  const board = fleet.install([fleet.agent('leo', { state: 'needs_you', runner: 'claude', command: 'claude', screen: MENU })]);
  chat.setRunner((args) => {
    calls.push(args);
    const out = args[0] === 'display-message' ? '2.1.212\t\t0\n' : args[0] === 'capture-pane' ? screen : '';
    return { ran: true, spawnFailed: false, status: 0, out, err: '' };
  });
  chat.setDryRun(false);
  const pasted = () => calls.filter((a) => a[0] === 'set-buffer').map((a) => a[a.length - 1]).join('');
  const made = projects.create({ name: 'Henderson lease', agents: ['leo'] }, board.agents);
  const id = (made.project || made).id;
  const tok = sendertoken.mint('leo').token;
  const room = async () => { const j = await (await fetch(base + '/api/project/' + id + '/room')).json(); return (j.rows || j.room || j.messages).find((m) => m.operator === true); };
  try {
    const res = await (await fetch(base + '/api/project/' + id + '/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '@leo the flour is late' }) })).json();
    assert.equal(res.delivery.state, 'placed', JSON.stringify(res));
    // kosmos#10858 (Josh 12-18, #11466): held, and nothing in the answer says so (CONTROL: the outcome still records it)
    assert.equal(res.delivery.outcomes.leo, 'held', JSON.stringify(res));
    assert.doesNotMatch(JSON.stringify(res), /not got it yet|passes it on/, 'the answer carries no held-wait sentence');
    assert.equal(res.delivery.noteIsHeld, undefined);
    assert.equal(pasted(), '', 'something was typed into the question');
    assert.deepEqual((await room()).waiting, ['leo']);
    assert.equal('given' in (await room()), false, 'kosmos#10827: said as given before it was told');

    screen = IDLE;
    await fetch(base + '/api/report', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tok }, body: JSON.stringify({ state: 'idle', auto: true }) });
    assert.ok(await until(() => !personhold.any('leo'), 5000), 'the turn end did not tell it');
    assert.equal(pasted().split('[message from your operator · ' + res.delivery.id).length - 1, 1, pasted());
    assert.equal('waiting' in (await room()), false, 'the room still says it waits');
    assert.deepEqual((await room()).given, ['leo'], 'kosmos#10827: told, and the room does not say it was given');

    // Never told within a day: the room says so, and reading the room with its own token is what ends it.
    personhold.keep('leo', id, res.delivery.id, { named: true }, Date.now() - personhold.MAX_AGE_MS - 1000);
    screen = MENU;
    await personhold.tell('leo', { roster: board.agents, DELIVERY: chat.DELIVERY, deliver: () => assert.fail('typed'), canTell: () => true, shownOf: () => 'Henderson lease', stale: () => new Set(), inRoom: () => () => true });
    const lost = await room();
    assert.deepEqual([lost.missed, 'waiting' in lost, 'given' in lost], [['leo'], false, false]);
    await fetch(base + '/api/project/' + id + '/room?as=text', { headers: { 'x-kosmos-agent-token': tok } });
    assert.equal('missed' in (await room()), false, 'it read the post and the room still says it was not reached');
    assert.deepEqual((await room()).given, ['leo'], 'kosmos#10827: reading the post in the room counts as given, and the room did not say so');
    // kosmos#10827: taken off the record without being given (the agent left the project, say): in none of the lists,
    // so the page can say nothing about it rather than "has it now".
    personhold.drop('leo', id, [res.delivery.id]);
    const off = await room();
    assert.deepEqual(['waiting' in off, 'missed' in off, 'given' in off], [false, false, false]);
  } finally {
    sendertoken.revoke('leo');
    messages.setRunner(null);
    chat.setRunner(null);
    board.restore();
  }
});

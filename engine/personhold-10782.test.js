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
/* kosmos#10790: the same for Codex's hook screens (its question, its list left open, one of its other pages). */
const CODEX = path.join(__dirname, '..', 'test-support', 'codex-screens');
const CODEX_IDLE = '› Ask Codex to do anything\n  gpt-5.4\n';
const CODEX_OPEN = {
  'Codex hook question': fs.readFileSync(path.join(CODEX, 'hook-review-menu-80cols-0.169.0.txt'), 'utf8'),
  'Codex hook list': fs.readFileSync(path.join(CODEX, 'hook-review-table-trusted-80cols-0.169.0.txt'), 'utf8'),
  'Codex hook page': '  SubagentStop hooks\n  Turn hooks on or off. Your changes are saved automatically.\n\n› [x]  1  Unnamed hook\n\n  Trust     Trusted\n\n  space/enter toggle · esc back',
};
/* kosmos#10792: and for Gemini's own question. */
const gemini = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'gemini-screens', f + '-0.61.0.txt'), 'utf8');
const grok = (f) => fs.readFileSync(path.join(__dirname, '..', 'test-support', 'grok-screens', f + '-1.0.106.txt'), 'utf8');   // kosmos#10791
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
    if (args[0] === 'paste-buffer' && at.onPaste) at.onPaste();
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.345\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: args.some((x) => String(x).startsWith('=april')) ? at.screen : IDLE, err: '' };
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
  shownOf: () => 'Henderson lease', stale: (p, ids, who) => messages.staleHeld(p, ids, undefined, undefined, who),
  inRoom: (p) => (id) => messages.record().rows.some((m) => m && m.project === p && m.id === id), ...opts });

test.beforeEach(() => {
  chat.resetForTests();
  messages.resetForTests();
  for (const d of [messages.LOG, roomhold.dir()]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* fresh */ } }
});
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

for (const [kind, open, idle, spec] of [...Object.keys(OPEN).map((k) => [k, OPEN[k], IDLE, {}]),
  ...Object.keys(CODEX_OPEN).map((k) => [k, CODEX_OPEN[k], CODEX_IDLE, { runner: 'codex', command: 'codex' }]),
  ['Gemini question', gemini('question'), gemini('after-escape-44cols'), { runner: 'gemini', command: 'node' }],
  ['Grok question', grok('question'), grok('after-answer'), { runner: 'grok', command: 'grok-native' }]]) {
  test('#10782: the person\'s post while a ' + kind + ' is open is kept, told once when it is closed, in the person\'s own form', async () => {
    const { board, at, typed } = boardWith({ state: 'needs_you', screen: open, ...spec });
    try {
      const sent = say(board, '@april the flour is late');
      assert.equal(sent.outcomes.april, roomhold.HELD, JSON.stringify(sent));
      assert.equal(sent.state, chat.DELIVERY.PLACED);
      assert.deepEqual(typed(), [], 'something was typed into the ' + kind);
      assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting', 'the room could not say it waits');

      assert.deepEqual(await tell(board), [], 'it was told with the ' + kind + ' still open');
      assert.deepEqual(typed(), []);
      assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'waiting');

      at.screen = idle;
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
    // Its age counts with no telling at all, so an agent nothing looks at any more does not stay "waiting" for good.
    personhold.keep('april', PROJECT, sent.id, { named: true }, Date.now() - personhold.MAX_AGE_MS - 1000);
    assert.equal(personhold.stateOf('april', PROJECT, sent.id), 'lost');
    await tell(board);
    assert.deepEqual(typed(), [], 'a day-old request was told');
    personhold.keep('april', PROJECT, sent.id, { named: true }, Date.now() - 15 * 24 * 60 * 60 * 1000);
    assert.equal(personhold.stateOf('april', PROJECT, sent.id), null, 'two weeks later the room still says so');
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
    await tell(board, { stale: () => Object.assign(new Set(), { evenIfAsked: answered, answered, cited: answered }) });
    assert.deepEqual(typed(), [], 'an answered post was told');
    assert.equal(personhold.stateOf('april', PROJECT, a.id), null);
    personhold.keep('april', PROJECT, 'm99', { named: true });
    roomhold.forgetProject('april', PROJECT);
    assert.equal(personhold.stateOf('april', PROJECT, 'm99'), null);
    personhold.keep('april', PROJECT, 'm99', { named: true });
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
    personhold.reached('april', PROJECT, [sent.id], later);   // told an hour later
    assert.equal(messages.unanswered(PROJECT, later + 60 * 1000)[sent.id], undefined, 'reminded a minute after it was told');
    assert.deepEqual(messages.unanswered(PROJECT, later + 11 * 60 * 1000)[sent.id], ['april'], 'and after that, never');
  } finally { board.restore(); }
});

test('#10782: answering a later post does not lose an earlier one that was never told', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    // A colleague's post after it, which april answers by its id: the real rule then assumes april read the one above it too.
    fs.appendFileSync(messages.LOG_FILE || messages.LOG, [
      { kind: 'post', id: 'm900', project: PROJECT, from: 'leo', to: ['april'], text: '@april the van?', at: new Date(Date.now() + 1000).toISOString(), outcomes: { april: 'placed' }, mentioned: ['april'] },
      { kind: 'post', id: 'm901', project: PROJECT, from: 'april', to: ['leo'], text: 'at nine', at: new Date(Date.now() + 2000).toISOString(), outcomes: { leo: 'placed' }, replyTo: 'm900' },
    ].map((r) => JSON.stringify(r) + '\n').join(''));
    const stale = messages.staleHeld(PROJECT, [a.id], undefined, undefined, 'april');
    assert.equal(stale.answered.has(a.id), true, 'premise: the wider rule counts it as answered');
    at.screen = IDLE;
    await tell(board);
    assert.ok(typed().join('').includes(a.id), 'the person\'s request was dropped');
  } finally { board.restore(); }
});

test('#10782: an attached file rides the line that tells it', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const note = ' [attached file: /tmp/price-list.pdf (application/pdf, 12 KB)]';
    messages.sendPost({ operator: true, project: PROJECT, text: '@april use this', trailer: note }, board.agents, MEMBERS);
    at.screen = IDLE;
    await tell(board);
    assert.ok(typed().join('').endsWith(note), typed().join(''));
  } finally { board.restore(); }
});

test('#10782: more posts than one line names are told in the next line, each id said once', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const ids = [];
    for (let i = 0; i < 7; i += 1) ids.push(say(board, '@april order number ' + i).id);
    at.screen = IDLE;
    await tell(board);
    assert.deepEqual(personhold.waiting('april', PROJECT).map((e) => e.id), ids.slice(5));
    await tell(board);
    const all = typed().join('');
    for (const id of ids) assert.match(all, new RegExp('\\b' + id + '\\b'), id + ' was never named');
    assert.equal(personhold.any('april'), false);
  } finally { board.restore(); }
});

test('#10782: not told before the room has the post, and one the room could not be read for stays', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    at.screen = IDLE;
    await tell(board, { inRoom: () => () => false });
    assert.equal(personhold.stateOf('april', PROJECT, a.id), 'waiting', 'a post still being delivered to others was dropped');
    await tell(board, { inRoom: () => () => null, now: Date.now() + 60 * 60 * 1000 });
    assert.equal(personhold.stateOf('april', PROJECT, a.id), 'waiting', 'an unreadable room lost it');
    assert.deepEqual(typed(), []);
    await tell(board, { inRoom: () => () => false, now: Date.now() + 60 * 60 * 1000 });
    assert.equal(personhold.stateOf('april', PROJECT, a.id), null, 'one the room never got stays for good');
  } finally { board.restore(); }
});

test('#10782: when the telling cannot be written down, the line is still typed only once', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  const sw = require('./securewrite');
  const real = sw.writeSecret;
  try {
    const a = say(board, '@april the flour is late');
    at.screen = IDLE;
    sw.writeSecret = () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); };
    await tell(board);
    await tell(board);
    assert.equal(typed().join('').split('message from your operator').length - 1, 1);
    assert.equal(personhold.stateOf('april', PROJECT, a.id), null);
  } finally { sw.writeSecret = real; board.restore(); }
});

test('#10782: a project whose record cannot be read keeps the post; one deleted while its line is typed is withdrawn', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    at.screen = IDLE;
    await tell(board, { shownOf: () => null });
    assert.equal(personhold.stateOf('april', PROJECT, a.id), 'waiting');
    let gone = null;
    await tell(board, { deliver: async (...x) => { gone = messages.deletePostAsync({ projectId: PROJECT, id: a.id, roster: board.agents }); return chat.deliverAutomaticAsync(...x); } });
    assert.ok((await gone).told.includes('april'), 'april was not told the post was withdrawn: ' + JSON.stringify(typed()));
  } finally { board.restore(); }
});

test('#10782: a room read gives the agent a post, but not its files: one with files still has its line', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    personhold.keep('april', PROJECT, 'm7', { named: true });
    personhold.keep('april', PROJECT, 'm8', { named: true, note: ' [with this: /f/price.pdf]' });
    personhold.reached('april', PROJECT, ['m7', 'm8'], undefined, true);
    assert.deepEqual([personhold.stateOf('april', PROJECT, 'm7'), personhold.stateOf('april', PROJECT, 'm8')], [null, 'waiting']);
    at.screen = IDLE;
    await tell(board, { inRoom: () => () => true });
    assert.match(typed().join(''), /m8[\s\S]*\/f\/price\.pdf/);
  } finally { board.restore(); }
});

/* kosmos#10790: a colleague's post. No turn end follows Codex's startup question, so the minute's look must tell it. */
for (const [whose, open, idle, spec] of [['Codex\'s hook', CODEX_OPEN['Codex hook question'], CODEX_IDLE, { runner: 'codex', command: 'codex' }],
  ['Gemini\'s', gemini('question'), gemini('after-escape-44cols'), { runner: 'gemini', command: 'node' }],
  ['Grok\'s', grok('question'), grok('after-answer'), { runner: 'grok', command: 'grok-native' }]]) {
test('#10790: a colleague\'s post held by ' + whose + ' question is told once by the minute\'s look, with no turn end', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: open, ...spec });
  try {
    const look = () => roomhold.flushReleased(board.agents, { isAgy: () => false, isLimitable: () => false, readReport: () => ({ report: null }), now: Date.now(), decayMs: 60000,
      deliver: chat.deliverAutomaticAsync, shownOf: (p) => p, DELIVERY: chat.DELIVERY, stale: null, boxEmpty: () => true });
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, board.agents, MEMBERS);
    assert.equal(sent.outcomes.april, roomhold.HELD, JSON.stringify(sent));
    assert.deepEqual(await look(), [], 'told with the question still open');
    assert.deepEqual(typed(), []);
    // The person's own post while the colleague's still waits: the older one keeps its place and its note.
    fs.rmSync(path.join(roomhold.dir(), 'april.paused'));
    assert.equal(say(board, '@april and the oven').outcomes.april, roomhold.HELD);
    assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'the older post lost its note');
    at.screen = idle;
    await look();
    assert.deepEqual(await look(), [], 'told twice');
    const got = typed().join('');   // a long line reaches Codex in more than one paste
    assert.equal(got.split('While you were away').length, 2, got);
    assert.match(got, new RegExp(sent.id));
    assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
  } finally { board.restore(); }
});
}

test('#10790: a post held for another reason, whose turn-end line then meets the open question, is told by the minute\'s look', async () => {
  for (const [runner, screen, noted] of [['codex', CODEX_OPEN['Codex hook page'], [PROJECT]], ['claude', OPEN.question, []]]) {
    const { board, typed } = boardWith({ state: 'needs_you', screen, runner, command: runner });
    try {
      roomhold.hold('april', PROJECT, roomhold.addressedId('m77'));
      await roomhold.flushOnIdle('april', { deliver: chat.deliverAutomaticAsync, roster: board.agents, shownOf: (p) => p, DELIVERY: chat.DELIVERY });
      assert.deepEqual(typed(), []);
      assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId('m77')], 'kept');
      assert.deepEqual(roomhold.pausedProjects('april'), noted, runner);
      roomhold.forget('april');
    } finally { board.restore(); }
  }
});

test('#10797: a kept post whose line meets a question that opens before its Enter is not counted as told, and is told once that has closed', async () => {
  for (const who of ['the person', 'a colleague']) {
    const open = gemini('question'); const idle = gemini('after-escape-44cols');
    let later = 0;
    const { board, at, typed } = boardWith({ state: 'needs_you', screen: open, runner: 'gemini', command: 'node' });
    try {
      const look = () => (who === 'the person' ? tell(board) : roomhold.flushReleased(board.agents, { isAgy: () => false, isLimitable: () => false, readReport: () => ({ report: null }), now: Date.now() + later, decayMs: 60000,
        deliver: chat.deliverAutomaticAsync, shownOf: (p) => p, DELIVERY: chat.DELIVERY, stale: null, boxEmpty: () => true }));
      messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
      const sent = who === 'the person' ? say(board, '@april the flour is late')
        : messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, board.agents, MEMBERS);
      assert.equal(sent.outcomes.april, roomhold.HELD, JSON.stringify(sent));
      const waits = () => (who === 'the person' ? personhold.stateOf('april', PROJECT, sent.id) === 'waiting' : roomhold.heldIn('april', PROJECT).length === 1);
      at.screen = idle;
      at.onPaste = () => { at.screen = open; };
      await look();
      assert.ok(typed().length > 0, 'PRECONDITION: its line was typed');
      assert.equal(waits(), true, who + ': counted as told, though no Enter followed');
      const before = typed().length;
      await look();
      assert.equal(typed().length, before, who + ': typed into the open question');
      at.onPaste = null; at.screen = idle;
      later = 10 * 60000;   // a line that did not get through is tried again after a wait
      await look();
      assert.ok(typed().length > before, who + ': never told');
      assert.equal(waits(), false, who);
    } finally { board.restore(); personhold.forget('april'); roomhold.forget('april'); }
  }
});

test('#10797: a colleague\'s post whose turn-end line meets a question before its Enter is left to the minute\'s look', async () => {
  const { board, at, typed } = boardWith({ state: 'unknown', screen: gemini('after-escape-44cols'), runner: 'gemini', command: 'node' });
  try {
    at.onPaste = () => { at.screen = gemini('question'); };
    roomhold.hold('april', PROJECT, roomhold.addressedId('m78'));
    await roomhold.flushOnIdle('april', { deliver: chat.deliverAutomaticAsync, roster: board.agents, shownOf: (p) => p, DELIVERY: chat.DELIVERY });
    assert.ok(typed().length > 0, 'PRECONDITION: its line was typed');
    assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId('m78')], 'kept');
    assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'no turn end follows that question');
  } finally { board.restore(); roomhold.forget('april'); }
});

test('#10790 CONTROL: at Claude\'s menu a colleague\'s post waits for the turn end, as before', () => {
  assert.equal(roomhold.noWakeAfterMenu({ held: true, heldBy: 'menu' }, { runner: 'claude' }), false);
  assert.equal(roomhold.noWakeAfterMenu({ held: true, heldBy: 'menu' }, {}), false);
  assert.equal(roomhold.noWakeAfterMenu({ held: true, heldBy: 'cap' }, { runner: 'codex' }), false);
  assert.equal(roomhold.noWakeAfterMenu({ held: true, heldBy: 'menu' }, { runner: 'codex' }), true);
  assert.equal(roomhold.noWakeAfterMenu({ state: 'could_not', menuOpen: true }, { runner: 'claude' }), false);
  for (const runner of ['claude', 'codex', 'gemini']) assert.equal(roomhold.noWakeAfterMenu({ state: 'could_not', scrolled: true }, { runner }), runner !== 'claude', runner);
});

test('#10782: a window scrolled back keeps the post, and a later one joins an earlier one whatever is in the way', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    const card = board.agents.find((c) => c.sessionName === 'april');
    const was = card.isAgentPane;
    card.isAgentPane = false; card.isAgentSession = false;   // stopped since
    const b = say(board, '@april and the oven');
    assert.equal(b.outcomes.april, roomhold.HELD);
    assert.deepEqual(personhold.waiting('april', PROJECT).map((e) => e.id), [a.id, b.id]);
    personhold.forget('april');
    assert.equal(say(board, '@april one more').outcomes.april, chat.DELIVERY.COULD_NOT, 'stopped, with nothing kept before it: said at once, as ever');
    card.isAgentSession = true;   // scrolled back, as status reads copy-mode
    assert.equal(chat.addressable('april', board.agents).scrolled, true);
    const c = say(board, '@april and the tables');   // nothing kept before it: the scroll alone
    assert.equal(c.outcomes.april, roomhold.HELD, JSON.stringify(c));
    assert.deepEqual(typed(), []);
    card.isAgentPane = was;
  } finally { board.restore(); }
});

test('#10782: a post the agent has answered by its id is not told, by the real reading of the room', async () => {
  const { board, at, typed } = boardWith({ state: 'needs_you', screen: OPEN.question });
  try {
    const a = say(board, '@april the flour is late');
    const b = say(board, '@april and the oven');
    messages.setRunner(() => ({ ok: true, session: 'april-discord' }));
    const r = messages.sendPost({ fromPane: '%9', project: PROJECT, text: 'It comes at six.', replyTo: b.id }, board.agents, MEMBERS);
    messages.setRunner(null);
    assert.ok(messages.record().rows.some((m) => m.from === 'april' && m.replyTo === b.id), JSON.stringify(r));
    at.screen = IDLE;
    await tell(board, { stale: (p, ids, who) => messages.staleHeld(p, ids, undefined, undefined, who) });
    assert.match(typed().join(''), new RegExp(a.id));
    assert.doesNotMatch(typed().join(''), new RegExp('\\b' + b.id + '\\b'), 'an answered post was told');
  } finally { board.restore(); }
});

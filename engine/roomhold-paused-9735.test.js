'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9735: a colleague's room post to a swarm that paused itself at its daily token limit (swarm.sweepOnce) was
 * refused by the paused-swarm gate in chat's typingGate, and when that member was the only one it was to wake, the post as a
 * whole was refused ("we could not get this post to anybody"). It is now kept for the member and noted, and
 * roomhold.flushReleased tells it once the card no longer reads paused. A pause the person made, and the person's own
 * post, keep the refusal. Every "was it typed" assertion reads the scripted tmux runner's recorded pastes.
 *
 *   node --test engine/roomhold-paused-9735.test.js
 */

const os = require('node:os');
const path = require('node:path');

const SANDBOX = path.join(os.tmpdir(), 'kosmos-roomhold-paused-9735-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');   // kosmos#10166: never this computer's real launch jobs (a fixture name can be a real agent's)
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
delete process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const chat = require('./chat');
const messages = require('./messages');
const status = require('./status');
const roomhold = require('./roomhold');
const store = require('./store');
const fleet = require('../test-support/fleet');
const selfreport = require('./selfreport');

test('sandbox: the store root is inside this process\'s temp dir', () => {
  assert.ok(path.resolve(store.ROOT).startsWith(path.resolve(os.tmpdir()) + path.sep), store.ROOT);
});

function fakeTmux() {
  const calls = [];
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  };
  fn.pastedTo = (session) => {
    const out = [];
    let cur = '', target = null, has = false;
    for (const a of calls) {
      if (a[0] === 'set-buffer') { cur += a[a.length - 1]; has = true; }
      else if (a[0] === 'paste-buffer') target = a[a.length - 1];
      else if (a[0] === 'send-keys' && a[a.length - 1] === 'Enter' && has) { out.push({ text: cur, target }); cur = ''; target = null; has = false; }
    }
    return out.filter((s) => String(s.target || '').startsWith('=' + session)).map((s) => s.text);
  };
  return fn;
}
function arm() {
  const t = fakeTmux();
  chat.setRunner(t);
  chat.setDryRun(false);
  chat.setPauser(() => {});
  return t;
}

test.beforeEach(() => {
  chat.resetForTests();
  messages.resetForTests();
  require('./roomloop').resetForTests();
  roomhold.forget('april');   // the in-memory retry backoff too
  for (const d of [messages.LOG, roomhold.dir(), selfreport.DIR]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* fresh */ } }
});
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* leo posts; april is a swarm, paused for `because` ('limit', 'stopped') or switched on (null). */
const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'april'];
function roster(board, because) {
  return board.agents.map((c) => (c.sessionName !== 'april' ? { ...c }
    : { ...c, state: 'idle', swarm: { active: because === null, pausedBecause: because, dailyTokenLimit: 100000 } }));
}
function flushDeps(r) {
  return {
    isAgy: (c) => c.runner === 'antigravity', isLimitable: chat.limitReleased,
    readReport: () => null, now: Date.now(), decayMs: status.REPORT_WORKING_DECAY_MS,
    deliver: chat.deliverAutomaticAsync, DELIVERY: chat.DELIVERY, roster: r,
    shownOf: () => 'Henderson lease', stale: (p, ids, who2) => messages.staleHeld(p, ids, undefined, undefined, who2),
  };
}
function withBoard(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('april', { state: 'idle' })]);
  messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
  return Promise.resolve().then(() => fn(board)).finally(() => { chat.resetForTests(); board.restore(); });
}

test('#9735 a colleague\'s post to a swarm paused at its token limit is kept, not refused, and nothing is typed', () => withBoard((board) => {
  const tmux = arm();
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.ok(sent.id, 'the post was refused: ' + JSON.stringify(sent));
  assert.doesNotMatch(String(sent.because || ''), /could not get this post to anybody/);
  assert.equal(sent.outcomes.april, roomhold.HELD, 'not held for the paused member: ' + JSON.stringify(sent.outcomes));
  assert.deepEqual(tmux.pastedTo('april'), [], 'typed into a paused swarm');
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId(sent.id)], 'not kept with its "names you" mark');
  assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'not noted for the minute sweep');
}));

test('#9735 CONTROL: a pause the person made still refuses, and so does the person\'s own post to a limit-paused swarm', () => withBoard((board) => {
  let tmux = arm();
  const stopped = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'stopped'), MEMBERS);
  assert.equal(stopped.id, null, 'a post to a stopped swarm was not refused');
  assert.match(stopped.because, /could not get this post to anybody/);
  assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
  assert.deepEqual(roomhold.pausedProjects('april'), []);
  assert.deepEqual(tmux.pastedTo('april'), []);

  tmux = arm();
  const own = messages.sendPost({ operator: true, project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  // The person's post reaches leo too, so it is recorded; april's own outcome is the refusal, with nothing kept for her.
  assert.equal(own.outcomes.april, chat.DELIVERY.COULD_NOT, 'the person\'s own post was kept for the paused swarm: ' + JSON.stringify(own.outcomes));
  assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
  assert.deepEqual(roomhold.pausedProjects('april'), []);
  assert.deepEqual(tmux.pastedTo('april'), []);
}));

test('#9735 the minute sweep waits while the swarm is paused and tells the post once when it is switched back on', () => withBoard(async (board) => {
  arm();
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.equal(sent.outcomes.april, roomhold.HELD);

  let tmux = arm();
  const paused = roster(board, 'limit');
  assert.deepEqual(await roomhold.flushReleased(paused, flushDeps(paused)), [], 'retried while still paused');
  assert.deepEqual(tmux.pastedTo('april'), []);
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId(sent.id)], 'the held post was disturbed while paused');

  tmux = arm();
  const on = roster(board, null);
  const done = await roomhold.flushReleased(on, flushDeps(on));
  assert.deepEqual(done.map((d) => [d.name, d.why, d.state]), [['april', 'paused', chat.DELIVERY.PLACED]]);
  const told = tmux.pastedTo('april');
  assert.equal(told.length, 1, 'not told exactly once');
  assert.match(told[0], new RegExp(sent.id));
  assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
  assert.deepEqual(roomhold.pausedProjects('april'), [], 'the note outlived the post it was for');

  tmux = arm();
  assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), [], 'told twice');
  assert.deepEqual(tmux.pastedTo('april'), []);
}));

test('#9735 CONTROL: without the note, a held post for a switched-on idle Claude member waits for its next wake', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m77'));
  const tmux = arm();
  const on = roster(board, null);
  assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), []);
  assert.deepEqual(tmux.pastedTo('april'), []);
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId('m77')]);
}));

test('#9735 the note is on disk (a board restart keeps it) and goes when the member is forgotten', () => {
  roomhold.hold('april', PROJECT, 'm5');
  assert.equal(roomhold.notePaused('april', PROJECT, 'm5'), true);
  const file = path.join(roomhold.dir(), store.safeKey('april') + '.paused');
  assert.ok(fs.existsSync(file), 'the note is not on disk');
  assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT]);
  roomhold.forget('april');
  assert.ok(!fs.existsSync(file), 'forget left the note behind');
  assert.deepEqual(roomhold.pausedProjects('april'), []);
});

test('#9735 pausedByLimit reads only a limit pause of one of our agents', () => withBoard((board) => {
  const april = board.agents.find((c) => c.sessionName === 'april');
  const card = (swarm, ours = true) => ({ ...april, isNamedOurs: ours, swarm });
  assert.equal(roomhold.pausedByLimit(card({ active: false, pausedBecause: 'limit' })), true);
  assert.equal(roomhold.pausedByLimit(card({ active: false, pausedBecause: 'stopped' })), false);
  assert.equal(roomhold.pausedByLimit(card({ active: true, pausedBecause: null })), false);
  assert.equal(roomhold.pausedByLimit(card({ active: false, pausedBecause: 'limit' }, false)), false);
  assert.equal(roomhold.pausedByLimit(card(null)), false);
  assert.equal(roomhold.pausedByLimit(null), false);
}));

test('#9735 a note that cannot be written refuses the post as before, rather than keeping it where nothing will tell it', () => withBoard((board) => {
  // A directory where the note file goes: the note cannot be read or written.
  fs.mkdirSync(path.join(roomhold.dir(), store.safeKey('april') + '.paused'), { recursive: true });
  const tmux = arm();
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.equal(sent.id, null, 'a post was kept with no note to release it: ' + JSON.stringify(sent.outcomes));
  assert.match(sent.because, /could not get this post to anybody/);
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [], 'held without a note');
  assert.deepEqual(tmux.pastedTo('april'), []);
}));

test('#9735 under the room-hold brake a post to a limit-paused swarm is refused as before', () => withBoard((board) => {
  process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF = '1';
  try {
    const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
    assert.equal(sent.id, null, 'kept under the brake: ' + JSON.stringify(sent.outcomes));
    assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
    assert.deepEqual(roomhold.pausedProjects('april'), []);
  } finally { delete process.env.AGENT_WORKFORCE_ROOM_HOLD_OFF; }
}));

test('#9735 a swarm switched back on while a usage limit or sign-out holds it is not flushed: its posts wait, untouched', () => withBoard(async (board) => {
  arm();
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.equal(sent.outcomes.april, roomhold.HELD);
  const real = chat.accountHeldVerdict;
  let asked = 0;
  chat.accountHeldVerdict = (n, r) => { if (n === 'april') { asked += 1; return { state: chat.DELIVERY.COULD_NOT, held: true, heldBy: 'limit' }; } return real(n, r); };
  try {
    const tmux = arm();
    const on = roster(board, null);
    assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), [], 'flushed while a usage limit holds it');
    assert.ok(asked > 0, 'the account hold was never asked');
    assert.deepEqual(tmux.pastedTo('april'), []);
    assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId(sent.id)]);
  } finally { chat.accountHeldVerdict = real; }
}));

test('#9735 older posts held for the member are noted too, so the project stays noted once the new post has gone', () => withBoard((board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m0'));
  arm();
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.equal(sent.outcomes.april, roomhold.HELD);
  const held = roomhold.heldIn('april', PROJECT);
  assert.ok(held.includes(roomhold.addressedId('m0')), 'the older post was not put back: ' + JSON.stringify(held));
  // The new post leaves the hold (told, or dropped as stale); the older one is still waiting on the same switch.
  roomhold.take('april', PROJECT);
  roomhold.restore('april', PROJECT, [roomhold.addressedId('m0')]);
  assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'the older post lost its note');
}));

test('#9735 only the paused gate\'s own refusal is kept: a limit-paused member refused for another reason is refused as before', () => withBoard((board) => {
  const r = roster(board, 'limit').map((c) => (c.sessionName === 'april' ? { ...c, target: null } : c));
  const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@april please check the lease' }, r, MEMBERS);
  assert.equal(sent.id, null, 'a member nothing could reach was kept: ' + JSON.stringify(sent.outcomes));
  assert.deepEqual(roomhold.heldIn('april', PROJECT), []);
  assert.deepEqual(roomhold.pausedProjects('april'), []);
}));

test('#9735 a release in which every line was refused is not tried again the next minute', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m3'));
  roomhold.notePaused('april', PROJECT, 'm3');
  let tries = 0;
  const refused = async () => { tries += 1; return { state: chat.DELIVERY.COULD_NOT, because: 'quiet hours' }; };
  const on = roster(board, null);
  const first = await roomhold.flushReleased(on, { ...flushDeps(on), deliver: refused });
  assert.deepEqual(first.map((d) => [d.name, d.why, d.state]), [['april', 'paused', chat.DELIVERY.COULD_NOT]]);
  assert.equal(tries, 1);
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId('m3')], 'a refused post was not put back');
  await roomhold.flushReleased(on, { ...flushDeps(on), deliver: refused, now: Date.now() + 60e3 });
  assert.equal(tries, 1, 'tried again a minute after every line was refused');
  assert.equal(roomhold.pausedBackingOff('april', Date.now() + 60e3), true);
  assert.equal(roomhold.pausedBackingOff('april', Date.now() + 11 * 60e3), false, 'CONTROL: the backoff never ends');
}));

test('#9735 a refused flush notes a limit-paused member\'s posts again, so a note dropped while they were taken out comes back', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m4'));
  assert.deepEqual(roomhold.pausedProjects('april'), [], 'the fixture starts with a note');
  const refused = async () => ({ state: chat.DELIVERY.COULD_NOT, because: 'paused', pausedSwarm: true });
  await roomhold.flushOnIdle('april', { deliver: refused, roster: roster(board, 'limit'), shownOf: () => 'Henderson lease', DELIVERY: chat.DELIVERY });
  assert.deepEqual(roomhold.heldIn('april', PROJECT), [roomhold.addressedId('m4')]);
  assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'not noted again on the put-back');
  // CONTROL: a member that is switched on is not noted.
  roomhold.forget('april');
  roomhold.hold('april', PROJECT, roomhold.addressedId('m4'));
  await roomhold.flushOnIdle('april', { deliver: refused, roster: roster(board, null), shownOf: () => 'Henderson lease', DELIVERY: chat.DELIVERY });
  assert.deepEqual(roomhold.pausedProjects('april'), []);
}));

test('#9735 a swarm switched back on with a menu up is not flushed', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m6'));
  roomhold.notePaused('april', PROJECT, 'm6');
  const real = chat.menuHeld;
  chat.menuHeld = (n, r) => (n === 'april' ? true : real(n, r));
  try {
    const tmux = arm();
    const on = roster(board, null);
    assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), [], 'flushed with a menu up');
    assert.deepEqual(tmux.pastedTo('april'), []);
  } finally { chat.menuHeld = real; }
}));

test('#9735 a release that told one project and was refused in another tries the refused one again the next minute', () => withBoard(async (board) => {
  for (const [p, x] of [[PROJECT, 'm7'], ['other-room', 'm8']]) { roomhold.hold('april', p, roomhold.addressedId(x)); roomhold.notePaused('april', p, x); }
  const asked = [];
  const deliver = async (n, text) => {
    asked.push(text);
    return /other-room/.test(text) ? { state: chat.DELIVERY.COULD_NOT, because: 'busy' } : { state: chat.DELIVERY.PLACED };
  };
  const on = roster(board, null);
  const deps = { ...flushDeps(on), deliver, shownOf: (id) => id };
  await roomhold.flushReleased(on, deps);
  assert.equal(asked.length, 2);
  await roomhold.flushReleased(on, { ...deps, now: Date.now() + 60e3 });
  assert.equal(asked.length, 3, 'a minute that told something backed off');
  assert.match(asked[2], /other-room/);
}));

test('#9735 the person\'s own post, refused for a limit-paused swarm, notes the older posts it took out and put back', () => withBoard((board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m0'));
  assert.deepEqual(roomhold.pausedProjects('april'), [], 'the fixture starts with a note');
  arm();
  const own = messages.sendPost({ operator: true, project: PROJECT, text: '@april please check the lease' }, roster(board, 'limit'), MEMBERS);
  assert.equal(own.outcomes.april, chat.DELIVERY.COULD_NOT);
  assert.ok(roomhold.heldIn('april', PROJECT).includes(roomhold.addressedId('m0')), 'the older post was not put back');
  assert.deepEqual(roomhold.pausedProjects('april'), [PROJECT], 'the older post was put back with no note');
  // CONTROL: the same refusal for a member that is not limit-paused notes nothing.
  roomhold.forget('april');
  roomhold.hold('april', PROJECT, roomhold.addressedId('m0'));
  messages.sendPost({ operator: true, project: PROJECT, text: '@april please check the lease' }, roster(board, 'stopped'), MEMBERS);
  assert.deepEqual(roomhold.pausedProjects('april'), []);
}));

test('#9735 a switched-on Claude swarm with text in its input box is not flushed', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m9'));
  roomhold.notePaused('april', PROJECT, 'm9');
  const tmux = arm();
  const on = roster(board, null);
  assert.deepEqual(await roomhold.flushReleased(on, { ...flushDeps(on), boxEmpty: () => false }), [], 'flushed over text in the box');
  assert.deepEqual(tmux.pastedTo('april'), []);
  const done = await roomhold.flushReleased(on, { ...flushDeps(on), boxEmpty: () => true });
  assert.deepEqual(done.map((d) => [d.name, d.why]), [['april', 'paused']], 'CONTROL: an empty box is flushed');
}));

test('#9735 a switched-on swarm that the working-at-once cap or the shared quota still holds is not flushed', () => withBoard(async (board) => {
  roomhold.hold('april', PROJECT, roomhold.addressedId('m10'));
  roomhold.notePaused('april', PROJECT, 'm10');
  const q = require('./agyquota');
  const realCap = q.heldForCap;
  const realQuota = q.heldForQuota;
  const on = roster(board, null);
  try {
    let tmux = arm();
    q.heldForCap = (n, ...rest) => (n === 'april' ? Date.now() + 60e3 : realCap(n, ...rest));
    assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), [], 'flushed while the cap holds it');
    assert.deepEqual(tmux.pastedTo('april'), []);
    q.heldForCap = realCap;
    q.heldForQuota = (n, ...rest) => (n === 'april' ? Date.now() + 60e3 : realQuota(n, ...rest));
    tmux = arm();
    assert.deepEqual(await roomhold.flushReleased(on, flushDeps(on)), [], 'flushed while the quota holds it');
    assert.deepEqual(tmux.pastedTo('april'), []);
  } finally { q.heldForCap = realCap; q.heldForQuota = realQuota; }
  const done = await roomhold.flushReleased(on, flushDeps(on));
  assert.deepEqual(done.map((d) => [d.name, d.why]), [['april', 'paused']], 'CONTROL: free of both, it is flushed');
}));

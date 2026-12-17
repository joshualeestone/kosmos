'use strict';
/**
 * #5948 (Windows half, steps 2-4): a Gemini or Grok agent whose turn failed on its sign-in KEEPS
 * the batch, tells the board once, stops running turns, retries the kept batch on a timer, clears
 * the board's line with a NON-auto report when a turn gets through, sends the kept batch first,
 * and hands kept messages to the next start of the agent. Every seam is faked (turn, board, kept
 * store), so this runs on any platform and never reaches a real board.
 *
 *   node --test engine/win32codexsup.signedout-5948.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { superviseCodexStreaming, keptStoreAt, SIGNED_OUT_ON, RATE_LIMIT_ON } = require('./win32codexsup');

const SENTENCE = 'Not signed in. To authenticate without a browser, run: grok login --device-code';
const OUT = { ok: false, signedOut: true, because: SENTENCE, error: 'exit 1; Not signed in.', sessionId: null, resetSession: true };
const OK = { ok: true, response: 'done', sessionId: 'conv-1' };

const NO_STREAM = { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} };
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
/* Time is the test's, not the machine's: setTimeout is mocked for this whole file, so the retry timer
   fires exactly when a test moves the clock past it, however loaded the box or the CI runner is.
   `wait(ms)` moves the clock in 5 ms steps and lets the promise chains each step starts run to the end
   (setImmediate stays real), so "a retry runs, fails, re-arms" happens in order inside one wait. */
test.mock.timers.enable({ apis: ['setTimeout'] });
const wait = async (ms) => {
  for (let at = 0; at < ms; at += 5) { test.mock.timers.tick(5); await settle(); }
};

/* An in-memory kept store with the keptStoreAt surface. */
function memKept(initial) {
  const files = new Map(initial ? Object.entries(initial) : []);
  const meta = new Map();   // kind and owed, as keptStoreAt keeps them
  return {
    files,
    meta,
    load(name) {
      const m = meta.get(name) || { kind: null, owed: false };
      return { ok: true, parts: files.has(name) ? files.get(name).slice() : [], kind: m.kind, owed: m.owed };
    },
    save(name, parts, kind, owed) { files.set(name, parts.slice()); meta.set(name, { kind: kind || null, owed: owed === true }); return { ok: true }; },
    clear(name) { files.delete(name); meta.delete(name); return { ok: true }; },
  };
}

/* A fake board: records every report, answers recorded, and keeps a "standing" line the way
   selfreport.record does: an AUTO idle/working/needs_you over a standing blocked is refused, so a
   clear that went out as auto would leave the line standing and the recovery tests would fail. */
function fakeBoard(over) {
  const o = over || {};
  const reports = [];
  let standing = null;
  return {
    reports,
    setStanding(s) { standing = s; },
    async report(entry) {
      reports.push(entry);
      if (o.refuse && o.refuse(entry, reports.length)) return { ok: false, recorded: false, because: 'board down' };
      if (entry.auto === true && ['idle', 'working', 'needs_you'].includes(entry.state) && standing && standing.state === 'blocked') {
        return { ok: false, recorded: false, because: 'it is waiting on a person (blocked), so an automatic ' + entry.state + ' did not overwrite that' };
      }
      standing = { found: true, state: entry.state, on: entry.on || null };
      return { ok: true, recorded: true };
    },
    async standing() { return standing; },
  };
}

/* A turn runner whose answer is decided by a switch the test flips (the "flag file"). */
function switchTurns() {
  const seen = [];
  const sw = { signedIn: false };
  const runTurn = async (o) => { seen.push(o.message); return sw.signedIn ? OK : OUT; };
  return { seen, sw, runTurn };
}

function start(runTurn, over) {
  return superviseCodexStreaming({ name: 'grokker', cwd: 'C:/w', runner: 'grok' }, Object.assign({
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'i1' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: { XAI_API_KEY: 'k' },
    runTurn,
    retryMs: 40,
    lastReport: () => null,   // review 1: never read the real store (fixture discipline), as the idle-5949 suite does
  }, over || {}));
}

test('#5948 a signed-out turn KEEPS its batch at the front, and messages after it wait behind it in order', async (t) => {
  const g = switchTurns();
  const board = fakeBoard();
  const kept = memKept();
  const h = start(g.runTurn, { board, keptStore: kept });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  assert.deepEqual(g.seen, ['m1']);
  h.send('m2', () => {});
  h.send('m3', () => {});
  await settle();
  assert.deepEqual(kept.files.get('grokker'), ['m1', 'm2', 'm3'], 'the kept batch first, then what came after, saved for a restart');
  assert.deepEqual(kept.meta.get('grokker'), { kind: 'signedOut', owed: true }, 'with its reason, and the board line it owes a clear');
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  const turn = g.seen[1];
  assert.ok(turn.startsWith('These 3 messages'), 'the retry carries the kept batch and the two that waited, as one turn');
  const at = ['m1', 'm2', 'm3'].map((m) => turn.indexOf('\n' + m));
  assert.ok(at.every((i) => i > 0));
  assert.deepEqual(at, at.slice().sort((a, b) => a - b), 'the kept message first, then the rest in order');
  assert.ok(!/These \d+ messages[\s\S]*These \d+ messages/.test(turn), 'a kept batch is never wrapped twice');
  assert.equal(kept.files.has('grokker'), false, 'delivered, so the kept file is cleared');
});

test('#5948 the board is told ONCE per signed-out spell, on the StopFailure seam', async (t) => {
  const g = switchTurns();
  const board = fakeBoard();
  const h = start(g.runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(200);   // several retries, all still signed out
  await settle();
  assert.ok(g.seen.length >= 3, 'it did retry (' + g.seen.length + ' turns)');
  const blocked = board.reports.filter((r) => r.state === 'blocked');
  assert.equal(blocked.length, 1, 'one blocked line, not one per retry');
  assert.deepEqual(blocked[0], { state: 'blocked', auto: true, owner: 'provider', on: SIGNED_OUT_ON, text: SENTENCE });
  assert.equal(SIGNED_OUT_ON, 'provider api (authentication_failed)', 'the exact word the board reads (kosmos-report-hook StopFailure)');
});

test('#5948 a seam the board did not record is written again on the next retry', async (t) => {
  const g = switchTurns();
  const board = fakeBoard({ refuse: (e, n) => n === 1 });
  const h = start(g.runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(200);
  await settle();
  const blocked = board.reports.filter((r) => r.state === 'blocked');
  assert.equal(blocked.length, 2, 'refused once, recorded on the retry, then not again');
});

test('#5948 signed out, a new message does NOT run a turn; only the retry timer does', async (t) => {
  const g = switchTurns();
  const h = start(g.runTurn, { board: fakeBoard(), keptStore: memKept(), retryMs: 60 * 60 * 1000 });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  for (const m of ['m2', 'm3', 'm4']) { const v = await new Promise((res) => h.send(m, res)); assert.equal(v.ok, true, 'still accepted'); }
  await settle();
  assert.deepEqual(g.seen, ['m1'], 'no turn ran for the three that arrived while signed out');
});

test('#5948 recovery writes a NON-auto idle over the standing blocked line', async (t) => {
  const g = switchTurns();
  const board = fakeBoard();
  const h = start(g.runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  const last = board.reports[board.reports.length - 1];
  assert.equal(last.state, 'idle');
  assert.equal(last.auto, false, 'an auto idle would be refused over the standing blocked (selfreport.js)');
  assert.equal(board.reports.filter((r) => r.state === 'idle').length, 1, 'cleared once');
});

/* kosmos#11389: the turn signs in only when the env it is handed carries the key, as grok and gemini do. The account
   (`acct.key`) is read again by rekey before each turn; the env the supervisor was started with has no key. */
function keyedTurns() {
  const seen = [];
  const acct = { key: null };
  const runTurn = async (o) => { seen.push({ message: o.message, key: (o.env && o.env.XAI_API_KEY) || null }); return o.env && o.env.XAI_API_KEY === 'good' ? OK : OUT; };
  const rekey = () => ({ env: acct.key ? { XAI_API_KEY: acct.key } : {}, pinFailed: false });
  return { seen, acct, runTurn, rekey };
}

test('kosmos#11389: a retry picks up a key put back after a signed-out turn, with no restart', async (t) => {
  const g = keyedTurns();
  const board = fakeBoard();
  const kept = memKept();
  const h = start(g.runTurn, { board, keptStore: kept, env: {}, rekey: g.rekey });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  assert.equal(g.seen.length, 1);
  assert.equal(g.seen[0].key, null, 'precondition: the first turn ran with no key and was signed out');
  assert.deepEqual(kept.files.get('grokker'), ['m1'], 'precondition: the batch is kept');
  g.acct.key = 'good';   // the person puts the key back
  await wait(120);
  await settle();
  assert.ok(g.seen.length >= 2, 'the retry ran');
  assert.equal(g.seen[g.seen.length - 1].key, 'good', 'the retry ran with the key as the account holds it now');
  assert.equal(kept.files.has('grokker'), false, 'delivered, so the kept file is cleared');
  const last = board.reports[board.reports.length - 1];
  assert.deepEqual([last.state, last.auto], ['idle', false], 'the board line is cleared');
});

/* The real wiring (no env, no stand-in for the account read): a temp Grok key account whose key file appears after the
   first, signed-out turn. `over` lets the control below switch only the per-turn read off. */
async function wiredRun(t, name, over) {
  const grokAccounts = require('./grokaccounts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-11389-'));
  // An XAI_API_KEY in this process's own env would ride into the turn env (childEnv passes it through) and sign the
  // first turn in; take it out for the test and put it back after.
  const hadKey = Object.prototype.hasOwnProperty.call(process.env, 'XAI_API_KEY');
  const oldKey = process.env.XAI_API_KEY;
  delete process.env.XAI_API_KEY;
  const seen = [];
  const runTurn = async (o) => { const k = (o.env && o.env.XAI_API_KEY) || null; seen.push(k); return k === 'xai-test-key-11389' ? OK : OUT; };
  const kept = memKept();
  const h = superviseCodexStreaming({ name, cwd: 'C:/w', runner: 'grok', configDir: dir }, Object.assign({
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'i1' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    runTurn,
    retryMs: 40,
    lastReport: () => null,
    board: fakeBoard(),
    keptStore: kept,
  }, over || {}));
  t.after(() => {
    h.stop();
    fs.rmSync(dir, { recursive: true, force: true });
    if (hadKey) process.env.XAI_API_KEY = oldKey;
  });
  h.send('m1', () => {});
  await settle();
  assert.equal(seen[0], null, 'precondition: no key file, so the first turn had no key');
  fs.writeFileSync(grokAccounts.keyFile(dir), 'xai-test-key-11389\n');
  await wait(120);
  await settle();
  assert.ok(seen.length >= 2, 'the retry ran');
  return { seen, kept };
}

test('kosmos#11389: wired for real (no env given): the account\'s key file is read again before the retry', async (t) => {
  const { seen, kept } = await wiredRun(t, 'grokwired');
  assert.equal(seen[seen.length - 1], 'xai-test-key-11389', 'the retry read the key file as it is now');
  assert.equal(kept.files.has('grokwired'), false, 'delivered');
});

test('kosmos#11389 CONTROL: the same wiring with only the per-turn read switched off stays signed out', async (t) => {
  // A rebuild that yields nothing keeps the env of the start, which is what every turn ran with before this change.
  const { seen, kept } = await wiredRun(t, 'grokstale', { rekey: () => null });
  assert.ok(seen.every((k) => k === null), 'a retry saw the key without the per-turn read: ' + JSON.stringify(seen));
  assert.deepEqual(kept.files.get('grokstale'), ['m1'], 'still kept, still signed out');
});

/* kosmos#11389: a Gemini agent's turns under a stand-in account read. `now` is what the account looks like before each
   turn: its key (null: none), the home turnEnv would pick, and whether turnEnv said the key home could not be made.
   Each turn records the resume id it was asked for and the home it ran on. */
function geminiTurns(t, now) {
  const asked = [];
  const homes = [];
  const events = [];
  const runTurn = async (o) => { asked.push(o.sessionId || null); homes.push(o.env.GEMINI_CLI_HOME || null); return OK; };   // OK carries conv-1
  const rekey = () => {
    const env = {};
    if (now.key) env.GEMINI_API_KEY = now.key;
    if (now.home) env.GEMINI_CLI_HOME = now.home;
    return { env, pinFailed: now.pinFailed === true };
  };
  const h = start(runTurn, { board: fakeBoard(), keptStore: memKept(), env: {}, rekey, onEvent: (e) => events.push(e) });
  t.after(() => h.stop());
  const turn = async (text) => { h.send(text, () => {}); await settle(); };
  const said = (action) => events.filter((e) => e.action === action).length;
  return { asked, homes, turn, said };
}

test('kosmos#11389: a key that appears moves the CLI home and starts a fresh conversation, said once; the same home resumes', async (t) => {
  const now = { key: null, home: null };
  const g = geminiTurns(t, now);
  await g.turn('a');
  await g.turn('b');
  Object.assign(now, { key: 'K', home: 'C:/keyhome' });   // the key came back; Gemini now runs in Kosmos's key home
  await g.turn('c');
  // CONTROL: turn b, on the same home, resumed the conversation turn a made; only turn c, after the move, did not.
  assert.deepEqual(g.asked, [null, 'conv-1', null], 'resume ids asked for, per turn');
  assert.deepEqual(g.homes, [null, null, 'C:/keyhome']);
  assert.equal(g.said('fresh-session'), 1, 'the fresh start is said in the log once');
});

test('kosmos#11389: a key that goes away moves the CLI home back and starts a fresh conversation', async (t) => {
  const now = { key: 'K', home: 'C:/keyhome' };
  const g = geminiTurns(t, now);
  await g.turn('a');
  Object.assign(now, { key: null, home: null });
  await g.turn('b');
  assert.deepEqual(g.homes, ['C:/keyhome', null]);
  assert.deepEqual(g.asked, [null, null]);
  assert.equal(g.said('fresh-session'), 1);
});

test('kosmos#11389: the person\'s own settings moving the home (same key, nothing failed) is taken, with a fresh conversation', async (t) => {
  // The case a shape-only rule would get stuck on: the person chose a Google login in their own gemini, so turnEnv
  // now pins the key home. Nothing failed, so the new env is taken, and the turn does not run on a login home.
  const now = { key: 'K', home: null };
  const g = geminiTurns(t, now);
  await g.turn('a');
  now.home = 'C:/keyhome';
  await g.turn('b');
  await g.turn('c');
  assert.deepEqual(g.homes, [null, 'C:/keyhome', 'C:/keyhome']);
  assert.deepEqual(g.asked, [null, null, 'conv-1'], 'fresh once on the move, then resumed in the new home');
  assert.equal(g.said('kept-env'), 0);
});

test('kosmos#11389: a key home that could not be made keeps the last env for those turns only, said once, then the next good build is taken', async (t) => {
  const now = { key: 'K', home: 'C:/keyhome' };
  const g = geminiTurns(t, now);
  await g.turn('a');
  Object.assign(now, { home: null, pinFailed: true });   // turnEnv: the key home could not be written this time
  await g.turn('b');
  await g.turn('c');
  Object.assign(now, { home: 'C:/keyhome', pinFailed: false });
  await g.turn('d');
  assert.deepEqual(g.homes, ['C:/keyhome', 'C:/keyhome', 'C:/keyhome', 'C:/keyhome'], 'no turn ran on the login home');
  assert.deepEqual(g.asked, [null, 'conv-1', 'conv-1', 'conv-1'], 'and the conversation was kept throughout');
  assert.equal(g.said('kept-env'), 1, 'said once for the spell, not once per turn');
  assert.equal(g.said('fresh-session'), 0);
});

test('kosmos#11389: a key home that stays broken is kept for 3 turns at most, then the home it can use is taken and said', async (t) => {
  const now = { key: 'K', home: 'C:/keyhome' };
  const g = geminiTurns(t, now);
  await g.turn('a');
  Object.assign(now, { home: null, pinFailed: true });   // the key home stays broken
  await g.turn('b');
  await g.turn('c');
  await g.turn('d');
  await g.turn('e');
  assert.deepEqual(g.homes, ['C:/keyhome', 'C:/keyhome', 'C:/keyhome', 'C:/keyhome', null], 'three kept turns, then the move');
  assert.equal(g.said('kept-env-ended'), 1, 'the end of the spell is said');
  assert.equal(g.said('fresh-session'), 1, 'and the move starts a fresh conversation');
  // The key home recovers, then breaks again: a new spell, with its counters and lines reset.
  Object.assign(now, { home: 'C:/keyhome', pinFailed: false });
  await g.turn('f');
  Object.assign(now, { home: null, pinFailed: true });
  await g.turn('g');
  assert.deepEqual(g.homes.slice(5), ['C:/keyhome', 'C:/keyhome'], 'back in the key home, then kept there in the new spell');
  assert.equal(g.said('fresh-session'), 2, 'the move back is a fresh conversation too');
  assert.equal(g.said('kept-env'), 2, 'the new spell says kept-env again');
});

test('kosmos#11389: a Codex agent never rebuilds its env per turn, even if handed a rekey', async (t) => {
  let calls = 0;
  const rekey = () => { calls += 1; return { env: { CODEX_HOME: 'X' }, pinFailed: false }; };
  const envs = [];
  const runTurn = async (o) => { envs.push(o.env); return OK; };
  const h = superviseCodexStreaming({ name: 'codexer', cwd: 'C:/w', runner: 'codex' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'i1' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    runTurn,
    lastReport: () => null,
    env: { CODEX_HOME: 'C:/codexhome' },
    rekey,
    swapWait: () => true,
  });
  t.after(() => h.stop());
  h.send('a', () => {});
  await settle();
  h.send('b', () => {});
  await settle();
  assert.equal(envs.length, 2, 'precondition: both turns ran');
  assert.equal(calls, 0, 'a Codex agent took a rekey it was handed');
  assert.ok(envs.every((e) => e.CODEX_HOME === 'C:/codexhome'), 'both turns ran on the env of the start');
});

test('kosmos#11389: a key home that could not be made with a DIFFERENT key is not kept (the key change wins)', async (t) => {
  const now = { key: 'K1', home: 'C:/keyhome' };
  const g = geminiTurns(t, now);
  await g.turn('a');
  Object.assign(now, { key: 'K2', home: null, pinFailed: true });
  await g.turn('b');
  assert.deepEqual(g.homes, ['C:/keyhome', null], 'the new key was taken, on the home turnEnv could give it');
  assert.equal(g.said('kept-env'), 0);
});

test('kosmos#11389: wired (the real rebuild closure, a Gemini agent): turnEnv\'s onPinFailed keeps the key home for that turn', async (t) => {
  // Only win32keyed.turnEnv is stood in (o.keyedTurnEnv); the closure that turns its onPinFailed into pinFailed, and
  // pump()'s rule, are the production code.
  const homes = [];
  const asked = [];
  const events = [];
  const step = { n: 0 };
  const keyedTurnEnv = (runner, base, dir, deps) => {
    step.n += 1;
    if (step.n === 3 && deps && typeof deps.onPinFailed === 'function') { deps.onPinFailed(); return Object.assign({}, base, { GEMINI_API_KEY: 'K' }); }
    return Object.assign({}, base, { GEMINI_API_KEY: 'K', GEMINI_CLI_HOME: 'C:/keyhome' });
  };
  const runTurn = async (o) => { homes.push(o.env.GEMINI_CLI_HOME || null); asked.push(o.sessionId || null); return OK; };
  const h = superviseCodexStreaming({ name: 'gemwired', cwd: 'C:/w', runner: 'gemini' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'i1' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    runTurn,
    retryMs: 40,
    lastReport: () => null,
    board: fakeBoard(),
    keptStore: memKept(),
    keyedTurnEnv,
    onEvent: (e) => events.push(e),
  });
  t.after(() => h.stop());
  h.send('a', () => {});   // build 1 at the start, build 2 for this turn
  await settle();
  h.send('b', () => {});   // build 3: the key home could not be made
  await settle();
  h.send('c', () => {});   // build 4: made again
  await settle();
  assert.deepEqual(homes, ['C:/keyhome', 'C:/keyhome', 'C:/keyhome'], 'no turn ran on the login home');
  assert.deepEqual(asked, [null, 'conv-1', 'conv-1'], 'and the conversation was kept');
  assert.equal(events.filter((e) => e.action === 'kept-env').length, 1, 'said once');
});

test('kosmos#11389: a rebuild that throws keeps the env the last turn ran with, and says so once per spell', async (t) => {
  const seen = [];
  const events = [];
  const runTurn = async (o) => { seen.push((o.env && o.env.XAI_API_KEY) || null); return OK; };
  let calls = 0;
  const rekey = () => { calls += 1; if (calls > 1) throw new Error('unreadable'); return { env: { XAI_API_KEY: 'k1' }, pinFailed: false }; };
  const h = start(runTurn, { board: fakeBoard(), keptStore: memKept(), env: {}, rekey, onEvent: (e) => events.push(e) });
  t.after(() => h.stop());
  h.send('a', () => {});
  await settle();
  h.send('b', () => {});
  await settle();
  h.send('c', () => {});
  await settle();
  assert.deepEqual(seen, ['k1', 'k1', 'k1'], 'the later turns kept the first turn\'s env');
  const failed = events.filter((e) => e.action === 'rekey-failed');
  assert.equal(failed.length, 1, 'said once for two failed rebuilds');
  assert.match(failed[0].because, /unreadable/);
});

test('#5948 recovery leaves the agent\'s OWN newer report alone (it asked a question during the turn)', async (t) => {
  const g = switchTurns();
  const board = fakeBoard();
  const runTurn = async (o) => {
    const r = await g.runTurn(o);
    if (r.ok) board.setStanding({ found: true, state: 'needs_you', on: null });   // the agent's own report, mid-turn
    return r;
  };
  const h = start(runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  assert.deepEqual(g.seen, ['m1', 'm1'], 'the kept batch was retried and delivered');
  assert.equal(board.reports.filter((r) => r.state === 'blocked').length, 1, 'it had said it was signed out');
  assert.equal(board.reports.filter((r) => r.state === 'idle').length, 0, 'its question is not overwritten');
});

test('#5948 after recovery the kept batch went first and later messages run normally, no retry timer left', async (t) => {
  const g = switchTurns();
  const h = start(g.runTurn, { board: fakeBoard(), keptStore: memKept() });
  t.after(() => h.stop());
  h.send('kept', () => {});
  await settle();
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  h.send('after', () => {});
  await settle();
  assert.deepEqual(g.seen, ['kept', 'kept', 'after'], 'the kept batch failed, was retried and delivered, then the next message on its own');
  const n = g.seen.length;
  await wait(150);
  assert.equal(g.seen.length, n, 'no stray retries once signed in');
});

test('#5948 RESTART: kept messages are handed to the next start of the agent and run at once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    const g = switchTurns();
    const board = fakeBoard();
    const h1 = start(g.runTurn, { board, keptStore: store, retryMs: 60 * 60 * 1000 });
    h1.send('one', () => {});
    await settle();
    h1.send('two', () => {});
    await settle();
    h1.stop();
    assert.deepEqual(store.load('grokker').parts, ['one', 'two'], 'on disk across the stop');

    g.sw.signedIn = true;   // signed back in, then the agent is restarted as a new session
    const seen2 = [];
    const h2 = start(async (o) => { seen2.push(o.message); return OK; }, { board, keptStore: keptStoreAt(dir) });
    await settle();
    await settle();
    assert.equal(seen2.length, 1, 'the new session ran the kept messages at once, without waiting for a message');
    assert.ok(seen2[0].includes('\none') && seen2[0].indexOf('\none') < seen2[0].indexOf('\ntwo'), 'both, in order');
    assert.deepEqual(store.load('grokker').parts, [], 'delivered, so cleared');
    assert.equal(board.reports[board.reports.length - 1].state, 'idle', 'and the blocked line the last run left is cleared');
    h2.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 RESTART still signed out: the spell carries on in the new session, nothing dropped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    store.save('grokker', ['old']);
    const g = switchTurns();
    const board = fakeBoard();
    const h = start(g.runTurn, { board, keptStore: store, retryMs: 60 * 60 * 1000 });
    await settle();
    assert.deepEqual(g.seen, ['old']);
    h.send('new', () => {});
    await settle();
    assert.deepEqual(g.seen, ['old'], 'held');
    assert.deepEqual(store.load('grokker').parts, ['old', 'new']);
    assert.equal(board.reports.filter((r) => r.state === 'blocked').length, 1, 'this run says it is signed out, once');
    h.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 an unreadable kept file is set aside and said, not silently dropped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    fs.writeFileSync(path.join(dir, 'grokker.json'), '\0\0\0\0');   // what a BSOD leaves (#5431)
    const events = [];
    const h = start(async () => OK, { board: fakeBoard(), keptStore: keptStoreAt(dir), onEvent: (e) => events.push(e) });
    const said = events.find((e) => e.action === 'kept-unreadable');
    assert.ok(said, 'it is said on the log');
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('grokker.json.unreadable-')), 'the bytes are kept aside');
    h.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 a retry that keeps failing for ANOTHER reason ends the spell after RETRY_STRIKES tries (review 1, 11-30)', async (t) => {
  let n = 0;
  const seen = [];
  const runTurn = async (o) => { seen.push(o.message); n++; return n === 1 ? OUT : { ok: false, error: 'exit 1; Model grok-9 not found', sessionId: null }; };
  const board = fakeBoard();
  const kept = memKept();
  const h = start(runTurn, { board, keptStore: kept });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(240);
  await settle();
  assert.deepEqual(seen, ['m1', 'm1', 'm1', 'm1'], 'the first try was held; each of RETRY_STRIKES (3) retries failed for another reason; only then was it dropped like any failed turn');
  assert.equal(board.reports[board.reports.length - 1].state, 'idle', 'the signed-out line is cleared');
  assert.equal(kept.files.has('grokker'), false);
});

test('#5948 codex is unchanged: a codex turn is never kept', async (t) => {
  const seen = [];
  const h = superviseCodexStreaming({ name: 'coder', cwd: 'C:/w', runner: 'codex' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 's', token: 't', instance: 'i' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: {},
    runTurn: async (o) => { seen.push(o.message); return OUT; },
    retryMs: 20,
  });
  t.after(() => h.stop());
  h.send('a', () => {});
  await settle();
  h.send('b', () => {});
  await wait(80);
  assert.deepEqual(seen, ['a', 'b'], 'each message ran its own turn, as before');
});

test('#5948 a message that arrives DURING a retry does not drop the retried batch from the kept file', async (t) => {
  const kept = memKept();
  let release;
  let n = 0;
  const seen = [];
  const runTurn = (o) => { seen.push(o.message); n++; if (n === 1) return Promise.resolve(OUT); return new Promise((r) => { release = r; }); };
  const h = start(runTurn, { board: fakeBoard(), keptStore: kept });
  t.after(() => h.stop());
  h.send('kept', () => {});
  await wait(80);   // the retry is now running and held open
  assert.equal(seen.length, 2, 'the retry started');
  h.send('late', () => {});
  await settle();
  assert.deepEqual(kept.files.get('grokker'), ['kept', 'late'], 'the batch in flight is still kept, ahead of the late one');
  release(OUT);
  await settle();
  assert.deepEqual(kept.files.get('grokker'), ['kept', 'late'], 'still signed out: both kept, in order');
});

test('#5948 a retry that THROWS keeps its batch for the next retry', async (t) => {
  let n = 0;
  const seen = [];
  const runTurn = async (o) => { seen.push(o.message); n++; if (n === 1) return OUT; if (n === 2) throw Object.assign(new Error('boom'), { code: 'EBOOM' }); return OK; };
  const kept = memKept();
  const h = start(runTurn, { board: fakeBoard(), keptStore: kept });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(200);
  await settle();
  assert.deepEqual(seen, ['m1', 'm1', 'm1'], 'failed signed out, threw on the retry, delivered on the next');
  assert.equal(kept.files.has('grokker'), false);
});

test('#5948 a clear the board refused is tried again on the timer', async (t) => {
  const g = switchTurns();
  const board = fakeBoard({ refuse: (e) => e.state === 'idle' && board.reports.filter((r) => r.state === 'idle').length === 1 });
  const h = start(g.runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  g.sw.signedIn = true;
  await wait(200);
  await settle();
  const idles = board.reports.filter((r) => r.state === 'idle');
  assert.equal(idles.length, 2, 'refused once, then written on the timer, with no message needed');
  assert.equal(g.seen.length, 2, 'no extra turn was run to get it there');
});

test('#5948 a new spell that starts while the previous clear is on its way keeps its own clear owed', async (t) => {
  const seen = [];
  const outcomes = [OUT, OK, OUT, OK];
  const runTurn = async (o) => { seen.push(o.message); return outcomes.shift() || OK; };
  let releaseIdle = null;
  const reports = [];
  let standing = null;
  const board = {
    async report(e) {
      reports.push(e);
      if (e.state === 'idle' && !releaseIdle) await new Promise((r) => { releaseIdle = r; });   // the first clear is slow
      standing = { found: true, state: e.state, on: e.on || null };
      return { ok: true, recorded: true };
    },
    async standing() { return standing; },
  };
  const h = start(runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('a', () => {});
  await wait(80);            // spell 1, then the retry answers: a clear starts and hangs
  h.send('b', () => {});     // this turn fails signed out again: spell 2
  await settle();
  releaseIdle();             // the slow clear for spell 1 lands only now
  await wait(150);
  await settle();
  const states = reports.map((r) => r.state);
  assert.equal(states[states.length - 1], 'idle', 'spell 2 was cleared too: ' + states.join(','));
  assert.equal(standing.state, 'idle');
});

test('#5948 a kept file that cannot be saved is said on the log', async (t) => {
  const g = switchTurns();
  const events = [];
  const kept = Object.assign(memKept(), { save: () => ({ ok: false, because: 'its kept messages could not be saved (EACCES)' }) });
  const h = start(g.runTurn, { board: fakeBoard(), keptStore: kept, onEvent: (e) => events.push(e), retryMs: 60 * 60 * 1000 });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  assert.ok(events.some((e) => e.action === 'kept-not-saved' && /EACCES/.test(e.because)));
});

/* ---- usage limits (the Gemini quota case, folded into #5948) ---- */

const QUOTA_OUT = { ok: false, quota: true, because: 'You have exhausted your daily quota on this model.', error: 'exit 1; quota', sessionId: null, resetSession: true };

test('#5948 a turn out of usage keeps its batch and tells the board ONCE, on the rate_limit word', async (t) => {
  let limited = true;
  const seen = [];
  const runTurn = async (o) => { seen.push(o.message); return limited ? QUOTA_OUT : OK; };
  const board = fakeBoard();
  const kept = memKept();
  const h = start(runTurn, { board, keptStore: kept });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  h.send('m2', () => {});
  await wait(150);
  await settle();
  const blocked = board.reports.filter((r) => r.state === 'blocked');
  assert.equal(blocked.length, 1);
  assert.deepEqual(blocked[0], { state: 'blocked', auto: true, owner: 'provider', on: RATE_LIMIT_ON, text: QUOTA_OUT.because });
  assert.equal(RATE_LIMIT_ON, 'provider api (rate_limit)', 'the word the StopFailure hook writes for a usage limit (#5805)');
  assert.deepEqual(kept.files.get('grokker'), ['m1', 'm2']);
  assert.equal(kept.meta.get('grokker').kind, 'quota');
  assert.ok(seen.slice(1).every((m) => m.startsWith('Note from Kosmos: an earlier attempt') && m.includes('These 2 messages')),
    'only retries ran, each with both, under the note that an earlier attempt may have partly acted (review 1)');
  limited = false;
  await wait(120);
  await settle();
  assert.equal(board.reports[board.reports.length - 1].state, 'idle', 'cleared when it answers again');
  assert.equal(board.reports[board.reports.length - 1].auto, false);
  assert.equal(kept.files.has('grokker'), false);
});

test('#5948 signed back in but now out of usage: a new spell with its own line', async (t) => {
  const outcomes = [OUT, QUOTA_OUT];
  const runTurn = async () => outcomes.shift() || QUOTA_OUT;
  const board = fakeBoard();
  const h = start(runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(150);
  await settle();
  const ons = board.reports.filter((r) => r.state === 'blocked').map((r) => r.on);
  assert.deepEqual(ons, [SIGNED_OUT_ON, RATE_LIMIT_ON], 'the board is told the reason changed, once each');
});

test('#5948 a restart keeps the reason the messages were kept for', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    store.save('grokker', ['q1'], 'quota');
    const events = [];
    const h = start(async () => QUOTA_OUT, { board: fakeBoard(), keptStore: store, onEvent: (e) => events.push(e), retryMs: 60 * 60 * 1000 });
    await settle();
    const restored = events.find((e) => e.action === 'kept-restored');
    assert.match(restored.because, /out of usage/);
    assert.ok(events.some((e) => e.action === 'out-of-usage'), 'the reason is on the log in this run too');
    h.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 a retry ANSWERED just before a stop is not sent a second time by the next start', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    let release;
    let n = 0;
    const runTurn = () => { n++; if (n === 1) return Promise.resolve(OUT); return new Promise((r) => { release = r; }); };
    const h = start(runTurn, { board: fakeBoard(), keptStore: store });
    h.send('once', () => {});
    await wait(80);
    assert.equal(n, 2, 'the retry is running');
    h.stop();          // the stop lands...
    release(OK);       // ...as the retry finishes having answered
    await settle();
    assert.deepEqual(store.load('grokker').parts, [], 'delivered, so nothing is handed to the next start');
    assert.equal(store.load('grokker').owed, true, 'but the blocked line it wrote is still owed a clear');
    const board2 = fakeBoard();
    board2.setStanding({ found: true, state: 'blocked', on: SIGNED_OUT_ON });
    const seen2 = [];
    const h2 = start(async (o) => { seen2.push(o.message); return OK; }, { board: board2, keptStore: store });
    await settle(); await settle();
    assert.deepEqual(seen2, [], 'nothing is sent a second time');
    assert.deepEqual(board2.reports.map((r) => r.state + ':' + r.auto), ['idle:false'], 'the next start clears the line at once');
    assert.equal(store.load('grokker').owed, false, 'and the record of it');
    h2.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 a new spell whose line was held up behind a slow earlier write is written without waiting for a retry', async (t) => {
  const outcomes = [OUT, OK, OUT];
  const runTurn = async () => outcomes.shift() || OUT;
  let releaseFirst = null;
  const reports = [];
  let standing = null;
  const board = {
    async report(e) {
      reports.push(e);
      if (reports.length === 1) await new Promise((r) => { releaseFirst = r; });   // spell 1's blocked hangs
      standing = { found: true, state: e.state, on: e.on || null };
      return { ok: true, recorded: true };
    },
    async standing() { return standing; },
  };
  const h = start(runTurn, { board, keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('a', () => {});       // fails: spell 1, its blocked line hangs on the board
  await wait(60);              // the retry answered: spell 1 over, its clear queued behind the hung line
  h.send('b', () => {});       // fails at once: spell 2, whose line cannot start while spell 1's is pending
  await settle();
  releaseFirst();
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));   // no clock movement: well inside the next 40ms retry
  const states = reports.map((r) => r.state + (r.on ? ' ' + r.on : ''));
  assert.deepEqual(states.slice(0, 3), ['blocked ' + SIGNED_OUT_ON, 'idle', 'blocked ' + SIGNED_OUT_ON],
    'spell 1 is cleared once its late line lands, and spell 2 says it is signed out at once, not a retry later: ' + states.join(' | '));
});

test('#5948 the real board reporter: POST and GET /api/report as the agent, token only, on KOSMOS_PORT', async (t) => {
  const calls = [];
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  let standing = { found: false };
  globalThis.fetch = async (url, init) => {
    const method = (init && init.method) || 'GET';
    const headers = Object.assign({}, init && init.headers);
    const body = init && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, headers, body });
    if (method === 'POST') {
      standing = { found: true, state: body.state, on: body.on };
      return { ok: true, status: 200, text: async () => JSON.stringify({ recorded: true }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, report: standing }) };
  };
  const g = switchTurns();
  const h = superviseCodexStreaming({ name: 'grokker', cwd: 'C:/w', runner: 'grok' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 's', token: 'abc123', instance: 'i' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: { KOSMOS_PORT: '45999', KOSMOS_AGENT_TOKEN: 'abc123', KOSMOS_AGENT_TOKEN_ONLY: '1' },
    keptStore: memKept(),
    runTurn: g.runTurn,
    retryMs: 40,
    proveBoard: async () => ({ ok: true }),   // the #1765 proof, passed: this test is about what is sent after it
  });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(30);
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  const posts = calls.filter((c) => c.method === 'POST');
  assert.equal(posts[0].url, 'http://127.0.0.1:45999/api/report');
  assert.equal(posts[0].headers['x-kosmos-agent-token'], 'abc123', 'as the agent itself');
  assert.equal(posts[0].headers['x-kosmos-board-token'], undefined, 'token-only: the board token is not sent');
  assert.equal(posts[0].body.state, 'blocked');
  assert.equal(posts[0].body.auto, true);
  assert.equal(posts[0].body.on, SIGNED_OUT_ON);
  assert.equal(posts[0].body.text, SENTENCE, 'the vendor sentence travels as the report text');
  const get = calls.find((c) => c.method === 'GET');
  assert.ok(get, 'the standing line was read before clearing');
  assert.equal(get.url, 'http://127.0.0.1:45999/api/report');
  assert.equal(get.headers['x-kosmos-agent-token'], 'abc123');
  assert.equal(posts[1].body.state, 'idle');
  assert.equal(posts[1].body.auto, false, 'the clear is not automatic');
});

test('#5948 a blocked line that lands AFTER its spell ended is cleared at once, not left standing', async (t) => {
  const outcomes = [OUT, OK];
  const runTurn = async () => outcomes.shift() || OK;
  let releaseFirst = null;
  const reports = [];
  let standing = null;
  const board = {
    async report(e) {
      reports.push(e);
      if (reports.length === 1) await new Promise((r) => { releaseFirst = r; });   // the blocked line is slow
      standing = { found: true, state: e.state, on: e.on || null };
      return { ok: true, recorded: true };
    },
    async standing() { return standing; },
  };
  const h = start(runTurn, { board, keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('a', () => {});
  await wait(70);            // the retry answered while the blocked line was still on its way
  releaseFirst();
  await settle(); await settle();
  assert.deepEqual(reports.map((r) => r.state), ['blocked', 'idle'], 'the late line is followed by the clear');
  assert.equal(standing.state, 'idle');
});

test('#5948 an agent with no reporting token says so ONCE and does not post for ever', async (t) => {
  const realFetch = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = async () => { posts++; return { ok: true, status: 200, text: async () => '{"recorded":false}' }; };
  t.after(() => { globalThis.fetch = realFetch; });
  const events = [];
  const g = switchTurns();
  const h = superviseCodexStreaming({ name: 'grokker', cwd: 'C:/w', runner: 'grok' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 's', token: null, instance: 'i', tokenBecause: 'mint failed' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: { KOSMOS_PORT: '45999' },
    keptStore: memKept(),
    runTurn: g.runTurn,
    retryMs: 30,
    onEvent: (e) => events.push(e),
  });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(150);
  g.sw.signedIn = true;
  await wait(100);
  await settle();
  assert.equal(posts, 0, 'nothing was sent that the board could only refuse');
  assert.equal(events.filter((e) => e.action === 'report-failed').length, 1, 'said once');
  assert.equal(g.seen.filter((m) => m === 'm1').length >= 2, true, 'the batch was still kept and delivered');
});

test('#5948 a stop that cancels a clear waiting on the timer: the next start clears the line', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    const g = switchTurns();
    const board = fakeBoard({ refuse: (e) => e.state === 'idle' });   // the board will not take the clear this run
    const h = start(g.runTurn, { board, keptStore: store, retryMs: 40 });
    h.send('m1', () => {});
    await settle();
    g.sw.signedIn = true;
    await wait(70);
    await settle();
    h.stop();
    assert.equal(store.load('grokker').owed, true, 'the clear is still owed across the stop');
    const board2 = fakeBoard();
    board2.setStanding({ found: true, state: 'blocked', on: SIGNED_OUT_ON });
    const h2 = start(async () => OK, { board: board2, keptStore: store });
    await settle(); await settle();
    assert.equal(board2.reports.filter((r) => r.state === 'idle').length, 1);
    h2.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 a kept file that could not be READ is never overwritten or deleted this run', async (t) => {
  const calls = [];
  const kept = {
    load: () => ({ ok: false, because: 'its kept messages could not be read (EBUSY)' }),
    save: (...a) => { calls.push(['save', ...a]); return { ok: true }; },
    clear: (...a) => { calls.push(['clear', ...a]); return { ok: true }; },
  };
  const events = [];
  const g = switchTurns();
  const h = start(g.runTurn, { board: fakeBoard(), keptStore: kept, onEvent: (e) => events.push(e) });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  assert.deepEqual(calls, [], 'the earlier run\'s file is left exactly as it was');
  assert.equal(g.seen.length, 2, 'the batch is still kept in memory and delivered');
  assert.match(events.find((e) => e.action === 'kept-unreadable').because, /will not keep messages across a restart/);
});

test('#5948 a kept file that cannot be set aside says so truthfully', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  const realRename = fs.renameSync;
  try {
    fs.writeFileSync(path.join(dir, 'grokker.json'), 'not json');
    fs.renameSync = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
    const r = keptStoreAt(dir).load('grokker');
    assert.equal(r.ok, false);
    assert.equal(r.aside, undefined);
    assert.match(r.because, /could not be set aside \(EBUSY\)/);
  } finally { fs.renameSync = realRename; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 an out-of-usage hold is retried less often than a signed-out one', () => {
  const { HOLDS, RETRY_MS, QUOTA_RETRY_MS } = require('./win32codexsup');
  assert.equal(HOLDS.signedOut.retryMs, RETRY_MS);
  assert.equal(HOLDS.quota.retryMs, QUOTA_RETRY_MS);
  assert.ok(QUOTA_RETRY_MS >= 5 * RETRY_MS, 'each quota retry is a refused request to the provider');
});

test('#5948 (harness) the retry clock is the test\'s: real time passing runs no retry', async (t) => {
  const g = switchTurns();
  const h = start(g.runTurn, { board: fakeBoard(), keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  const until = Date.now() + 150;
  while (Date.now() < until) await new Promise((r) => setImmediate(r));   // 150 ms of real time
  assert.equal(g.seen.length, 1, 'no retry without the clock moving');
  await wait(45);
  assert.equal(g.seen.length, 2, 'and exactly one once it has moved past the interval');
});

test('#5948 a quota spell does not inherit a shorter timer armed for a refused clear', async (t) => {
  const { QUOTA_RETRY_MS, RETRY_MS } = require('./win32codexsup');
  const outcomes = [OUT, OK, QUOTA_OUT];
  const seen = [];
  const runTurn = async (o) => { seen.push(o.message); return outcomes.shift() || QUOTA_OUT; };
  const board = fakeBoard({ refuse: (e) => e.state === 'idle' });   // the clear is refused: a timer is armed
  const h = start(runTurn, { board, keptStore: memKept(), retryMs: 0 });   // 0: each reason's real interval
  t.after(() => h.stop());
  h.send('a', () => {});
  await wait(RETRY_MS + 10);          // signed-out retry answers; the clear is refused and re-armed at 2 min
  h.send('b', () => {});              // fails on quota: a new spell
  await settle();
  const n = seen.length;
  await wait(RETRY_MS + 10);          // the old 2-minute timer would have fired by now
  assert.equal(seen.length, n, 'no quota retry after only 2 minutes');
  await wait(QUOTA_RETRY_MS - RETRY_MS);
  assert.equal(seen.length, n + 1, 'it retries at its own 10 minutes');
});

test('#5948 (harness) the fake board refuses an AUTO clear over a standing blocked line, as selfreport does', async () => {
  const board = fakeBoard();
  await board.report({ state: 'blocked', auto: true, owner: 'provider', on: SIGNED_OUT_ON, text: 'x' });
  const v = await board.report({ state: 'idle', auto: true, text: 'finished' });
  assert.equal(v.ok, false);
  assert.equal((await board.standing()).state, 'blocked');
});

test('#5948 a board write queued behind a slow one does not start after stop(), and a late write cannot delete the next run\'s kept file', async () => {
  const kept = memKept();
  let release = null;
  const reports = [];
  const board = {
    async report(e) { reports.push(e); if (reports.length === 1) await new Promise((r) => { release = r; }); return { ok: true, recorded: true }; },
    async standing() { return null; },
  };
  const outcomes = [OUT, OK];
  const h = start(async () => outcomes.shift() || OK, { board, keptStore: kept, retryMs: 40 });
  h.send('a', () => {});
  await wait(45);            // retry answered; the clear is queued behind the slow blocked line
  h.stop();
  kept.save('grokker', ['next run'], 'signedOut', true);   // the next run of this agent has written its own file
  release();
  await settle(); await settle();
  assert.deepEqual(reports.map((r) => r.state), ['blocked'], 'the queued clear did not start after stop()');
  assert.deepEqual(kept.files.get('grokker'), ['next run'], 'and the next run\'s kept file is untouched');
});

test('#5948 stop() does not claim a hand-over the kept file cannot make', async (t) => {
  const events = [];
  const kept = Object.assign(memKept(), { save: () => ({ ok: false, because: 'its kept messages could not be saved (EACCES)' }) });
  const h = start(async () => OUT, { board: fakeBoard(), keptStore: kept, onEvent: (e) => events.push(e), retryMs: 60 * 60 * 1000 });
  h.send('m1', () => {});
  await settle();
  h.stop();
  assert.ok(!events.some((e) => e.action === 'kept-for-next-start'));
  assert.match(events.find((e) => e.action === 'kept-lost').because, /held in memory only \(the kept file could not be saved\)/);
});

test('#5948 the turn after recovery waits for the clear, so the agent\'s own report in it cannot be overwritten', async (t) => {
  let releaseGet = null;
  const reports = [];
  let standing = { found: true, state: 'blocked', on: SIGNED_OUT_ON };
  const board = {
    async report(e) { reports.push(e); standing = { found: true, state: e.state, on: e.on || null }; return { ok: true, recorded: true }; },
    async standing() { await new Promise((r) => { releaseGet = r; }); return standing; },   // the read is slow
  };
  const turns = [];
  const outcomes = [OUT, OK, OK];
  const runTurn = async (o) => {
    turns.push(o.message);
    const r = outcomes.shift() || OK;
    if (o.message === 'next') board.report({ state: 'needs_you', auto: false, text: 'Which file?' });   // the agent asks a question
    return r;
  };
  const h = start(runTurn, { board, keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('kept', () => {});
  await wait(45);            // the retry delivers 'kept'; the clear starts and its read hangs
  h.send('next', () => {});
  await settle();
  assert.deepEqual(turns, ['kept', 'kept'], 'the next message waits while the clear is on its way');
  releaseGet();
  await settle(); await settle();
  assert.deepEqual(turns, ['kept', 'kept', 'next'], 'then it runs');
  assert.equal(standing.state, 'needs_you', 'and the question it asked is what the board shows');
});

test('#5948 a backlog bigger than one turn stays on record until it has all had its turn', async (t) => {
  const kept = memKept();
  const big = ['A', 'B'].map((c) => c + c.repeat(14999));   // 15000 chars each: one turn holds only one
  const seen = [];
  let hold = null;
  let n = 0;
  const runTurn = (o) => {
    seen.push(o.message[0]);
    n++;
    if (n <= 2) return Promise.resolve(OUT);   // the first turn and the first retry: signed out
    if (n === 3) return Promise.resolve(OK);   // the next retry: answered, but it carried only A
    return new Promise((r) => { hold = r; });   // B's own turn, held open to look
  };
  const h = start(runTurn, { board: fakeBoard(), keptStore: kept, retryMs: 40 });
  t.after(() => h.stop());
  h.send(big[0], () => {});
  await settle();
  h.send(big[1], () => {});
  await wait(90);
  assert.deepEqual(seen, ['A', 'A', 'A', 'B'], 'A went alone each time; B has its own turn after the spell');
  assert.deepEqual(kept.files.get('grokker'), [big[1]], 'while B runs it is still on record');
  hold(OK);
  await settle(); await settle();
  assert.equal(kept.files.has('grokker'), false, 'cleared once everything had its turn');
});

test('#5948 a blocked line on its way when the agent stops is still on record as owed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-kept-'));
  try {
    const store = keptStoreAt(dir);
    let release = null;
    const board = { async report() { await new Promise((r) => { release = r; }); return { ok: true, recorded: true }; }, async standing() { return null; } };
    const h = start(async () => OUT, { board, keptStore: store, retryMs: 60 * 60 * 1000 });
    h.send('m1', () => {});
    await settle();
    h.stop();
    release();
    await settle();
    assert.equal(store.load('grokker').owed, true, 'the next start will check the board and clear it');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('#5948 a backlog turn answered just before a stop is not sent again by the next start', async () => {
  const kept = memKept();
  const big = ['A', 'B'].map((c) => c + c.repeat(14999));
  let hold = null;
  let n = 0;
  const runTurn = (o) => {
    n++;
    if (n === 1) return Promise.resolve(OUT);
    if (n === 2) return Promise.resolve(OK);           // the retry answered A; B still waits (draining)
    return new Promise((r) => { hold = r; });           // B's turn, held open
  };
  const h = start(runTurn, { board: fakeBoard(), keptStore: kept, retryMs: 40 });
  h.send(big[0], () => {});
  await settle();
  h.send(big[1], () => {});
  await wait(45);
  assert.deepEqual(kept.files.get('grokker'), [big[1]], 'B is on record while it runs');
  assert.equal(kept.meta.get('grokker').kind, 'draining', 'as a backlog, not as a hold');
  h.stop();
  hold(OK);                    // B was answered just before the stop
  await settle();
  assert.equal(kept.files.has('grokker') && kept.files.get('grokker').length > 0, false, 'B is not handed to the next start');
});

test('#5948 a restart with a backlog still waiting runs it as ordinary turns, not as a sign-in hold', async () => {
  const kept = memKept();
  kept.save('grokker', ['left over'], 'draining', false);
  const events = [];
  const board = fakeBoard();
  const seen = [];
  const h = start(async (o) => { seen.push(o.message); return OK; }, { board, keptStore: kept, onEvent: (e) => events.push(e), retryMs: 60 * 60 * 1000 });
  await settle(); await settle();
  assert.deepEqual(seen, ['left over']);
  assert.ok(!events.some((e) => /signed out/.test(e.because || '')), 'nothing says it was signed out');
  assert.deepEqual(board.reports, [], 'and the board is not told anything about a hold');
  assert.equal(kept.files.has('grokker'), false);
  h.stop();
});

test('#5948 every spell gets its own extra retry after a failure for another reason', async (t) => {
  const OTHER = { ok: false, error: 'exit 1; network', sessionId: null };
  /* spell 1: OUT, OTHER (strike), OUT (spell 1 continues) ... then a new reason starts spell 2 */
  const outcomes = [OUT, OTHER, QUOTA_OUT, OTHER, OK];
  const seen = [];
  const runTurn = async (o) => { seen.push(o.message); return outcomes.shift() || OK; };
  const kept = memKept();
  const h = start(runTurn, { board: fakeBoard(), keptStore: kept, retryMs: 40 });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(200);
  const bare = seen.map((m) => m.replace(/^Note from Kosmos:[^\n]*\n\n/, ''));
  assert.deepEqual(bare, ['m1', 'm1', 'm1', 'm1', 'm1'], 'spell 2 (quota) also got its extra retry, and m1 was delivered');
  assert.ok(seen.slice(3).every((m) => m.startsWith('Note from Kosmos')), 'the retries out of the quota spell carry the note');
  assert.ok(seen.slice(0, 3).every((m) => !m.startsWith('Note')), 'a sign-in spell\'s retries do not (it cannot have acted)');
  assert.equal(kept.files.has('grokker'), false);
});

test('#5948 a clear made on restart also holds turns until it settles', async (t) => {
  const kept = memKept();
  kept.save('grokker', [], null, true);   // an earlier run owed a clear
  let releaseGet = null;
  let standing = { found: true, state: 'blocked', on: SIGNED_OUT_ON };
  const reports = [];
  const board = {
    async report(e) { reports.push(e); standing = { found: true, state: e.state, on: e.on || null }; return { ok: true, recorded: true }; },
    async standing() { await new Promise((r) => { releaseGet = r; }); return standing; },
  };
  const seen = [];
  const h = start(async (o) => { seen.push(o.message); board.report({ state: 'needs_you', auto: false, text: 'Which?' }); return OK; }, { board, keptStore: kept, retryMs: 60 * 60 * 1000 });
  t.after(() => h.stop());
  await settle();
  h.send('hello', () => {});
  await settle();
  assert.deepEqual(seen, [], 'the message waits for the clear');
  releaseGet();
  await settle(); await settle();
  assert.deepEqual(seen, ['hello']);
  assert.equal(standing.state, 'needs_you', 'its question was not overwritten by the clear');
});

test('#5948 a spell that ends on its last failed retry says so on the board, not "answering again" (review 1)', async (t) => {
  const OTHER = { ok: false, error: 'exit 1; network', sessionId: null };
  const outcomes = [OUT, OTHER, OTHER, OTHER];
  const board = fakeBoard();
  const h = start(async () => outcomes.shift() || OK, { board, keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(200);
  const idle = board.reports.filter((r) => r.state === 'idle');
  assert.equal(idle.length, 1);
  assert.match(idle[0].text, /could not be delivered/);
  assert.doesNotMatch(idle[0].text, /no longer signed out/, 'a network failure is no evidence it is signed in again');
});

test('#5948 a retry that comes due while a clear is on its way is not lost', async (t) => {
  let idles = 0;
  let reads = 0;
  let releaseRead = null;
  let standing = null;
  const board = {
    async report(e) {
      if (e.state === 'idle' && ++idles === 1) return { ok: false, recorded: false, because: 'busy' };   // the first clear is refused
      standing = { found: true, state: e.state, on: e.on || null };
      return { ok: true, recorded: true };
    },
    async standing() { if (++reads === 2) await new Promise((r) => { releaseRead = r; }); return standing; },   // the timer's clear hangs
  };
  let releaseB = null;
  const seen = [];
  const outcomes = { a: [OUT, OK], b: [] };
  const runTurn = (o) => {
    seen.push(o.message);
    if (o.message === 'b' && !releaseB) return new Promise((r) => { releaseB = r; });
    if (o.message === 'b') return Promise.resolve(OK);
    return Promise.resolve(outcomes.a.shift() || OK);
  };
  const h = start(runTurn, { board, keptStore: memKept(), retryMs: 40 });
  t.after(() => h.stop());
  h.send('a', () => {});
  await wait(45);              // spell 1 answered; its clear was refused, so a timer is armed
  h.send('b', () => {});       // an ordinary turn, held open
  await settle();
  await wait(45);              // the timer fires a clear; its read hangs
  releaseB(OUT);               // b comes back signed out: a new spell, with a retry armed
  await settle();
  await wait(45);              // that retry comes due while the clear is still on its way
  releaseRead();
  await wait(100);
  assert.deepEqual(seen, ['a', 'a', 'b', 'b'], 'b was retried once the clear settled');
});

/* Review 1 (11-30): held, with the kept file not writable, a new message is REFUSED (a definite no the board acts on),
   never accepted into memory where a stop would lose it while the board counts it delivered. */
test('#5948 held, a message that cannot be kept on disk is refused, not accepted into memory', async (t) => {
  const kept = memKept();
  let failSaves = false;
  const realSave = kept.save;
  kept.save = (...a) => (failSaves ? { ok: false, because: 'the disk said no' } : realSave(...a));
  const h = start(async () => OUT, { board: fakeBoard(), keptStore: kept });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  failSaves = true;
  const r = h.send('m2', () => {});
  assert.equal(r.ok, false, 'a message it could not keep was accepted');
  assert.match(r.because, /could not keep the message/);
  failSaves = false;
  assert.equal(h.send('m3', () => {}).ok, true, 'control: once it can keep messages again, it takes them');
  assert.deepEqual(kept.files.get('grokker'), ['m1', 'm3'], 'the refused message is not in the kept batch');
});

/* Review 2 (11-30): when the board does not answer the read, the clear writes nothing (it could overwrite the agent's own
   needs_you or blocked with a non-auto idle) and tries again on the timer. Control: once the read answers, it writes. */
test('#5948 a clear whose read gets no answer writes nothing, and writes once the board answers', async (t) => {
  const board = fakeBoard();
  let readable = false;
  const realStanding = board.standing;
  board.standing = async () => (readable ? realStanding() : null);
  let signedIn = false;
  const h = start(async () => (signedIn ? OK : OUT), { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  signedIn = true;
  await wait(120);
  await settle();
  assert.equal(board.reports.filter((r) => r.state === 'idle').length, 0, 'it wrote over the card without knowing what it shows');
  readable = true;
  await wait(120);
  await settle();
  const idles = board.reports.filter((r) => r.state === 'idle');
  assert.equal(idles.length, 1, 'once the read answered, the clear was written');
  assert.equal(idles[0].text, 'answering again');
});

/* Review 2 (11-30): a hold keeps at most MAX_KEPT messages; the next is refused with a sentence its sender sees. */
test('#5948 a hold keeps at most MAX_KEPT messages; the next is a definite no', async (t) => {
  const { MAX_KEPT } = require('./win32codexsup');
  const kept = memKept();
  const h = start(async () => OUT, { board: fakeBoard(), keptStore: kept, retryMs: 100000 });
  t.after(() => h.stop());
  h.send('m0', () => {});
  await settle();
  for (let i = 1; i < MAX_KEPT; i++) assert.equal(h.send('m' + i, () => {}).ok, true, 'message ' + i + ' under the cap was refused');
  const over = h.send('one too many', () => {});
  assert.equal(over.ok, false, 'a message past the cap was taken');
  assert.match(over.because, new RegExp(MAX_KEPT + ' messages waiting'));
  assert.equal(kept.files.get('grokker').length, MAX_KEPT, 'the kept file holds exactly the cap');
});

/* A kept file that cannot be read at start may hide a standing held line; the run clears it (writing only over a hold
   line), or the board would hold this agent's messages and none would ever reach it. */
test('#5948 an unreadable kept file at start still clears a held line the earlier run left standing', async (t) => {
  const kept = memKept();
  kept.load = () => ({ ok: false, because: 'EBUSY: the file is in use', aside: false });
  const board = fakeBoard();
  board.setStanding({ found: true, state: 'blocked', on: SIGNED_OUT_ON });
  const h = start(async () => OK, { board, keptStore: kept });
  t.after(() => h.stop());
  await settle();
  await wait(60);
  const idles = board.reports.filter((r) => r.state === 'idle');
  assert.equal(idles.length, 1, 'the held line was left standing');
  assert.equal(idles[0].auto, false);
});

/* A name deleted for good takes its kept messages with it (delete-leftover calls forgetKept), so a new agent under the
   same name never gets them. forgetKept clears the very file the supervisor reads. */
test('#5948 forgetKept clears the kept messages of a name, in the file the supervisor reads', () => {
  const store = require('./store');
  const path = require('node:path');
  const { forgetKept } = require('./win32codexsup');
  const real = keptStoreAt(path.join(store.ROOT, 'win32-kept'));
  assert.equal(real.save('gonename', ['kept one'], 'signedOut', true).ok, true);
  assert.deepEqual(real.load('gonename').parts, ['kept one'], 'control: the message was kept');
  assert.equal(forgetKept('gonename').ok, true);
  assert.deepEqual(real.load('gonename').parts, [], 'the kept message outlived the name');
});

/* delete-leftover's full delete must call forgetKept for the name, or a new agent under a deleted name gets the old
   one's kept messages. Pinned by reading the source, as the sibling forgets are (lastworked-5959, instructionreread-7149). */
test('#5948 delete-leftover forgets a deleted name\'s kept messages (the call is wired, not only the function)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'delete-leftover.js'), 'utf8');
  assert.match(src, /require\('\.\/win32codexsup'\)\.forgetKept\(p\.name\)/, 'the full delete no longer forgets the kept messages');
  assert.equal(typeof require('./win32codexsup').forgetKept, 'function', 'the export the delete calls is gone');
});

/* A clear the timer retries never starts while a turn is running: that turn's own report could land between the clear's
   read and its write and be overwritten. It runs when the turn ends. */
test('#5948 a timer-retried clear waits for a running turn to end, then writes', async (t) => {
  let idles = 0;
  const board = fakeBoard({ refuse: (e) => e.state === 'idle' && ++idles === 1 });   // the first clear is refused
  let releaseLong = null;
  let phase = 'out';
  const runTurn = async (o) => {
    if (phase === 'out') { phase = 'in'; return OUT; }
    if (o.message === 'long') return new Promise((r) => { releaseLong = () => r(OK); });
    return OK;
  };
  const h = start(runTurn, { board, keptStore: memKept() });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await settle();
  await wait(60);   // the retry delivers m1; its clear is refused (owed, re-armed)
  await settle();
  h.send('long', () => {});
  await settle();
  assert.ok(releaseLong, 'setup: the long turn is running');
  const before = board.reports.filter((r) => r.state === 'idle').length;
  await wait(120);   // the timer comes due while the long turn runs
  await settle();
  assert.equal(board.reports.filter((r) => r.state === 'idle').length, before, 'a clear was written while a turn was running');
  releaseLong();
  await wait(60);
  await settle();
  assert.ok(board.reports.filter((r) => r.state === 'idle').length > before, 'the deferred clear never ran after the turn ended');
});

/* #1765: a board that cannot prove it is this Kosmos gets NO token: neither the blocked line nor the read before a clear
   is sent (a squatter on the shared port would otherwise collect the agent token, and the board token unless token-only). */
test('#5948 the real board reporter sends no token to a board that cannot prove it is this Kosmos', async (t) => {
  const calls = [];
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }; };
  let proofs = 0;
  const g = switchTurns();
  const h = superviseCodexStreaming({ name: 'grokker', cwd: 'C:/w', runner: 'grok' }, {
    stream: NO_STREAM,
    prepare: () => ({ ok: true, sessionId: 's', token: 'abc123', instance: 'i' }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    env: { KOSMOS_PORT: '45999', KOSMOS_AGENT_TOKEN: 'abc123' },
    keptStore: memKept(),
    runTurn: g.runTurn,
    retryMs: 40,
    proveBoard: async () => { proofs++; return { ok: false, why: 'not ours' }; },
  });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(30);
  g.sw.signedIn = true;
  await wait(120);
  await settle();
  assert.ok(proofs > 0, 'control: the proof was asked (so the board did not stay silent for another reason)');
  const withToken = calls.filter((c) => JSON.stringify((c.init && c.init.headers) || {}).includes('abc123'));
  assert.deepEqual(withToken, [], 'a token went to a board that could not prove it is this Kosmos');
});

test('#5948 the last strike sets the kept messages aside and says where, never just drops them (review 6 W2, 12-01)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-5948-aside-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const runTurn = async () => { n++; return n === 1 ? OUT : { ok: false, error: 'exit 1; Model grok-9 not found', sessionId: null }; };
  const board = fakeBoard();
  const events = [];
  const h = start(runTurn, { board, keptStore: keptStoreAt(dir), onEvent: (e) => events.push(e) });
  t.after(() => h.stop());
  h.send('m1', () => {});
  await wait(240);
  await settle();
  const aside = fs.readdirSync(dir).filter((f) => f.startsWith('grokker.json.undelivered-'));
  assert.equal(aside.length, 1, 'the undelivered batch is written beside the kept file');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, aside[0]), 'utf8')).parts, ['m1']);
  assert.equal(fs.existsSync(path.join(dir, 'grokker.json')), false, 'the kept file itself is gone: the next start does not send them as a first turn');
  const said = events.find((e) => e.action === 'kept-undelivered');
  assert.ok(said && said.because.includes(aside[0]), 'the log names the file');
  const last = board.reports[board.reports.length - 1];
  assert.equal(last.state, 'idle');
  assert.ok(last.text.includes(aside[0]), 'the card line names the file: ' + last.text);
});

test('#5948 a kept file unreadable at start is read again on the timer; once it reads, its messages go first and new ones are taken (review 6 W3, 12-01)', async (t) => {
  const kept = memKept({ grokker: ['old'] });
  kept.meta.set('grokker', { kind: 'signedOut', owed: true });
  let fails = 1;
  const load = kept.load.bind(kept);
  kept.load = (name) => (fails-- > 0 ? { ok: false, because: 'its kept messages could not be read (EBUSY)' } : load(name));
  const seen = [];
  const board = fakeBoard();
  const h = start(async (o) => { seen.push(o.message); return OK; }, { board, keptStore: kept });
  t.after(() => h.stop());
  await settle();
  let first = null;
  h.send('early', (r) => { first = r; });
  assert.equal(first.ok, true, 'not held: an ordinary message runs at once, unkept');
  await settle();
  await wait(60);
  await settle();
  assert.ok(seen.some((m) => m.includes('old')), 'the earlier run\'s kept message is delivered once the file reads: ' + JSON.stringify(seen));
  assert.deepEqual(kept.files.get('grokker') || [], [], 'delivered, so no message is left on the record (only the owed clear may be)');
});

/* A file a hold left comes back as a hold however it is read: at start or, after a bad moment at start, on the reload
   timer. Read late, it used to come back as an ordinary drain: no note that the stopped turn may have acted, and one
   network blip dropped the batch for good. Both arms run the same file and the same turns; the start arm is the control. */
for (const late of [false, true]) {
  test('#5948 a kept quota file read ' + (late ? 'late, on the reload timer,' : 'at start (control)') + ' is a hold: the note goes with it and a blip is retried (review 7 W1, 12-01)', async (t) => {
    const kept = memKept({ grokker: ['old'] });
    kept.meta.set('grokker', { kind: 'quota', owed: true });
    kept.aside = [];
    kept.setAside = (name, parts) => { kept.aside.push(parts.slice()); return { ok: true, file: 'grokker.json.undelivered-1' }; };
    let fails = late ? 1 : 0;
    const load = kept.load.bind(kept);
    kept.load = (name) => (fails-- > 0 ? { ok: false, because: 'its kept messages could not be read (EBUSY)' } : load(name));
    const seen = [];
    let n = 0;
    const h = start(async (o) => { seen.push(o.message); n += 1; return n === 1 ? { ok: false, error: 'network blip' } : OK; },
      { board: fakeBoard(), keptStore: kept });
    t.after(() => h.stop());
    await settle();
    await wait(400);
    await settle();
    const withOld = seen.filter((m) => m.includes('old'));
    assert.ok(withOld.length >= 2, 'the batch is tried again after the blip, not dropped: ' + JSON.stringify(seen));
    assert.ok(withOld[0].includes('done part of the work'), 'the first try carries the out-of-usage note');
    assert.deepEqual(kept.aside, [], 'delivered on the retry, so nothing is set aside');
    assert.deepEqual(kept.files.get('grokker') || [], [], 'delivered, so no message is left on the record');
  });
}

/* A name deleted for good leaves no set-aside copy of its messages behind either, and another name's files are kept,
   including one whose name starts the same way (review 7 NIT, 12-01). */
test('#5948 forgetKept also removes the copies set aside beside the kept file, and only that name\'s', () => {
  const store = require('./store');
  const fs = require('node:fs');
  const path = require('node:path');
  const { forgetKept } = require('./win32codexsup');
  const dir = path.join(store.ROOT, 'win32-kept');
  const real = keptStoreAt(dir);
  assert.equal(real.save('gone7', ['kept one'], 'quota', true).ok, true);
  const aside = real.setAside('gone7', ['undelivered one']);
  assert.equal(aside.ok, true);
  fs.writeFileSync(path.join(dir, 'gone7.json.unreadable-1'), 'torn');
  assert.equal(real.save('gone7b', ['neighbour'], 'quota', false).ok, true);
  assert.equal(real.setAside('gone7b', ['neighbour aside']).ok, true);
  const before = fs.readdirSync(dir).filter((f) => f.startsWith('gone7'));
  assert.equal(before.length, 5, 'control: every file is there first: ' + JSON.stringify(before));
  assert.equal(forgetKept('gone7').ok, true);
  const after = fs.readdirSync(dir).filter((f) => f.startsWith('gone7'));
  assert.deepEqual(after.filter((f) => f.startsWith('gone7.')), [], 'a set-aside copy outlived the name: ' + JSON.stringify(after));
  assert.equal(after.filter((f) => f.startsWith('gone7b.')).length, 2, 'another name\'s files were removed: ' + JSON.stringify(after));
  assert.deepEqual(real.load('gone7b').parts, ['neighbour']);
  forgetKept('gone7b');
});

/* A kept quota file that reads late WHILE a turn runs is taken when that turn ends, not under it: the turn's own
   ending (an ordinary turn's success, or a held run's retry getting through) used to end the restored hold before its
   retry ran, so the old batch went out as a plain drain, without the note, and one blip lost it (review 8 W1, 12-01).
   Arms: idle (control), an ordinary turn running, and a held run whose retry is running. */
for (const arm of ['idle', 'ordinary turn running', 'held retry running']) {
  test('#5948 a kept quota file read late with ' + arm + ' is still a hold: noted, and a blip is retried (review 8 W1, 12-01)', async (t) => {
    const kept = memKept({ grokker: ['old'] });
    kept.meta.set('grokker', { kind: 'quota', owed: true });
    kept.aside = [];
    kept.setAside = (name, parts) => { kept.aside.push(parts.slice()); return { ok: true, file: 'grokker.json.undelivered-1' }; };
    let fails = arm === 'held retry running' ? 2 : 1;
    const load = kept.load.bind(kept);
    kept.load = (name) => (fails-- > 0 ? { ok: false, because: 'its kept messages could not be read (EBUSY)' } : load(name));
    const seen = [];
    let release = null;
    let oldTries = 0;
    let earlyN = 0;
    const runTurn = async (o) => {
      seen.push(o.message);
      if (o.message.includes('early') && !o.message.includes('old')) {
        earlyN += 1;
        if (arm === 'held retry running' && earlyN === 1) return { ok: false, quota: true, because: 'out of usage' };
        await new Promise((r) => { release = r; });
        return OK;
      }
      if (o.message.includes('old')) { oldTries += 1; if (oldTries === 1) return { ok: false, error: 'network blip' }; }
      return OK;
    };
    const h = start(runTurn, { board: fakeBoard(), keptStore: kept });
    t.after(() => { if (release) release(); h.stop(); });
    await settle();
    if (arm !== 'idle') { h.send('early', () => {}); await settle(); }
    await wait(arm === 'held retry running' ? 110 : 60);
    if (release) { release(); await settle(); }
    await wait(400);
    await settle();
    const withOld = seen.filter((m) => m.includes('old'));
    assert.ok(withOld.length >= 2, 'the old batch is tried again after the blip, not dropped: ' + JSON.stringify(seen.map((m) => m.slice(0, 40))));
    assert.ok(withOld[0].includes('done part of the work'), 'the first try of the old quota batch carries the out-of-usage note');
    assert.deepEqual(kept.aside, [], 'delivered on the retry, so nothing is set aside');
    assert.deepEqual(kept.files.get('grokker') || [], [], 'delivered, so no message is left on the record');
  });
}

/* #9626 review (after round 8): a kept file read late while a turn runs used to stay unwritten (keptOff) until the turn
   ended, so a held agent's NEW messages were held in memory only and a stop or a crash inside that window lost them.
   Now the old messages are taken and the file written at once; only the hold's switch waits for the turn's end. The run
   is stopped INSIDE the window, then the kept file is read: it must list the old batch and the new message, as the hold
   it was. Arms: an ordinary turn running, and a held run whose retry is running. */
for (const arm of ['ordinary turn running', 'held retry running']) {
  test('#5948 a stop inside the window after a late read keeps old AND new messages on disk, as the hold (' + arm + ')', async (t) => {
    const kept = memKept({ grokker: ['old'] });
    kept.meta.set('grokker', { kind: 'quota', owed: true });
    let fails = arm === 'held retry running' ? 2 : 1;
    const load = kept.load.bind(kept);
    kept.load = (name) => (fails-- > 0 ? { ok: false, because: 'its kept messages could not be read (EBUSY)' } : load(name));
    let release = null;
    let earlyN = 0;
    const runTurn = async (o) => {
      if (o.message.includes('early')) {
        earlyN += 1;
        if (arm === 'held retry running' && earlyN === 1) return { ok: false, quota: true, because: 'out of usage' };
        await new Promise((r) => { release = r; });
        return OK;
      }
      return OK;
    };
    const h = start(runTurn, { board: fakeBoard(), keptStore: kept });
    t.after(() => { if (release) release(); });
    await settle();
    h.send('early', () => {});
    await settle();
    await wait(arm === 'held retry running' ? 110 : 60);   // the reload has read the file while the turn runs
    assert.ok(release, 'control: a turn is running inside the window');
    h.send('late', () => {});
    await settle();
    h.stop();   // inside the window: the turn has not ended
    await settle();
    const onDisk = kept.files.get('grokker') || [];
    assert.ok(onDisk.some((m) => String(m).includes('old')), 'the earlier run\'s kept message is gone from disk: ' + JSON.stringify(onDisk));
    assert.ok(onDisk.some((m) => String(m).includes('late')), 'the new message was held in memory only and lost at the stop: ' + JSON.stringify(onDisk));
    assert.equal((kept.meta.get('grokker') || {}).kind, 'quota', 'on disk it no longer reads as the hold it was');
  });
}

/* #9626 (Kitty's last question): the DRAIN branch of a late read. Its clear is deferred, not made under the running turn.
   If the process stops after the drain's last send but before that clear settles, the kept file must list no message
   (nothing sent twice) and still record the clear as owed, and the next start must make the clear and run no turn.
   The first clear after the read is unanswered (so it stays owed and the drain goes on); the next one hangs; the run is
   stopped there. */
test('#5948 a stop between a late-read drain\'s last send and its clear leaves no message and the clear owed; the next start clears, sends nothing', async (t) => {
  const kept = memKept({ grokker: ['old'] });
  kept.meta.set('grokker', { kind: 'draining', owed: true });
  let fails = 1;
  const load = kept.load.bind(kept);
  kept.load = (name) => (fails-- > 0 ? { ok: false, because: 'its kept messages could not be read (EBUSY)' } : load(name));
  let mode = 'answer';
  let standingCalls = 0;
  const reports = [];
  const board = {
    reports,
    async report(entry) { reports.push(entry); return { ok: true, recorded: true }; },
    async standing() {
      standingCalls += 1;
      if (mode === 'fail') { mode = 'hang'; throw new Error('board did not answer'); }
      if (mode === 'hang') return new Promise(() => {});
      return { found: true, state: 'blocked', on: 'provider api (rate_limit)' };
    },
  };
  const seen = [];
  let release = null;
  const runTurn = async (o) => {
    seen.push(o.message);
    if (o.message.includes('early')) { await new Promise((r) => { release = r; }); }
    return OK;
  };
  const h = start(runTurn, { board, keptStore: kept });
  t.after(() => { if (release) release(); h.stop(); });
  await settle();
  await wait(20);
  h.send('early', () => {});
  await settle();
  await wait(60);   // the reload reads the draining file while 'early' runs
  assert.ok(release, 'control: a turn is running when the file is read');
  mode = 'fail';
  release();
  await settle();
  await wait(400);   // the drain sends 'old'; the retried clear then hangs
  assert.equal(seen.filter((m) => m.includes('old')).length, 1, 'the drained message was sent once: ' + JSON.stringify(seen));
  assert.equal(mode, 'hang', 'control: the clear after the drain is the one left hanging');
  h.stop();
  await settle();
  assert.deepEqual(kept.files.get('grokker') || [], [], 'a sent message is still on disk and would be sent twice');
  assert.equal((kept.meta.get('grokker') || {}).owed, true, 'the clear is no longer on record as owed');

  // The next start: the clear is made, and no turn runs.
  const seen2 = [];
  const board2 = fakeBoard();
  board2.setStanding({ found: true, state: 'blocked', on: 'provider api (rate_limit)' });
  const h2 = start(async (o) => { seen2.push(o.message); return OK; }, { board: board2, keptStore: kept });
  t.after(() => h2.stop());
  await settle();
  await wait(60);
  assert.deepEqual(seen2, [], 'the next start sent something again');
  assert.ok(board2.reports.some((r) => r.state === 'idle' && r.auto === false), 'the owed clear was not made on the next start: ' + JSON.stringify(board2.reports));
});

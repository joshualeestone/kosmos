'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9820 (#9817 on Windows): a Windows Muse agent whose turns keep failing, or whose conversation Meta refused for
 * good, turns its card blocked, keeps the refusal across a restart, and lets "Start a new conversation" work. On a Mac
 * the Muse front (engine/musefront.js createFront) does this; a Windows Muse agent runs through the per-turn supervisor
 * (engine/win32codexsup.js) and engine/win32muse.js instead, so the supervisor keeps the same count with the same rules.
 *
 * No real board, agent or Muse is touched: the turn, the idle report and the failing report are seams. The refusal is a
 * recorded one (the words #9817's tests use); Meta's real refusal is not measured here.
 *
 *   node --test engine/win32codexsup.musesealed-9820.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'musesealed-9820-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');   // never the real board.token

const { superviseCodexStreaming } = require('./win32codexsup');
const front = require('./musefront');
const win32muse = require('./win32muse');
const muserun = require('./muserun');
const bridge = require('../bin/agy-report-bridge');

/* The words #9817's own tests use for Meta's refusal of a conversation for good (muserun's refused: 'sealed'). */
const SEALED = 'Meta would not continue this conversation: its saved reasoning belongs to a different Muse sign-in, so Muse Code stopped. Meta said: API error 400: reasoning encrypted_content was not issued to this caller';

let n = 0;
function workspace() {
  const dir = path.join(SANDBOX, 'w' + (n += 1));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function opts(over) {
  return Object.assign({
    stream: { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} },
    prepare: () => ({ ok: true, sessionId: 'sess-1', name: 'muser', token: 'tok', instance: 'inst', tokenBecause: null, launchArgs: [] }),
    retireRun: () => ({ ok: true }),
    sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
    supervisorPid: 4242,
    env: { KOSMOS_AGENT_TOKEN: 'abc123' },
    onEvent: () => {},
    lastReport: () => ({ found: false }),
    swapWait: async () => true,
    bin: 'C:\\runners\\muse\\muse.exe',
  }, over || {});
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const send = (h, text) => new Promise((res) => h.send(text, () => res()));

/* A Muse (or other runner's) supervisor over `cwd` whose turns answer from `answers` in turn. Every report is recorded:
   ['idle'] from reportIdle, ['failing', why, kind] from reportFailing. What the supervisor reported as it STARTED (a
   Muse agent's start-up idle or kept refusal, review 1) is moved to `start`, so `reports` holds the turns' reports. */
function sup(cwd, answers, over, runner = 'muse') {
  const reports = [];
  const h = superviseCodexStreaming({ name: 'muser', cwd, runner }, opts(Object.assign({
    runTurn: async () => { const a = answers.shift(); return typeof a === 'function' ? a() : a; },
    reportIdle: () => { reports.push(['idle']); },
    reportFailing: (env, final, why, kind) => { reports.push(kind ? ['failing', why, kind] : ['failing', why]); },
  }, over || {})));
  const start = reports.splice(0);   // museStartup reports synchronously, inside superviseCodexStreaming
  return { h, reports, start };
}
const BAD = (why, sid, extra) => ({ ok: false, sessionId: sid || crypto.randomUUID(), error: why, ...(extra || {}) });
const OK = (sid) => ({ ok: true, response: 'done', sessionId: sid || crypto.randomUUID() });

test('kosmos#9820 1: two failed turns in a row turn the card blocked, a completed turn clears it; one failure alone does not', async () => {
  const cwd = workspace();
  const { h, reports } = sup(cwd, [BAD('Muse Code timed out'), BAD('Muse Code timed out'), OK()]);
  await send(h, 'one'); await settle();
  assert.deepEqual(reports, [], 'control: a single failed turn already reported failing');
  await send(h, 'two'); await settle();
  assert.deepEqual(reports, [['failing', 'Muse Code timed out']], 'two failures in a row did not report failing');
  await send(h, 'three'); await settle();
  assert.deepEqual(reports.at(-1), ['idle'], 'a completed turn did not send the idle that clears the block');
  // The idle the bridge would send clears exactly this block kind (selfreport TRANSIENT_PROVIDER_BLOCK, #9817).
  assert.equal(bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: 'x' }).on, 'provider api (turns_failing)');
});

test('kosmos#9820 1: a usage limit and a stopped turn are not failures (the Mac front\'s rule, #9817 review 4)', async () => {
  const cwd = workspace();
  const { h, reports } = sup(cwd, [BAD('limit', null, { refused: 'quota' }), BAD(muserun.STOPPED, null, { personStopped: true }), BAD('limit', null, { refused: 'quota' })]);
  for (const m of ['a', 'b', 'c']) { await send(h, m); await settle(); }
  assert.deepEqual(reports, [], 'a usage limit or a stop was counted as a failing run');
});

test('kosmos#9820 2: Meta\'s refusal of the conversation turns it blocked at the FIRST turn, as conversation_refused, and is kept', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  const { h, reports } = sup(cwd, [BAD(SEALED, sid, { refused: 'sealed' })]);
  await send(h, 'hello'); await settle();
  assert.deepEqual(reports, [['failing', SEALED, 'sealed']]);
  // The kind the bridge turns that into: the one the page offers "Start a new conversation" on (status.js, #9817).
  assert.equal(bridge.reportFor(bridge.TURNS_FAILING_EVENT, { kosmosFailed: SEALED, kosmosFailedKind: 'sealed' }).on, 'provider api (conversation_refused)');
  assert.ok(front.readRefused(cwd, sid), 'the refusal was not kept for its conversation');
});

test('kosmos#9820 2 control: a refusal that cannot be kept is still blocked at once, but never offered as refused', async () => {
  const cwd = workspace();
  // Not a conversation id keepRefused accepts, so nothing is kept (and the board's restart route would refuse the offer).
  const { h, reports } = sup(cwd, [BAD(SEALED, 'not-a-uuid', { refused: 'sealed' })]);
  await send(h, 'hello'); await settle();
  assert.deepEqual(reports, [['failing', SEALED]]);
});

test('kosmos#9820 1+2: a completed turn forgets the kept refusal, so a later restart reads it as working', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  const { h, reports } = sup(cwd, [BAD(SEALED, sid, { refused: 'sealed' }), OK(sid)]);
  await send(h, 'a'); await settle();
  assert.ok(front.readRefused(cwd, sid));
  await send(h, 'b'); await settle();
  assert.deepEqual(reports, [['failing', SEALED, 'sealed'], ['idle']]);
  assert.equal(front.readRefused(cwd, sid), null, 'the refusal outlived a turn that completed');
});

test('kosmos#9820 4: a restart over a refused conversation reports it blocked at once, not Idle; one kept for another conversation is forgotten', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  fs.mkdirSync(path.join(cwd, '.kosmos'), { recursive: true });
  fs.writeFileSync(front.sessionFile(cwd), sid + '\n');
  assert.equal(front.keepRefused(cwd, sid, SEALED), true);
  const { start: reports } = sup(cwd, []);
  await settle();
  assert.equal(reports.length, 1, JSON.stringify(reports));
  assert.equal(reports[0][0], 'failing');
  assert.equal(reports[0][2], 'sealed');
  assert.ok(reports[0][1].startsWith(muserun.SEALED_HEAD), reports[0][1]);

  // Control: the record names another conversation (the saved one is new), so it is old: forgotten, and the start says
  // Idle only over a Muse block left standing (review 1; that idle is what ends it): with no such block, nothing at all.
  const cwd2 = workspace();
  fs.mkdirSync(path.join(cwd2, '.kosmos'), { recursive: true });
  fs.writeFileSync(front.sessionFile(cwd2), crypto.randomUUID() + '\n');
  const other = crypto.randomUUID();
  assert.equal(front.keepRefused(cwd2, other, SEALED), true);
  const second = sup(cwd2, []);
  await settle();
  assert.deepEqual(second.start, [], 'a refusal kept for another conversation was reported, or an idle went out over nothing');
  assert.equal(fs.existsSync(front.refusedFile(cwd2)), false, 'the old record was not forgotten');
  // ...and with the card still blocked on turns_failing from before the restart, the start says Idle to end it.
  const cwd3 = workspace();
  const third = sup(cwd3, [], { lastReport: () => ({ found: true, state: 'blocked', by: 'auto', on: 'provider api (turns_failing)' }) });
  await settle();
  assert.deepEqual(third.start, [['idle']], 'a restart left the old turns_failing block standing');
  // Control: a block the agent filed itself is never answered with an idle.
  const cwd4 = workspace();
  const fourth = sup(cwd4, [], { lastReport: () => ({ found: true, state: 'blocked', by: 'agent', on: 'provider api (turns_failing)' }) });
  await settle();
  assert.deepEqual(fourth.start, [], 'an idle went out over a block the agent filed itself');
});

test('kosmos#9820 3: "Start a new conversation" works here: the saved one is set aside (not deleted) and the next turn makes a new one', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  fs.mkdirSync(path.join(cwd, '.kosmos'), { recursive: true });
  fs.writeFileSync(front.sessionFile(cwd), sid + '\n');
  front.keepRefused(cwd, sid, SEALED);
  assert.ok(front.refusedNow(cwd), 'the board route would refuse: no refusal on record');
  const aside = front.setSessionAside(cwd);   // what the board's restart route does (server.js, #9817)
  assert.equal(aside.ok, true);
  assert.ok(fs.existsSync(path.join(cwd, '.kosmos', aside.kept)), 'the old conversation was not kept');

  // The restarted supervisor: no saved conversation, so the stale record is forgotten and the start says Idle, which
  // ends the old conversation_refused block on the card (review 1).
  const ran = [];
  const reports = [];
  const h = superviseCodexStreaming({ name: 'muser', cwd, runner: 'muse' }, opts({
    // The real Windows turn (win32muse.runMuseTurn) with only Muse itself faked, so the conversation it picks is real.
    runTurn: (t) => win32muse.runMuseTurn({ ...t, runTurn: async (m) => { ran.push(m.sessionId); return { ok: true, text: 'ok' }; } }),
    // The card as the restart found it: blocked on Meta's refusal, the block the page offered the button on.
    lastReport: () => ({ found: true, state: 'blocked', by: 'auto', on: 'provider api (conversation_refused)' }),
    reportIdle: () => { reports.push(['idle']); },
    reportFailing: (env, final, why, kind) => { reports.push(['failing', why, kind]); },
  }));
  await settle();
  assert.deepEqual(reports, [['idle']], 'the restart did not say Idle over the set-aside conversation');
  assert.equal(front.refusedNow(cwd), null, 'the old refusal still reads as current after the restart');

  // Its first turn, through the supervisor, runs a NEW conversation, not the set-aside one.
  await send(h, 'hi'); await settle();
  assert.equal(ran.length, 1);
  assert.ok(ran[0] && ran[0] !== sid, 'the turn did not start a new conversation: ' + ran[0]);
  h.stop();
});

test('kosmos#9820: win32muse passes the refusal kind and a stopped turn through to the supervisor', async () => {
  const cwd = workspace();
  const sealed = await win32muse.runMuseTurn({ cwd, message: 'x', runTurn: async () => ({ ok: false, because: SEALED, refused: 'sealed' }) });
  assert.equal(sealed.refused, 'sealed');
  assert.equal(sealed.error, SEALED);
  const stopped = await win32muse.runMuseTurn({ cwd, message: 'x', runTurn: async () => ({ ok: false, because: muserun.STOPPED }) });
  assert.equal(stopped.personStopped, true);
  const plain = await win32muse.runMuseTurn({ cwd, message: 'x', runTurn: async () => ({ ok: false, because: 'timed out' }) });
  assert.equal(plain.refused, undefined);
  assert.equal(plain.personStopped, undefined);
});

test('kosmos#9820: a Codex agent\'s failures are untouched (no failing report, no refusal file)', async () => {
  const cwd = workspace();
  const { h, reports } = sup(cwd, [BAD('x'), BAD('y'), BAD(SEALED, crypto.randomUUID(), { refused: 'sealed' })], {}, 'codex');
  for (const m of ['a', 'b', 'c']) { await send(h, m); await settle(); }
  assert.deepEqual(reports, []);
  assert.equal(fs.existsSync(front.refusedFile(cwd)), false);
});

test('kosmos#9820 review 1: a turn that threw counts as failed; a stop during a failing run reports failing again', async () => {
  const cwd = workspace();
  const { h, reports } = sup(cwd, [() => { throw new Error('boom'); }, BAD('Muse Code timed out'), BAD(muserun.STOPPED, null, { personStopped: true })]);
  await send(h, 'a'); await settle();
  assert.deepEqual(reports, [], 'one thrown turn alone reported failing');
  await send(h, 'b'); await settle();
  assert.deepEqual(reports, [['failing', 'Muse Code timed out']], 'a thrown turn was not counted');
  await send(h, 'c'); await settle();
  assert.deepEqual(reports.at(-1), ['failing', 'Muse Code timed out'], 'a stop during a failing run did not say it again (or said Idle)');
});

test('kosmos#9820 review 1: a queued message holds the failing report back until the queue is empty', async () => {
  const cwd = workspace();
  let release;
  const gate = new Promise((r) => { release = r; });
  const { h, reports } = sup(cwd, [BAD('x1'), async () => { await gate; return BAD('x2'); }, BAD('x3')]);
  await send(h, 'a'); await settle();
  h.send('b', () => {}); await settle();   // the second turn is running, held at the gate
  h.send('c', () => {}); await settle();   // queued behind it
  release(); await settle();
  assert.deepEqual(reports, [['failing', 'x3']], 'a failing report went out while a message waited: ' + JSON.stringify(reports));
});

test('kosmos#9820 review 1: a held DM answer rides on the failing report, as on the Mac (final)', async () => {
  const cwd = workspace();
  const DM = '[message from your operator Josh in Kosmos; to answer, run: kosmos reply] hi';
  let open1; let open2;
  const gate1 = new Promise((r) => { open1 = r; });
  const gate2 = new Promise((r) => { open2 = r; });
  const sid = crypto.randomUUID();
  // The DM's turn answers while a message waits behind it, so its answer is HELD (no idle while a message waits). That
  // message's turn fails while another waits behind it (still held), and the last one fails too: the run is failing,
  // and the failing report carries the answer.
  const { h, reports } = sup(cwd, [
    async () => { await gate1; return { ok: true, response: 'Here you go.', sessionId: sid }; },
    async () => { await gate2; return BAD('t1', sid); },
    BAD('t2', sid),
  ], {
    reportIdle: (env, final) => { reports.push(['idle', final ? final.text : null]); },
    reportFailing: (env, final, why) => { reports.push(['failing', final ? final.text : null, why]); },
  });
  h.send(DM, () => {}); await settle();
  h.send('room post one', () => {}); await settle();
  open1(); await settle();
  h.send('room post two', () => {}); await settle();
  open2(); await settle(); await settle();
  assert.deepEqual(reports, [['failing', 'Here you go.', 't2']], JSON.stringify(reports));
});

test('kosmos#9820 review 1: the report process is started hidden (Windows runs it from a hidden task)', () => {
  const seen = [];
  const fake = (cmd, args, o) => { seen.push({ args, o }); return { on() {}, stdin: { on() {}, end() {} }, unref() {} }; };
  front.makeReporter({ spawn: fake, env: {}, bridge: 'B' })('failing', null, null, SEALED, 'sealed');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].args, ['B', bridge.TURNS_FAILING_EVENT]);
  assert.equal(seen[0].o.windowsHide, true, 'the report would open a console window');
});

test('kosmos#9820 review 2: a completed turn held back by a queued message, then one failure, still ends the block (as the Mac\'s idle does)', async () => {
  const BLOCK = { found: true, state: 'blocked', by: 'auto', on: 'provider api (turns_failing)' };
  for (const [standing, want, label] of [[BLOCK, [['idle']], 'the card stayed blocked over a conversation that had worked'],
    [{ found: true, state: 'idle', by: 'auto' }, [], 'control: an idle went out with no Muse block standing']]) {
    const cwd = workspace();
    let open;
    const gate = new Promise((r) => { open = r; });
    const { h, reports } = sup(cwd, [async () => { await gate; return OK(); }, BAD('one failure')], { lastReport: () => standing });
    h.send('a', () => {}); await settle();
    h.send('b', () => {}); await settle();   // waits behind the completing turn, so that turn sends no idle
    open(); await settle(); await settle();
    assert.deepEqual(reports, want, label + ': ' + JSON.stringify(reports));
  }
});

test('kosmos#9820 review 2: a usage limit or a stop BETWEEN two failures is neither a failure nor a recovery', async () => {
  {
    const { h, reports } = sup(workspace(), [BAD('f1'), BAD('limit', null, { refused: 'quota' }), BAD('f2')]);
    for (const m of ['a', 'b']) { await send(h, m); await settle(); }
    assert.deepEqual(reports, [], 'a usage limit was counted as a failure');
    await send(h, 'c'); await settle();
    assert.deepEqual(reports, [['failing', 'f2']], 'a usage limit reset the count (or was counted)');
  }
  {
    const { h, reports } = sup(workspace(), [BAD('f1'), BAD(muserun.STOPPED, null, { personStopped: true }), BAD('f2')]);
    for (const m of ['a', 'b']) { await send(h, m); await settle(); }
    assert.deepEqual(reports, [], 'a stop was counted as a failure');
    await send(h, 'c'); await settle();
    assert.deepEqual(reports, [['failing', 'f2']], 'a stop reset the count (or was counted)');
  }
});

test('kosmos#9820 review 2: a saved conversation that cannot be read just now (not missing) leaves the card and the record alone', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  fs.mkdirSync(path.join(cwd, '.kosmos'), { recursive: true });
  assert.equal(front.keepRefused(cwd, sid, SEALED), true);
  fs.mkdirSync(front.sessionFile(cwd));   // reading it fails, but not as "no such file" (EISDIR)
  const { start } = sup(cwd, [], { lastReport: () => ({ found: true, state: 'blocked', by: 'auto', on: 'provider api (conversation_refused)' }) });
  await settle();
  assert.deepEqual(start, [], 'an unreadable (not missing) conversation was read as set aside');
  assert.ok(fs.existsSync(front.refusedFile(cwd)), 'the refusal record was forgotten on an unreadable read');
});

test('kosmos#9820 review 3: a completed turn forgets a kept refusal even when this run never read it (start-up could not)', async () => {
  const cwd = workspace();
  const sid = crypto.randomUUID();
  fs.mkdirSync(path.join(cwd, '.kosmos'), { recursive: true });
  assert.equal(front.keepRefused(cwd, sid, SEALED), true);
  fs.mkdirSync(front.sessionFile(cwd));   // start-up cannot read the saved conversation (not missing), so it reads nothing
  const { h } = sup(cwd, [OK(sid)]);
  await settle();
  assert.ok(fs.existsSync(front.refusedFile(cwd)), 'precondition: start-up left the record alone');
  await send(h, 'hello'); await settle();
  assert.equal(fs.existsSync(front.refusedFile(cwd)), false, 'a stale refusal outlived a turn that worked');
});

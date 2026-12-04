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
   ['idle'] from reportIdle, ['failing', why, kind] from reportFailing. */
function sup(cwd, answers, over, runner = 'muse') {
  const reports = [];
  const h = superviseCodexStreaming({ name: 'muser', cwd, runner }, opts(Object.assign({
    runTurn: async () => { const a = answers.shift(); return typeof a === 'function' ? a() : a; },
    reportIdle: () => { reports.push(['idle']); },
    reportFailing: (env, final, why, kind) => { reports.push(kind ? ['failing', why, kind] : ['failing', why]); },
  }, over || {})));
  return { h, reports };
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
  const { reports } = sup(cwd, []);
  await settle();
  assert.equal(reports.length, 1, JSON.stringify(reports));
  assert.equal(reports[0][0], 'failing');
  assert.equal(reports[0][2], 'sealed');
  assert.ok(reports[0][1].startsWith(muserun.SEALED_HEAD), reports[0][1]);

  // Control: the record names another conversation (the saved one is new), so it is old: no report, and it is forgotten.
  const cwd2 = workspace();
  fs.mkdirSync(path.join(cwd2, '.kosmos'), { recursive: true });
  fs.writeFileSync(front.sessionFile(cwd2), crypto.randomUUID() + '\n');
  const other = crypto.randomUUID();
  assert.equal(front.keepRefused(cwd2, other, SEALED), true);
  const second = sup(cwd2, []);
  await settle();
  assert.deepEqual(second.reports, [], 'a refusal kept for another conversation was reported');
  assert.equal(fs.existsSync(front.refusedFile(cwd2)), false, 'the old record was not forgotten');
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

  // The restarted supervisor: no saved conversation, so nothing is reported and the stale record is forgotten.
  const { h, reports } = sup(cwd, [OK()]);
  await settle();
  assert.deepEqual(reports, []);
  assert.equal(front.refusedNow(cwd), null, 'the old refusal still reads as current after the restart');

  // Its first turn (through win32muse, the Windows turn) runs a NEW conversation, not the set-aside one.
  let ran = null;
  const r = await win32muse.runMuseTurn({ cwd, message: 'hi', runTurn: async (t) => { ran = t.sessionId; return { ok: true, text: 'ok' }; } });
  assert.equal(r.ok, true);
  assert.ok(ran && ran !== sid, 'the turn did not start a new conversation: ' + ran);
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

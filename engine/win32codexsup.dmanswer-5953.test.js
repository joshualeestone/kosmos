'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5953 slice 4b (#4612 on Windows): a Windows Muse agent that answers the person's DM in its own words, without
 * running kosmos reply, still has that answer shown in the DM. The Mac's Muse front sends it on its reports through the
 * agy bridge; on Windows the supervisor (engine/win32codexsup.js) carries it on its idle report, which the report hook
 * (engine/kosmos-report-hook.js main) puts on the wire as `final`. The board side (#4612) is unchanged.
 *
 * No real board, agent or Muse is touched: the turn and the report are seams, and the hook's fetch is a fake.
 *
 *   node --test engine/win32codexsup.dmanswer-5953.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'dmanswer-5953-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');   // never the real board.token

const { superviseCodexStreaming } = require('./win32codexsup');
const front = require('./musefront');
const hook = require('./kosmos-report-hook');

const DM = (words) => '[message from your operator Josh in Kosmos; to answer, run: kosmos reply] ' + words;
const ROOM = (words) => '[room post in project p from a colleague] ' + words;

function opts(over) {
  return Object.assign({
    stream: { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} },
    prepare: () => ({ ok: true, sessionId: 'sess-1', name: 'coder', token: 'tok', instance: 'inst', tokenBecause: null, launchArgs: [] }),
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
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const send = (h, text) => new Promise((res) => h.send(text, () => res()));

/* A supervisor whose turns answer from `answers` in turn, and whose idle reports are recorded. */
function muse(answers, over) {
  const reports = [];
  const turns = [];
  const h = superviseCodexStreaming({ name: 'coder', cwd: 'C:/w', runner: 'muse' }, opts(Object.assign({
    runTurn: async (o) => { turns.push(o.message); const a = answers.shift(); return typeof a === 'function' ? a() : a; },
    reportIdle: (env, final) => { reports.push(final === undefined ? 'idle' : final); },
  }, over || {})));
  return { h, reports, turns };
}

test('kosmos#5953 4b: a Muse turn that answers the person\'s DM carries the answer on its idle report, dated by the DM\'s arrival', async () => {
  const { h, reports } = muse([{ ok: true, response: '  Hello, here is the plan.  ', sessionId: 't1' }]);
  const before = Date.now();
  await send(h, DM('what is the plan?'));
  await settle();
  assert.equal(reports.length, 1, JSON.stringify(reports));
  assert.equal(reports[0].text, 'Hello, here is the plan.');
  const at = Date.parse(reports[0].startedAt);
  assert.ok(at >= before - 1000 && at <= Date.now(), 'not dated by the DM\'s arrival: ' + reports[0].startedAt);
});

test('kosmos#5953 4b: a room post, a failed turn, or an empty answer carries none; a Codex agent never does', async () => {
  {
    const { h, reports } = muse([{ ok: true, response: 'room answer' }]);
    await send(h, ROOM('status?'));
    await settle();
    assert.deepEqual(reports, ['idle'], 'a room post\'s answer went under the person\'s DM');
  }
  {
    const { h, reports } = muse([{ ok: false, response: 'half an answer', error: 'Muse Code stopped' }, { ok: true, response: 'later' }]);
    await send(h, DM('one'));
    await settle();
    assert.deepEqual(reports, [], 'a failed turn sent an idle');
    await send(h, ROOM('two'));
    await settle();
    assert.deepEqual(reports, ['idle'], 'a failed DM turn\'s words were carried later as its answer');
  }
  {
    const { h, reports } = muse([{ ok: true, response: '   ' }]);
    await send(h, DM('one'));
    await settle();
    assert.deepEqual(reports, ['idle']);
  }
  {
    const reports = [];
    const h = superviseCodexStreaming({ name: 'coder', cwd: 'C:/w', runner: 'codex' }, opts({
      bin: 'C:\\runners\\openai\\pkg\\codex.exe',
      runTurn: async () => ({ ok: true, response: 'codex words', sessionId: 't1' }),
      reportIdle: (env, final) => { reports.push(final === undefined ? 'idle' : final); },
    }));
    await send(h, DM('one'));
    await settle();
    assert.deepEqual(reports, ['idle'], 'a Codex agent carried an answer (it answers with kosmos reply)');
  }
});

test('kosmos#5953 4b: an answer waits for the idle after queued turns; a newer DM already waiting drops it', async () => {
  {
    let release;
    const { h, reports } = muse([() => new Promise((r) => { release = () => r({ ok: true, response: 'answer one' }); }), { ok: true, response: 'room words' }]);
    await send(h, DM('one'));
    await settle();
    await send(h, ROOM('meanwhile'));
    release();
    await settle();
    assert.equal(reports.length, 1, 'no idle after the queue drained: ' + JSON.stringify(reports));
    assert.equal(reports[0].text, 'answer one', 'the DM\'s answer was lost behind a queued room turn');
  }
  {
    let release;
    const { h, reports } = muse([() => new Promise((r) => { release = () => r({ ok: true, response: 'answer one' }); }), { ok: true, response: 'answer two' }]);
    await send(h, DM('one'));
    await settle();
    await send(h, DM('two'));
    release();
    await settle();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].text, 'answer two', 'the older DM\'s answer was shown under the newer DM');
  }
});

test('kosmos#5953 4b: an answer owed is sent even when the agent already said idle itself; without one, that idle stands', async () => {
  const saidIdle = () => ({ found: true, state: 'idle', at: new Date(Date.now() + 60000).toISOString() });
  {
    const { h, reports } = muse([{ ok: true, response: 'the answer' }], { lastReport: saidIdle });
    await send(h, DM('one'));
    await settle();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].text, 'the answer');
  }
  {
    const { h, reports } = muse([{ ok: true, response: 'room words' }], { lastReport: saidIdle });
    await send(h, ROOM('one'));
    await settle();
    assert.deepEqual(reports, [], 'CONTROL: the agent\'s own idle was overwritten with no answer to carry');
  }
});

test('kosmos#5953 4b: a long answer is cut as the Mac front cuts it, with its marker', async () => {
  const { h, reports } = muse([{ ok: true, response: 'x'.repeat(front.FINAL_MAX + 50) }]);
  await send(h, DM('one'));
  await settle();
  assert.equal(Array.from(reports[0].text).length, front.FINAL_MAX);
  assert.ok(reports[0].text.endsWith(front.FINAL_CUT_MARK));
});

/* ---- the hook puts it on the wire --------------------------------------------------------------- */

async function hookRun(event, final) {
  const throttleDir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const bodies = [];
  await hook.main({
    input: JSON.stringify({ hook_event_name: event, session_id: 's' }), env: { KOSMOS_AGENT_TOKEN: 'cd'.repeat(16) },
    uid: -1, url: 'http://127.0.0.1:1', boardToken: 'BOARDTOKEN_5953_' + 'e'.repeat(32), platform: 'win32', ppid: 4243,
    throttleDir, now: () => 1000, stdout: () => {}, noRetry: true, sleep: async () => {},
    proveBoard: async () => true,
    fetchImpl: async (u, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, text: async () => '{"recorded":true}' }; },
    ...(final !== undefined ? { final } : {}),
  });
  return bodies;
}

test('kosmos#5953 4b: the report hook sends a caller\'s answer on a Stop, and only there', async () => {
  const final = { text: 'the answer', startedAt: '2026-12-01T22:00:00.000Z' };
  const stop = await hookRun('Stop', final);
  assert.equal(stop.length, 1, 'CONTROL: the Stop was not sent');
  assert.deepEqual(stop[0].final, final);
  const plain = await hookRun('Stop');
  assert.equal(plain.length, 1);
  assert.equal('final' in plain[0], false, 'Claude Code\'s own Stop carried a final');
  const prompt = await hookRun('UserPromptSubmit', final);
  assert.ok(prompt.length >= 1, 'CONTROL: the prompt report was not sent');
  assert.equal(prompt.some((b) => 'final' in b), false, 'a working report carried the answer');
  for (const bad of [{ text: 5, startedAt: 'x' }, { text: 'a' }, 'words']) {
    const b = await hookRun('Stop', bad);
    assert.equal('final' in b[0], false, 'a malformed final went on the wire: ' + JSON.stringify(bad));
  }
});

/* The REAL default sender (not reached from a --test process), in a child process against a fake board, as #5949's
   own arm proves it: the answer goes out as `final` on the automatic idle. */
test('kosmos#5953 4b: the REAL default sender posts the answer as final on the idle (child process, fake board)', async () => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const got = [];
  const board = http.createServer((req, res) => {
    if (require('../test-support/proof-listener-1765').answerProof(req, res, ['abc123'])) return;
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { got.push(JSON.parse(body || '{}')); res.setHeader('content-type', 'application/json'); res.end('{"recorded":true}'); });
  });
  await new Promise((r) => board.listen(0, '127.0.0.1', r));
  const port = board.address().port;
  const script = `
    const { superviseCodexStreaming } = require(${JSON.stringify(path.join(__dirname, 'win32codexsup'))});
    const h = superviseCodexStreaming({ name: 'coder', cwd: '.', runner: 'muse' }, {
      stream: { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} },
      prepare: () => ({ ok: true, sessionId: 'sess-1', token: 'abc123', instance: 'inst' }),
      retireRun: () => ({ ok: true }), sessions: { pruneName: () => ({ ok: true, removed: 0 }) },
      env: Object.assign({}, process.env, { KOSMOS_PORT: ${JSON.stringify(String(port))}, KOSMOS_AGENT_TOKEN: 'abc123' }),
      swapWait: async () => true, lastReport: () => ({ found: false }),
      runTurn: async () => ({ ok: true, response: 'the answer, from its own window' }),
    });
    h.send(${JSON.stringify(DM('what now?'))});
    setTimeout(() => { h.stop(); }, 1500);
  `;
  const child = spawn(process.execPath, ['-e', script], {
    env: Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: path.join(SANDBOX, 'child-data'), NODE_TEST_CONTEXT: '' }),
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  await new Promise((r) => child.on('exit', r));
  await new Promise((r) => board.close(r));
  assert.equal(got.length, 1, 'one POST reached the fake board (child stderr: ' + err.slice(0, 300) + ')');
  assert.equal(got[0].state, 'idle');
  assert.equal(got[0].auto, true);
  assert.equal(got[0].final && got[0].final.text, 'the answer, from its own window', JSON.stringify(got[0]));
  assert.ok(Number.isFinite(Date.parse(got[0].final.startedAt)));
});

test('kosmos#5953 4b: with a newer DM waiting, an older answer is dropped, even when that DM\'s own turn then throws', async () => {
  let release;
  const { h, reports } = muse([
    () => new Promise((r) => { release = () => r({ ok: true, response: 'answer one' }); }),
    () => Promise.reject(Object.assign(new Error('boom'), { code: 'EBOOM' })),
    { ok: true, response: 'room words' },
  ]);
  await send(h, DM('one'));
  await settle();
  await send(h, DM('two'));
  release();
  await settle();
  assert.deepEqual(reports, [], 'CONTROL: a thrown turn sends no idle');
  await send(h, ROOM('later'));
  await settle();
  assert.deepEqual(reports, ['idle'], 'the first DM\'s answer was shown under the second DM');
});

test('kosmos#5953 4b: the answer is dated by when its DM ARRIVED, not by when its turn started behind a long one', async () => {
  let release;
  const { h, reports } = muse([
    () => new Promise((r) => { release = () => r({ ok: true, response: 'room words' }); }),
    { ok: true, response: 'the answer' },
  ]);
  await send(h, ROOM('first'));
  await settle();
  const sentAt = Date.now();
  await send(h, DM('one'));
  await new Promise((r) => setTimeout(r, 400));   // the DM waits behind the room turn (review 2: wide, not a flake on a loaded runner)
  release();
  await settle();
  assert.equal(reports.length, 1);
  assert.ok(Date.parse(reports[0].startedAt) < sentAt + 200, 'dated by the turn\'s start, not the DM\'s arrival: ' + reports[0].startedAt);
});

/* Review 1 of 4b, WARNING 1: an answer held behind a queued turn still goes out when that turn fails or throws. */
test('kosmos#5953 4b review 1: a held answer goes out even when the queued turn after it fails or throws', async () => {
  for (const second of [{ ok: false, error: 'Muse Code stopped' }, () => Promise.reject(Object.assign(new Error('x'), { code: 'EX' }))]) {
    let release;
    const { h, reports } = muse([() => new Promise((r) => { release = () => r({ ok: true, response: 'answer one' }); }), second]);
    await send(h, DM('one'));
    await settle();
    await send(h, ROOM('meanwhile'));
    release();
    await settle();
    assert.equal(reports.length, 1, 'the held answer was lost behind a ' + (typeof second === 'function' ? 'thrown' : 'failed') + ' turn: ' + JSON.stringify(reports));
    assert.equal(reports[0].text, 'answer one');
  }
});

/* Review 1 of 4b, WARNING 2: a batch that holds a room post AND the DM carries no answer (its words may be the room's). */
test('kosmos#5953 4b review 1: a turn that batched a room post with the DM carries no answer', async () => {
  let release;
  const { h, reports, turns } = muse([
    () => new Promise((r) => { release = () => r({ ok: true, response: 'busy words' }); }),
    { ok: true, response: 'Posted the status in the project room.' },
  ]);
  await send(h, ROOM('first'));
  await settle();
  await send(h, ROOM('a colleague asks for the status'));
  await send(h, DM('and you?'));
  release();
  await settle();
  assert.match(turns[1], /These 2 messages arrived/, 'CONTROL: the two were not batched into one turn');
  assert.deepEqual(reports, ['idle'], 'a mixed batch\'s words were shown as the DM\'s answer');
});

test('kosmos#5953 4b review 1: a batch of DMs alone still carries its answer', async () => {
  let release;
  const { h, reports, turns } = muse([
    () => new Promise((r) => { release = () => r({ ok: true, response: 'room words' }); }),
    { ok: true, response: 'both answered' },
  ]);
  await send(h, ROOM('first'));
  await settle();
  await send(h, DM('one'));
  await send(h, DM('two'));
  release();
  await settle();
  assert.match(turns[1], /These 2 messages arrived/);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].text, 'both answered');
});

/* Review 1 of 4b: a held answer never rides out after a NEWER DM's turn throws (it answered an older message). */
test('kosmos#5953 4b review 1: after a newer DM\'s turn throws, the older held answer is dropped, not sent', async () => {
  let releaseA; let releaseB;
  const { h, reports } = muse([
    () => new Promise((r) => { releaseA = () => r({ ok: true, response: 'answer one' }); }),
    () => new Promise((r) => { releaseB = () => r({ ok: true, response: 'room words' }); }),
    () => Promise.reject(Object.assign(new Error('x'), { code: 'EX' })),
  ]);
  await send(h, DM('one'));
  await settle();
  await send(h, ROOM('meanwhile'));
  releaseA();
  await settle();
  await send(h, DM('two'));
  releaseB();
  await settle();
  assert.deepEqual(reports, [], 'the first DM\'s answer was sent after the second DM\'s turn threw');
});

'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11560: the `withdraw` feedback verb's codes, what it prints, and that it sends without waiting out the floor. */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fbwithdraw-verbs-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
const verbs = require('./feedbackverbs');

/* A stub engine: feedback.withdraw answers `answer`; feedbacksend records how sendNow was called. */
function engine(answer, today = '2026-12-19') {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'engine-'));
  fs.writeFileSync(path.join(dir, 'feedback.js'), `module.exports = { writer: () => 'leo', today: () => ${JSON.stringify(today)},
    withdraw: (from, start, day) => { global.__fbw = { from, start, day }; return ${JSON.stringify(answer)}; } };`);
  fs.writeFileSync(path.join(dir, 'feedbacksend.js'), `module.exports = {
    sendNow: async (d, now, o) => { global.__fbs = { d, o }; return { state: 'sent' }; },
    withdrawMessage: (s) => 'MSG ' + s + '.', withdrawEarlierDay: (d) => 'EARLIER ' + d + '.', WITHDRAW_REACH: 'REACH.' };`);
  return dir;
}
async function run(answer, input, today) {
  const out = []; const err = [];
  global.__fbs = null;
  const code = await verbs.main('withdraw', input, { AGENT_WORKFORCE_DATA: process.env.AGENT_WORKFORCE_DATA }, { engineDir: engine(answer, today), stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
  return { code, out: out.join(''), err: err.join('') };
}

test('a withdrawal from today is saved, sent with the floor skipped, and says what it cannot reach', async () => {
  const r = await run({ ok: true, date: '2026-12-19' }, { start: 'the client name' });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'SAVED 2026-12-19\nMSG sent. REACH.');
  assert.deepEqual(global.__fbw, { from: 'leo', start: 'the client name', day: undefined });
  assert.deepEqual(global.__fbs, { d: '2026-12-19', o: { withdrawn: true } }, 'sendNow was told it is a withdrawal');
});

test('an earlier day is queued, not sent now', async () => {
  const r = await run({ ok: true, date: '2026-12-17' }, { start: 'x', day: '2026-12-17' }, '2026-12-19');
  assert.equal(r.code, 0);
  assert.equal(r.out, 'SAVED 2026-12-17\nEARLIER 2026-12-17. REACH.');
  assert.equal(global.__fbs, null, 'CONTROL: nothing sent now');
  assert.equal(global.__fbw.day, '2026-12-17');
});

test('each refusal has its own code, prints no save line, and sends nothing', async () => {
  const cases = [
    [{ ok: false, why: 'nomatch' }, 7, /^No line of your report that day starts with those words/],
    [{ ok: false, why: 'many', lines: ['first point a', 'first point b'] }, 8, /^Several lines.*\n  first point a\n  first point b\n$/s],
    [{ ok: false, why: 'empty' }, 5, /^$/],
    [{ ok: false, why: 'date' }, 6, /^$/],
    [{ ok: false, why: 'none' }, 4, /^$/],
  ];
  for (const [answer, code, err] of cases) {
    const r = await run(answer, { start: 'first point' });
    assert.equal(r.code, code, JSON.stringify(answer));
    assert.equal(r.out, '', 'no save line: ' + JSON.stringify(answer));
    assert.match(r.err, err);
    assert.equal(global.__fbs, null);
  }
  assert.equal((await run({ ok: true, date: '2026-12-19' }, { start: 5 })).code, 3, 'a start that is not text');
});

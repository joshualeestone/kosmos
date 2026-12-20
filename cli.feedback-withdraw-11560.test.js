'use strict';
/* kosmos#11560: `kosmos feedback withdraw` on this computer (install/kosmos), against the real engine in a throwaway home. */
require('./test-support/tmpscope'); // this process's temp folders, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fbwd-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fbwd-data-'));
  return { home, data };
}
function run(args, { home, data }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: '9',
      AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback', KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' };
    delete env.KOSMOS_AGENT_TOKEN_ONLY;
    const child = execFile('bash', [CLI, ...args], { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code (' + (err.signal || err.code) + ')')); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}`, err: `${stderr}`, both: `${stdout}${stderr}` });
    });
    child.stdin.end();
  });
}

test('withdraw takes the one line out of today\'s report, says so, and says what it cannot reach', async () => {
  const h = makeHome();
  assert.equal((await run(['feedback', 'write', 'First point stays.\n- the client name slipped in here\nLast point stays.'], h)).code, 0);
  const r = await run(['feedback', 'withdraw', 'the client', 'name'], h);
  assert.equal(r.code, 0, r.both);
  assert.match(r.out, /^\s*Withdrew the line from today's product-feedback report/, r.out);
  assert.match(r.out, /a card, a summary\) is not changed by this\. Only the line itself was taken out: if the point went on over more lines, withdraw each of them too \(kosmos feedback show lists the report\)\.\n$/);
  assert.doesNotMatch(r.out, /SAVED/, 'the save line is the CLI\'s, not the person\'s');
  const show = (await run(['feedback', 'show'], h)).out;
  assert.doesNotMatch(show, /client name/);
  assert.match(show, /- \(a line was withdrawn by the agent, /, 'the list mark is kept');
  assert.match(show, /First point stays\.[\s\S]*Last point stays\./, 'CONTROL: the other lines are untouched');
});

test('refusals change nothing and say why', async () => {
  const h = makeHome();
  const none = await run(['feedback', 'withdraw', 'anything'], h);
  assert.equal(none.code, 2); assert.match(none.both, /no report of yours for today/);
  assert.equal((await run(['feedback', 'write', 'point a one\npoint a two\nother'], h)).code, 0);
  const many = await run(['feedback', 'withdraw', 'point a'], h);
  assert.equal(many.code, 2); assert.match(many.err, /Several lines[\s\S]*  point a one\n  point a two\n/);
  const nomatch = await run(['feedback', 'withdraw', 'nothing starts so'], h);
  assert.equal(nomatch.code, 2); assert.match(nomatch.err, /No line of your report that day starts with those words/);
  const empty = await run(['feedback', 'withdraw'], h);
  assert.equal(empty.code, 2); assert.match(empty.both, /Say which line/);
  const bad = await run(['feedback', 'withdraw', '--date', '2999-01-01', 'other'], h);
  assert.equal(bad.code, 2); assert.match(bad.both, /real day/);
  assert.match((await run(['feedback', 'show'], h)).out, /point a one\npoint a two\nother/, 'nothing was changed by any refusal');
});

test('an earlier day: --date withdraws from that day\'s report, with the earlier-day sentence', async () => {
  const h = makeHome();
  const fb = path.join(__dirname, 'engine', 'feedback.js');
  const w = require('node:child_process').spawnSync(process.execPath, ['-e', `require(${JSON.stringify(fb)}).write('old kept\\nold secret line', { date: '2026-11-05' })`],
    { env: { ...process.env, AGENT_WORKFORCE_DATA: h.data } });
  assert.equal(w.status, 0, String(w.stderr));
  const r = await run(['feedback', 'withdraw', '--date', '2026-11-05', 'old secret'], h);
  assert.equal(r.code, 0, r.both);
  assert.match(r.out, /^\s*Withdrew the line from your report of 2026-11-05, on this computer\. Kosmos has no record of sending that day, so this change stays on this computer\. Reports sent before Kosmos kept that record are not listed: if a copy of that day's report reached the Kosmos team then, it still has the line\. Anything already copied out/);
  const show = (await run(['feedback', 'show', '2026-11-05'], h)).out;
  assert.doesNotMatch(show, /old secret line/);
  assert.match(show, /old kept/);
});

test('a line pasted twice: both copies go, and the answer says how many', async () => {
  const h = makeHome();
  assert.equal((await run(['feedback', 'write', 'kept\nsecret pasted\nsecret pasted'], h)).code, 0);
  const r = await run(['feedback', 'withdraw', 'secret'], h);
  assert.equal(r.code, 0, r.both);
  assert.match(r.out, /^\s*That line was in your report 2 times, and each copy was withdrawn\. Withdrew the line from today's/);
  assert.doesNotMatch((await run(['feedback', 'show'], h)).out, /secret pasted/);
});

test('a short line that is exactly the words wins, and the answer says a longer line starting so was kept', async () => {
  const h = makeHome();
  assert.equal((await run(['feedback', 'write', 'the client\nthe client name is private'], h)).code, 0);
  const r = await run(['feedback', 'withdraw', 'the client'], h);
  assert.equal(r.code, 0, r.both);
  assert.match(r.out, /One longer line also starts with those words and was kept: if that is the one you meant, withdraw it with more of its words, and check with kosmos feedback show\.\n$/);
  assert.doesNotMatch(r.out, /name is private/, 'the kept line is not quoted back');
  const solo = await run(['feedback', 'withdraw', 'the client name'], h);
  assert.doesNotMatch(solo.out, /also starts with/, 'CONTROL: nothing else started so');
});

test('help lists feedback withdraw', async () => {
  assert.match((await run(['feedback', 'help'], makeHome())).both, /kosmos feedback withdraw \[--date YYYY-MM-DD\]/);
});

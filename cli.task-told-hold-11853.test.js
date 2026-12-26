'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11853: `kosmos task told <project> <n>` on a for-you hold. The board answers { hold_told: {...} } (marked by the
 * agent's direct message that asked) or a refusal; both CLIs say which. Harness as cli.task-told-5836.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const wincli = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const TOKEN = 'ab'.repeat(32);
const homes = [];
test.after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11853-cli-'));
  homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), 'boardtoken11853');
  return home;
}

/* The board's answers, by what the stub is asked to say. */
const ANSWERS = {
  first: [200, { hold_told: { at: '2026-12-25T23:00:00.000Z', first: true, already: false, said: 'Which "price" do you want?' } }],
  answered: [200, { hold_told: { at: '2026-12-25T23:00:00.000Z', first: true, already: false, answered: true } }],
  wrote: [200, { hold_told: { at: '2026-12-25T23:00:00.000Z', first: true, already: false, answered: false, wrote: true } }],
  already: [200, { hold_told: { at: '2026-12-25T23:00:00.000Z', first: false, already: true } }],
  refused: [409, { error: 'you have sent your person no message since this question was put to them on hold, so tell them first (kosmos reply)' }],
};
function withStub(answer, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        seen.push({ route: req.url });
        res.writeHead(ANSWERS[answer][0], { 'content-type': 'application/json' });
        res.end(JSON.stringify(ANSWERS[answer][1]));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => server.listen(0, '127.0.0.1', async () => {
    let failure = null;
    try { await fn(server.address().port, seen); } catch (e) { failure = e; }
    server.close(() => (failure ? reject(failure) : resolve()));
  }));
}
function sh(port, home, args) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: TOKEN };
  delete env.KOSMOS_AGENT_TOKEN_ONLY;
  return new Promise((resolve, reject) => execFile(CLI, args, { env, timeout: 20000 }, (err, so, se) => {
    if (err && typeof err.code !== 'number') { reject(err); return; }
    resolve({ code: err ? err.code : 0, out: String(so) + String(se) });
  }));
}
async function win(answer, argv) {
  const calls = []; const out = []; const err = [];
  const code = await wincli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: TOKEN },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url) => {
      calls.push({ route: url.replace('http://127.0.0.1:1', '') });
      return { status: ANSWERS[answer][0], text: async () => JSON.stringify(ANSWERS[answer][1]) };
    },
  });
  return { code, calls, out: out.join('\n') + err.join('\n') };
}

const MARKED = /Marked task 3 on p1 as told, by your message to them/;
const ALREADY = /Task 3 on p1 was already marked as told by that message or a later one, so nothing changed\./;
for (const [answer, code, want, not] of [
  ['first', 0, /Marked task 3 on p1 as told, by your message to them: "Which "price" do you want\?"\. It no longer shows as not asked\./, /Recorded what the person was told|They have written to you since/],
  ['already', 0, ALREADY, MARKED],
  ['wrote', 0, /as told, by your message to them\. It no longer shows as not asked\.[\s\S]*They have written to you since that message/, ALREADY],
  ['answered', 0, /as told, by your message to them\. It no longer shows as not asked\.[\s\S]*They have written to you since that message: read it, and take the task off hold if it answers\./, ALREADY],
  ['refused', 1, /no message since this question was put to them on hold, so tell them first \(kosmos reply\)/, MARKED],
]) {
  test('install/kosmos: task told on a for-you hold, board answers ' + answer, { skip: SKIP_POSIX_SHELL }, async () => {
    await withStub(answer, async (port, seen) => {
      const r = await sh(port, makeHome(), ['task', 'told', 'p1', '3']);
      assert.equal(seen[0].route, '/api/project/p1/task/3/told');
      assert.equal(r.code === 0, code === 0, r.out);
      assert.match(r.out, want);
      assert.doesNotMatch(r.out, not);
    });
  });
  test('Windows CLI: task told on a for-you hold, board answers ' + answer, async () => {
    const r = await win(answer, ['task', 'told', 'p1', '3']);
    assert.equal(r.calls[0].route, '/api/project/p1/task/3/told');
    assert.equal(r.code === 0, code === 0, r.out);
    assert.match(r.out, want);
    assert.doesNotMatch(r.out, not);
  });
}

test('both CLIs: the help names told for a hold your person was asked about', () => {
  assert.match(fs.readFileSync(CLI, 'utf8'), /on a task that does not repeat, on hold for your person: you asked them in a message that did not say/);
  assert.match(fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8'), /on a task that does not repeat, on hold for your person: you asked them in a message that did not say/);
});

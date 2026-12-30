'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12002: when the board answers `checked: true` (a check of a task that does not repeat), both CLIs say a CHECK was
 * recorded, never a run, and a retried check as a check already recorded. A repeating task's answer (no `checked`) keeps
 * the run words. The helpers are cli.task-ran-unchanged-5643's: install/kosmos against a stub board, the Windows CLI with
 * an injected fetch.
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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-12002-cli-'));
  homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), 'boardtoken12002');
  return home;
}
// As server.js answers: a check of a one-off carries checked (on the task and beside it); a retry adds duplicate. Any other
// note answers as a repeating task's unchanged run, the CONTROL.
function answer(body) {
  if (body.note === 'check') return { task: { number: 3, checked: true }, checked: true };
  if (body.note === 'check again') return { task: { number: 3, checked: true, duplicate: true }, checked: true, duplicate: true };
  return { task: { number: 3, lastRunUnchanged: body.unchanged === true }, words: 'every hour' };
}
function withStub(fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body; try { body = JSON.parse(raw); } catch { body = { unparseable: raw }; }
        seen.push({ route: req.url, body });
        res.writeHead(200, { 'content-type': 'application/json' });
        // As the board answers: the stored task, which says whether the run was unchanged (the flag, or the same note).
        // 'again' answers as a retry within a minute of an unchanged run: duplicate AND lastRunUnchanged.
        res.end(JSON.stringify(answer(body)));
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
async function win(argv) {
  const calls = []; const out = []; const err = [];
  const code = await wincli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: TOKEN },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ route: url.replace('http://127.0.0.1:1', ''), body });
      const ans = answer(body || {});
      return { status: 200, text: async () => JSON.stringify(ans) };
    },
  });
  return { code, calls, out: out.join('\n') + err.join('\n') };
}

const CHECKED = /Recorded a check of task 3 on p1 that found nothing new\. It does not repeat, so this adds a line to its history and nothing else\./;
const AGAIN = /That check of task 3 on p1 was already recorded, so it was not recorded twice\./;

test('install/kosmos: a check of a one-off is said as a check; a retried one as already recorded; a run keeps its words', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  await withStub(async (port, seen) => {
    const r = await sh(port, home, ['task', 'ran', 'p1', '3', '--unchanged', 'check']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual([seen[0].route, seen[0].body.unchanged, seen[0].body.note], ['/api/project/p1/task/3/ran', true, 'check']);
    assert.match(r.out, CHECKED);
    assert.doesNotMatch(r.out, /Recorded a run/);
    const again = await sh(port, home, ['task', 'ran', 'p1', '3', '--unchanged', 'check again']);
    assert.match(again.out, AGAIN);
    assert.doesNotMatch(again.out, /That run of task/);
    const run = await sh(port, home, ['task', 'ran', 'p1', '3', '--unchanged', 'all clear']);   // CONTROL: a repeating task
    assert.match(run.out, /Recorded a run of task 3 on p1 that found nothing new\./);
    assert.doesNotMatch(run.out, /check/);
  });
});

test('Windows CLI: the same', async () => {
  const r = await win(['task', 'ran', 'p1', '3', '--unchanged', 'check']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual([r.calls[0].route, r.calls[0].body.unchanged, r.calls[0].body.note], ['/api/project/p1/task/3/ran', true, 'check']);
  assert.match(r.out, CHECKED);
  assert.doesNotMatch(r.out, /Recorded a run/);
  const again = await win(['task', 'ran', 'p1', '3', '--unchanged', 'check again']);
  assert.match(again.out, AGAIN);
  const run = await win(['task', 'ran', 'p1', '3', '--unchanged', 'all clear']);
  assert.match(run.out, /Recorded a run of task 3 on p1 that found nothing new\./);
  assert.doesNotMatch(run.out, /check/);
});

test('both CLIs\' help say a task that does not repeat takes ran only with --unchanged', async () => {
  const line = 'on a task that does not repeat, only with --unchanged: a check that found nothing new, as a line in its history';
  // Printed, not only present in the source: a line in a branch help never reaches would pass a text search.
  const r = await win(['task', 'help']);
  assert.ok(r.out.includes(line), 'Windows CLI task help prints it:\n' + r.out.slice(0, 400));
  if (SKIP_POSIX_SHELL) return;
  const home = makeHome();
  await withStub(async (port) => {
    const m = await sh(port, home, ['task', 'help']);
    assert.ok(m.out.includes(line), 'install/kosmos task help prints it:\n' + m.out.slice(0, 400));
  });
});

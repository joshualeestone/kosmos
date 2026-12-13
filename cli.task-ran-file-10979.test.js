'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10979: `kosmos task ran <project> <n> --file <path>` in both CLIs sends the file as an absolute path (a relative one
 * made from the folder the command runs in) and never a time, then says what the BOARD saw: the file changed since the
 * run before (or since it was set to repeat), or not, or that it cannot tell. Without --file nothing about a file is sent or said. install/kosmos runs against a stub board (cli.task-donewhen-5152's pattern); the Windows CLI
 * gets an injected fetch.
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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10979-cli-'));
  homes.push(home);
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  fs.writeFileSync(path.join(root, 'board.token'), 'boardtoken10979');
  return home;
}
/* As the board answers: the stored task. A file named fresh.csv changed during the run; any other did not. 'again' is a
   duplicate, which says nothing about the file. */
function answer(body) {
  if (body && body.note === 'again') return { task: { number: 3, lastRunFile: { name: 'fresh.csv', at: '2026-12-12T10:00:00.000Z', inRun: true } }, duplicate: true };
  const file = body && typeof body.file === 'string' ? body.file : null;
  return { task: { number: 3, ...(file && path.basename(file) !== 'oldboard.csv' ? { lastRunFile: { name: path.basename(file), at: '2026-12-12T10:00:00.000Z', ...(path.basename(file) === 'ahead.csv' ? { why: 'ahead' } : path.basename(file) === 'clock.csv' ? { why: 'clock' } : path.basename(file) === 'start.csv' ? { why: 'start' } : path.basename(file) === 'nowhy.csv' ? {} : { inRun: ['fresh.csv', 'first.csv'].includes(path.basename(file)) }), ...(path.basename(file) === 'first.csv' ? { since: 'made' } : path.basename(file) === 'fresh.csv' && body.note === 'set' ? { since: 'set' } : {}) } } : {}) } };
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
function sh(port, home, args, cwd) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '', KOSMOS_AGENT_TOKEN: TOKEN };
  delete env.KOSMOS_AGENT_TOKEN_ONLY;
  return new Promise((resolve, reject) => execFile(CLI, args, { env, timeout: 20000, ...(cwd ? { cwd } : {}) }, (err, so, se) => {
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
      const ans = answer(body);
      return { status: 200, text: async () => JSON.stringify(ans) };
    },
  });
  return { code, calls, out: out.join('\n') + err.join('\n') };
}

test('install/kosmos: --file sends an absolute path made from the folder it runs in, no time, and says what the board saw', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10979-cwd-')));
  homes.push(dir);
  await withStub(async (port, seen) => {
    const r = await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'out/fresh.csv', 'exported'], dir);
    assert.equal(r.code, 0, r.out);
    assert.equal(seen[0].body.file, path.join(dir, 'out/fresh.csv'));
    assert.equal(seen[0].body.note, 'exported', 'the path is not part of the note');
    assert.equal(Object.keys(seen[0].body).some((k) => /time|mtime|at$/i.test(k)), false, 'the CLI never sends a time');
    assert.match(r.out, /Kosmos saw fresh\.csv change since the run before\./);
    const old = await sh(port, home, ['task', 'ran', 'p1', '3', '--file', '/abs/stale.csv'], dir);
    assert.equal(seen[1].body.file, '/abs/stale.csv', 'an absolute path is sent as given');
    assert.match(old.out, /Kosmos did not see stale\.csv change since the run before/);
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'first.csv'], dir)).out, /Kosmos saw first\.csv change since the task was made\./, 'a first run');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'fresh.csv', 'set'], dir)).out, /Kosmos saw fresh\.csv change since it was set to repeat\./, 'review 6: a first run judged from the repeat');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'ahead.csv'], dir)).out, /Kosmos recorded when ahead\.csv last changed, but cannot tell whether that was in this run: the file is dated after the run\./, 'review 5 and task 64: no verdict, its own cause named');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'clock.csv'], dir)).out, /cannot tell whether that was in this run: a clock was set back\./, 'task 64: the clock cause');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'start.csv'], dir)).out, /cannot tell whether that was in this run: it does not know when this task's runs started\./, 'task 64: the start cause');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'nowhy.csv'], dir)).out, /cannot tell whether that was in this run\.$/m, 'task 64 review 6: no cause given, none guessed');
    assert.match((await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'oldboard.csv'], dir)).out, /The run is recorded, but this Kosmos did not record oldboard\.csv: it may be older than --file\./, 'rounds 5 and 6: an answer with no lastRunFile says so');
    const plain = await sh(port, home, ['task', 'ran', 'p1', '3', 'exported'], dir);   // CONTROL: no --file
    assert.equal('file' in seen[seen.length - 1].body, false);
    assert.doesNotMatch(plain.out, /Kosmos (saw|did not see)|did not record/);
    const dup = await sh(port, home, ['task', 'ran', 'p1', '3', '--file', 'fresh.csv', 'again'], dir);
    assert.doesNotMatch(dup.out, /Kosmos (saw|did not see)/, 'a duplicate gives no verdict on the file');
    assert.match(dup.out, /So fresh\.csv was not recorded again/, 'a duplicate says the file was not recorded again');
    const past = await sh(port, home, ['task', 'ran', 'p1', '3', '--', '--file', 'x.csv'], dir);
    assert.equal(past.code, 0, past.out);
    assert.deepEqual([seen[seen.length - 1].body.note, 'file' in seen[seen.length - 1].body], ['--file x.csv', false], 'past --, it is words');
    const sent = seen.length;
    for (const args of [['--file'], ['--file', '--note', 'x'], ['--file', '']]) {
      const bad = await sh(port, home, ['task', 'ran', 'p1', '3', ...args], dir);
      assert.equal(bad.code, 2, args.join(' ') + ': ' + bad.out);
      assert.match(bad.out, /--file/);
    }
    assert.equal(seen.length, sent, 'a refused command sends nothing');
  });
});

test('Windows CLI: the same', async () => {
  const r = await win(['task', 'ran', 'p1', '3', '--file', 'out/fresh.csv', 'exported']);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.calls[0].body.file, path.resolve('out/fresh.csv'));
  assert.equal(r.calls[0].body.note, 'exported');
  assert.match(r.out, /Kosmos saw fresh\.csv change since the run before\./);
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', path.resolve('stale.csv')])).out, /Kosmos did not see stale\.csv change since the run before/);
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'first.csv'])).out, /Kosmos saw first\.csv change since the task was made\./, 'a first run');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'fresh.csv', 'set'])).out, /Kosmos saw fresh\.csv change since it was set to repeat\./, 'review 6: a first run judged from the repeat');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'ahead.csv'])).out, /Kosmos recorded when ahead\.csv last changed, but cannot tell whether that was in this run: the file is dated after the run\./, 'review 5 and task 64: no verdict, its own cause named');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'clock.csv'])).out, /cannot tell whether that was in this run: a clock was set back\./, 'task 64: the clock cause');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'start.csv'])).out, /cannot tell whether that was in this run: it does not know when this task's runs started\./, 'task 64: the start cause');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'nowhy.csv'])).out, /cannot tell whether that was in this run\.$/m, 'task 64 review 6: no cause given, none guessed');
  assert.match((await win(['task', 'ran', 'p1', '3', '--file', 'oldboard.csv'])).out, /The run is recorded, but this Kosmos did not record oldboard\.csv: it may be older than --file\./, 'rounds 5 and 6');
  const plain = await win(['task', 'ran', 'p1', '3', 'exported']);
  assert.equal('file' in plain.calls[0].body, false);
  assert.doesNotMatch(plain.out, /Kosmos (saw|did not see)|did not record/);
  const dupw = (await win(['task', 'ran', 'p1', '3', '--file', 'fresh.csv', 'again'])).out;
  assert.doesNotMatch(dupw, /Kosmos (saw|did not see)/);
  assert.match(dupw, /So fresh\.csv was not recorded again/);
  const past = await win(['task', 'ran', 'p1', '3', '--', '--file', 'x.csv']);
  assert.deepEqual([past.calls[0].body.note, 'file' in past.calls[0].body], ['--file x.csv', false]);
  for (const args of [['--file'], ['--file', '--note', 'x'], ['--file', '']]) {
    const bad = await win(['task', 'ran', 'p1', '3', ...args]);
    assert.equal(bad.code, 2, args.join(' ') + ': ' + bad.out);
    assert.equal(bad.calls.length, 0);
    assert.match(bad.out, /--file/);
  }
});

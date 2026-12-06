'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10276: `kosmos task message` sends a send id kept on this computer until the board answers, so the same
 * command run again after an unanswered try carries the same id and the board records the words once. Both CLIs:
 * install/kosmos against a stub board (as cli.task-message-summary-4540.test.js), and tools/windows/kosmos-cli.js
 * through main() with its fetch seam (as tools.windows-kosmos-cli-busy-4466.test.js).
 *
 *   node --test cli.task-send-id-10276.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const win = require('./tools/windows/kosmos-cli');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

const AGAIN = 'Kosmos was slow to answer, so this computer cannot tell yet whether your words were recorded. Run the same command again: Kosmos keeps one copy, and says whether the first one was recorded.';
const REPEAT = { ok: true, duplicate: true, at: '2026-12-06T23:24:05.000Z', summary: 'It had been recorded the first time (2026-12-06 23:24 UTC); it was not recorded twice.' };
const RECORDED = { ok: true, delivered: [], summary: 'Told mara.' };

// installed: a home with app/, which is what makes a send id (as the room copies, #8769).
function makeHome(installed = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10276-cli-'));
  const root = path.join(home, 'root');
  fs.mkdirSync(root, { recursive: true });
  if (installed) {
    fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
    fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
    fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
    fs.writeFileSync(path.join(home, 'app', 'engine', 'store.js'), `module.exports = { ROOT: ${JSON.stringify(root)} };\n`);
  }
  return home;
}
const pending = (home) => { try { return fs.readdirSync(path.join(home, 'state', 'msg-pending')); } catch { return []; } };

/* A stub board. `mode.answer` is what a task message is answered with; null cuts the connection once the request has
   been read (the board took the words, and no answer came back). Every task message body is kept in `bodies`. */
function withStub(fn) {
  const bodies = [];
  const mode = { answer: RECORDED };
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && /\/task\/\d+\/message$/.test(req.url.split('?')[0])) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw); } catch { body = { unreadable: raw }; }
        bodies.push({ url: req.url, body });
        if (mode.answer === null) { req.socket.destroy(); return; }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(mode.answer));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, bodies, mode); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

// The exit code is asserted; a run that ended with no numeric code (killed, never started) is a failure (#3628).
function runCli(args, port, home) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '' };
  delete env.KOSMOS_AGENT_TOKEN;
  return new Promise((resolve, reject) => execFile(CLI, args, { env, timeout: 60000 }, (err, stdout, stderr) => {
    if (err && typeof err.code !== 'number') { reject(err); return; }
    resolve({ code: err ? err.code : 0, out: String(stdout || '') + String(stderr || '') });
  }));
}

test('Mac: the body carries a send id; an unanswered send says to run it again, exits 3, and the same command sends the same id', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode) => {
      mode.answer = null;
      const a = await runCli(['task', 'message', 'p10276', '3', 'the lease is signed'], port, home);
      assert.equal(a.code, 3, a.out);
      assert.ok(a.out.includes(AGAIN), a.out);
      assert.doesNotMatch(a.out, /check before doing it again|could not send that message/);
      const first = bodies[bodies.length - 1].body;
      assert.match(String(first.send_id), /^[0-9a-f]{32}$/, 'the task message carried no send id: ' + JSON.stringify(first));
      assert.equal(first.text, 'the lease is signed');
      assert.equal(pending(home).length, 1, 'the id is kept on this computer for the second run');

      const b = await runCli(['task', 'message', 'p10276', '3', 'the lease is signed'], port, home);
      assert.equal(b.code, 3, b.out);
      assert.equal(bodies[bodies.length - 1].body.send_id, first.send_id, 'the same command run again sent another id');

      // The board had it: its sentence is printed, exit 0, and the id is let go.
      mode.answer = REPEAT;
      const c = await runCli(['task', 'message', 'p10276', '3', 'the lease is signed'], port, home);
      assert.equal(c.code, 0, c.out);
      assert.equal(bodies[bodies.length - 1].body.send_id, first.send_id);
      assert.match(c.out, /Your message on task 3 of p10276: It had been recorded the first time \(2026-12-06 23:24 UTC\); it was not recorded twice\./);
      assert.doesNotMatch(c.out, /Message recorded on task|does not know --to|To tell an agent anyway/);
      assert.deepEqual(pending(home), [], 'an answered send keeps no id');

      // Answered, so the same words sent again are a new message with a new id.
      mode.answer = RECORDED;
      const d = await runCli(['task', 'message', 'p10276', '3', 'the lease is signed'], port, home);
      assert.equal(d.code, 0, d.out);
      assert.match(d.out, /Message recorded on task 3 of p10276\. Told mara\./);
      assert.match(String(bodies[bodies.length - 1].body.send_id), /^[0-9a-f]{32}$/);
      assert.notEqual(bodies[bodies.length - 1].body.send_id, first.send_id);
      assert.deepEqual(pending(home), []);
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Mac: another project, task number, --to list or text is another send id', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode) => {
      mode.answer = null;   // unanswered, so every id stays kept and a repeat of the first can be compared
      const runs = [
        ['task', 'message', 'p10276', '3', 'hello'],
        ['task', 'message', 'other', '3', 'hello'],
        ['task', 'message', 'p10276', '4', 'hello'],
        ['task', 'message', 'p10276', '3', '--to', 'mara', 'hello'],
        ['task', 'message', 'p10276', '3', 'hello there'],
      ];
      const ids = [];
      for (const args of runs) {
        const r = await runCli(args, port, home);
        assert.equal(r.code, 3, args.join(' ') + ': ' + r.out);
        ids.push(bodies[bodies.length - 1].body.send_id);
      }
      for (const id of ids) assert.match(String(id), /^[0-9a-f]{32}$/);
      assert.equal(new Set(ids).size, runs.length, 'two different messages shared a send id: ' + ids.join(' '));
      // CONTROL: the first one again is the first id, so the ids above differ because the messages do.
      await runCli(runs[0], port, home);
      assert.equal(bodies[bodies.length - 1].body.send_id, ids[0]);
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Mac: with no installed Kosmos there is no send id, and an unanswered send keeps the old words and exit 1', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome(false);
  try {
    await withStub(async (port, bodies, mode) => {
      const ok = await runCli(['task', 'message', 'p10276', '3', 'hello'], port, home);
      assert.equal(ok.code, 0, ok.out);
      assert.equal('send_id' in bodies[bodies.length - 1].body, false, JSON.stringify(bodies[bodies.length - 1].body));
      mode.answer = null;
      const cut = await runCli(['task', 'message', 'p10276', '3', 'hello'], port, home);
      assert.equal(cut.code, 1, cut.out);
      assert.match(cut.out, /Kosmos is running but did not answer in time, so we could not send that message\. It may still have happened: check before doing it again\./);
      assert.equal(cut.out.includes(AGAIN), false);
      assert.equal('send_id' in bodies[bodies.length - 1].body, false);
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

// ── Windows: main() with its fetch seam ──────────────────────────────────────────────────────────────────────────────
function winRun(steps, home) {
  const lines = { out: [], err: [] };
  const bodies = [];
  let calls = 0;
  const io = {
    env: { TMUX_PANE: '%42', KOSMOS_RETRY_PAUSE_MS: '0', ...(home ? { KOSMOS_HOME: home } : {}) },
    url: 'http://127.0.0.1:16180',
    out: (s) => lines.out.push(s),
    err: (s) => lines.err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => 'ab'.repeat(16), readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (url, opts) => {
      if (/\/task\/\d+\/message$/.test(String(url))) bodies.push(JSON.parse(String((opts && opts.body) || '{}')));
      const s = steps[Math.min(calls, steps.length - 1)]; calls++;
      if (s instanceof Error) throw s;
      return { status: 200, text: async () => JSON.stringify(s) };
    },
  };
  return { io, bodies, out: () => lines.out.join('\n'), err: () => lines.err.join('\n') };
}
const timeoutErr = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
const reset = () => Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: { code: 'ECONNRESET' } });
function winHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win-10276-'));
  fs.mkdirSync(path.join(home, 'app'));
  return home;
}

test('Windows: the body carries a send id; a timeout or a cut answer says to run it again, exits 3, and again sends the same id', async () => {
  const home = winHome();
  try {
    const a = winRun([timeoutErr()], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'the lease is signed'], a.io), 3, a.out() + a.err());
    assert.equal(a.err(), AGAIN);
    const id = a.bodies[0].send_id;
    assert.match(String(id), /^[0-9a-f]{32}$/, 'the task message carried no send id: ' + JSON.stringify(a.bodies[0]));
    assert.equal(a.bodies[0].text, 'the lease is signed');

    const b = winRun([reset()], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'the lease is signed'], b.io), 3, b.out() + b.err());
    assert.equal(b.err(), AGAIN);
    assert.equal(b.bodies[0].send_id, id, 'the same command run again sent another id');

    const c = winRun([REPEAT], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'the lease is signed'], c.io), 0, c.err());
    assert.equal(c.bodies[0].send_id, id);
    assert.equal(c.out(), 'Your message on task 3 of p10276: It had been recorded the first time (2026-12-06 23:24 UTC); it was not recorded twice.');
    assert.deepEqual(pending(home), [], 'an answered send keeps no id');

    const d = winRun([RECORDED], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'the lease is signed'], d.io), 0, d.err());
    assert.match(d.out(), /^Message recorded on task 3 of p10276\. Told mara\./);
    assert.notEqual(d.bodies[0].send_id, id, 'answered, so the same words again are a new message');

    // Another task, --to list or text is another id (all unanswered, so each stays kept).
    const ids = [];
    for (const args of [['p10276', '3', 'hello'], ['p10276', '4', 'hello'], ['other', '3', 'hello'], ['p10276', '3', '--to', 'mara', 'hello'], ['p10276', '3', 'hello there']]) {
      const r = winRun([timeoutErr()], home);
      assert.equal(await win.main(['task', 'message', ...args], r.io), 3, r.err());
      ids.push(r.bodies[0].send_id);
    }
    assert.equal(new Set(ids).size, 5, ids.join(' '));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Windows: with no installed Kosmos there is no send id, and a timeout keeps the old words (exit 3, as before)', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win-noapp-10276-'));
  try {
    const t = winRun([timeoutErr()], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'hello'], t.io), 3, t.err());
    assert.equal('send_id' in t.bodies[0], false, JSON.stringify(t.bodies[0]));
    assert.equal(t.err(), 'Kosmos was slow to answer and we stopped waiting. Your message may have been recorded; check the task before sending it again.');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('both CLIs say the same sentence for an unanswered task message with a send id', () => {
  const MAC = fs.readFileSync(CLI, 'utf8');
  const WIN = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.ok(MAC.includes(AGAIN), 'install/kosmos lost: ' + AGAIN);
  assert.ok(WIN.includes(AGAIN), 'tools/windows/kosmos-cli.js lost: ' + AGAIN);
});

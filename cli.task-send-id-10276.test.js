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

const AGAIN = 'Kosmos did not answer in time or the answer was cut off, so this computer cannot tell yet whether your words were recorded. Run the same command again: Kosmos keeps one copy, and says whether the first one was recorded.';
const REPEAT_WORDS = 'It had been recorded the first time (2026-12-06 23:24 UTC); it was not recorded twice. Kosmos cannot say here who was told. If you meant a new message, run the command once more.';
const REPEAT = { ok: true, duplicate: true, at: '2026-12-06T23:24:05.000Z', summary: REPEAT_WORDS };
// Review 1: the same answer with its keys in another order; the Mac CLI reads it as text, and must still know a repeat.
const REPEAT_REORDERED = { ok: true, at: '2026-12-06T23:24:05.000Z', summary: REPEAT_WORDS, duplicate: true };
// Review 1: a refusal the board gives before it looks for the id (it could not read who is running).
const REFUSAL = { error: 'we could not check which agents are running, so that message was not recorded' };
const minutesOld = (file, minutes) => { const t = new Date(Date.now() - minutes * 60 * 1000); fs.utimesSync(file, t, t); };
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
  const mode = { answer: RECORDED, status: 200 };
  const direct = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && /\/task\/\d+\/message$/.test(req.url.split('?')[0])) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw); } catch { body = { unreadable: raw }; }
        bodies.push({ url: req.url, body });
        if (mode.answer === null) { req.socket.destroy(); return; }
        res.writeHead(mode.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(mode.answer));
      });
      return;
    }
    // A direct message: its body is kept too, and it is never answered (cut), so its id stays kept.
    if (req.method === 'POST' && req.url.split('?')[0] === '/api/msg') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => { try { direct.push(JSON.parse(raw)); } catch { direct.push({ unreadable: raw }); } req.socket.destroy(); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, bodies, mode, direct); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

// The exit code is asserted; a run that ended with no numeric code (killed, never started) is a failure (#3628).
function runCli(args, port, home, extraEnv = {}) {
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: '', TMUX_PANE: '' };
  delete env.KOSMOS_AGENT_TOKEN;
  Object.assign(env, extraEnv);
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
      assert.ok(c.out.includes('Your message on task 3 of p10276: ' + REPEAT_WORDS), c.out);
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
        ['task', 'message', '--no-reply', 'p10276', '3', 'hello'],   // kosmos#11665: an FYI with the same words is its own message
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

test('Mac: with no installed Kosmos there is no send id, and an unanswered send keeps the old words, and is a maybe (exit 3, kosmos#11125)', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome(false);
  try {
    await withStub(async (port, bodies, mode) => {
      const ok = await runCli(['task', 'message', 'p10276', '3', 'hello'], port, home);
      assert.equal(ok.code, 0, ok.out);
      assert.equal('send_id' in bodies[bodies.length - 1].body, false, JSON.stringify(bodies[bodies.length - 1].body));
      mode.answer = null;
      const cut = await runCli(['task', 'message', 'p10276', '3', 'hello'], port, home);
      assert.equal(cut.code, 3, cut.out);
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
      if (s && s.refusedWith) return { status: s.refusedWith, text: async () => JSON.stringify(s.body) };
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
    assert.equal(c.out(), 'Your message on task 3 of p10276: ' + REPEAT_WORDS);
    assert.deepEqual(pending(home), [], 'an answered send keeps no id');

    const d = winRun([RECORDED], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'the lease is signed'], d.io), 0, d.err());
    assert.match(d.out(), /^Message recorded on task 3 of p10276\. Told mara\./);
    assert.notEqual(d.bodies[0].send_id, id, 'answered, so the same words again are a new message');

    // Another task, --to list or text is another id (all unanswered, so each stays kept).
    const ids = [];
    for (const args of [['p10276', '3', 'hello'], ['p10276', '4', 'hello'], ['other', '3', 'hello'], ['p10276', '3', '--to', 'mara', 'hello'], ['p10276', '3', 'hello there'],
      ['--no-reply', 'p10276', '3', 'hello']]) {   // kosmos#11665: an FYI with the same words is its own message
      const r = winRun([timeoutErr()], home);
      assert.equal(await win.main(['task', 'message', ...args], r.io), 3, r.err());
      ids.push(r.bodies[0].send_id);
    }
    assert.equal(new Set(ids).size, 6, ids.join(' '));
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

/* ── Review 1 ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

test('review 1, Mac: a refusal keeps the id, so the same command after it still sends the SAME id', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode) => {
      const args = ['task', 'message', 'p10276', '3', 'the lease is signed'];
      mode.answer = null;   // try 1: the board takes the words and no answer comes back
      assert.equal((await runCli(args, port, home)).code, 3);
      const id = bodies[bodies.length - 1].body.send_id;
      assert.match(String(id), /^[0-9a-f]{32}$/);
      mode.answer = REFUSAL; mode.status = 503;   // try 2: refused before the board looked for the id
      const refused = await runCli(args, port, home);
      assert.equal(refused.code, 1, refused.out);
      assert.match(refused.out, /we could not check which agents are running, so that message was not recorded/);
      assert.equal(bodies[bodies.length - 1].body.send_id, id);
      assert.equal(pending(home).length, 1, 'a refusal let the kept id go, so the next run would be recorded as a new message');
      mode.answer = REPEAT_REORDERED; mode.status = 200;   // try 3: the same id, so the board can answer for try 1
      const third = await runCli(args, port, home);
      assert.equal(bodies[bodies.length - 1].body.send_id, id, 'after a refusal the same command sent another id: the words would be recorded twice');
      assert.equal(third.code, 0, third.out);
      // The answer's keys are in another order here: the repeat is known by "duplicate":true anywhere in it.
      assert.ok(third.out.includes('Your message on task 3 of p10276: ' + REPEAT_WORDS), third.out);
      assert.doesNotMatch(third.out, /Message recorded on task/);
      assert.deepEqual(pending(home), [], 'a recorded answer lets the id go');
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('review 1, Mac: a kept task message id is reused for an hour, then a new one is made', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode) => {
      const args = ['task', 'message', 'p10276', '3', 'any news?'];
      mode.answer = null;
      await runCli(args, port, home);
      const id = bodies[bodies.length - 1].body.send_id;
      assert.match(String(id), /^[0-9a-f]{32}$/);
      const file = path.join(home, 'state', 'msg-pending', pending(home)[0]);
      minutesOld(file, 50);
      await runCli(args, port, home);
      assert.equal(bodies[bodies.length - 1].body.send_id, id, 'CONTROL: inside the hour the same command sends the same id');
      minutesOld(file, 70);
      await runCli(args, port, home);
      const later = bodies[bodies.length - 1].body.send_id;
      assert.match(String(later), /^[0-9a-f]{32}$/);
      assert.notEqual(later, id, 'a kept id over an hour old was sent again: the same words meant as a new message would be answered "already recorded"');
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('review 1, Mac CONTROL: a direct message\'s kept id is still reused two hours later (its day is not changed)', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode, direct) => {
      const a = await runCli(['msg', 'mara', 'the lease is signed'], port, home);
      assert.equal(a.code, 3, a.out);
      const id = direct[0].send_id;
      assert.match(String(id), /^[0-9a-f]{32}$/, 'setup: the direct message carried no send id: ' + JSON.stringify(direct[0]));
      assert.equal(pending(home).length, 1);
      minutesOld(path.join(home, 'state', 'msg-pending', pending(home)[0]), 120);
      const b = await runCli(['msg', 'mara', 'the lease is signed'], port, home);
      assert.equal(b.code, 3, b.out);
      assert.equal(direct[direct.length - 1].send_id, id, 'a direct message\'s kept id was not reused two hours later');
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('review 1, Mac: another sender on this computer (another token, another pane) is another send id', { skip: SKIP_POSIX_SHELL }, async () => {
  const home = makeHome();
  try {
    await withStub(async (port, bodies, mode) => {
      const args = ['task', 'message', 'p10276', '3', 'hello'];
      mode.answer = null;   // unanswered, so every id stays kept
      const senders = [{}, { TMUX_PANE: '%7' }, { TMUX_PANE: '%8' }, { KOSMOS_AGENT_TOKEN: 'ab'.repeat(16) }, { KOSMOS_AGENT_TOKEN: 'cd'.repeat(16) }];
      const ids = [];
      for (const who of senders) {
        const r = await runCli(args, port, home, who);
        assert.equal(r.code, 3, JSON.stringify(who) + ': ' + r.out);
        ids.push(bodies[bodies.length - 1].body.send_id);
      }
      for (const id of ids) assert.match(String(id), /^[0-9a-f]{32}$/);
      assert.equal(new Set(ids).size, senders.length, 'two senders shared a send id: ' + ids.join(' '));
      // CONTROL: the same sender again is the same id.
      await runCli(args, port, home, senders[1]);
      assert.equal(bodies[bodies.length - 1].body.send_id, ids[1]);
    });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('review 1, Windows: a refusal keeps the id, so the same command after it still sends the SAME id', async () => {
  const home = winHome();
  try {
    const args = ['task', 'message', 'p10276', '3', 'the lease is signed'];
    const a = winRun([timeoutErr()], home);
    assert.equal(await win.main(args, a.io), 3, a.err());
    const id = a.bodies[0].send_id;
    assert.match(String(id), /^[0-9a-f]{32}$/);
    const b = winRun([{ refusedWith: 503, body: REFUSAL }], home);
    assert.equal(await win.main(args, b.io), 1, b.out() + b.err());
    assert.match(b.err(), /we could not check which agents are running, so that message was not recorded/);
    assert.equal(b.bodies[0].send_id, id);
    assert.equal(pending(home).length, 1, 'a refusal let the kept id go, so the next run would be recorded as a new message');
    const c = winRun([REPEAT], home);
    assert.equal(await win.main(args, c.io), 0, c.err());
    assert.equal(c.bodies[0].send_id, id, 'after a refusal the same command sent another id: the words would be recorded twice');
    assert.deepEqual(pending(home), []);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('review 1, Windows: a kept task message id is reused for an hour; a direct message\'s is still reused for a day', async () => {
  const home = winHome();
  try {
    const args = ['task', 'message', 'p10276', '3', 'any news?'];
    const a = winRun([timeoutErr()], home);
    await win.main(args, a.io);
    const id = a.bodies[0].send_id;
    const file = path.join(home, 'state', 'msg-pending', pending(home)[0]);
    minutesOld(file, 50);
    const b = winRun([timeoutErr()], home);
    await win.main(args, b.io);
    assert.equal(b.bodies[0].send_id, id, 'CONTROL: inside the hour the same command sends the same id');
    minutesOld(file, 70);
    const c = winRun([timeoutErr()], home);
    await win.main(args, c.io);
    assert.match(String(c.bodies[0].send_id), /^[0-9a-f]{32}$/);
    assert.notEqual(c.bodies[0].send_id, id, 'a kept id over an hour old was sent again');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  // A direct message (kosmos#9637) is not changed: its kept id is still sent again two hours later.
  const home2 = winHome();
  try {
    const sids = [];
    const direct = () => {
      const r = winRun([timeoutErr()], home2);
      const inner = r.io.fetch;
      r.io.fetch = async (url, opts) => { if (String(url).includes('/api/msg')) sids.push(JSON.parse(String((opts && opts.body) || '{}')).send_id || null); return inner(url, opts); };
      return r;
    };
    assert.equal(await win.main(['msg', 'mara', 'the lease is signed'], direct().io), 3);
    assert.match(String(sids[0]), /^[0-9a-f]{32}$/);
    for (const f of pending(home2)) minutesOld(path.join(home2, 'state', 'msg-pending', f), 120);
    assert.equal(await win.main(['msg', 'mara', 'the lease is signed'], direct().io), 3);
    assert.equal(sids[sids.length - 1], sids[0], 'a direct message\'s kept id was not reused two hours later');
  } finally { fs.rmSync(home2, { recursive: true, force: true }); }
});

test('review 1, Windows: a send that never connected keeps the old words and exit 1, with an id or not', async () => {
  const home = winHome();
  try {
    const notFound = () => Object.assign(new Error('fetch failed'), { name: 'TypeError', cause: { code: 'ENOTFOUND' } });
    const r = winRun([notFound()], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'hello'], r.io), 1, r.out() + r.err());
    assert.match(String(r.bodies[0].send_id), /^[0-9a-f]{32}$/, 'setup: this run had a send id');
    assert.equal(r.err().includes(AGAIN), false, 'a send that never reached Kosmos was told it may have been recorded: ' + r.err());
    assert.match(r.err(), /We could not reach Kosmos to send that message/);
    // CONTROL: the same home, a cut answer (the request did connect): the new words, exit 3.
    const cut = winRun([reset()], home);
    assert.equal(await win.main(['task', 'message', 'p10276', '3', 'hello'], cut.io), 3);
    assert.equal(cut.err(), AGAIN);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('both CLIs say the same sentence for an unanswered task message with a send id', () => {
  const MAC = fs.readFileSync(CLI, 'utf8');
  const WIN = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.ok(MAC.includes(AGAIN), 'install/kosmos lost: ' + AGAIN);
  assert.ok(WIN.includes(AGAIN), 'tools/windows/kosmos-cli.js lost: ' + AGAIN);
});

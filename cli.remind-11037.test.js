'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11037: `kosmos remind` (the Mac and Linux CLI). Against a stub board that records requests: set and cancel
 * send what was asked with the agent token in its header; list and a bare `kosmos remind` list;
 * bad arguments, and a session with no agent token, are refused before any request.
 *
 *   node --test cli.remind-11037.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-remind-11037-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const HEALTH = '<title>Kosmos</title>Agent Workforce';
const TOKEN = 'ab'.repeat(32);

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}
function withBoard(answer, fn) {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (!req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HEALTH); return; }
      hits.push({ method: req.method, url: req.url, body, token: req.headers['x-kosmos-agent-token'] || '' });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer(req.method, body)));
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, hits); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: TOKEN });
const AT = '2026-12-14T21:00:00.000Z';
const answerOk = (method, body) => {
  if (method === 'GET') return { reminders: [{ id: 'r3', at: AT, text: 'check PR 41', state: 'pending' }, { id: 'r1', at: AT, doneAt: AT, text: 'old', state: 'missed' }] };
  const b = JSON.parse(body);
  if (b.id) return { ok: true, cancelled: b.id === 'r3', ...(b.id === 'r3' ? {} : { because: 'you have no reminder ' + b.id }) };
  return { ok: true, reminder: { id: 'r4', at: AT, text: b.text, state: 'pending' } };
};
const posts = (hits) => hits.filter((h) => h.method === 'POST' && h.url.startsWith('/api/remind'));

test('kosmos remind in 20m sends the relative time and the words with the agent token, and names the id', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const r = await runCli(['remind', 'in', '20m', 'check', 'PR 41'], envFor(port));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Set r4 for \w{3} 12-1\d \d\d:\d\d .*kosmos remind cancel r4 takes it back\./m);
    const sent = posts(hits);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, '/api/remind');
    assert.deepEqual(JSON.parse(sent[0].body), { when: { in: '20m' }, text: 'check PR 41' });
    assert.equal(sent[0].token, TOKEN);
  }));

test('kosmos remind <time> sends it as at; --stdin reads the text, with $ and backticks kept as typed', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const r = await new Promise((resolve, reject) => {
      const c = execFile(CLI, ['remind', '2026-12-14T15:00-06:00', '--stdin'], { env: envFor(port), timeout: 20000 }, (err, out, e) => {
        if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (e || ''))); return; }
        resolve({ code: err ? err.code : 0, out });
      });
      c.stdin.end('run `ls` and $HOME');
    });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(JSON.parse(posts(hits)[0].body), { when: { at: '2026-12-14T15:00-06:00' }, text: 'run `ls` and $HOME' });
  }));

test('kosmos remind list and a bare kosmos remind list soonest first, and say a missed one', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    for (const args of [['remind'], ['remind', 'list']]) {
      const r = await runCli(args, envFor(port));
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /^r3  due \w{3} 12-1\d \d\d:\d\d  check PR 41$/m);
      assert.match(r.out, /^r1  MISSED \(due .*never reached you\)  old$/m);
    }
    assert.deepEqual(hits.filter((h) => h.url.startsWith('/api/remind')).map((h) => h.method + ' ' + h.url), ['GET /api/remind', 'GET /api/remind']);
  }));

test('kosmos#12121: a due reminder the board is holding says why, and one it is not holding says nothing more', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((method, body) => (method === 'GET'
    ? { reminders: [{ id: 'r47', at: AT, text: 'r46 test', state: 'pending', held: { because: 'the agent is not running', since: AT } }, { id: 'r3', at: AT, text: 'check PR 41', state: 'pending' }] }
    : answerOk(method, body)), async (port) => {
    const r = await runCli(['remind', 'list'], envFor(port));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^r47  due \w{3} 12-1\d \d\d:\d\d  \(not typed yet: the agent is not running\)  r46 test$/m);
    assert.match(r.out, /^r3  due \w{3} 12-1\d \d\d:\d\d  check PR 41$/m);
  }));

test('kosmos remind cancel sends the id; one that is not yours says so and exits 1', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const ok = await runCli(['remind', 'cancel', 'r3'], envFor(port));
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /Cancelled\. It will not be typed\./);
    const no = await runCli(['remind', 'cancel', 'r9'], envFor(port));
    assert.equal(no.code, 1, no.out);
    assert.match(no.out, /Nothing cancelled: you have no reminder r9\./);
    assert.deepEqual(posts(hits).map((h) => [h.url, JSON.parse(h.body)]), [['/api/remind/cancel', { id: 'r3' }], ['/api/remind/cancel', { id: 'r9' }]]);
  }));

test('the board\'s refusal is said in its words and exits 1', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(() => ({ error: 'a reminder can be at most 30 days ahead' }), async (port) => {
    const r = await runCli(['remind', 'in', '40d', 'x'], envFor(port));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Kosmos did not do that: a reminder can be at most 30 days ahead\./);
  }));

test('bad arguments, and a session with no agent token, are refused before any request', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    for (const args of [['remind', 'in'], ['remind', 'in', '20m'], ['remind', 'tomorrow', 'x'], ['remind', 'cancel'], ['remind', 'list', 'x'], ['remind', 'in', '5m', '--bogus', 'x'], ['remind', 'in', '5m', 'x', '--stdin']]) {
      const r = await runCli(args, envFor(port));
      assert.equal(r.code, 2, args.join(' ') + ': ' + r.out);
    }
    const env = envFor(port); delete env.KOSMOS_AGENT_TOKEN;
    const r = await runCli(['remind', 'in', '5m', 'x'], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /no agent token/);
    assert.deepEqual(hits.filter((h) => h.url.startsWith('/api/remind')), []);
  }));

test('kosmos remind --stdin with nothing piped in says so and exits 2, with no request', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const r = await new Promise((resolve, reject) => {
      const c = execFile(CLI, ['remind', 'in', '5m', '--stdin'], { env: envFor(port), timeout: 20000 }, (err, out, e) => {
        if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (e || ''))); return; }
        resolve({ code: err ? err.code : 0, out: (out || '') + (e || '') });
      });
      c.stdin.end('');
    });
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /nothing was piped in/);
    assert.deepEqual(hits.filter((h) => h.url.startsWith('/api/remind')), []);
  }));

test('kosmos remind: an unknown option is named; a word starting -- past -- or with a digit is text; a long text is refused in words', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const bad = await runCli(['remind', 'in', '5m', '--soon', 'x'], envFor(port));
    assert.equal(bad.code, 2, bad.out);
    assert.match(bad.out, /--soon is not an option of kosmos remind, so nothing was done/);
    const long = await runCli(['remind', 'in', '5m', 'y'.repeat(8001)], envFor(port));
    assert.equal(long.code, 1, long.out);
    assert.match(long.out, /at most 300 characters, so nothing was set/);
    assert.deepEqual(posts(hits), [], 'neither reached the board');
    const ok = await runCli(['remind', 'in', '5m', '--5', 'more', '--', '--soon'], envFor(port));
    assert.equal(ok.code, 0, ok.out);
    assert.equal(JSON.parse(posts(hits)[0].body).text, '--5 more --soon');
  }));

test('#11608 kosmos remind <time with no zone> sends it as typed and says the zone the board read it in', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard((method, body) => (method === 'POST' ? { ...answerOk(method, body), zoneAssumed: 'America/Chicago, UTC-06:00' } : answerOk(method, body)), async (port, hits) => {
    const r = await runCli(['remind', '2026-12-14T15:00', 'check', 'PR 41'], envFor(port));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Set r4 for .*\(the clock of this computer\)\. The time had no zone, so Kosmos read it in America\/Chicago, UTC-06:00\. Kosmos types/m);
    assert.deepEqual(JSON.parse(posts(hits)[0].body), { when: { at: '2026-12-14T15:00' }, text: 'check PR 41' });
  }));

test('#11608 a reply with no zoneAssumed says nothing about a zone (the control)', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port) => {
    const r = await runCli(['remind', '2026-12-14T15:00-06:00', 'x'], envFor(port));
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /had no zone/);
  }));

/* kosmos#11558: a reminder about one task belongs on the task (kosmos task wake --at, #8669), where the board shows it
   and the task's holder is told; the help says so, and sends nothing. */
test('#11558 kosmos remind --help points a reminder about one task at kosmos task wake --at', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(answerOk, async (port, hits) => {
    const r = await runCli(['remind', '--help'], envFor(port));
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /A reminder about one task belongs on the task: kosmos task wake <project-id> <task-number> --at "YYYY-MM-DD HH:MM" \(local time on this computer, no zone, up to a year ahead\); the board shows it on the task and its holder is told once\)/);
    assert.deepEqual(hits.filter((h) => h.url.startsWith('/api/remind')), []);
  }));

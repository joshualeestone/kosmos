'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10649 (agent feedback): `kosmos post --stdin <project>` given no text (no heredoc, no pipe) sat silently on an
   open stdin until it was stopped. install/kosmos's _read_piped_message (post, msg, reply, notice, claim --say) now
   says on stderr, after 3 s with nothing arrived, that it is waiting and how to give the text, and refuses after
   KOSMOS_PIPED_EMPTY_S (120 s; a copy of the CLI with a shorter limit is run here) with nothing sent. Text that ends at
   once is read as before (no line, no wait), and text that has started is waited for to its end, as before. */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script)');
const HINT = /Waiting for the message text on stdin: pipe it in, or give it in a quoted heredoc/;

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stdinwait-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stdinwait-data-'));
  return { home, data };
}

/* A copy of the CLI whose empty-pipe limit is `seconds`, so the refusal is seen without a two-minute wait. */
function cliWithEmptyLimit(seconds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stdinwait-cli-'));
  const src = fs.readFileSync(CLI, 'utf8');
  const out = src.replace(/^KOSMOS_PIPED_EMPTY_S=120 /m, 'KOSMOS_PIPED_EMPTY_S=' + seconds + ' ');
  assert.notEqual(out, src, 'the CLI no longer sets KOSMOS_PIPED_EMPTY_S=120 on a line of its own');
  const copy = path.join(dir, 'kosmos');
  fs.writeFileSync(copy, out, { mode: 0o755 });
  return copy;
}

/* stdin: a string is written and the pipe closed; { open: true } writes nothing and leaves it open; { late, after }
   writes `late` after `after` ms and then closes it; { afterLine } writes it just after the waiting line is seen, so a slow
   start cannot put it before the line (kosmos#11356). stdout and stderr are kept apart. */
function run(cli, args, { home, data }, stdin) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: '9', KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' };
    const started = Date.now();
    const child = spawn('bash', [cli, ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let err = ''; let hintAt = null; let lateTimer = null;
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; if (hintAt === null && HINT.test(err)) {
      hintAt = Date.now() - started;
      if (stdin && typeof stdin.afterLine === 'string') lateTimer = setTimeout(() => child.stdin.end(stdin.afterLine), 300);
    } });
    const killer = setTimeout(() => child.kill('SIGKILL'), 25000);
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(killer); clearTimeout(lateTimer);
      try { child.stdin.destroy(); } catch {}
      const res = { code, out, err, both: out + err, ms: Date.now() - started, hintAt };
      if (typeof res.code !== 'number') { reject(new Error('no exit code (' + signal + ') after ' + res.ms + ' ms: it hung')); return; }
      resolve(res);
    });
    child.stdin.on('error', () => {});
    if (typeof stdin === 'string') child.stdin.end(stdin);
    else if (stdin && typeof stdin.late === 'string') lateTimer = setTimeout(() => child.stdin.end(stdin.late), stdin.after);
    else if (stdin && typeof stdin.partial === 'string') { child.stdin.write(stdin.partial); lateTimer = setTimeout(() => child.stdin.end(stdin.rest || ''), stdin.after); }
  });
}

const VERBS = [
  { name: 'post', args: ['post', '--stdin', 'someproject'], verbed: 'posted' },
  { name: 'msg', args: ['msg', '--stdin', 'someagent'], verbed: 'sent' },
  { name: 'reply', args: ['reply', '--stdin'], verbed: 'kept' },
];

for (const v of VERBS) {
  test('kosmos#10649 ' + v.name + ' --stdin: an open pipe with nothing on it says it is waiting (stderr), then refuses', { skip: SKIP }, async () => {
    const r = await run(cliWithEmptyLimit(6), v.args, makeHome(), { open: true });
    assert.equal(r.code, 2, r.both);
    assert.match(r.err, HINT, 'the waiting line is on stderr: ' + r.both);
    assert.doesNotMatch(r.out, HINT, 'never on stdout, which a caller may be reading as the answer');
    assert.ok(r.hintAt >= 2500 && r.hintAt < 5500, 'the waiting line came at ' + r.hintAt + ' ms');
    assert.equal((r.err.match(new RegExp(HINT.source, 'g')) || []).length, 1, 'said once');
    assert.match(r.both, new RegExp('Nothing was ' + v.verbed + ': nothing arrived on stdin for 6 seconds'));
    assert.match(r.both, /If a command writes it slowly, save its output to a file first/, 'review 3: a slow producer is told what to do');
    assert.doesNotMatch(r.both, /Kosmos is not running/, 'it reached the send: ' + r.both);
    assert.ok(r.ms >= 5500 && r.ms < 15000, 'it gave up at ' + r.ms + ' ms');
  });

  test('kosmos#10649 ' + v.name + ' --stdin: text that arrives late, after the waiting line, is still read', { skip: SKIP }, async () => {
    const r = await run(cliWithEmptyLimit(8), v.args, makeHome(), { afterLine: 'arrived after the line\n' });
    assert.match(r.err, HINT);
    assert.doesNotMatch(r.both, /Nothing was \w+: nothing arrived on stdin/, r.both);
    assert.match(r.both, /Kosmos is not running/, 'it reached the send: ' + r.both);
  });

  test('kosmos#10649 ' + v.name + ' --stdin: text that has started is waited for to its end, with no line and no limit', { skip: SKIP }, async () => {
    const r = await run(cliWithEmptyLimit(2), v.args, makeHome(), { partial: 'first half, ', rest: 'second half\n', after: 4000 });
    assert.doesNotMatch(r.err, HINT, r.both);
    assert.doesNotMatch(r.both, /Nothing was \w+:/, r.both);
    assert.match(r.both, /Kosmos is not running/, r.both);
    assert.ok(r.ms >= 3500, 'it waited for the end (' + r.ms + ' ms)');
  });

  test('kosmos#10649 ' + v.name + ' --stdin: CONTROL, text piped whole (as a heredoc gives it) has no line and no wait', { skip: SKIP }, async () => {
    const r = await run(CLI, v.args, makeHome(), 'a whole message\n');
    assert.doesNotMatch(r.err, HINT, r.both);
    assert.match(r.both, /Kosmos is not running/, r.both);
    assert.ok(r.ms < 2500, 'no wait (' + r.ms + ' ms)');
  });
}

test('kosmos#10649: the empty-pipe limit is the Windows CLI\'s for this read, and is never taken from the environment', () => {
  const src = fs.readFileSync(CLI, 'utf8');
  assert.match(src, /^KOSMOS_PIPED_EMPTY_S=120 /m);
  const win = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.match(win, /const CARDS_STDIN_QUIET_LIMIT_MS = 120000;/);
  assert.doesNotMatch(src, /KOSMOS_PIPED_EMPTY_S=\$\{/, 'from the caller would let junk or 0 make a silent wrong answer');
});

/* The Windows CLI: the same read waited up to 120 s in silence. readStandardInput's onWaiting is called once when
   nothing has arrived after 3 s, only on a read longer than that, and never once text has come. */
const { PassThrough } = require('node:stream');
const win = require('./tools/windows/kosmos-cli.js');

test('kosmos#10649 Windows: a long read with nothing on it calls onWaiting once, at about 3 s', async () => {
  const s = new PassThrough(); const at = []; const t0 = Date.now();
  const p = win.readStandardInput(s, 5000, 0, () => at.push(Date.now() - t0));
  const r = await p;
  assert.equal(at.length, 1);
  assert.ok(at[0] >= 2800 && at[0] < 4500, 'called at ' + at[0] + ' ms');
  assert.equal(r.ended, false);
});

test('kosmos#10649 Windows CONTROL: text that came at once, or a short read, never says it is waiting', async () => {
  const a = new PassThrough(); let calls = 0;
  const pa = win.readStandardInput(a, 5000, 0, () => { calls++; });
  a.end('whole\n');
  assert.equal((await pa).text, 'whole\n');
  const b = new PassThrough(); const pb = win.readStandardInput(b, 3000, 0, () => { calls++; });
  await pb;
  const c = new PassThrough(); const pc = win.readStandardInput(c, 6000, 0, () => { calls++; });
  c.write('started'); setTimeout(() => c.end(), 4000);
  assert.equal((await pc).text, 'started');
  assert.equal(calls, 0);
});

test('kosmos#10649 Windows: readPipedMessage passes the waiting line, and main hands it through', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  assert.match(src, /ctx\.readStdin\(CARDS_STDIN_QUIET_LIMIT_MS, POST_BODY_MAX_BYTES,\s*verb === 'written'/);
  assert.match(src, /verb === 'written' \? undefined : \(\) => ctx\.err\('Waiting for the message text on stdin/, 'review 3: notice (jobs) has no line on Windows either');
  assert.match(src, /readStdin: o\.readStdin \|\| \(\(quietMs, maxBytes, onWaiting\) => readStandardInput\(undefined, quietMs, maxBytes, onWaiting\)\)/);
});

test('kosmos#10649 review 1: a bundled node that cannot run falls back to the old read, and the message is not lost', { skip: SKIP }, async () => {
  const h = makeHome();
  const node = path.join(h.home, 'runtime', 'bin', 'node');
  fs.rmSync(node);
  fs.writeFileSync(node, '#!/bin/sh\nexit 126\n', { mode: 0o755 });
  const r = await run(CLI, ['post', '--stdin', 'someproject'], h, 'a whole message\n');
  assert.doesNotMatch(r.both, /could not be read/, r.both);
  assert.match(r.both, /Kosmos is not running/, 'it reached the send: ' + r.both);
});

test('kosmos#10649 review 1: notice (fed by jobs) has no waiting line and no limit, so a slow job is never cut', { skip: SKIP }, async () => {
  const r = await run(cliWithEmptyLimit(2), ['notice', '--from', 'diskjob', '--stdin', 'someproject'], makeHome(), { late: 'disk alarm\n', after: 4000 });
  assert.doesNotMatch(r.err, HINT, r.both);
  assert.doesNotMatch(r.both, /Nothing was written: nothing arrived on stdin/, r.both);
  assert.ok(r.ms >= 3500, 'it waited for the job (' + r.ms + ' ms)');
  assert.doesNotMatch(r.both, /could not be read/, r.both);
});

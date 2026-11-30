'use strict';
/*
 * kosmos#2037 slice 2: the `kosmos feedback` CLI write path. An agent authors its
 * daily product-feedback report into the LOCAL store (engine/feedback.js),
 * engine-direct (no board API), so it works with NO board running.
 *
 * The harness fakes the installed layout the CLI expects: KOSMOS_HOME with
 * runtime/bin/node -> this node, and app/engine -> the real engine dir (so
 * feedback.js and its requires resolve), plus a sandboxed AGENT_WORKFORCE_DATA
 * for the store. KOSMOS_PORT=9 (dead) proves the verb needs no board: a network
 * verb would print "not running"; feedback must not.
 */
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-feedback-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  // The REAL engine, so feedback.js + its requires (store, ping) resolve.
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'app', 'engine'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-feedback-data-'));
  return { home, data };
}

function run(args, { home, data }, input) {
  return new Promise((resolve, reject) => {
    // #5294 review 1: write now SENDS, so every write here goes to a DEAD loopback, never installkosmos.com, even
    // when this file is run without `node --test` (which is what sets the engine's test-run guard).
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: data, KOSMOS_PORT: '9', AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback' };
    const child = execFile('bash', [CLI, ...args], { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '): killed by the harness timeout, over the output buffer, or never started. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}`, err: `${stderr}`, both: `${stdout}${stderr}` });
    });
    if (input != null) { child.stdin.write(input); child.stdin.end(); }
  });
}

test('feedback write (arg) then show round-trips the body, with NO board running', async () => {
  const h = makeHome();
  const w = await run(['feedback', 'write', 'The + button did nothing. Suggestion: label it.'], h);
  assert.equal(w.code, 0, `write failed: ${w.both}`);
  assert.doesNotMatch(w.both, /not running/, 'the write path must not touch the board');
  const s = await run(['feedback', 'show'], h);
  assert.equal(s.code, 0);
  assert.match(s.out, /The \+ button did nothing\./);
});

test('feedback write reads the body from STDIN when no args are given', async () => {
  const h = makeHome();
  const md = '## Did not work\n- X\n\n## Suggestions\n- Y';
  const w = await run(['feedback', 'write'], h, md);
  assert.equal(w.code, 0, `write failed: ${w.both}`);
  const s = await run(['feedback', 'show'], h);
  assert.match(s.out, /## Suggestions/);
  assert.match(s.out, /- Y/);
});

test('feedback write with an empty/whitespace body is refused (exit 2), nothing saved', async () => {
  const h = makeHome();
  const w = await run(['feedback', 'write'], h, '   \n  ');
  assert.equal(w.code, 2);
  assert.match(w.both, /needs a body/);
  const l = await run(['feedback', 'list'], h);
  assert.doesNotMatch(l.out, /^\d{4}-\d{2}-\d{2}$/m, 'a refused write still created a report');
});

test('feedback list shows the days that have a report', async () => {
  const h = makeHome();
  await run(['feedback', 'write', 'todays note'], h);
  const l = await run(['feedback', 'list'], h);
  assert.equal(l.code, 0);
  assert.match(l.out, /^\d{4}-\d{2}-\d{2}$/m);
});

test('kosmos#8340, kosmos#8462: feedback list prints the dates, then a blank line and whose reports they are, all on stdout', async () => {
  const h = makeHome();
  const empty = await run(['feedback', 'list'], h);
  assert.equal(empty.code, 0);
  assert.equal(empty.out.trim(), 'No product-feedback reports on this computer yet.', 'no reports: the answer is a sentence on stdout');
  assert.equal(empty.err, '', 'kosmos#8462: nothing on stderr, which PowerShell shows as a red error record');
  await run(['feedback', 'write', 'todays note'], h);
  const l = await run(['feedback', 'list'], h);
  assert.equal(l.code, 0, l.both);
  assert.equal(l.err, '', 'kosmos#8462: the note went to stderr');
  const [dates, note] = l.out.trim().split('\n\n');
  for (const line of dates.split('\n')) assert.match(line, /^\d{4}-\d{2}-\d{2}$/, 'the dates before the blank line are not only dates');
  assert.match(note || '', /^These are the days with a report on this computer, from every agent here\. 1 of them holds yours: \d{4}-\d{2}-\d{2}\.$/);
});

test('kosmos#8353: feedback show with an impossible date is refused (exit 2), not answered with "no report yet"', async () => {
  const h = makeHome();
  const s = await run(['feedback', 'show', '2026-13-45'], h);
  assert.equal(s.code, 2, s.both);
  assert.equal(s.out, '');
  assert.match(s.err, /that date must be a real day, as YYYY-MM-DD/);
  assert.doesNotMatch(s.both, /No product-feedback report/, 'an impossible date was read as a day with no report');
  const ok = await run(['feedback', 'show', '2024-02-29'], h);   // CONTROL: a real (leap) day with no report is still exit 0
  assert.equal(ok.code, 0, ok.both);
  assert.match(ok.out, /No product-feedback report for 2024-02-29 yet/);
});

test('feedback show with a malformed date is refused (exit 2)', async () => {
  const h = makeHome();
  const s = await run(['feedback', 'show', '../../etc/passwd'], h);
  assert.equal(s.code, 2);
  assert.match(s.both, /YYYY-MM-DD/);
});

test('kosmos#8260, kosmos#8462: feedback show for a day with no report is an answer: exit 0, the sentence on stdout, nothing on stderr', async () => {
  const h = makeHome();
  const s = await run(['feedback', 'show', '2020-01-01'], h);
  assert.equal(s.code, 0, s.both);
  // kosmos#8462: on stdout, as an answer. PowerShell turns a native command's stderr into a red error record, so an
  // ordinary "none yet" read as a failure there.
  assert.equal(s.out.trim(), 'No product-feedback report for 2020-01-01 yet.', s.both);
  assert.equal(s.err, '', 'the answer went to stderr, which PowerShell shows as an error');
});

test('kosmos#8260: a report that exists but cannot be read is a failure, never "no report yet"', async () => {
  const h = makeHome();
  fs.mkdirSync(path.join(h.data, 'Kosmos', 'feedback', '2020-01-02.md'), { recursive: true });
  const s = await run(['feedback', 'show', '2020-01-02'], h);
  assert.notEqual(s.code, 0, s.both);
  assert.doesNotMatch(s.both, /No product-feedback report/);
});

test('bare feedback prints usage (exit 2)', async () => {
  const h = makeHome();
  const u = await run(['feedback'], h);
  assert.equal(u.code, 2);
  assert.match(u.both, /kosmos feedback write/);
});

test('help advertises feedback, and `feedback --help` shows its own usage (banners stay in sync)', async () => {
  const h = makeHome();
  // Top-level --help must list the verb (the discovery path). Both hardcoded
  // verb banners AND the per-verb --help passthrough must carry feedback: a
  // dropped copy is exactly the drift this asserts against.
  const top = await run(['--help'], h);
  assert.equal(top.code, 0);
  assert.match(top.both, /\bfeedback\b/, 'top-level --help must advertise the feedback verb');
  // `feedback --help` must route to the feedback usage, not the generic banner.
  const fh = await run(['feedback', '--help'], h);
  assert.match(fh.both, /kosmos feedback write/, '`feedback --help` must show the feedback usage');
  assert.doesNotMatch(fh.both, /start \| stop \| restart/, '`feedback --help` must not fall through to the generic banner');
});

test('an adversarial body round-trips verbatim and executes NOTHING (the injection-safety property)', async () => {
  const h = makeHome();
  // If any part of the body were evaluated by a shell OR reached node as code,
  // this $(touch ...) would create the sentinel. It must not exist afterwards.
  const sentinel = path.join(h.data, 'PWNED-must-not-exist');
  // Ends in a non-whitespace token so the engine's trailing-\s normalization
  // (write() does .replace(/\s*$/, '') + '\n') is a no-op and the expected body
  // is exactly `evil + "\n"`: an exact, non-vacuous round-trip assertion.
  const evil = [
    'double " and single \' quotes',
    'backtick `echo NOPE` then cmd-sub $(touch ' + sentinel + ')',
    'brace ${HOME} and bare $NOTAVAR and a backslash \\ here',
    'a chain ; rm -rf nope && echo chained | cat  END',
  ].join('\n');
  const w = await run(['feedback', 'write', evil], h);
  assert.equal(w.code, 0, `write failed: ${w.both}`);
  assert.doesNotMatch(w.both, /not running/, 'the write path must not touch the board');
  const s = await run(['feedback', 'show'], h);
  assert.equal(s.code, 0);
  assert.equal(s.out.replace(/^(Your|Every) product-feedback report[^\n]*:\n\n(## From [^\n]*\n\n)?/, ''), evil + '\n', 'the body must round-trip byte-for-byte (only the engine trailing newline added)');
  assert.equal(fs.existsSync(sentinel), false, 'no command substitution in the body may execute');
});

test('feedback show/write on a broken install (no runtime) refuses in sentence voice (exit 2)', async () => {
  const h = makeHome();
  fs.unlinkSync(path.join(h.home, 'runtime', 'bin', 'node')); // break the runtime
  const s = await run(['feedback', 'show'], h);
  assert.equal(s.code, 2);
  assert.match(s.both, /cannot find its own runtime/);
  assert.doesNotMatch(s.both, /No such file or directory/, 'must not leak the raw shell error');
});

/* kosmos#5294: `feedback write` SENDS now, and says what happened. Before, it printed "It stays on this computer."
   (stale once sending shipped), and a user's agent took that to mean the team never got the report. A local stub
   collector stands in for installkosmos.com: under test, sendNow may reach loopback only, so these never phone home. */
const http = require('node:http');
const fbsend = require('./engine/feedbacksend');

function stubCollector() {
  return new Promise((resolve) => {
    const posts = [];
    const srv = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', () => { posts.push({ method: req.method, url: req.url, body: b }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"id":"t"}'); });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ posts, url: 'http://127.0.0.1:' + srv.address().port + '/api/feedback', close: () => new Promise((r) => srv.close(r)) }));
  });
}
function runWith(args, h, extra) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: h.home, AGENT_WORKFORCE_DATA: h.data, KOSMOS_PORT: '9',
      AGENT_WORKFORCE_WORKERS: path.join(h.data, 'workers'), AGENT_WORKFORCE_FEEDBACK_URL: 'http://127.0.0.1:9/api/feedback', ...extra };
    execFile('bash', [CLI, ...args], { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code: ' + (err.signal || err.code))); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}`.trim(), err: `${stderr}`, both: `${stdout}${stderr}` });
    });
  });
}

test('#5294 feedback write SENDS the report now (one POST to the collector) and says so', async () => {
  const h = makeHome(); const c = await stubCollector();
  try {
    const w = await runWith(['feedback', 'write', 'The task verbs were missing.'], h, { AGENT_WORKFORCE_FEEDBACK_URL: c.url });
    assert.equal(w.code, 0, w.both);
    assert.equal(w.out, fbsend.writeMessage('sent'));
    assert.equal(c.posts.length, 1, 'the collector did not receive exactly one POST');
    assert.equal(c.posts[0].method, 'POST');
    assert.match(JSON.parse(c.posts[0].body).body, /task verbs were missing/);
    assert.doesNotMatch(w.out, /It stays on this computer\./, 'the stale local-only sentence is back');
  } finally { await c.close(); }
});

test('#5294 with sending switched off, feedback write saves, sends nothing, and says why', async () => {
  const h = makeHome(); const c = await stubCollector();
  try {
    const off = await runWith(['feedback', 'write', 'first'], h, { AGENT_WORKFORCE_FEEDBACK_URL: c.url });
    assert.equal(c.posts.length, 1, 'setup: the first write should have sent');
    // Switch sending off the way Settings does: the setting file under this data root.
    const appDir = fs.readdirSync(h.data).find((d) => fs.existsSync(path.join(h.data, d, 'feedbacksend.json')));
    assert.ok(appDir, 'setup: no setting file was written: ' + off.both);
    fs.writeFileSync(path.join(h.data, appDir, 'feedbacksend.json'), JSON.stringify({ on: false }) + '\n');
    const w = await runWith(['feedback', 'write', 'second, with sending off'], h, { AGENT_WORKFORCE_FEEDBACK_URL: c.url });
    assert.equal(w.code, 0, w.both);
    assert.equal(w.out, fbsend.writeMessage('off'));
    assert.equal(c.posts.length, 1, 'a report went out with sending switched off');
  } finally { await c.close(); }
});

test('#5294 under test, a non-loopback collector is never reached: "blocked" (CONTROL for the stub arms)', async (t) => {
  // Review 3: a NON-loopback address that cannot land anywhere (.invalid never resolves), not the real collector, so a
  // regressed guard reds this arm without posting to production.
  void t;
  const h = makeHome();
  const w = await runWith(['feedback', 'write', 'body'], h, { AGENT_WORKFORCE_FEEDBACK_URL: 'https://collector.invalid/api/feedback' });
  assert.equal(w.code, 0, w.both);
  assert.equal(w.out, fbsend.writeMessage('blocked'));
});

test('#5294 review 3: a node that cannot run prints "could not save", never "Saved" (no proof of the save)', async () => {
  const h = makeHome();
  const nodeBin = path.join(h.home, 'runtime', 'bin', 'node');
  fs.unlinkSync(nodeBin);
  fs.writeFileSync(nodeBin, '#!/bin/sh\nexit 137\n', { mode: 0o755 });   // passes the runtime guard, dies like a killed binary
  const w = await runWith(['feedback', 'write', 'body'], h);
  assert.equal(w.code, 1, w.both);
  assert.match(w.both, /We could not save that report\./);
  assert.doesNotMatch(w.both, /Saved/, 'a run that never saved said Saved');
});

/* kosmos#8698: plant a day by ANOTHER named agent in the same store, through the real engine in its own process. */
function plantOther(h, date) {
  const r = require('node:child_process').spawnSync(process.execPath, ['-e', 'require(process.argv[1]).write("someone else saw a bug", { from: "other-agent-8698", date: process.argv[2] })', path.join(__dirname, 'engine', 'feedback'), date], { env: { ...process.env, AGENT_WORKFORCE_DATA: h.data }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

test('kosmos#8698: feedback list --mine prints only the asking agent\'s own days; the plain list names the flag', async () => {
  const h = makeHome();
  plantOther(h, '2001-01-02');
  const none = await run(['feedback', 'list', '--mine'], h);
  assert.equal(none.code, 0, none.both);
  assert.equal(none.err, '', 'kosmos#8462: nothing on stderr');
  assert.match(none.out.trim(), /^None of the days on this computer holds a report of yours yet/, 'another agent\'s day is not yours');
  await run(['feedback', 'write', 'todays note'], h);
  const all = await run(['feedback', 'list'], h);
  assert.match(all.out, /^2001-01-02$/m, 'CONTROL: the plain list shows the other agent\'s day');
  assert.match(all.out, /To list only yours: kosmos feedback list --mine$/m);
  const mine = await run(['feedback', 'list', '--mine'], h);
  assert.equal(mine.code, 0, mine.both);
  const lines = mine.out.trim().split('\n');
  assert.equal(lines.length, 1, 'only my day: ' + JSON.stringify(mine.out));
  assert.match(lines[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(lines[0], '2001-01-02');
  const bad = await run(['feedback', 'list', '--all'], h);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Usage: kosmos feedback list \[--mine\]/, 'the usage line goes to stderr, as the Windows CLI sends it');
  assert.equal(bad.out, '');
  /* An unreadable report: a directory named like a day makes read() throw. --mine says so in a sentence, exit 1. */
  fs.mkdirSync(path.join(h.data, fs.readdirSync(h.data)[0], 'feedback', '2001-01-03.md'));
  const broken = await run(['feedback', 'list', '--mine'], h);
  assert.equal(broken.code, 1, broken.both);
  assert.equal(broken.err.trim(), 'Kosmos could not read the product-feedback reports on this computer, so it cannot tell which days are yours.');
  assert.doesNotMatch(broken.both, /at .*\.js:\d+/, 'no stack trace');
});

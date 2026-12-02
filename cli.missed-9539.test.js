'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9539: `kosmos report working --auto` carries a lost report's time as "missed", from --missed or from
 * KOSMOS_REPORT_MISSED (how the Mac report hook passes it, so an older CLI ignores it); --missed anywhere else, or not a
 * time, is refused before any request, and a malformed variable is dropped. Both CLIs, each against what reached the
 * board. Harness as cli.waitagain-9219.test.js.
 *
 *   node --test cli.missed-9539.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const win = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');

/* #4796: a fresh data root, so the live board's token never travels to this test's stub board. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-missed-9539-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const HEALTH = '<title>Kosmos</title>Agent Workforce';

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}
function withBoard(fn) {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (!req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HEALTH); return; }
      hits.push({ method: req.method, url: req.url, body });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ recorded: true, note: 'brought back' }));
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
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42' });
const reportBodies = (hits) => hits.filter((h) => h.method === 'POST' && h.url.startsWith('/api/report')).map((h) => JSON.parse(h.body));


const T = '2026-11-30T18:05:07Z';
const REFUSED = [
  [['report', 'working', '--missed', T, 'hi'], /--missed is the report hook's/],
  [['report', 'idle', '--auto', '--missed', T], /--missed is the report hook's/],
  [['report', 'working', '--auto', '--missed', 'yesterday at 6'], /--missed takes a time/],
];

test('#9539 Mac: --missed and KOSMOS_REPORT_MISSED send missed on an automatic working report; anything else refused or dropped', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(async (port, hits) => {
    const one = async (args, extra) => {
      hits.length = 0;
      const r = await runCli(args, { ...envFor(port), ...(extra || {}) });
      assert.equal(r.code, 0, args.join(' ') + ': ' + r.out);
      const bodies = reportBodies(hits);
      assert.equal(bodies.length, 1, JSON.stringify(hits));
      return bodies[0];
    };
    const flag = await one(['report', 'working', '--auto', '--missed', T, 'answering a prompt']);
    assert.equal(flag.missed, T); assert.equal(flag.text, 'answering a prompt', 'the time is not words of the report');
    const viaEnv = await one(['report', 'working', '--auto', 'answering a prompt'], { KOSMOS_REPORT_MISSED: T });
    assert.equal(viaEnv.missed, T); assert.equal(viaEnv.text, 'answering a prompt');
    assert.equal('missed' in await one(['report', 'working', '--auto', 'answering a prompt']), false, 'CONTROL: none, no field');
    assert.equal('missed' in await one(['report', 'idle', '--auto'], { KOSMOS_REPORT_MISSED: T }), false, 'the variable only on working');
    assert.equal('missed' in await one(['report', 'working', 'mine'], { KOSMOS_REPORT_MISSED: T }), false, 'the variable only with --auto');
    assert.equal('missed' in await one(['report', 'working', '--auto', 'x'], { KOSMOS_REPORT_MISSED: 'a"b' }), false, 'a malformed variable is dropped');
    for (const [args, why] of REFUSED) {
      hits.length = 0;
      const r = await runCli(args, envFor(port));
      assert.equal(r.code, 2, args.join(' ') + ': ' + r.out);
      assert.match(r.out, why, args.join(' '));
      assert.equal(hits.length, 0, args.join(' ') + ' reached the board');
    }
  }));

const AGENT = 'ab'.repeat(16);
async function runWin(argv, extraEnv) {
  const calls = []; const out = []; const err = [];
  const code = await win.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT, ...(extraEnv || {}) },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARD9539', agentToken: realHook.agentToken },
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url, init) => {
      calls.push({ route: url.replace('http://127.0.0.1:1', ''), method: init.method, body: init.body });
      return { status: 200, text: async () => JSON.stringify({ recorded: true }) };
    },
  });
  const posts = calls.filter((c) => c.method === 'POST' && c.route.startsWith('/api/report')).map((c) => JSON.parse(c.body));
  return { code, posts, out: out.join('\n'), err: err.join('\n') };
}

test('#9539 Windows: the same, through the CLI\'s own main()', async () => {
  const flag = await runWin(['report', 'working', '--auto', '--missed', T, 'answering a prompt']);
  assert.equal(flag.code, 0, flag.err); assert.equal(flag.posts[0].missed, T); assert.equal(flag.posts[0].text, 'answering a prompt');
  const viaEnv = await runWin(['report', 'working', '--auto', 'answering a prompt'], { KOSMOS_REPORT_MISSED: T });
  assert.equal(viaEnv.posts[0].missed, T);
  assert.equal('missed' in (await runWin(['report', 'working', '--auto', 'x'])).posts[0], false, 'CONTROL: none, no field');
  assert.equal('missed' in (await runWin(['report', 'idle', '--auto'], { KOSMOS_REPORT_MISSED: T })).posts[0], false);
  assert.equal('missed' in (await runWin(['report', 'working', '--auto', 'x'], { KOSMOS_REPORT_MISSED: 'a"b' })).posts[0], false);
  for (const [argv, why] of REFUSED) {
    const r = await runWin(argv);
    assert.equal(r.code, 2, argv.join(' ') + ': ' + r.err);
    assert.match(r.err, why, argv.join(' '));
    assert.equal(r.posts.length, 0, argv.join(' ') + ' reached the board');
  }
});

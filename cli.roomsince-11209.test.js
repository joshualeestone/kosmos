'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11209 (daily feedback 12-15): on the Mac CLI, `--since <date>` reaches the board as &since=<date> (the board reads
 * the day), a date is refused for --post and a malformed one before any request, and an unknown option on kosmos room is
 * named as one instead of "reads one project at a time", which blamed the project.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-since-11209-'));
const KHOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-since-11209-home-')));
fs.mkdirSync(path.join(KHOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(KHOME, 'runtime', 'bin', 'node'));
process.on('exit', () => {
  for (const d of [DATA, KHOME]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const HEALTH = '<title>Kosmos</title>Agent Workforce';

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

/* "newboard" answers a read by id as a board that knows it; every other room as an older board (the tail). */
function withBoard(fn) {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (!req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HEALTH); return; }
      hits.push({ method: req.method, url: req.url, body });
      if (/^\/api\/project\/[^/]+\/room\?/.test(req.url) && req.method === 'GET') {
        const byId = /[?&](post|since)=/.test(req.url);
        const knows = req.url.startsWith('/api/project/newboard/') && byId;
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(knows ? 'Read by id: post m42:\n01:18  [m42] posterseat: hello\n' : 'the room\n');
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'not in this stub' }));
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

const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_HOME: KHOME, KOSMOS_PORT: String(port), TMUX_PANE: '%42' });
const roomReads = (hits) => hits.filter((h) => h.method === 'GET' && /\/room\?/.test(h.url)).map((h) => h.url);

test('kosmos#11209: --since <date> (and --since=<date>) reaches the board as &since=<date>', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(async (port, hits) => {
    for (const [args, url] of [
      [['room', 'newboard', '--since', '2026-12-10'], '/api/project/newboard/room?as=text&since=2026-12-10'],
      [['room', '--since=2026-12-10', 'newboard', '-n', '5'], '/api/project/newboard/room?as=text&n=5&since=2026-12-10'],
    ]) {
      hits.length = 0;
      const out = await runCli(args, envFor(port));
      assert.equal(out.code, 0, args.join(' ') + ': ' + out.stderr);
      assert.deepEqual(roomReads(hits), [url], args.join(' '));
      assert.equal(out.stderr, '', args.join(' ') + ': a board that knows it was warned about: ' + out.stderr);
    }
  }));

test('kosmos#11209: a date for --post, or a malformed date for --since, is refused before any request', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(async (port, hits) => {
    for (const [args, says] of [
      [['room', 'newboard', '--post', '2026-12-10'], /--post takes a post id, like m42/],
      [['room', 'newboard', '--since', '12/10/2026'], /--since takes a post id, like m42 \(the id in brackets before each post in kosmos room\), or a date, like 2026-12-10\./],
      [['room', 'newboard', '--since', '2026-12-1'], /or a date, like 2026-12-10/],
    ]) {
      hits.length = 0;
      const out = await runCli(args, envFor(port));
      assert.equal(out.code, 2, args.join(' ') + ' was not refused: ' + out.stdout + out.stderr);
      assert.match(out.stdout + out.stderr, says, args.join(' '));
      assert.deepEqual(roomReads(hits), [], args.join(' ') + ' reached the board');
    }
  }));

test('kosmos#11209: an unknown option is named, on either side of the project; two plain words still say one project (control)', { skip: SKIP_POSIX_SHELL }, () =>
  withBoard(async (port, hits) => {
    for (const [args, word] of [
      [['room', 'newboard', '--sincee', 'x'], '--sincee'],
      [['room', '--from', 'newboard'], '--from'],
    ]) {
      hits.length = 0;
      const out = await runCli(args, envFor(port));
      assert.equal(out.code, 2, args.join(' ') + ': ' + out.stdout + out.stderr);
      assert.ok((out.stdout + out.stderr).includes(word + ' is not an option of kosmos room, so nothing was done.'), args.join(' ') + ': ' + out.stdout + out.stderr);
      assert.doesNotMatch(out.stdout + out.stderr, /reads one project at a time/, args.join(' '));
      assert.match(out.stdout + out.stderr, /Usage: kosmos room <project-id>/, args.join(' ') + ': the usage was not given');
      assert.deepEqual(roomReads(hits), [], args.join(' ') + ' reached the board');
    }
    const two = await runCli(['room', 'newboard', 'other'], envFor(port));
    assert.equal(two.code, 2);
    assert.match(two.stdout + two.stderr, /reads one project at a time/, 'CONTROL: two plain words are no longer two projects');
    // A project id that starts with one "-" is still a project (cli.gaps-4891 review 2), not an option.
    hits.length = 0;
    const dash = await runCli(['room', '-drafts'], envFor(port));
    assert.equal(dash.code, 0, dash.stderr);
    assert.deepEqual(roomReads(hits), ['/api/project/-drafts/room?as=text']);
  }));

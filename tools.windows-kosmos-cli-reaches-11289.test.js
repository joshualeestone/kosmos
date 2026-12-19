'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11289: the "reaches the network" controls of cli.unknown-flag-4889.test.js, for the CLI a Windows computer
 * runs. That file's REACHES, review 4 and review 6 controls run install/kosmos, which Windows never runs, and they skip
 * there (PR #11293). Here the same arguments go to tools/windows/kosmos-cli.js as a real node process, with no shell,
 * so they run on every platform, Windows included.
 *
 * Each arm points KOSMOS_PORT at a local server that records every request. A CONTROL arm must not be refused and must
 * send at least one request there. The REFUSED arm at the end must send none, so the recorder can tell the two apart.
 * The server does not prove it is the board, so the CLI stops at the board check: these arms prove the argument got
 * past the option check and onto the network. What a send carries is tools.windows-kosmos-cli-unknown-flag-4889.test.js's
 * job (a scripted fetch).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { withoutAgentIdentity } = require('./test-support/agent-env');

const CLI = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-11289-data-'));
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

const seen = [];
const server = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => { seen.push(req.method + ' ' + req.url); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
});
let port = 0;
test.before(() => new Promise((resolve) => server.listen(0, '127.0.0.1', () => { port = server.address().port; resolve(); })));
test.after(() => new Promise((resolve) => server.close(() => resolve())));

/* Tests in one file run one at a time, so `seen` belongs to the arm that cleared it. */
function run(args) {
  seen.length = 0;
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [CLI, ...args], { env: { ...withoutAgentIdentity(process.env), AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), KOSMOS_AGENT_TOKEN: 'ab'.repeat(32) }, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '): killed by the harness timeout, or never started. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, out: `${stdout}${stderr}`, requests: seen.slice() });
    });
    child.stdin.end();   // nothing on stdin, and it ends: a verb that looks for text there is not left waiting
  });
}

/* cli.unknown-flag-4889.test.js's REACHES list, then the forms its review 4 and review 6 CONTROLs add. */
const REACHES = [
  ['report', 'working', '--', '--clear', 'is', 'literal'],
  ['report', 'working', '--on', 'the thing', 'and', 'text'],
  ['report', 'working', '--auto', 'text'],
  ['reply', 'a sentence that mentions --bogus inside one argument'],
  ['reply', '-5', 'degrees', 'outside'],
  ['reply', '--', '--starts', 'with', 'dashes'],
  ['msg', 'zzq-cannot-exist', '--', '--hi'],
  ['post', '--new', 'zzq-project', 'hi'],
  ['post', 'zzq-project', '--', '--hi'],
  ['community', 'post', '--topic', 't', 'hi'],
  ['community', 'comment', 'p1', '--reply-to', 'c1', 'hi'],
  ['community', 'follow', 'Echo', 'Two'],
  ['task', 'add', 'zzq-project', 'a task', '--parent', '2', 'detail'],
  ['task', 'add', 'zzq-project', 'a task', '--', '--not-an-option'],
  ['task', 'message', 'zzq-project', '3', '--', '--hi'],
  ['task', 'built', 'zzq-project', '3', '--clear'],
  ['task', 'built', 'zzq-project', '3', '--', '--a', 'note'],
  ['report', 'blocked', '--on', 'the thing', '--owner', 'bob'],
  ['project', 'create', 'Name', path.join(DATA, 'zzq-4889'), 'a desc'],
  ['task', 'close', 'zzq-project', '3'],
  ['task', 'hold', 'zzq-project', '3'],
  ['react', 'zzq-project', 'm5', 'x'],
];

for (const args of REACHES) {
  const shown = args.map((a) => (a.startsWith(DATA) ? '<a temp folder>' : a)).join(' ');   // a stable name, with no runner path in it
  test(`#11289 Windows CLI CONTROL: \`kosmos ${shown}\` passes the option check and goes to the network`, async () => {
    const r = await run(args);
    assert.doesNotMatch(r.out, /is not an option of kosmos|is an option|so nothing was done/, `refused something it must not: ${r.out}`);
    assert.ok(r.requests.length >= 1, `sent nothing to the network: ${r.out}`);
    // A verb that sends a token asks for the board check (GET /api/board-proof) before anything else. task hold sends no
    // agent token and this data folder holds no board token, so it alone sends its POST straight away.
    const first = args[0] === 'task' && args[1] === 'hold' ? /^POST \/api\/project\/zzq-project\/task\/3\/hold$/ : /^GET \/api\/board-proof\?/;
    assert.match(r.requests[0], first, `the first request was not the one this verb starts with: ${r.requests.join(' | ')}`);
  });
}

test('#11289 Windows CLI: a refused option sends nothing to the same server', async () => {
  const r = await run(['report', 'working', '--bogusflag', 'x']);
  assert.equal(r.code, 2, `exit ${r.code}: ${r.out}`);
  assert.match(r.out, /--bogusflag is not an option of kosmos report/, r.out);
  assert.deepEqual(r.requests, [], 'a refused argument reached the network');
});

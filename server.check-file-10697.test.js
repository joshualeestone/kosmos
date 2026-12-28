'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10697: `kosmos task check ... met "<how>" --file <path>` keeps one file with a met check. These arms drive the real
 * POST /api/project/:id/task/:n/check. The file is taken as a room post's file is (#9242 review 3): from the agent's
 * Files folder or this project's own folder, only with an agent token, and kept as the project's attachment, so the
 * person opens it at /api/attachment/<id>. Every refusal arm asserts that no report was written and no copy was left.
 *
 * Sandbox as server.post-file-9242.test.js (whose harness this follows): every root is a temp folder set BEFORE
 * server.js is required.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10697-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const attachments = require('./engine/attachments');
const dmfiles = require('./engine/dmfiles');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_10697_0123456789abcdef';
const WHO = 'leo';
let LEO_TOKEN = '';
let base;
let FILES;
let ROOMDIR;
let SIDEDIR;
let N;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = TOK;
  const minted = sendertoken.mint(WHO);
  assert.ok(minted.ok, JSON.stringify(minted));
  LEO_TOKEN = minted.token;
  FILES = dmfiles.filesDir(WHO);
  assert.ok(FILES && FILES.startsWith(SANDBOX + path.sep), 'the Files folder must be inside the sandbox: ' + FILES);
  fs.mkdirSync(FILES, { recursive: true });
  projects.readAll();
  ROOMDIR = path.join(SANDBOX, 'room');
  SIDEDIR = path.join(SANDBOX, 'side');
  fs.mkdirSync(ROOMDIR, { recursive: true });
  fs.mkdirSync(SIDEDIR, { recursive: true });
  projects.writeAll([
    { id: 'room-10697', name: 'Room', folder: ROOMDIR, agents: [WHO, 'mara'], createdAt: new Date().toISOString() },
    // leo is on this one too, but the task is not on it: its folder is not where this check's file may come from
    { id: 'side-10697', name: 'Side', folder: SIDEDIR, agents: [WHO], createdAt: new Date().toISOString() },
  ]);
  N = tasks.create('room-10697', { sentence: 'Ship it', doneWhen: ['the page loads', 'it works on a phone'] }).number;
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  return Promise.resolve().then(() => fn(board)).finally(() => { board.restore(); });
}
async function check(body, { token = true, headers = {} } = {}) {
  const res = await fetch(base + '/api/project/room-10697/task/' + N + '/check', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-kosmos-agent-token': LEO_TOKEN } : { 'x-kosmos-board-token': TOK }), ...headers },
    body: JSON.stringify({ from_pane: '%3', ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
const results = () => tasks.checkResultsOf(tasks.byNumber(projects.readAll().find((p) => p.id === 'room-10697'), N));
const storedCount = () => {
  let n = 0;
  for (const scope of ['agent', 'project']) {
    let owners = [];
    try { owners = fs.readdirSync(path.join(attachments.ROOT, scope)); } catch { continue; }
    for (const o of owners) { try { n += fs.readdirSync(path.join(attachments.ROOT, scope, o)).length; } catch { /* none */ } }
  }
  return n;
};
function write(p, bytes) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; }

async function refused(body, status, because, opts) {
  const before = JSON.stringify(results());
  const copies = storedCount();
  const r = await check(body, opts);
  assert.equal(r.code, status, r.text);
  assert.match(String(r.json.error), because, r.text);
  assert.equal(JSON.stringify(results()), before, 'DANGEROUS: a refused check wrote a report');
  assert.equal(storedCount(), copies, 'a refused check left a stored copy');
}

test('kosmos#10697: a met check keeps a file from the Files folder, and it downloads byte for byte', () => withLeo(async () => {
  const bytes = Buffer.from(Array.from({ length: 64 * 1024 }, (_, i) => (i * 31 + 7) & 0xff));
  const src = write(path.join(FILES, 'page-loads.png'), bytes);
  const r = await check({ check: 1, met: true, how: 'opened it in a browser', file: src });
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.changed, true);
  assert.equal(r.json.attached, 'page-loads.png', 'the answer names the kept file, for the command to say');
  const f = results()[0].file;
  assert.ok(f && /^[0-9a-f]{24}$/.test(f.id), 'the report carries no file: ' + JSON.stringify(results()[0]));
  assert.equal(f.name, 'page-loads.png');
  assert.equal(f.path, undefined, 'never a path');
  const rec = attachments.read(f.id);
  assert.equal(rec.scope, 'project', 'kept as the project\'s attachment, as a room post\'s file is');
  assert.equal(rec.owner, 'room-10697');
  const dl = await fetch(base + '/api/attachment/' + f.id, { headers: { 'x-kosmos-board-token': TOK } });
  assert.equal(dl.status, 200);
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(bytes), 'the download is not the file, byte for byte');
  // A check reported without a file reads as before: no file field.
  const plain = await check({ check: 2, met: true, how: 'opened it on a phone' });
  assert.equal(plain.code, 200, plain.text);
  assert.equal('file' in results()[1], false);
  assert.equal(plain.json.attached, undefined);
}));

test('kosmos#10697: a file from this project\'s own folder is kept too', () => withLeo(async () => {
  const src = write(path.join(ROOMDIR, 'review.md'), '# review\nall good\n');
  const r = await check({ check: 2, met: true, how: 'read the review', file: src });
  assert.equal(r.code, 200, r.text);
  assert.equal(results()[1].file.name, 'review.md');
}));

test('kosmos#10697: refusals write nothing and keep no copy', () => withLeo(async () => {
  const ok = write(path.join(FILES, 'fine.png'), 'png');
  await refused({ check: 1, met: false, how: 'it does not load', file: ok }, 400, /only a check reported met can carry a file/);
  await refused({ check: 1, met: true, how: 'looked', file: ok }, 403, /agent token/, { token: false });
  // Through the tunnel (a remote session), even with the agent's own token: everyone on the project can open the file.
  await refused({ check: 1, met: true, how: 'looked', file: ok }, 403, /running on this computer/, { headers: { 'x-forwarded-for': '203.0.113.9' } });
  await refused({ check: 1, met: true, how: 'looked', file: write(path.join(SIDEDIR, 'side.png'), 'png') }, 400, /so the check was not reported/);
  await refused({ check: 1, met: true, how: 'looked', file: write(path.join(SANDBOX, 'outside', 'x.png'), 'png') }, 400, /so the check was not reported\. To attach it, copy it into your Files folder first: mkdir -p '.*' && cp '.*'.*\(it replaces a file of the same name there\) and attach the copy, .*\/Files\/x\.png\.$/);
  await refused({ check: 1, met: true, how: 'looked', file: 7 }, 400, /file is the path of one file/);
  // The engine refuses after the copy is made (no such check): the copy is taken back.
  await refused({ check: 9, met: true, how: 'looked', file: ok }, 409, /no check 9/);
}));

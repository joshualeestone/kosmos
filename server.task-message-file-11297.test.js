'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11297: `kosmos task message <project> <n> --file <path>` puts files (a picture, mostly) in a task's
 * conversation. These arms drive the real POST /api/project/:id/task/:n/message. The files are taken as a room post's
 * are (#9242 review 3, kosmos#10699): from the agent's Files folder or this project's own folder, 1 to 10, only with an
 * agent token and only from this computer, all or nothing, and kept as the project's attachments, so the page and the
 * phone draw them from the row GET .../activity serves. Every refusal arm asserts that nothing was recorded and no copy
 * was left.
 *
 * Sandbox as server.check-file-10697.test.js (whose harness this follows): every root is a temp folder set BEFORE
 * server.js is required.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11297-')));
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
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_11297_0123456789abcdef';
const WHO = 'leo';
const PID = 'room-11297';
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
    { id: PID, name: 'Room', folder: ROOMDIR, agents: [WHO, 'mara'], createdAt: new Date().toISOString() },
    // leo is on this one too, but the task is not on it: its folder is not where this message's files may come from
    { id: 'side-11297', name: 'Side', folder: SIDEDIR, agents: [WHO], createdAt: new Date().toISOString() },
  ]);
  N = tasks.create(PID, { sentence: 'Fix the hinge' }).number;
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  return Promise.resolve().then(() => fn(board)).finally(() => { board.restore(); });
}
async function say(body, { token = true, headers = {} } = {}) {
  const res = await fetch(base + '/api/project/' + PID + '/task/' + N + '/message', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-kosmos-agent-token': LEO_TOKEN } : { 'x-kosmos-board-token': TOK }), ...headers },
    body: JSON.stringify({ from_pane: '%3', ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
const saidRows = () => taskchat.read(PID, N).filter((r) => r.kind === 'said');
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
  const before = saidRows().length;
  const copies = storedCount();
  const r = await say(body, opts);
  assert.equal(r.code, status, r.text);
  assert.match(String(r.json.error), because, r.text);
  assert.equal(saidRows().length, before, 'DANGEROUS: a refused message was recorded');
  assert.equal(storedCount(), copies, 'a refused message left a stored copy');
}

test('kosmos#11297: a picture from the Files folder goes in the task\'s conversation and downloads byte for byte', () => withLeo(async () => {
  const bytes = Buffer.from(Array.from({ length: 64 * 1024 }, (_, i) => (i * 31 + 7) & 0xff));
  const src = write(path.join(FILES, 'hinge.png'), bytes);
  const r = await say({ text: 'the cracked hinge', files: [src] });
  assert.equal(r.code, 200, r.text);
  assert.deepEqual(r.json.attached, ['hinge.png'], 'the answer names the attached file, for the command to say');
  const row = saidRows().at(-1);
  assert.equal(row.text, 'the cracked hinge');
  assert.ok(Array.isArray(row.attachments) && row.attachments.length === 1, 'the row carries no files: ' + JSON.stringify(row));
  const f = row.attachments[0];
  assert.ok(/^[0-9a-f]{24}$/.test(f.id));
  assert.equal(f.name, 'hinge.png');
  assert.equal(f.url, '/api/attachment/' + f.id);
  assert.equal(f.path, undefined, 'never a path');
  assert.deepEqual(row.attachment, f, 'the first file as `attachment` too, as a room post carries it');
  const rec = attachments.read(f.id);
  assert.equal(rec.scope, 'project', 'kept as the project\'s attachment, as a room post\'s file is');
  assert.equal(rec.owner, PID);
  const dl = await fetch(base + '/api/attachment/' + f.id, { headers: { 'x-kosmos-board-token': TOK } });
  assert.equal(dl.status, 200);
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(bytes), 'the download is not the file, byte for byte');
  // What the page and the phone read: the activity row, files and all.
  const act = await fetch(base + '/api/project/' + PID + '/task/' + N + '/activity', { headers: { 'x-kosmos-board-token': TOK } });
  const ev = (await act.json()).events.filter((e) => e.kind === 'said').at(-1);
  assert.equal(ev.attachments && ev.attachments[0].id, f.id, 'the activity read does not carry the file');
  assert.equal(ev.attachments[0].gone, undefined, 'a file still there is not marked gone');
  // A message without files reads as before: no file fields.
  const plain = await say({ text: 'and nothing else' });
  assert.equal(plain.code, 200, plain.text);
  assert.equal('attachments' in saidRows().at(-1), false);
  assert.equal(plain.json.attached, undefined);
}));

test('kosmos#11297: files with no words are a message, their names standing in for the words; and from the project folder', () => withLeo(async () => {
  const a = write(path.join(ROOMDIR, 'before.jpg'), 'jpg-a');
  const b = write(path.join(FILES, 'after.jpg'), 'jpg-b');
  const r = await say({ text: '', files: [a, b] });
  assert.equal(r.code, 200, r.text);
  const row = saidRows().at(-1);
  assert.equal(row.text, 'before.jpg, after.jpg');
  assert.deepEqual(row.attachments.map((x) => x.name), ['before.jpg', 'after.jpg']);
}));

test('kosmos#11297: names too long to stand in for the words give their count, never a refusal for words nobody typed', () => withLeo(async () => {
  /* Ten names can pass the message limit only where a name may be 255 UTF-16 units (Windows); this Mac caps a name at 255
     bytes. So the limit the route reads is lowered for this one message. */
  const was = tasks.MESSAGE_MAX;
  tasks.MESSAGE_MAX = 20;
  try {
    const a = write(path.join(FILES, 'a-rather-long-name.png'), 'png-a');
    const b = write(path.join(FILES, 'another-long-name.png'), 'png-b');
    const r = await say({ text: '', files: [a, b] });
    assert.equal(r.code, 200, r.text);
    assert.equal(saidRows().at(-1).text, '2 files');
    assert.deepEqual(saidRows().at(-1).attachments.map((x) => x.name), ['a-rather-long-name.png', 'another-long-name.png']);
  } finally { tasks.MESSAGE_MAX = was; }
  // CONTROL: at the real limit the same two names stand in themselves.
  const c = write(path.join(FILES, 'short.png'), 'png-c');
  const r2 = await say({ text: '', files: [c] });
  assert.equal(r2.code, 200, r2.text);
  assert.equal(saidRows().at(-1).text, 'short.png');
}));

test('kosmos#11297: an agent reading the task later is told where each file is, and never a path outside this project\'s store', () => withLeo(async () => {
  const src = write(path.join(FILES, 'later.png'), 'png-later');
  const r = await say({ text: 'for later', files: [src] });
  assert.equal(r.code, 200, r.text);
  const id = saidRows().at(-1).attachments[0].id;
  const rec = attachments.read(id);
  const read = async () => {
    const res = await fetch(base + '/api/project/' + PID + '/task/' + N + '/activity?words=1', { headers: { 'x-kosmos-agent-token': LEO_TOKEN } });
    assert.equal(res.status, 200);
    return (await res.json()).events.filter((e) => e.kind === 'said' && e.attachments && e.attachments[0].id === id).at(-1);
  };
  const ev = await read();
  assert.ok(ev.words.includes(' [attached file: ' + rec.file + ']'), 'the agent words do not say where the file is: ' + ev.words);
  // Through the tunnel the same read names the file and never this Mac's path.
  const far = await fetch(base + '/api/project/' + PID + '/task/' + N + '/activity?words=1', { headers: { 'x-kosmos-agent-token': LEO_TOKEN, 'x-forwarded-for': '203.0.113.9' } });
  assert.equal(far.status, 200, 'the remote read was refused, so this arm tests nothing');
  const farEv = (await far.json()).events.filter((e) => e.kind === 'said' && e.attachments && e.attachments[0].id === id).at(-1);
  assert.equal(farEv.words.includes('[attached file:'), false, 'DANGEROUS: a remote reader was given a local path: ' + farEv.words);
  assert.ok(farEv.words.includes('later.png'), 'the remote reader is not told the file\'s name: ' + farEv.words);
  // A row naming another project's file (only hand-edited data) gets no path: in this project's store it reads gone.
  const other = attachments.save('project', 'side-11297', { name: 'secret.png', type: 'image/png', bytes: Buffer.from('s'), by: WHO });
  taskchat.record(PID, N, { kind: 'said', text: 'forged', attachments: [{ id: other.id, name: 'secret.png' }] });
  const res2 = await fetch(base + '/api/project/' + PID + '/task/' + N + '/activity?words=1', { headers: { 'x-kosmos-agent-token': LEO_TOKEN } });
  const forged = (await res2.json()).events.filter((e) => e.kind === 'said' && e.text === 'forged').at(-1);
  assert.ok(forged, 'the forged row is not read back');
  assert.equal(forged.words.includes('[attached file:'), false, 'DANGEROUS: a path from another project\'s store: ' + forged.words);
  // A removed file gets no path either.
  fs.rmSync(rec.file, { force: true });
  assert.equal((await read()).words.includes('[attached file:'), false, 'a removed file is still given a path');
}));

test('kosmos#11297: a token that names no agent is refused even beside a pane that does, and nothing is copied', () => withLeo(async () => {
  const src = write(path.join(FILES, 'by-pane.png'), 'png');
  await refused({ text: 'look', files: [src], from_pane: '%3' }, 403, /./, { headers: { 'x-kosmos-agent-token': 'not-a-real-token-11297' } });
}));

test('kosmos#11297: over-long words or a wrong task number are refused before any file is copied', () => withLeo(async () => {
  const replyfile = require('./engine/replyfile');
  const real = replyfile.attach;
  let copies = 0;
  replyfile.attach = (...a) => { copies += 1; return real(...a); };
  try {
    const src = write(path.join(FILES, 'early.png'), 'png');
    await refused({ text: 'x'.repeat(tasks.MESSAGE_MAX + 1), files: [src] }, 400, /characters or fewer/);
    const res = await fetch(base + '/api/project/' + PID + '/task/9999/message', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
      body: JSON.stringify({ from_pane: '%3', text: 'look', files: [src] }),
    });
    assert.equal(res.status, 404, await res.text());
    assert.equal(copies, 0, 'a file was copied for a message that was always going to be refused');
    // CONTROL: the same file on a message that is recorded is copied once.
    const ok = await say({ text: 'look', files: [src] });
    assert.equal(ok.code, 200, ok.text);
    assert.equal(copies, 1);
  } finally { replyfile.attach = real; }
}));

test('kosmos#11297: the assignee is typed the file\'s path as chat\'s trailer, so its spaces are kept, never inside the line', () => withLeo(async () => {
  const chat = require('./engine/chat');
  const real = chat.deliverAsync;
  const typed = [];
  chat.deliverAsync = async (sessionName, line, roster, envelope, trailer) => { typed.push({ sessionName, line, trailer }); return { state: 'placed' }; };
  try {
    const n = tasks.create(PID, { sentence: 'Paint the door', who: 'mara' }).number;
    const src = write(path.join(FILES, 'two  spaces.png'), 'png');
    const res = await fetch(base + '/api/project/' + PID + '/task/' + n + '/message', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': LEO_TOKEN },
      body: JSON.stringify({ from_pane: '%3', text: 'this colour', files: [src] }),
    });
    assert.equal(res.status, 200, await res.text());
    const toMara = typed.find((x) => x.sessionName === 'mara');
    assert.ok(toMara, 'mara was not told: ' + JSON.stringify(typed));
    const rec = attachments.read(taskchat.read(PID, n).filter((r) => r.kind === 'said').at(-1).attachments[0].id);
    assert.ok(typeof toMara.trailer === 'string' && toMara.trailer.includes('[attached file: ' + rec.file + ' ('), 'the trailer does not carry the path: ' + JSON.stringify(toMara));
    assert.ok(rec.file.endsWith('two  spaces.png'), 'the stored name lost its spaces: ' + rec.file);
    assert.equal(toMara.line.includes('[attached file:'), false, 'the path is inside the line, where chat collapses its spaces');
  } finally { chat.deliverAsync = real; }
}));

test('kosmos#11297: a text file keeps its lines in the preview the full-page view shows', () => withLeo(async () => {
  const src = write(path.join(FILES, 'steps.txt'), 'one\ntwo\tthree\x07four');
  const r = await say({ text: 'the steps', files: [src] });
  assert.equal(r.code, 200, r.text);
  const f = saidRows().at(-1).attachments[0];
  assert.equal(f.kind, 'text');
  assert.ok(f.preview.includes('one\ntwo\tthree'), 'the line break or tab was lost: ' + JSON.stringify(f.preview));
  assert.equal(/[\x00-\x08\x0B-\x1F\x7F]/.test(f.preview), false, 'another control character was kept: ' + JSON.stringify(f.preview));
}));

test('kosmos#11297: a removed file is marked gone on the activity read, so the page says so', () => withLeo(async () => {
  const src = write(path.join(FILES, 'soon-gone.png'), 'png');
  const r = await say({ text: 'look', files: [src] });
  assert.equal(r.code, 200, r.text);
  const id = saidRows().at(-1).attachments[0].id;
  const rec = attachments.read(id);
  fs.rmSync(rec.file, { force: true });
  const act = await fetch(base + '/api/project/' + PID + '/task/' + N + '/activity', { headers: { 'x-kosmos-board-token': TOK } });
  const ev = (await act.json()).events.find((e) => e.kind === 'said' && e.attachments && e.attachments[0].id === id);
  assert.ok(ev && ev.attachments[0].gone, 'a file no longer in the store is not marked gone: ' + JSON.stringify(ev));
}));

test('kosmos#11297: the same send id with files again records once and keeps one copy', () => withLeo(async () => {
  const src = write(path.join(FILES, 'once.png'), 'png');
  const sid = 'a'.repeat(32);
  const first = await say({ text: 'once', files: [src], send_id: sid });
  assert.equal(first.code, 200, first.text);
  const rows = saidRows().length;
  const copies = storedCount();
  const again = await say({ text: 'once', files: [src], send_id: sid });
  assert.equal(again.code, 200, again.text);
  assert.equal(again.json.duplicate, true);
  assert.equal(saidRows().length, rows, 'recorded twice');
  assert.equal(storedCount(), copies, 'a repeat left a second copy');
}));

test('kosmos#11297: refusals record nothing and keep no copy', () => withLeo(async () => {
  const ok = write(path.join(FILES, 'fine.png'), 'png');
  await refused({ text: 'look', files: [ok] }, 403, /agent token/, { token: false });
  // Through the tunnel (a remote session), even with the agent's own token: everyone on the project can open the file.
  await refused({ text: 'look', files: [ok] }, 403, /running on this computer/, { headers: { 'x-forwarded-for': '203.0.113.9' } });
  await refused({ text: 'look', files: [write(path.join(SIDEDIR, 'side.png'), 'png')] }, 400, /so that message was not recorded/);
  await refused({ text: 'look', files: [write(path.join(SANDBOX, 'outside', 'x.png'), 'png')] }, 400, /so that message was not recorded\. To attach it, copy it into your Files folder first: mkdir -p '.*' && cp '.*'.*\(it replaces a file of the same name there\) and attach the copy, .*\/Files\/x\.png\.$/);
  // All or nothing: the second refused takes back the first's copy.
  await refused({ text: 'look', files: [ok, write(path.join(SANDBOX, 'outside', 'y.png'), 'png')] }, 400, /y\.png: /);
  await refused({ text: 'look', files: [ok, ok] }, 400, /the same file is named twice/);
  await refused({ text: 'look', files: Array.from({ length: 11 }, (_, i) => path.join(FILES, 'f' + i + '.png')) }, 400, /1 to 10 file paths/);
  await refused({ text: 'look', files: 'not a list' }, 400, /1 to 10 file paths/);
  // The engine refuses after the copies are made (a message over the limit): the copies are taken back.
  await refused({ text: 'x'.repeat(tasks.MESSAGE_MAX + 1), files: [ok] }, 400, /characters or fewer/);
}));

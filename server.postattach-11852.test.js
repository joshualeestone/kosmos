'use strict';
/**
 * kosmos#11852 (daily feedback 12-25): reading one room post (`kosmos room <id> --post mN`) lists its attachments under
 * it, each with its name, the size the post recorded and its id, and the sha256 of a plain file still in this room's
 * store, so two files that share a name can be told apart. A plain room read and a --since read are unchanged.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-postattach-11852-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const attachments = require('./engine/attachments');

let base;
let roster;
const ME = 'readerseat';
const POSTER = 'posterseat';
function newRoom(name) {
  const p = projects.create({ name });
  projects.writeAll(projects.readAll().map((q) => (q.id === p.id ? { ...q, createdAt: '2020-01-01T00:00:00.000Z' } : q)));
  for (const n of [ME, POSTER]) projects.addAgent(p.id, n, roster);
  return p.id;
}

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  roster = fleet.install([ME, POSTER].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
});
test.after(async () => {
  try { server.closeAllConnections(); } catch { /* down */ }
  await new Promise((resolve) => { try { server.close(() => resolve()); } catch { resolve(); } });
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

let seq = 0;
const append = (row) => { fs.mkdirSync(path.dirname(messages.LOG), { recursive: true }); fs.appendFileSync(messages.LOG, JSON.stringify(row) + '\n'); };
function post(project, extra) {
  const id = 'm' + (118520 + (++seq));
  append({ id, kind: 'post', from: POSTER, to: [ME], project, text: 'files ' + id, at: new Date(Date.now() - 1000).toISOString(), outcomes: {}, ...extra });
  return id;
}
const room = async (project, query) => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(project)}/room?as=text${query || ''}`, { headers: { 'x-kosmos-agent-token': sendertoken.mint(ME).token } });
  return { status: res.status, text: await res.text() };
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

test('kosmos#11852: one post with two files of the same name lists both, each with its own size, id and sha256', async () => {
  const pid = newRoom('PostAttach11852a');
  const one = Buffer.from('first copy\n');
  const two = Buffer.from('second, longer copy\n');
  const a = attachments.save('project', pid, { name: 'report.txt', type: 'text/plain', bytes: one, by: 'agent' });
  const b = attachments.save('project', pid, { name: 'report.txt', type: 'text/plain', bytes: two, by: 'agent' });
  assert.notEqual(a.id, b.id, 'fixture: two stored files');
  const id = post(pid, attachments.rowFields([a, b]));
  const r = await room(pid, '&post=' + id);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('[kosmos] [' + id + '] has 2 attachments:'), r.text);
  const lines = r.text.split('\n').filter((l) => l.includes('"report.txt"'));
  assert.equal(lines.length, 2, 'both same-named files are listed:\n' + r.text);
  assert.ok(lines[0].includes('1. "report.txt", ' + one.length + ' bytes, id ' + a.id + ', sha256 ' + sha(one)), lines[0]);
  assert.ok(lines[1].includes('2. "report.txt", ' + two.length + ' bytes, id ' + b.id + ', sha256 ' + sha(two)), lines[1]);
  // CONTROL: a plain room read keeps one line per post and lists no files.
  const plain = await room(pid, '');
  assert.ok(plain.text.includes('[' + id + ']'), 'CONTROL: the post is in the plain read:\n' + plain.text);
  assert.ok(!plain.text.includes('attachments:') && !plain.text.includes(a.id), 'CONTROL: a plain read lists files:\n' + plain.text);
  // CONTROL: a --since read from an earlier post reaches this one and lists no files either.
  const before = post(pid, { at: new Date(Date.now() - 60000).toISOString() });
  const since = await room(pid, '&since=' + before);
  assert.ok(since.text.includes('[' + id + ']'), 'CONTROL: the post is in the --since read:\n' + since.text);
  assert.ok(!since.text.includes('attachments:') && !since.text.includes(a.id), 'CONTROL: a --since read lists files:\n' + since.text);
});

test('kosmos#11852: a file no longer stored is still listed by name, size and id, and says it was not hashed', async () => {
  const pid = newRoom('PostAttach11852b');
  const rec = attachments.save('project', pid, { name: 'gone.txt', type: 'text/plain', bytes: Buffer.from('soon gone\n'), by: 'agent' });
  const id = post(pid, attachments.rowFields([rec]));
  fs.rmSync(rec.dir, { recursive: true, force: true });
  const r = await room(pid, '&post=' + id);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('[kosmos] [' + id + '] has 1 attachment:'), r.text);
  assert.ok(r.text.includes('1. "gone.txt", 10 bytes, id ' + rec.id + ', not found in this room\'s store, so not hashed'), r.text);
});

test('kosmos#11852: a post with no files gets no attachment line (control)', async () => {
  const pid = newRoom('PostAttach11852c');
  const id = post(pid, {});
  const r = await room(pid, '&post=' + id);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('Read by id: post ' + id + ':\n'), r.text);
  assert.ok(!r.text.includes('attachment'), r.text);
});

test('kosmos#11852: a file held by another room is listed but never hashed from that room\'s store', async () => {
  const pid = newRoom('PostAttach11852d');
  const other = newRoom('PostAttach11852e');
  const rec = attachments.save('project', other, { name: 'theirs.txt', type: 'text/plain', bytes: Buffer.from('another room\n'), by: 'agent' });
  const id = post(pid, attachments.rowFields([rec]));
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "theirs.txt", 13 bytes, id ' + rec.id + ', not found in this room\'s store, so not hashed'), r.text);
  assert.ok(!r.text.includes('sha256'), r.text);
});

test('kosmos#11852: one read hashes at most 16 MB in all; the file past it is listed without a hash, sizes with commas', async () => {
  const pid = newRoom('PostAttach11852f');
  const big = Buffer.alloc(9 * 1024 * 1024, 7);
  const a = attachments.save('project', pid, { name: 'big.bin', type: 'application/octet-stream', bytes: big, by: 'agent' });
  const b = attachments.save('project', pid, { name: 'big.bin', type: 'application/octet-stream', bytes: big, by: 'agent' });
  const id = post(pid, attachments.rowFields([a, b]));
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "big.bin", 9,437,184 bytes, id ' + a.id + ', sha256 ' + sha(big)), r.text);
  assert.ok(r.text.includes('2. "big.bin", 9,437,184 bytes, id ' + b.id + ', not hashed here (this read hashes at most 16 MB)'), r.text);
});

test('kosmos#11852: an older row with a single attachment field is listed; a stored copy that is not a plain file is not hashed', async () => {
  const pid = newRoom('PostAttach11852g');
  const rec = attachments.save('project', pid, { name: 'odd.txt', type: 'text/plain', bytes: Buffer.from('x'), by: 'agent' });
  const id = post(pid, { attachment: attachments.rowField(rec) });
  const ok = await room(pid, '&post=' + id);
  assert.ok(ok.text.includes('[kosmos] [' + id + '] has 1 attachment:'), ok.text);
  assert.ok(ok.text.includes('1. "odd.txt", 1 byte, id ' + rec.id + ', sha256 ' + sha(Buffer.from('x'))), ok.text);
  fs.rmSync(rec.file); fs.mkdirSync(rec.file);   // a folder where the file was: found, but not an ordinary file
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "odd.txt", 1 byte, id ' + rec.id + ', could not be hashed'), r.text);
});

test('kosmos#11852: a stored copy whose size no longer matches the post says so', async () => {
  const pid = newRoom('PostAttach11852h');
  const rec = attachments.save('project', pid, { name: 'moved.txt', type: 'text/plain', bytes: Buffer.from('abc'), by: 'agent' });
  const id = post(pid, attachments.rowFields([rec]));
  fs.writeFileSync(rec.file, 'abcdef');
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "moved.txt", 3 bytes, id ' + rec.id + ', sha256 ' + sha(Buffer.from('abcdef')) + '; the stored copy is now 6 bytes'), r.text);
});

test('kosmos#11852: control and format characters in a name are flattened onto one line, and a cut-short file says so', async () => {
  const pid = newRoom('PostAttach11852i');
  const rec = attachments.save('project', pid, { name: 'a.txt', type: 'text/plain', bytes: Buffer.from('y'), by: 'agent' });
  const id = post(pid, { attachments: [{ ...attachments.rowField(rec), name: 'two\u0085line\u2028na\u200bme\u202e\u{E0041}.txt', incomplete: true }] });
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "two line name.txt", 1 byte, id ' + rec.id + ', sha256 ' + sha(Buffer.from('y')) + '; it did not arrive whole'), r.text);
});

test('kosmos#11852: zero-width joiners in a name are kept, so an emoji sequence prints as stored', async () => {
  const pid = newRoom('PostAttach11852j');
  const rec = attachments.save('project', pid, { name: 'b.txt', type: 'text/plain', bytes: Buffer.from('z'), by: 'agent' });
  const id = post(pid, { attachments: [{ ...attachments.rowField(rec), name: 'team \u{1F469}\u200D\u{1F4BB}.txt' }] });
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "team \u{1F469}\u200D\u{1F4BB}.txt", 1 byte, id ' + rec.id), r.text);
});

test('kosmos#11852: a link in a stored file\'s place is not followed or hashed', { skip: process.platform === 'win32' ? 'a symlink needs extra rights on Windows' : false }, async () => {
  const pid = newRoom('PostAttach11852k');
  const rec = attachments.save('project', pid, { name: 'linked.txt', type: 'text/plain', bytes: Buffer.from('mine'), by: 'agent' });
  const id = post(pid, attachments.rowFields([rec]));
  const elsewhere = path.join(path.dirname(rec.file), '..', 'elsewhere-11852.txt');
  fs.writeFileSync(elsewhere, 'mine');
  fs.rmSync(rec.file); fs.symlinkSync(elsewhere, rec.file);
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "linked.txt", 4 bytes, id ' + rec.id + ', could not be hashed'), r.text);
  assert.ok(!r.text.includes('sha256'), r.text);
});

test('kosmos#11852: a very long name is cut to 160 characters on its line', async () => {
  const pid = newRoom('PostAttach11852l');
  const rec = attachments.save('project', pid, { name: 'c.txt', type: 'text/plain', bytes: Buffer.from('q'), by: 'agent' });
  const id = post(pid, { attachments: [{ ...attachments.rowField(rec), name: 'n'.repeat(500) }] });
  const r = await room(pid, '&post=' + id);
  assert.ok(r.text.includes('1. "' + 'n'.repeat(160) + '", 1 byte'), r.text);
  assert.ok(!r.text.includes('n'.repeat(161)), r.text);
});

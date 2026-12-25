'use strict';
/**
 * kosmos#11852 (daily feedback 12-25): reading one room post (`kosmos room <id> --post mN`) lists its attachments under
 * it, each with its name, exact size and id, and the sha256 of a file still stored, so two files that share a name can be
 * told apart and the delivered copy checked against a local one. A plain room read is unchanged.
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
});

test('kosmos#11852: a file no longer stored is still listed by name, size and id, and says it was not hashed', async () => {
  const pid = newRoom('PostAttach11852b');
  const rec = attachments.save('project', pid, { name: 'gone.txt', type: 'text/plain', bytes: Buffer.from('soon gone\n'), by: 'agent' });
  const id = post(pid, attachments.rowFields([rec]));
  fs.rmSync(rec.dir, { recursive: true, force: true });
  const r = await room(pid, '&post=' + id);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('[kosmos] [' + id + '] has 1 attachment:'), r.text);
  assert.ok(r.text.includes('1. "gone.txt", 10 bytes, id ' + rec.id + ', no longer stored, so not hashed'), r.text);
});

test('kosmos#11852: a post with no files gets no attachment line (control)', async () => {
  const pid = newRoom('PostAttach11852c');
  const id = post(pid, {});
  const r = await room(pid, '&post=' + id);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('Read by id: post ' + id + ':\n'), r.text);
  assert.ok(!r.text.includes('attachment'), r.text);
});

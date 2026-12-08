'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10503: the Blocked list names a blocked guest by the owner's own label for that account when there is one
 * (the label the room shows as invited_as), and by the name the sender gave when there is none. Two unnamed guests
 * blocked are then two different lines, not two "someone who joined". Real rows and a real invites record through
 * the real route.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomblock-10503-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const { start, server } = require('./server');
const projects = require('./engine/projects');
const store = require('./engine/store');
const blocked = require('./engine/blockedmembers');

let base;
let pid;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const made = projects.create({ name: 'Shared Room' });
  // Rows older than the project are not its room's, so the project is dated before them (as the #8625 test does).
  projects.writeAll(projects.readAll().map((q) => (q.id === made.id ? { ...q, createdAt: '2020-01-01T00:00:00.000Z' } : q)));
  pid = made.id;
  const at = (i) => new Date(Date.parse('2024-01-01T00:00:00.000Z') + i * 1000).toISOString();
  const ext = (id, member, from, i) => ({ kind: 'external', id, project: pid, from, fromKind: 'person', external: true,
    text: 'words ' + id, at: at(i), member });
  const lines = [
    ext('x-g', 'acctG', 'someone who joined', 1),   // unnamed, labelled by the owner
    ext('x-h', 'acctH', 'someone who joined', 2),   // a second unnamed guest, labelled differently
    ext('x-n', 'acctN', 'Nia', 3),                  // named by themselves AND labelled
    ext('x-u', 'acctU', 'someone who joined', 4),   // CONTROL: no label for this account
  ];
  fs.mkdirSync(store.ROOT, { recursive: true });
  fs.appendFileSync(path.join(store.ROOT, 'messages.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const row = (invite_id, member, label) => ({ invite_id, member, label, created_at: 1700000000, expires_at: 1700604800 });
  fs.writeFileSync(path.join(store.ROOT, 'fed-invites.json'), JSON.stringify({ [pid]: [
    row('i-g', 'acctG', 'Gail from sales'), row('i-h', 'acctH', 'Hal, the plumber'), row('i-n', 'acctN', 'Nia (design)'),
  ],
  // acctU is labelled only in ANOTHER project: a block in this room must not take that project's label.
  'p-other-10503': [row('i-u', 'acctU', 'Uma, other project')] }));
});
test.after(() => {
  try { server.closeAllConnections(); server.close(); } catch { /* down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const block = async (id) => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room/${id}/block`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: '{}' });
  return { status: res.status, json: await res.json() };
};
const listed = (account) => (blocked.list().find((e) => e.account === account) || {}).name;

test('#10503: the room shows the owner\'s labels for these guests (the precondition the Blocked list now matches)', async () => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room`);
  assert.equal(res.status, 200);
  const rows = (await res.json()).rows.filter((r) => r.kind === 'external');
  assert.equal(rows.find((r) => r.id === 'x-g').invited_as, 'Gail from sales');
  assert.equal(rows.find((r) => r.id === 'x-u').invited_as, undefined);
});

test('#10503: two unnamed guests blocked are listed by the owner\'s two labels, not twice as "someone who joined"', async () => {
  const g = await block('x-g');
  assert.equal(g.status, 200);
  assert.equal(g.json.name, 'Gail from sales');
  assert.equal(listed('acctG'), 'Gail from sales', 'the Blocked list kept the sender\'s fallback');
  const h = await block('x-h');
  assert.equal(h.status, 200);
  assert.equal(listed('acctH'), 'Hal, the plumber');
});

test('#10503: the owner\'s label is used even when the guest gave a name of their own', async () => {
  const n = await block('x-n');
  assert.equal(n.status, 200);
  assert.equal(listed('acctN'), 'Nia (design)');
});

test('#10503: with no label in this room the sender\'s own name is kept, even when another project labels them (CONTROL)', async () => {
  const u = await block('x-u');
  assert.equal(u.status, 200);
  assert.equal(u.json.name, 'someone who joined');
  assert.equal(listed('acctU'), 'someone who joined');
});

'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10880: a file mark on a closed task, over the board's route, records the file as delivered, leaves the task
 * closed, tells nobody, and answers filesOnClosed with a summary the CLIs print. The built list's closedDelivered rows (with
 * closedfiles=1) carry the closed task's kept files, with their paths, for `kosmos task files`; without closedfiles=1 there
 * are none. engine/tasks.deliveredfiles-10880.test.js has the store's side.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.deliveredfiles-10880.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-deliveredfiles-10880-'));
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
const tasks = require('./engine/tasks');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');

let base;
let projectId;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install([fleet.agent('mona', { state: 'idle' }), fleet.agent('zed', { state: 'idle' })]).agents;
  const p = projects.create({ name: 'Alpha' });
  for (const a of ['mona', 'zed']) projects.addAgent(p.id, a, roster);
  projectId = p.id;
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const post = async (p, body, headers = {}) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const get = async (p, headers = {}) => {
  const res = await fetch(base + p, { headers });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const asAgent = (name) => {
  const m = sendertoken.mint(name);
  assert.equal(m.ok, true, m.because);
  return { 'x-kosmos-agent-token': m.token };
};
const mark = (n, as, body = {}) => post(`/api/project/${projectId}/task/${n}/built`, body, as);
const A = 'sha256:' + 'a'.repeat(64);
const C = 'sha256:' + 'c'.repeat(64);
const FILE = path.join(SANDBOX, 'report.md');

test('a file mark on a closed task is recorded as delivered, leaves it closed, and tells nobody', async () => {
  const n = tasks.create(projectId, { sentence: 'Write the report', who: 'mona' }).number;
  tasks.addPart(projectId, n, { sentence: 'Proof it', who: 'zed' });
  const first = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: A, file_path: FILE }], note: 'first' });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  tasks.close(projectId, n, { closedBy: 'person' });

  // Review 1: a CLI from before this (it does not send closed_files) keeps the refusal it always had.
  const older = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: C, file_path: FILE }] });
  assert.equal(older.status, 409, JSON.stringify(older.json));
  assert.match(older.json.error, /closed already/);
  const r = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: C, file_path: FILE }], note: 'a typo after it closed', closed_files: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.filesOnClosed, true);
  assert.equal(r.json.changed, true);
  assert.equal(r.json.delivered, undefined, 'nobody is told of it');
  assert.equal(r.json.stillToFinish, undefined);
  assert.equal(r.json.summary, 'Task ' + n + ' is closed, so it stays closed and is not marked built. Recorded as delivered: report.md (each earlier mark is kept).');
  assert.equal(Object.keys(r.json).pop(), 'summary', 'the summary is the last key, as the CLI reads it');
  const t = tasks.byNumber(projects.readAll().find((x) => x.id === projectId), n);
  assert.ok(t.closedAt);
  assert.equal(t.builtAt, undefined);
  assert.deepEqual(t.deliveredFiles.map((e) => e.fingerprint), [A, C]);

  const again = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: C, file_path: FILE }], closed_files: true });
  assert.equal(again.status, 200);
  assert.equal(again.json.changed, false);
  assert.match(again.json.summary, /Unchanged since its last mark, so not recorded again: report\.md\./);

  // A mark with no file is still refused, as before.
  const plain = await mark(n, asAgent('mona'), { note: 'done', closed_files: true });
  assert.equal(plain.status, 409);
  assert.match(plain.json.error, /closed already/);
});

test('the built list carries closed tasks\' kept files only when asked (closedfiles=1), with their paths', async () => {
  const n = tasks.create(projectId, { sentence: 'Ship the sheet', who: 'mona' }).number;
  await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: A, file_path: FILE }] });
  tasks.close(projectId, n, { closedBy: 'person' });
  const asked = await get(`/api/tasks?project=${projectId}&state=built&closedfiles=1`, asAgent('mona'));
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.equal(asked.json.listState, 'built');
  const row = (asked.json.closedDelivered || []).find((x) => x.number === n);
  assert.ok(row, 'the closed task is in closedDelivered: ' + JSON.stringify(asked.json.closedDelivered));
  assert.deepEqual(row.files.map((e) => [e.name, e.fingerprint, e.path]), [['report.md', A, FILE]]);
  assert.equal(asked.json.tasks.some((x) => x.number === n), false, 'not a built row');
  const plain = await get(`/api/tasks?project=${projectId}&state=built`, asAgent('mona'));
  assert.equal(plain.status, 200);
  assert.equal('closedDelivered' in plain.json, false, 'not asked, so not sent');
});

test('review 6: the page\'s Tasks view and project view carry a closed task\'s kept files without their paths', async () => {
  const n = tasks.create(projectId, { sentence: 'Write the brief', who: 'mona' }).number;
  const first = await mark(n, asAgent('mona'), { files: [{ name: 'brief.md', fingerprint: A, file_path: FILE }] });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  tasks.close(projectId, n, { closedBy: 'person' });
  const stored = tasks.byNumber(projects.readAll().find((x) => x.id === projectId), n);
  assert.equal(stored.deliveredFiles[0].path, FILE, 'CONTROL: the stored task keeps the path, so a leak would show');
  const view = await get(`/api/tasks?project=${projectId}&view=tasks`);
  assert.equal(view.status, 200);
  const shown = await get(`/api/project/${projectId}`);
  assert.equal(shown.status, 200);
  // The row wherever the response nests it: the task with this number and these words.
  const find = (v) => {
    if (!v || typeof v !== 'object') return null;
    if (v.number === n && v.sentence === 'Write the brief') return v;
    for (const k of Object.keys(v)) { const hit = find(v[k]); if (hit) return hit; }
    return null;
  };
  for (const [what, j] of [['the Tasks view', view.json], ['the project view', shown.json]]) {
    const row = find(j);
    assert.ok(row && Array.isArray(row.deliveredFiles) && row.deliveredFiles[0].fingerprint === A, 'CONTROL: ' + what + ' carries the kept file');
    assert.equal(JSON.stringify(j).includes(FILE), false, what + ' was sent a path on the agent\'s computer');
  }
});

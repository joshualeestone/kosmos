'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10880 review 5: a file mark on a closed task counts toward the built route's runaway breaker
 * (AGENT_WORKFORCE_BUILT_MARK_CAP), so an agent looping on a changing file cannot write without limit. Its own file, so
 * the low cap counts only this file's marks.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test server.deliveredfiles-valve-10880.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-deliveredvalve-10880-'));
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
process.env.AGENT_WORKFORCE_BUILT_MARK_CAP = '2';   // read at require time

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
const D = 'sha256:' + 'd'.repeat(64);
const FILE = path.join(SANDBOX, 'report.md');

test('a closed task\'s changed file mark counts toward the breaker; a repeat of the kept file does not', async () => {
  const n = tasks.create(projectId, { sentence: 'Write the report', who: 'mona' }).number;
  const first = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: A, file_path: FILE }] });
  assert.equal(first.status, 200, JSON.stringify(first.json));   // 1 of 2
  tasks.close(projectId, n, { closedBy: 'person' });
  const same = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: A, file_path: FILE }], closed_files: true });
  assert.equal(same.status, 200, JSON.stringify(same.json));
  assert.equal(same.json.changed, false, 'a repeat of the kept file records nothing, so it is not counted');
  const fix = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: C, file_path: FILE }], closed_files: true });
  assert.equal(fix.status, 200, JSON.stringify(fix.json));   // 2 of 2
  assert.equal(fix.json.filesOnClosed, true, 'CONTROL: this was a closed-task file mark');
  const over = await mark(n, asAgent('mona'), { files: [{ name: 'report.md', fingerprint: D, file_path: FILE }], closed_files: true });
  assert.equal(over.status, 429, JSON.stringify(over.json));
  const t = tasks.byNumber(projects.readAll().find((x) => x.id === projectId), n);
  assert.deepEqual(t.deliveredFiles.map((e) => e.fingerprint), [A, C], 'the refused mark recorded nothing');
});

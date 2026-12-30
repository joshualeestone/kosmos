'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12002: POST /api/project/:id/task/:n/ran with `unchanged: true` on an open task that does not repeat records a
 * check: 200 with `checked: true`, one `run` line in the task's history, and no line in the project room. Without
 * `unchanged`, or with a file, it is refused with its reason and nothing is recorded. The engine rules are in
 * engine/tasks.oneoffcheck-12002.test.js.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ranchk-12002-'));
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
const taskchat = require('./engine/taskchat');
const messages = require('./engine/messages');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const ran = async (id, n, body) => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(id)}/task/${n}/ran`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
function fresh(name) {
  const p = projects.create({ name });
  const n = tasks.create(p.id, { sentence: 'Watch the supplier page' }).number;
  return { id: p.id, n, folder: projects.readAll().find((x) => x.id === p.id).folder };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const runs = (id, n) => taskchat.read(id, n).filter((e) => e.kind === 'run');
// The room notes server.js sends (it calls messages.roomNote through the module, so this sees each one).
const roomNotes = [];
const realRoomNote = messages.roomNote;
messages.roomNote = (projectId, text, opts) => { roomNotes.push({ projectId, text }); return realRoomNote(projectId, text, opts); };

test('#12002: an unchanged check of a one-off answers checked, leaves one history line and tells the room nothing', async () => {
  const { id, n } = fresh('Check one-off');
  const r = await ran(id, n, { note: 'looked at the page', unchanged: true, run_id: 'dddddddd44444444' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.checked, true, 'the answer says it was a check');
  assert.equal('words' in r.json, false, 'no schedule in the answer');
  assert.equal(runs(id, n).length, 1);
  assert.equal(runs(id, n)[0].unchanged, true);
  assert.equal('lastRunAt' in stored(id, n), false, 'no run field');
  const again = await ran(id, n, { note: 'looked at the page', unchanged: true, run_id: 'dddddddd44444444' });
  assert.deepEqual([again.status, again.json.checked, again.json.duplicate], [200, true, true], 'a retry is the same check');
  assert.equal(runs(id, n).length, 1, 'still one line');
  assert.equal(roomNotes.filter((x) => x.projectId === id).length, 0, 'the room heard nothing');
});

test('#12002 CONTROL: a repeating task\'s run that found something does reach the room, so the count above can see a note', async () => {
  const { id, n } = fresh('Check control room');
  tasks.setRepeat(id, n, { every: 'hour' });
  const r = await ran(id, n, { note: 'found 3 new listings' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(roomNotes.some((x) => x.projectId === id), 'a changed run is said in the room');
});

test('#12002: refused with its reason, nothing recorded: no --unchanged, or a file', async () => {
  const { id, n, folder } = fresh('Check refused');
  const plain = await ran(id, n, { note: 'found two' });
  assert.equal(plain.status, 400);
  assert.match(plain.json.error, /does not repeat; record a check that found nothing new with --unchanged/);
  const withFile = await ran(id, n, { note: 'x', unchanged: true, file: path.join(folder, 'a.csv') });
  assert.equal(withFile.status, 400);
  assert.match(withFile.json.error, /a reading or a file goes with a repeating task/);
  const withValue = await ran(id, n, { note: 'x', unchanged: true, value: '42' });
  assert.equal(withValue.status, 400);
  assert.match(withValue.json.error, /a reading or a file goes with a repeating task/);
  assert.equal(runs(id, n).length, 0, 'nothing recorded');
  tasks.setRepeat(id, n, { every: 'hour' });
  const run = await ran(id, n, { note: 'all clear', unchanged: true });
  assert.equal(run.status, 200, 'CONTROL: once it repeats, the same call is a run');
  assert.equal('checked' in run.json, false, 'and is not called a check');
  assert.ok(stored(id, n).lastRunAt, 'with its run fields');
});
